import { NextRequest, NextResponse } from 'next/server';
import { admin } from '@/lib/supabaseAdmin';
import { Msg, recipients, sendPush } from '@/lib/push';
import { amendmentText, reminderText } from '@/lib/messages';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MANILA_MS = 8 * 3600 * 1000; // Philippines is UTC+8, no DST
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
// Due date in month m (0-based) of year y; day is clamped to the month's last day.
const dueDate = (y: number, m: number, day: number) => {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return ymd(new Date(Date.UTC(y, m, Math.min(day, last))));
};
const monthStartMnl = (due: string) => `${due.slice(0, 7)}-01T00:00:00+08:00`;

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const result: Record<string, unknown> = {};

  // 1) Auto-confirm payments the boarder left alone for 5 days.
  const conf = await admin.from('payments').update({ status: 'confirmed' })
    .eq('status', 'pending').lte('confirm_by', new Date().toISOString()).select('id');
  result.autoConfirmed = conf.data?.length ?? 0;
  if (conf.error) result.autoConfirmError = conf.error.message;

  // 2) Tell boarders about corrections that have not been announced yet.
  const am = await admin.from('payment_amendments')
    .select('id, old_amount_centavos, new_amount_centavos, payments(memberships(boarder_id))')
    .is('notified_at', null);
  const amRows = (am.data ?? []) as any[];
  const amUsers = amRows.map(r => r.payments?.memberships?.boarder_id).filter(Boolean) as string[];
  const amRec = await recipients(amUsers);
  const amMsgs: Msg[] = [];
  for (const r of amRows) {
    const uid = r.payments?.memberships?.boarder_id as string | undefined;
    const rec = uid ? amRec.get(uid) : undefined;
    if (!rec) continue;
    const txt = amendmentText(rec.lang, r.old_amount_centavos, r.new_amount_centavos);
    rec.tokens.forEach(to => amMsgs.push({ to, ...txt }));
  }
  result.amendmentPush = await sendPush(amMsgs);
  if (amRows.length) await admin.from('payment_amendments')
    .update({ notified_at: new Date().toISOString() }).in('id', amRows.map(r => r.id));

  // 3) Rent reminders: the day before and on the due day (Manila time).
  const today = ymd(new Date(Date.now() + MANILA_MS));
  const tomorrow = addDays(today, 1);
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;

  const mem = await admin.from('memberships')
    .select('id, boarder_id, move_in, boarding_houses!inner(name, is_demo)').eq('status', 'active')
    .eq('boarding_houses.is_demo', false); // No rent reminders in survey test houses (migrations 023, 024).
  const members = (mem.data ?? []) as any[];
  const pays = await admin.from('payments').select('membership_id, paid_at')
    .in('membership_id', members.map(x => x.id)).gte('paid_at', monthStartMnl(today));
  const paidRows = (pays.data ?? []) as { membership_id: string; paid_at: string }[];

  const due: { mem: any; date: string; kind: 'before' | 'on' }[] = [];
  for (const mb of members) {
    const day = Number(String(mb.move_in).slice(8, 10));
    for (const date of [dueDate(y, m, day), dueDate(y, m + 1, day)]) {
      if (date < mb.move_in) continue;
      const kind = date === today ? 'on' : date === tomorrow ? 'before' : null;
      if (!kind) continue;
      const start = monthStartMnl(date);
      const paid = paidRows.some(p => p.membership_id === mb.id && p.paid_at >= start);
      if (!paid) due.push({ mem: mb, date, kind });
    }
  }

  const rec = await recipients(due.map(d => d.mem.boarder_id));
  const remMsgs: Msg[] = [];
  let skippedDuplicates = 0;
  for (const d of due) {
    // The log row is the "already sent" lock: a re-run of the cron will not send twice.
    const ins = await admin.from('reminder_log')
      .upsert({ membership_id: d.mem.id, due_date: d.date, kind: d.kind },
        { onConflict: 'membership_id,due_date,kind', ignoreDuplicates: true }).select();
    if (!ins.data?.length) { skippedDuplicates++; continue; }
    const r = rec.get(d.mem.boarder_id);
    if (!r) continue;
    const txt = reminderText(r.lang, d.kind, d.mem.boarding_houses?.name ?? 'BaHAI');
    r.tokens.forEach(to => remMsgs.push({ to, ...txt }));
  }
  result.reminders = { due: due.length, skippedDuplicates, push: await sendPush(remMsgs) };

  return NextResponse.json({ ok: true, today, ...result });
}
