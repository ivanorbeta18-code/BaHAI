# House Chat and Private Landlord Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a live house group chat per boarding house and a private boarder–landlord chat per membership (replacing payment notes), with push alerts and unread counts.

**Architecture:** One `messages` table (null `membership_id` = house chat) guarded by RLS helper functions that read the existing `memberships` table. The Expo app reads and sends through supabase-js, receives new rows through Supabase Realtime (`postgres_changes`, which applies RLS), and after each send calls a new Next.js route that pushes through the existing Expo push helpers.

**Tech Stack:** Supabase Postgres 17 + Realtime, Expo SDK 58 / React Native 0.88 / Expo Router / i18next, Next.js 16 on Vercel, `node --test` for unit tests, `supabase/tests/acceptance.sql` for database acceptance tests.

**Spec:** `docs/superpowers/specs/2026-12-07-house-chat-design.md`

## Global Constraints

- Message body: 1 to 1,000 characters after trimming; text only.
- No update or delete on messages for app users.
- House chat: landlord + boarders with an **active** membership. Private chat: that boarder + the landlord; read and send while active, read only for both after move-out; admin read only.
- Payment card only in a private chat, only with a payment of that membership; amount and paid date copied at send time.
- Every new function: `revoke execute ... from public, anon`, then grant only what the app calls (pattern of migration 012).
- All new UI text in English (default in `t()`) and Tagalog (`tl` object in `mobile/src/i18n.ts`).
- Money stays integer centavos; display with `peso()` from `mobile/src/lib/money.ts`.
- Commits from the device shell: `git -c core.autocrlf=true -c user.name=unknown -c user.email=you@example.com commit`, ending with the session's Co-Authored-By and Claude-Session lines.

## Review Focus

1. A sender's own message arriving twice (insert result + Realtime echo): the list must show it once. Test in Task 2 (`mergeMessages` dedupe).
2. A boarder moved out while the chat is open, then pressing Send: the send must fail and the screen must switch to the read-only banner, not a generic error. Test in Task 1 (insert refused after move-out) and Task 4 (error mapped to read-only).
3. Blank or over-long messages: refused by the database, Send disabled in the app. Tests in Task 1 and Task 2 (`canSendBody`).
4. A boarder in two houses: chats never mix. Test in Task 1 (house B message not readable through house A, private chat of house B not readable by house A's landlord).
5. A crafted send attaching another boarder's payment: refused. Test in Task 1 (`payment_not_in_chat`).

---

### Task 1: Database (migration 016) with acceptance tests

**Files:**
- Create: `supabase/migrations/016_chat.sql`
- Modify: `supabase/tests/acceptance.sql` (new stories before the final `perform pg_temp.as_system(); end $$;`)

**Interfaces:**
- Produces (SQL):
  - table `public.messages(id uuid pk default gen_random_uuid(), house_id uuid not null references boarding_houses on delete cascade, membership_id uuid null references memberships on delete cascade, author_id uuid not null default auth.uid() references profiles, body text not null check (char_length(trim(body)) between 1 and 1000), payment_id uuid null references payments, payment_amount_centavos int null, payment_paid_at timestamptz null, created_at timestamptz not null default now())`, index `(house_id, membership_id, created_at desc)`.
  - table `public.chat_reads(user_id uuid not null default auth.uid() references profiles on delete cascade, house_id uuid not null references boarding_houses on delete cascade, membership_id uuid null references memberships on delete cascade, last_read_at timestamptz not null default now())`, unique index on `(user_id, house_id, coalesce(membership_id, '00000000-0000-0000-0000-000000000000'))`; RLS select own rows only.
  - `can_read_chat(p_house uuid, p_membership uuid) returns boolean` and `can_send_chat(p_house uuid, p_membership uuid) returns boolean` (stable, security definer, search_path public), rules as in Global Constraints; a private-chat membership must belong to `p_house`.
  - trigger `messages_before_insert` → `prepare_message()`: when `auth.uid()` is not null set `author_id := auth.uid()`; if `payment_id` is set, require `membership_id` set and `payments.membership_id = membership_id` else `raise exception 'payment_not_in_chat'`, then copy `amount_centavos`, `paid_at` into the snapshot columns (ignore client values).
  - policies: `msg_read` (select using `can_read_chat(house_id, membership_id)`), `msg_insert` (insert with check `author_id = auth.uid() and can_send_chat(house_id, membership_id)`). No update/delete policies.
  - `mark_chat_read(p_house uuid, p_membership uuid default null) returns void` (raises `not_allowed` unless `can_read_chat`; upserts `chat_reads` to `now()`).
  - `my_chats() returns table(house_id uuid, membership_id uuid, house_name text, title text, read_only boolean, last_body text, last_at timestamptz, unread int)`: landlord gets each owned house's chat (title = house name) plus one private row per membership of that house, active and archived (title = boarder name, `read_only` = archived); boarder gets house chat + private (title = landlord name) per active membership and private only (`read_only` true) per archived membership. `unread` = messages after the caller's `last_read_at` (or all) not written by the caller. Order: `last_at desc nulls last`.
  - `alter publication supabase_realtime add table public.messages;`
  - copy `payment_notes` into `messages` (house from membership, membership, author, body, payment id, amount, paid_at, created_at); then `drop policy pn_insert on payment_notes`.
  - grants: revoke from public, anon on all five functions; grant execute to authenticated on `can_read_chat`, `can_send_chat`, `mark_chat_read`, `my_chats`; revoke from authenticated on `prepare_message`.

- [ ] **Step 1: Add two acceptance stories to `supabase/tests/acceptance.sql`** using the existing helpers and fixture variables (at that point `m1`, `m3` are Boarder One's active memberships in houses A and B, `m2` is Boarder Two's archived membership in house A, `p1`/`p_b2` are payments of `m1`/`m2`). Checks, each one `pg_temp.ok` or `pg_temp.fails`:

  `F002 House chat`:
  - B1 inserts `(house_id=h, body='Water is off tomorrow 8-10am')` → succeeds.
  - L reads it; B1 reads it; B2 (moved out) cannot read it; L2 cannot read it.
  - B2 insert into house A chat → fails `row-level security`.
  - insert body `'   '` → fails `check constraint`; body `repeat('x', 1001)` → fails `check constraint`.
  - B1 inserts into house B chat (`house_id=h2`); as L, `not exists` that row.
  - B1 `update messages set body='edited'` on own row, then the row still has the original body; `delete` own row, then it still exists.

  `F002 Private chat`:
  - B1 inserts `(house_id=h, membership_id=m1, body='Is this right?', payment_id=p1)` → succeeds, and `payment_amount_centavos` equals `p1`'s amount.
  - B1 inserts with `membership_id=m1, payment_id=p_b2` → fails `payment_not_in_chat`.
  - B1 inserts with `membership_id=m3, house_id=h` → fails `row-level security` (membership not in that house).
  - L reads the B1 private message; B2 cannot; L2 cannot.
  - L sends in `m1` private → succeeds.
  - as system insert a private message in `m2` (author L); then B2 reads it and L reads it; B2 insert in `m2` → fails `row-level security`; L insert in `m2` → fails `row-level security`.
  - B1 insert into `payment_notes` → fails `row-level security`.
  - as L, `my_chats()` has a row for `(h, null)` with `unread >= 1`; after `mark_chat_read(h, null)` it is `0`.
  - as B2, `my_chats()` has a row `(h, m2)` with `read_only` true and no row `(h, null)`.

- [ ] **Step 2: Run the acceptance file** (Supabase SQL editor or MCP `execute_sql`). Expected: Feature 001 rows PASS; both F002 stories FAIL with `relation "messages" does not exist` in "story ran to the end".

- [ ] **Step 3: Write `supabase/migrations/016_chat.sql`** per the Interfaces block, and apply it (MCP `apply_migration`, name `016_chat`).

- [ ] **Step 4: Rerun the acceptance file.** Expected: every row PASS. Then confirm no `@bahai-test.invalid` users remain.

- [ ] **Step 5: Commit** `supabase/migrations/016_chat.sql supabase/tests/acceptance.sql` — "016: house chat and private chat tables, access rules, unread counts".

### Task 2: Chat helpers in the app (pure functions + data calls)

**Files:**
- Create: `mobile/src/lib/chat.ts`, `mobile/src/lib/chat.test.ts`
- Modify: `mobile/package.json` (`"test": "node --test src/lib/*.test.ts"`), `mobile/src/lib/notify.ts`

**Interfaces:**
- Consumes: Task 1 table/functions.
- Produces (`mobile/src/lib/chat.ts`):
  - `type ChatRef = { houseId: string; membershipId: string | null }`
  - `type Msg = { id: string; house_id: string; membership_id: string | null; author_id: string; body: string; payment_id: string | null; payment_amount_centavos: number | null; payment_paid_at: string | null; created_at: string }`
  - `type ChatRow = { house_id: string; membership_id: string | null; house_name: string; title: string; read_only: boolean; last_body: string | null; last_at: string | null; unread: number }`
  - pure: `mergeMessages(a: Msg[], b: Msg[]): Msg[]` (dedupe by `id`, sort by `created_at` then `id`, ascending); `canSendBody(text: string): boolean` (trimmed length 1–1000); `sameChat(m: Msg, ref: ChatRef): boolean`; `isReadOnlyError(message: string): boolean` (true for `row-level security`).
  - data: `loadMessages(ref: ChatRef, before?: string, limit = 50): Promise<Msg[]>` (ascending); `sendMessage(ref: ChatRef, body: string, paymentId?: string): Promise<Msg>` (throws Supabase error); `subscribeToChat(ref: ChatRef, onInsert: (m: Msg) => void): () => void` (channel per ref, `postgres_changes` INSERT on `messages`, filter `membership_id=eq.<id>` for private or `house_id=eq.<id>` for house chat plus `sameChat` check); `myChats(): Promise<ChatRow[]>`; `markRead(ref: ChatRef): Promise<void>`.
  - `notify.ts`: `notifyMessage(messageId: string): Promise<void>` (same shape as `notifyAmendment`, path `/api/notify/message`, body `{ messageId }`).

- [ ] **Step 1: Write `mobile/src/lib/chat.test.ts`** (imports `./chat.ts`; the pure functions must not import React Native, so put the data calls behind a lazy `import('./supabase')` or move them to `chat-api.ts` — implementer's choice, keep the exported names):
  - `mergeMessages` returns one copy when the same id is in both lists, and orders `[10:00, 10:01, 10:02]` regardless of input order.
  - `canSendBody('')`, `canSendBody('   ')`, `canSendBody('x'.repeat(1001))` are false; `canSendBody(' hi ')`, `canSendBody('x'.repeat(1000))` are true.
  - `sameChat` true for a house message and ref `{houseId, membershipId: null}`, false for a private message of that house with the same ref.
  - `isReadOnlyError('new row violates row-level security policy for table "messages"')` is true; `isReadOnlyError('Failed to fetch')` is false.
- [ ] **Step 2: Run `npm test` in `mobile`.** Expected: chat tests FAIL (module not found); money tests still pass.
- [ ] **Step 3: Implement `chat.ts` and `notifyMessage`.**
- [ ] **Step 4: Run `npm test` and `npx tsc --noEmit`.** Expected: all tests pass, no type errors.
- [ ] **Step 5: Commit** — "Chat helpers: merge, validation, realtime subscribe, notify".

### Task 3: Push route for new messages

**Files:**
- Create: `bahai-backend/app/api/notify/message/route.ts`, `bahai-backend/lib/messages.test.ts`
- Modify: `bahai-backend/lib/messages.ts`, `bahai-backend/package.json` (`"test": "node --test lib/*.test.ts"`)

**Interfaces:**
- Consumes: Task 1 `messages`; existing `admin`, `recipients`, `sendPush`, `Msg` from `bahai-backend/lib`.
- Produces: `messageText(lang: 'en' | 'tl', sender: string, house: string, body: string, isPrivate: boolean): { title: string; body: string }` — title `"<sender> · <house>"` for house chat, `"<sender> (private)"` / `"<sender> (pribado)"` for private; body = trimmed text, cut to 80 characters plus `…` when longer. Route `POST /api/notify/message` with `{ messageId }` and `Authorization: Bearer <token>`: 401 without a valid user, 400 without a string id, 403 unless the caller is the message's author; recipients for house chat = landlord + boarders with active membership in the house, for private = the membership's boarder + landlord only while the membership is active; minus the author; push `data: { houseId, membershipId }`; returns `{ ok: true, push }`. Same CORS block and `OPTIONS` as `notify/amendment/route.ts`.

- [ ] **Step 1: Write `lib/messages.test.ts`:** house-chat title `'Ana · Casa Verde'`; private titles `'Ana (private)'` (en) and `'Ana (pribado)'` (tl); an 81-character body comes back as 80 characters + `'…'`; an 80-character body is unchanged.
- [ ] **Step 2: Run `npm test` in `bahai-backend`.** Expected: FAIL (`messageText` not exported).
- [ ] **Step 3: Implement `messageText` and the route.**
- [ ] **Step 4: Run `npm test` and `npx tsc --noEmit`.** Expected: pass.
- [ ] **Step 5: Commit** — "Push alerts for new chat messages".

### Task 4: Chat screen

**Files:**
- Create: `mobile/app/chat.tsx`

**Interfaces:**
- Consumes: Task 2 exports; `peso` from `src/lib/money`.
- Produces: route `/chat` with params `{ house: string; membership?: string; payment?: string; title?: string; readOnly?: '1' }`.

- [ ] **Step 1: Build the screen:** header with `title`; message list (last 50, "Load earlier" calls `loadMessages(ref, oldest.created_at)`), each bubble shows sender name (`You` for own; names from one `profiles` select of the authors), time, and a payment card `About: receipt <date> · <peso(amount)>` that opens `/receipt` when tapped; composer with Send disabled unless `canSendBody`; when `payment` param is set, show the card above the composer and pass it to `sendMessage` once. Subscribe on focus, unsubscribe on blur; merge inserts with `mergeMessages`; call `markRead` on open and after each incoming message; after a successful send call `notifyMessage(id)`. When `readOnly === '1'` or a send fails with `isReadOnlyError`, replace the composer with the banner `t('chat.readOnly', 'This chat is read only because the boarder has moved out.')`.
- [ ] **Step 2: Run `npx tsc --noEmit`.** Expected: no errors.
- [ ] **Step 3: Check by hand on the web app (`npx expo start --web`) with two accounts in two browser windows:** a message sent in one appears in the other without refreshing, once.
- [ ] **Step 4: Commit** — "Chat screen".

### Task 5: Entry points, notes replacement, push tap, Tagalog

**Files:**
- Create: `mobile/app/messages.tsx`
- Modify: `mobile/app/index.tsx`, `mobile/app/receipt.tsx`, `mobile/app/_layout.tsx`, `mobile/src/i18n.ts`
- Delete: `mobile/app/notes.tsx`

**Interfaces:**
- Consumes: `myChats()`, `ChatRow`, route `/chat`.
- Produces: route `/messages` with param `{ house: string }`.

- [ ] **Step 1: Home (`index.tsx`):** load `myChats()` in `load()`. Boarder house card: buttons "House chat" and "Message landlord", each with its `unread` badge, opening `/chat`. Past houses: "Messages (read only)" opening the private chat with `readOnly: '1'`. Landlord, per owned house: "House chat" (badge) and "Messages" (badge = sum of private unread) opening `/messages?house=<id>`.
- [ ] **Step 2: `messages.tsx`:** private chats of that house from `myChats()`, active first, then a "Moved out" heading for `read_only` rows; each row shows title, last message, unread badge; opens `/chat`.
- [ ] **Step 3: Receipt:** replace the notes link with "Question this amount" (boarder) / "Message the boarder about this" (landlord), opening `/chat` with `house`, `membership` (from the payment's membership) and `payment`. Delete `app/notes.tsx`; `grep -rn "/notes" mobile/app` returns nothing.
- [ ] **Step 4: Push tap (`_layout.tsx`, not on web):** `Notifications.addNotificationResponseReceivedListener` → if `data.houseId` present, `router.push({ pathname: '/chat', params: { house, membership } })`; remove the listener on unmount.
- [ ] **Step 5: Tagalog:** add a `chat` block to the `tl` object for every new `t('chat.*')` key used in Tasks 4–5.
- [ ] **Step 6: Run `npm test` and `npx tsc --noEmit`.** Expected: pass.
- [ ] **Step 7: Commit** — "Chat entry points; payment questions move to private chat".

### Task 6: Ship and record

- [ ] **Step 1:** Rerun `supabase/tests/acceptance.sql`. Expected: every row PASS.
- [ ] **Step 2:** Ask the user to `git push`; check both Vercel deployments reach READY.
- [ ] **Step 3:** Update the status doc (Feature 002 row, migrations table, tests list, next steps) and the project README's feature list.
