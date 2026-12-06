-- BaHAI 012: tighten who can call database functions (Supabase security advisor).
-- Signed-out visitors (anon) can no longer call any function; trigger-only functions are not callable as RPCs.
revoke execute on all functions in schema public from public, anon;

-- RPCs the app calls (each checks auth.uid()/role inside) and RLS helper functions used by policies.
grant execute on function
  public.my_dues(), public.house_dues(uuid), public.move_out(uuid),
  public.record_payment(uuid, jsonb), public.amend_payment(uuid, jsonb), public.confirm_payment(uuid),
  public.create_invite(uuid, integer, date, integer), public.redeem_invite(text),
  public.register_push_token(text, text), public.ensure_charges(uuid),
  public.my_archived_boarders(), public.request_archive_access(uuid, text),
  public.admin_users(), public.admin_set_role(uuid, public.user_role), public.admin_create_house(uuid, text),
  public.admin_decide_archive(uuid, boolean, integer), public.admin_archive_requests(),
  public.is_admin(), public.owns_house(uuid), public.is_house_member(uuid), public.owns_payment(uuid),
  public.has_archive_grant(uuid)
to authenticated;

grant execute on all functions in schema public to service_role;

alter function public.guard_confirm() set search_path = public;
