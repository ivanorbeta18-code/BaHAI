-- BaHAI 014: record consent to the privacy notice (Data Privacy Act of 2012, RA 10173).
-- New users agree at sign-up (sent as user metadata); existing users are asked once in the app.
-- When the notice changes, bump PRIVACY_VERSION in mobile/src/lib/privacy.ts and everyone is asked again.

alter table public.profiles
  add column if not exists privacy_version text,
  add column if not exists privacy_accepted_at timestamptz;

-- profiles uses column-level grants: users may read these columns, but only accept_privacy writes them.
grant select (privacy_version, privacy_accepted_at) on public.profiles to authenticated;

-- Copy the consent given on the sign-up screen.
create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v text := nullif(new.raw_user_meta_data ->> 'privacy_version', '');
begin
  insert into public.profiles (id, role, name, privacy_version, privacy_accepted_at)
  values (new.id, 'boarder',
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    v, case when v is not null then now() end)
  on conflict (id) do nothing;
  return new;
end $function$;

-- The signed-in user agrees to a version of the notice. The time is set by the server.
create or replace function public.accept_privacy(p_version text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if coalesce(trim(p_version), '') = '' then raise exception 'version_required'; end if;
  update profiles set privacy_version = trim(p_version), privacy_accepted_at = now() where id = auth.uid();
end $function$;

revoke execute on function public.accept_privacy(text) from public, anon;
grant execute on function public.accept_privacy(text) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
