import { NextRequest, NextResponse } from 'next/server';
import { admin } from '@/lib/supabaseAdmin';
import { Msg, recipients, sendPush } from '@/lib/push';
import { messageText } from '@/lib/messages';

export const dynamic = 'force-dynamic';

// The BaHAI web app runs on another domain. Auth is by Bearer token (no cookies), so '*' is safe here.
const cors = {
  'Access-Control-Allow-Origin': process.env.WEB_APP_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: cors }); }

// Called by the app right after a chat message is saved. Only the message's author may trigger it.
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

  const { messageId } = await req.json().catch(() => ({}));
  if (typeof messageId !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const m = await admin.from('messages')
    .select('id, house_id, membership_id, author_id, body, boarding_houses(name, landlord_id)')
    .eq('id', messageId).single();
  const msg = m.data as any;
  if (!msg || msg.author_id !== u.user.id) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  // Once per message, only fresh messages, only while the author can still write there (migration 018).
  const claim = await admin.rpc('claim_message_push', { p_message: msg.id, p_user: u.user.id });
  if (claim.error || claim.data !== true) return NextResponse.json({ ok: true, sent: 0 });

  // Who is in this chat right now.
  const ids: string[] = [msg.boarding_houses.landlord_id];
  if (msg.membership_id) {
    const mem = await admin.from('memberships').select('boarder_id, status').eq('id', msg.membership_id).single();
    if (mem.data?.status !== 'active') return NextResponse.json({ ok: true, sent: 0 }); // read-only chat
    ids.push(mem.data.boarder_id);
  } else {
    const mems = await admin.from('memberships').select('boarder_id').eq('house_id', msg.house_id).eq('status', 'active');
    (mems.data ?? []).forEach(r => ids.push(r.boarder_id));
  }
  const to = ids.filter(id => id !== msg.author_id);
  if (!to.length) return NextResponse.json({ ok: true, sent: 0 });

  const sender = await admin.from('profiles').select('name').eq('id', msg.author_id).single();
  const rec = await recipients(to);
  const msgs: Msg[] = [];
  rec.forEach(r => {
    const txt = messageText(r.lang, sender.data?.name ?? 'BaHAI', msg.boarding_houses.name, msg.body, !!msg.membership_id);
    r.tokens.forEach(t => msgs.push({ to: t, ...txt, data: { houseId: msg.house_id, membershipId: msg.membership_id } }));
  });
  const push = await sendPush(msgs);
  return NextResponse.json({ ok: true, push });
}
