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
