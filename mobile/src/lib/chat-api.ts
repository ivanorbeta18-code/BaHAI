// Database and live-update calls for the chats. Access rules live in the database (migration 016).
import { supabase } from './supabase';
import { sameChat, type ChatRef, type ChatRow, type Msg } from './chat';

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

/** Calls onInsert for each new message in this chat. Returns a function that stops listening. */
export function subscribeToChat(ref: ChatRef, onInsert: (m: Msg) => void): () => void {
  const filter = ref.membershipId ? `membership_id=eq.${ref.membershipId}` : `house_id=eq.${ref.houseId}`;
  const channel = supabase
    .channel(`chat:${ref.houseId}:${ref.membershipId ?? 'house'}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, payload => {
      const m = payload.new as Msg;
      if (sameChat(m, ref)) onInsert(m);
    })
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

export async function myChats(): Promise<ChatRow[]> {
  const { data, error } = await supabase.rpc('my_chats');
  if (error) throw error;
  return ((data ?? []) as ChatRow[]).map(r => ({ ...r, unread: Number(r.unread) }));
}

export async function markRead(ref: ChatRef): Promise<void> {
  await supabase.rpc('mark_chat_read', { p_house: ref.houseId, p_membership: ref.membershipId });
}
