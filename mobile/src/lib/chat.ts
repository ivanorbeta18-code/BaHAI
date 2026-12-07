// Chat types and pure helpers (no React Native imports, so `npm test` can run them in plain Node).
// Database calls live in chat-api.ts.

/** A chat: the house chat (membershipId null) or one boarder's private chat with the landlord. */
export type ChatRef = { houseId: string; membershipId: string | null };

export type Msg = {
  id: string;
  house_id: string;
  membership_id: string | null;
  author_id: string;
  author_name: string | null;
  body: string;
  payment_id: string | null;
  payment_amount_centavos: number | null;
  payment_paid_at: string | null;
  created_at: string;
};

/** One row of my_chats(). */
export type ChatRow = {
  house_id: string;
  membership_id: string | null;
  house_name: string;
  title: string;
  read_only: boolean;
  last_body: string | null;
  last_at: string | null;
  unread: number;
};

export const MAX_BODY = 1000;

/** Both lists together, each message once, oldest first. */
export function mergeMessages(a: Msg[], b: Msg[]): Msg[] {
  const byId = new Map<string, Msg>();
  for (const m of [...a, ...b]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) =>
    x.created_at < y.created_at ? -1 : x.created_at > y.created_at ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
}

/** Same rule as the database: 1 to 1,000 characters after trimming. */
export function canSendBody(text: string): boolean {
  const n = text.trim().length;
  return n >= 1 && n <= MAX_BODY;
}

/** Does this message belong to this chat? (A house's private messages never show in its house chat.) */
export function sameChat(m: Msg, ref: ChatRef): boolean {
  return m.house_id === ref.houseId && m.membership_id === ref.membershipId;
}

/** A send refused by the access rules means the chat has become read only (for example after move-out). */
export function isReadOnlyError(message: string): boolean {
  return /row-level security/i.test(message);
}

// The parts of the Supabase client subscribeWith uses (so tests can pass a fake).
type ChannelLike = {
  on: (event: 'postgres_changes', filter: Record<string, string>, cb: (payload: { new: Msg }) => void) => ChannelLike;
  subscribe: (cb?: (status: string) => void) => unknown;
};
type ClientLike = { channel: (topic: string) => ChannelLike; removeChannel: (channel: ChannelLike) => unknown };

let subscriptionSeq = 0;

/**
 * Live updates for one chat. onResync runs every time the channel is (re)joined, including after the phone
 * was asleep or offline, so the screen can reload what it missed. Each call uses its own channel name, so a
 * quick close-and-reopen never gets back a channel that is still shutting down.
 */
export function subscribeWith(client: ClientLike, ref: ChatRef, onInsert: (m: Msg) => void, onResync: () => void): () => void {
  const filter = ref.membershipId ? `membership_id=eq.${ref.membershipId}` : `house_id=eq.${ref.houseId}`;
  subscriptionSeq += 1;
  const channel = client
    .channel(`chat:${ref.houseId}:${ref.membershipId ?? 'house'}:${subscriptionSeq}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, payload => {
      if (sameChat(payload.new, ref)) onInsert(payload.new);
    });
  channel.subscribe(status => { if (status === 'SUBSCRIBED') onResync(); });
  return () => { client.removeChannel(channel); };
}
