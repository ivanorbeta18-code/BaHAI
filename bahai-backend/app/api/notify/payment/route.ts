import { NextRequest, NextResponse } from 'next/server';
import { admin } from '@/lib/supabaseAdmin';
import { Msg, recipients, sendPush } from '@/lib/push';
import { paymentText } from '@/lib/messages';

export const dynamic = 'force-dynamic';

// The BaHAI web app runs on another domain. Auth is by Bearer token (no cookies), so '*' is safe here.
const cors = {
  'Access-Control-Allow-Origin': process.env.WEB_APP_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: cors }); }

const FRESH_MS = 10 * 60 * 1000; // only payments recorded in the last 10 minutes

// Called by the landlord's app right after record_payment. Tells the boarder a receipt is waiting
// for them to confirm. Only the landlord who recorded it may trigger it, once per payment (migration 027).
export async function POST(req: NextRequest) {
  const res = await handle(req);
  Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v));
  return res;
}

async function handle(req: NextRequest): Promise<NextResponse> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { data: u } = await admin.auth.getUser(token);
  if (!u.user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { paymentId } = await req.json().catch(() => ({}));
  if (typeof paymentId !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const pay = await admin.from('payments')
    .select('id, amount_centavos, paid_at, recorded_by, status, memberships(boarder_id, boarding_houses(name, landlord_id))')
    .eq('id', paymentId).single();
  const p = pay.data as any;
  const m = p?.memberships;
  if (!p || !m || p.recorded_by !== u.user.id || m.boarding_houses?.landlord_id !== u.user.id) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  if (p.status !== 'pending' || Date.now() - new Date(p.paid_at).getTime() > FRESH_MS || m.boarder_id === u.user.id) {
    return NextResponse.json({ ok: true, sent: 0 });
  }

  // Claim the push: a second call for the same payment fails here and sends nothing.
  const claim = await admin.from('payment_pushes').insert({ payment_id: p.id });
  if (claim.error) return NextResponse.json({ ok: true, sent: 0 });

  const rec = (await recipients([m.boarder_id])).get(m.boarder_id);
  const msgs: Msg[] = [];
  if (rec) {
    const txt = paymentText(rec.lang, p.amount_centavos, m.boarding_houses?.name ?? '');
    rec.tokens.forEach(to => msgs.push({ to, ...txt, data: { paymentId: p.id } }));
  }
  const push = await sendPush(msgs);
  return NextResponse.json({ ok: true, push });
}
