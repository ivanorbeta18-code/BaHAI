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

const FRESH_MS = 5 * 60 * 1000; // only payments recorded in the last 5 minutes

// Tells the boarder a new receipt is waiting for them to confirm or question.
// Asked for by the database right after a payment is saved (migration 028), and by newer apps too.
// No sign-in is needed: the payment id alone can only ever trigger the one alert that payment is
// due anyway, to its own boarder, while it is fresh and pending, once (migration 027).
export async function POST(req: NextRequest) {
  const res = await handle(req);
  Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v));
  return res;
}

async function handle(req: NextRequest): Promise<NextResponse> {
  const { paymentId } = await req.json().catch(() => ({}));
  if (typeof paymentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(paymentId)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const pay = await admin.from('payments')
    .select('id, amount_centavos, paid_at, recorded_by, status, memberships(boarder_id, boarding_houses(name, landlord_id))')
    .eq('id', paymentId).maybeSingle();
  const p = pay.data as any;
  const m = p?.memberships;
  if (!p || !m || p.recorded_by !== m.boarding_houses?.landlord_id || m.boarder_id === p.recorded_by
      || p.status !== 'pending' || Date.now() - new Date(p.paid_at).getTime() > FRESH_MS) {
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
