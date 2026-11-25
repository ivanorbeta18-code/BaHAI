import { NextRequest, NextResponse } from 'next/server';
import { admin } from '@/lib/supabaseAdmin';
import { Msg, recipients, sendPush } from '@/lib/push';
import { amendmentText } from '@/lib/messages';

export const dynamic = 'force-dynamic';

// The BaHAI web app runs on another domain. Auth is by Bearer token (no cookies), so '*' is safe here.
const cors = {
  'Access-Control-Allow-Origin': process.env.WEB_APP_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: cors }); }

// Called by the landlord's app right after amend_payment. Only the landlord who owns the house may trigger it.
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
    .select('id, memberships(boarder_id, boarding_houses(landlord_id))').eq('id', paymentId).single();
  const m = (pay.data as any)?.memberships;
  if (!m || m.boarding_houses?.landlord_id !== u.user.id) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const am = await admin.from('payment_amendments')
    .select('id, old_amount_centavos, new_amount_centavos')
    .eq('payment_id', paymentId).is('notified_at', null);
  const rows = am.data ?? [];
  if (!rows.length) return NextResponse.json({ ok: true, sent: 0 });

  const rec = (await recipients([m.boarder_id])).get(m.boarder_id);
  const msgs: Msg[] = [];
  if (rec) for (const r of rows) {
    const txt = amendmentText(rec.lang, r.old_amount_centavos, r.new_amount_centavos);
    rec.tokens.forEach(to => msgs.push({ to, ...txt, data: { paymentId } }));
  }
  const push = await sendPush(msgs);
  await admin.from('payment_amendments').update({ notified_at: new Date().toISOString() }).in('id', rows.map(r => r.id));
  return NextResponse.json({ ok: true, push });
}
