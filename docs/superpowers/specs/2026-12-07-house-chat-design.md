# Feature 002: House chat and private landlord chat — design

Date: 2026-12-07. Status: waiting for approval.
Source: Spec Kit pack v4, roadmap row 002, plus decisions made in chat on 2026-12-07.

## Why

BaHAI's roadmap (CS 315) adds a chat after Feature 001. Boarders and landlords already talk about
house matters in outside chat apps, and payment questions currently live in a small per-payment notes
thread. Feature 002 brings both conversations into BaHAI, under the same access rules as the rest of the app.

## What gets built

Two kinds of chat, both text only, both live, both in English and Tagalog.

1. **House chat** (one per boarding house): the landlord and the house's current boarders.
   For house matters such as water outages, curfew and announcements.
2. **Private chat** (one per boarder per house): just that boarder and the landlord.
   For payment questions and anything else private. Tapping "Question this amount" on a receipt opens
   this chat with that payment attached as a small card ("About: receipt Dec 3 · ₱3,131").

Membership drives access. There is no separate add or remove step: redeeming an invite puts a boarder in
the house chat and creates their private chat; Move out takes them out of the house chat and makes their
private chat read-only.

## Goals

- House chat per house: landlord and active boarders read and send; messages appear live.
- Private chat per membership: boarder and landlord read and send while the boarder lives there.
- Payment questions go to the private chat, never the house chat (decided: option A, then private chat).
- Push alert for new messages to everyone in that chat except the sender.
- Unread counts on the home screens.
- The old "Questions about this payment" notes are copied into the private chats, so nothing is lost.

## Non-goals (this version)

Photos, voice, files, message editing or deleting, reactions, typing indicators, per-person read receipts,
muting, push on the web app, an admin chat screen.

## Anti-goals (a failure even if it works)

- A boarder sees another boarder's payment information anywhere in chat.
- A landlord or boarder sees any chat of a house they do not belong to.
- A moved-out boarder can still read the house chat.
- A message is changed or removed silently.

## Access rules (enforced in the database)

| Who | House chat | Their private chat |
| --- | --- | --- |
| Boarder, living there | read + send | read + send |
| Boarder, moved out | no access (their old messages stay for others) | read only |
| Landlord of the house | read + send | read + send while the boarder lives there; read only after move-out (decided: no admin request needed for chat) |
| Other landlords, other boarders | none | none |
| Admin | read (same as other tables; no app screen) | read |

After move-out, a payment card in the private chat still shows the date and amount that were attached when
the message was sent. Opening the receipt itself still follows Feature 001: hidden from the landlord unless
the admin grants archive access.

## Approaches considered

1. **Realtime on the messages table; the app asks the backend to send push.** Chosen. Reuses the existing
   correction-alert route pattern, push tokens, language and batching. Trade-off: if the sender loses
   signal right after sending, that one push is skipped; the message itself is saved and seen on open.
2. Realtime plus a database trigger that calls the backend for every message. No missed push, but needs
   `pg_net`, a shared secret in the database and a route that trusts database calls. Not chosen.
3. Realtime broadcast channels with their own access rules. Scales to large groups, but adds a second set of
   rules on top of memberships; overkill for houses of 5 to 30 people. Not chosen.

## Data (migration 016)

- `messages`: id, house_id (always), membership_id (null = house chat, set = that boarder's private chat),
  author_id (default auth.uid()), body (1 to 1,000 characters), payment_id (private chat only; must belong to
  that membership), payment_amount_centavos and payment_paid_at (copied at send time for the card),
  created_at. Index on (house_id, membership_id, created_at).
- `chat_reads`: user_id, house_id, membership_id (null for house chat), last_read_at. One row per user per
  chat; drives unread counts.
- Row Level Security as in the table above. Inserts only through the table with checks (author is the caller,
  the chat is open to them for sending, payment belongs to the membership). No update or delete for app users.
- Functions: `my_chats()` lists the caller's chats with last message and unread count;
  `mark_chat_read(house, membership)` updates `chat_reads`.
- Add `messages` to the `supabase_realtime` publication so the app receives new rows live (Realtime applies
  the same RLS).
- Copy every `payment_notes` row into `messages` as a private-chat message with its payment attached, keeping
  author and time. Then stop new inserts into `payment_notes` (the table stays for history).

## App (Expo, same codebase, phone and web)

- **Chat screen** (one screen for both kinds): last 50 messages, "Load earlier", newest at the bottom, sender
  name and time on each, payment card when attached, composer at the bottom. A banner replaces the composer
  when the chat is read-only ("This boarder has moved out" / "You have moved out").
- **Boarder home:** each house card gets "House chat" and "Message landlord" with unread badges.
- **Receipt:** "Question this amount" opens the private chat with the payment card ready to send.
  The old notes screen is removed and its links point here.
- **Landlord home:** per house, "House chat" and "Messages" (one row per boarder with unread count; moved-out
  boarders listed under "Moved out", read only).
- Live updates through a Realtime subscription per open chat, filtered by house or membership.
- All new text in English and Tagalog.

## Backend (Next.js on Vercel)

- `POST /api/notify/message` with `{ messageId }` and the sender's login token. Checks that the caller wrote
  the message, then pushes to the other members of that chat (house chat: landlord + active boarders;
  private chat: the other person, if they still have access). Alert text in each recipient's language:
  "Name in House: first 80 characters". Tapping the alert opens that chat.

## Testing

- Extend `supabase/tests/acceptance.sql` with Feature 002 checks: membership-driven access, move-out cut-off
  for the house chat, read-only private chat after move-out for both sides, no cross-house or cross-boarder
  reads, payment card only with the boarder's own payment, no edits or deletes, unread counts, notes copied.
- Manual: two accounts side by side (phone + web) to see messages arrive live.

## Calls I made (check these)

- No editing or deleting messages in this version, to match "nothing is changed silently".
- Admin can read chats in the database (like every other table) but gets no chat screen.
- `payment_notes` is kept read-only for history instead of being dropped.
- The payment card stores the amount and date at send time.

## Left to the builder

Exact screen layout and styling, page size, how a push alert deep-links into the chat, and Tagalog wording
(following the existing i18n style).
