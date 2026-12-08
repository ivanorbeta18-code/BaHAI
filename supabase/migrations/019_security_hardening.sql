-- BaHAI 019: security hardening from the Feature 003 pre-work audit.
--
-- The app writes only through checked SECURITY DEFINER functions (record_payment, amend_payment,
-- confirm_payment, move_out, redeem_invite, create_invite, ...), plus a handful of direct writes
-- listed below. Every other direct write privilege is removed, so a hand-crafted API call cannot
-- skip the checks inside those functions. Found in the audit:
--   * a landlord could UPDATE memberships.boarder_id and attach any user to their house;
--   * a landlord could UPDATE payments.membership_id / recorded_by / paid_at directly;
--   * a landlord could INSERT extra receipt lines into an existing payment;
--   * any member could INSERT a chat message with a chosen created_at (backdated or future-dated);
--   * the signed-out (anon) role still held table privileges (RLS blocked it, but defence in depth);
--   * trigger functions were callable as RPC endpoints (advisor 0029).

-- 1. Signed-out visitors never touch app tables. Sign-up runs through the auth trigger.
revoke all on all tables in schema public from anon;

-- 2. Trigger functions are not API endpoints.
revoke execute on function public.guard_payment_update(), public.log_amendment(), public.guard_confirm(),
  public.block_role_change(), public.rls_auto_enable() from public, anon, authenticated;

-- 3. Tables written only by checked functions or the backend (service role).
revoke insert, update, delete on public.memberships, public.payments, public.receipt_items,
  public.payment_amendments, public.payment_notes, public.charges, public.invite_codes,
  public.archive_access_requests, public.chat_reads, public.membership_amenities from authenticated;
revoke all on public.reminder_log from authenticated;
revoke insert, update on public.push_tokens from authenticated;          -- register_push_token(); sign-out deletes own token
revoke insert, delete on public.profiles from authenticated;             -- handle_new_user() trigger creates profiles

-- 4. Direct writes the app does make, narrowed to the columns it needs.
revoke insert, update, delete on public.boarding_houses from authenticated;   -- houses: admin_create_house()
grant update (rent_mode, accepts_partial, accepts_advance) on public.boarding_houses to authenticated;
revoke delete on public.amenities from authenticated;                    -- removing an amenity sets active = false
revoke insert on public.messages from authenticated;                     -- author, name, payment card and time are set by the database
grant insert (house_id, membership_id, body, payment_id) on public.messages to authenticated;

-- 5. A message of only line breaks or tabs counts as blank (review minor from Feature 002).
alter table public.messages drop constraint messages_body_check;
alter table public.messages add constraint messages_body_check
  check (body ~ '\S' and char_length(btrim(body)) <= 1000);

-- 6. reminder_log is backend-only: say so explicitly (advisor 0008).
create policy rl_none on public.reminder_log for select to authenticated using (false);
