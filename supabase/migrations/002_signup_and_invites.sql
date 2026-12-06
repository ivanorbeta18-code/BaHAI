-- BaHAI 002: sign-up trigger and invite codes.
-- Reconstructed on 2026-12-07 from the live database (project fftzkuuqrehxumczzobd).
-- 002 to 009 were first run in the SQL editor and never saved, so the split into files is
-- by topic, and each file holds the version that is live today. Safe to re-run.

create extension if not exists pgcrypto with schema extensions;

-- Every new user starts as a boarder. The admin promotes landlords later.
create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  insert into public.profiles (id, role, name)
  values (new.id, 'boarder',
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $function$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Invite codes carry the boarder's fee and move-in date, and who used them.
alter table public.invite_codes
  add column if not exists monthly_fee_centavos int not null default 0 check (monthly_fee_centavos >= 0),
  add column if not exists move_in date not null default current_date,
  add column if not exists used_by uuid references public.profiles(id);

-- Returns the plain 8-character code once; only its sha256 hash is stored.
create or replace function public.create_invite(p_house uuid, p_fee integer, p_move_in date default current_date, p_days integer default 7)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  raw text := ''; bytes bytea; i int;
begin
  if not owns_house(p_house) then raise exception 'not_your_house'; end if;
  if p_fee < 0 then raise exception 'invalid_fee'; end if;
  bytes := gen_random_bytes(8);
  for i in 0..7 loop
    raw := raw || substr(alphabet, (get_byte(bytes, i) & 31) + 1, 1);
  end loop;
  insert into invite_codes (house_id, code_hash, expires_at, monthly_fee_centavos, move_in)
  values (p_house, encode(digest(raw, 'sha256'), 'hex'),
          now() + make_interval(days => p_days), p_fee, p_move_in);
  return raw;
end $function$;

create or replace function public.redeem_invite(p_code text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare norm text; inv invite_codes%rowtype;
begin
  if auth.uid() is null then raise exception 'invalid_code'; end if;
  if not exists (select 1 from profiles where id = auth.uid() and role = 'boarder') then
    raise exception 'boarders_only';
  end if;
  norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  select * into inv from invite_codes
   where code_hash = encode(digest(norm, 'sha256'), 'hex')
     and used_at is null and expires_at > now()
   for update;
  if not found then raise exception 'invalid_code'; end if;
  if exists (select 1 from memberships
             where house_id = inv.house_id and boarder_id = auth.uid() and status = 'active') then
    raise exception 'already_member';
  end if;
  insert into memberships (house_id, boarder_id, move_in, monthly_fee_centavos)
  values (inv.house_id, auth.uid(), inv.move_in, inv.monthly_fee_centavos);
  update invite_codes set used_at = now(), used_by = auth.uid() where id = inv.id;
  return inv.house_id;
end $function$;
