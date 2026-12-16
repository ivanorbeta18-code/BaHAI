-- BaHAI 025: "Delete account" from the Account tab. The account is set to inactive, never removed,
-- so the landlord's payment records and receipts stay complete.
--
-- What changes:
--   * profiles.active (default true) and profiles.deactivated_at. Users can read them, only
--     deactivate_my_account() writes them.
--   * deactivate_my_account(): the signed-in user deletes their own account.
--       - Boarder: moved out of every house they still live in (same as a landlord's "Move out"),
--         so they no longer appear as an active boarder. Their receipts stay with the landlord's
--         past boarders.
--       - Landlord: refused while a real (not sample) house of theirs still has active boarders.
--       - Admin: refused if no other active admin would be left.
--       - Then the sign-in is blocked (auth.users.banned_until = infinity), every session on every
--         phone or browser is ended and the phone's push token is removed.
--   * admin_users() is unchanged; the app reads profiles.active for the admin's user list.
-- Safe to re-run.

alter table public.profiles
  add column if not exists active boolean not null default true,
  add column if not exists deactivated_at timestamptz;

-- profiles uses column-level grants (019): readable by the user (and the admin through p_self),
-- never written directly by the app.
-- Users may change only their own name and language (the live grants already say so; repeated here).
grant select (active, deactivated_at) on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (name, lang) on public.profiles to authenticated;

comment on column public.profiles.active is
  'false = the user deleted their account (migration 025). Sign-in is blocked; records are kept.';

create or replace function public.deactivate_my_account()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_active boolean;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  select role, active into v_role, v_active from profiles where id = v_uid for update;
  if not found then raise exception 'not_signed_in'; end if;
  if not v_active then raise exception 'already_inactive'; end if;

  if v_role = 'admin' and not exists (
       select 1 from profiles where role = 'admin' and active and id <> v_uid) then
    raise exception 'last_admin';
  end if;

  -- A landlord first moves out the boarders of their real houses (sample houses don't count).
  if v_role = 'landlord' and exists (
       select 1 from memberships m join boarding_houses h on h.id = m.house_id
        where h.landlord_id = v_uid and m.status = 'active' and not coalesce(h.is_demo, false)) then
    raise exception 'landlord_has_boarders';
  end if;

  -- Leave every house the user still lives in.
  update memberships
     set status = 'archived', moved_out_on = (now() at time zone 'Asia/Manila')::date
   where boarder_id = v_uid and status = 'active';

  update profiles set active = false, deactivated_at = now() where id = v_uid;

  -- No more alerts, no more sign-ins.
  delete from push_tokens where user_id = v_uid;
  update auth.users set banned_until = 'infinity' where id = v_uid;
  delete from auth.sessions where user_id = v_uid;
end $function$;

revoke execute on function public.deactivate_my_account() from public, anon;
grant execute on function public.deactivate_my_account() to authenticated;
