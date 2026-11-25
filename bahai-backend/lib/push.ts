import { admin } from './supabaseAdmin';

export type Msg = { to: string; title: string; body: string; data?: Record<string, unknown> };

// Sends via Expo Push (max 100 per request). Removes tokens Expo says are dead.
export async function sendPush(msgs: Msg[]) {
  let accepted = 0;
  const dead: string[] = [];
  for (let i = 0; i < msgs.length; i += 100) {
    const chunk = msgs.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(chunk.map(m => ({ ...m, sound: 'default' }))),
    });
    if (!res.ok) continue;
    const json = await res.json();
    (json.data ?? []).forEach((t: any, k: number) => {
      if (t.status === 'ok') accepted++;
      else if (t.details?.error === 'DeviceNotRegistered') dead.push(chunk[k].to);
    });
  }
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  return { accepted, removed: dead.length };
}

// userId -> { lang, tokens }
export async function recipients(userIds: string[]) {
  const ids = Array.from(new Set(userIds));
  const map = new Map<string, { lang: 'en' | 'tl'; tokens: string[] }>();
  if (!ids.length) return map;
  const [p, t] = await Promise.all([
    admin.from('profiles').select('id, lang').in('id', ids),
    admin.from('push_tokens').select('user_id, token').in('user_id', ids),
  ]);
  (p.data ?? []).forEach(r => map.set(r.id, { lang: r.lang === 'tl' ? 'tl' : 'en', tokens: [] }));
  (t.data ?? []).forEach(r => map.get(r.user_id)?.tokens.push(r.token));
  return map;
}
