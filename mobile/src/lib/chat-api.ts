// Database and live-update calls for the chats. Access rules live in the database (migration 016).
import { supabase } from './supabase';
import { subscribeWith, type ChatRef, type ChatRow, type Msg } from './chat';

const COLS = 'id, house_id, membership_id, author_id, author_name, body, payment_id, payment_amount_centavos, payment_paid_at, created_at';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function forChat(q: any, ref: ChatRef): any {
  const byHouse = q.eq('house_id', ref.houseId);
  return ref.membershipId ? byHouse.eq('membership_id', ref.membershipId) : byHouse.is('membership_id', null);
}

/** Up to `limit` messages, oldest first; pass `before` (a created_at) to page back. */
export async function loadMessages(ref: ChatRef, before?: string, limit = 50): Promise<Msg[]> {
  let q = forChat(supabase.from('messages').select(COLS), ref);
  if (before) q = q.lt('created_at', before);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return ((data ?? []) as Msg[]).reverse();
}

/** Saves a message. The database sets the author and fills the payment card. Throws the Supabase error. */
export async function sendMessage(ref: ChatRef, body: string, paymentId?: string): Promise<Msg> {
  const { data, error } = await supabase.from('messages')
    .insert({ house_id: ref.houseId, membership_id: ref.membershipId, body: body.trim(), payment_id: paymentId ?? null })
    .select(COLS).single();
  if (error) throw error;
  return data as Msg;
}

/** Calls onInsert for each new message in this chat, and onResync whenever the live connection (re)joins. */
export function subscribeToChat(ref: ChatRef, onInsert: (m: Msg) => void, onResync: () => void): () => void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return subscribeWith(supabase as any, ref, onInsert, onResync);
}

export async function myChats(): Promise<ChatRow[]> {
  const { data, error } = await supabase.rpc('my_chats');
  if (error) throw error;
  return ((data ?? []) as ChatRow[]).map(r => ({ ...r, unread: Number(r.unread) }));
}

export async function markRead(ref: ChatRef): Promise<void> {
  await supabase.rpc('mark_chat_read', { p_house: ref.houseId, p_membership: ref.membershipId });
}
