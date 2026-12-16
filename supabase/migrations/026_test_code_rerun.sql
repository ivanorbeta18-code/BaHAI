-- BaHAI 026: the test code setups can be run again with the same code.
--
-- Bug: invite_codes has a unique index on code_hash (one row per code text, expired rows included).
-- setup_survey_test_house() and setup_landlord_test_code() say they "make (or replace)" the code, but
-- running either again with the same code (for example to move the end date or raise the join limit)
-- failed with: duplicate key value violates unique constraint "invite_codes_hash_key".
--
-- Fix: when a row with the same code already exists,
--   * if it is this test code (the same test house's shared code, or the landlord test code), it is
--     updated in place: new end date, new join limit, and the joins so far are kept;
--   * if it is still working for something else, setup refuses with code_in_use (as 024 did);
--   * if it is an old expired code, its row keeps its history under a retired key so the text is free.
-- Nothing else changes. Safe to re-run.

create or replace function public.setup_survey_test_house(
  p_house uuid, p_code text, p_fee int, p_max_uses int, p_until timestamptz)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare norm text; hash text; h boarding_houses%rowtype; old invite_codes%rowtype;
begin
  if auth.uid() is not null then raise exception 'sql_editor_only'; end if;
  select * into h from boarding_houses where id = p_house for update;
  if not found then raise exception 'not_found'; end if;
  -- A house with real boarders is never turned into a test house.
  if not h.is_demo and exists (select 1 from memberships where house_id = p_house and status = 'active') then
    raise exception 'house_has_boarders';
  end if;
  norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(norm) < 6 then raise exception 'code_too_short'; end if;
  if p_fee <= 0 or p_max_uses <= 0 or p_until <= now() then raise exception 'bad_settings'; end if;
  hash := encode(digest(norm, 'sha256'), 'hex');

  select * into old from invite_codes where code_hash = hash for update;
  if found and not (old.house_id is not distinct from p_house and old.max_uses is not null)
     and old.used_at is null and old.expires_at > now() then
    raise exception 'code_in_use';
  end if;

  update boarding_houses set is_demo = true, accepts_partial = true, accepts_advance = true where id = p_house;

  if not exists (select 1 from amenities where house_id = p_house and active) then
    update boarding_houses set rent_mode = 'itemized' where id = p_house;
    insert into amenities (house_id, name, price_centavos, starts_on)
    values (p_house, 'WiFi', 30000, date '2026-01-01');
  end if;

  if not exists (select 1 from house_rules where house_id = p_house) then
    insert into house_rules (house_id, category, body, position) values
      (p_house, 'curfew',    'The gate closes at 10:00 PM. Tell the landlord ahead if you will be late.', 1),
      (p_house, 'visitors',  'Visitors are welcome until 8:00 PM and stay in the sala. No overnight guests.', 2),
      (p_house, 'quiet',     'Quiet hours are from 10:00 PM to 6:00 AM.', 3),
      (p_house, 'payments',  'Rent is due on your move-in day each month. Partial payments are accepted.', 4),
      (p_house, 'utilities', 'Turn off lights, fans and the aircon when you leave your room.', 5),
      (p_house, 'cleaning',  'Wash your own dishes right after eating. Kitchen clean-up follows the posted schedule.', 6),
      (p_house, 'safety',    'No cooking inside rooms. Keep the fire exit clear.', 7);
    update boarding_houses set rules_updated_at = now() where id = p_house;
  end if;

  -- One shared code per test house: older shared codes for it stop working.
  update invite_codes set expires_at = least(expires_at, now())
   where house_id = p_house and max_uses is not null and expires_at > now()
     and id is distinct from old.id;

  if old.id is not null and old.house_id is not distinct from p_house and old.max_uses is not null then
    -- Same code again: change its settings, keep the joins so far.
    update invite_codes
       set expires_at = p_until, max_uses = greatest(p_max_uses, use_count), monthly_fee_centavos = p_fee, used_at = null
     where id = old.id;
    return norm;
  end if;
  if old.id is not null then
    -- An old expired code with the same text: keep its row, free the text.
    update invite_codes set code_hash = code_hash || ':retired:' || id where id = old.id;
  end if;

  insert into invite_codes (house_id, code_hash, expires_at, monthly_fee_centavos, move_in, max_uses)
  values (p_house, hash, p_until, p_fee, current_date, p_max_uses);
  return norm;
end $function$;
revoke execute on function public.setup_survey_test_house(uuid, text, int, int, timestamptz) from public, anon, authenticated;

create or replace function public.setup_landlord_test_code(p_code text, p_max_uses int, p_until timestamptz)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare norm text; hash text; s record; uid uuid; old invite_codes%rowtype;
begin
  if auth.uid() is not null then raise exception 'sql_editor_only'; end if;
  norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(norm) < 6 then raise exception 'code_too_short'; end if;
  if p_max_uses <= 0 or p_until <= now() then raise exception 'bad_settings'; end if;
  hash := encode(digest(norm, 'sha256'), 'hex');

  select * into old from invite_codes where code_hash = hash for update;
  if found and old.kind <> 'landlord_test' and old.used_at is null and old.expires_at > now() then
    raise exception 'code_in_use';
  end if;

  for s in select * from (values
      (1, 'Maria Santos (sample)',    'sample-boarder-1@bahai-test.invalid'),
      (2, 'Juan Dela Cruz (sample)',  'sample-boarder-2@bahai-test.invalid'),
      (3, 'Ana Reyes (sample)',       'sample-boarder-3@bahai-test.invalid')) v(slot, name, email)
  loop
    if not exists (select 1 from demo_sample_boarders where slot = s.slot) then
      uid := gen_random_uuid();
      -- No password and no sign-in method: nobody can sign in as a sample boarder.
      insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
      values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', s.email,
              jsonb_build_object('full_name', s.name), now(), now());
      update profiles set name = s.name where id = uid;
      insert into demo_sample_boarders (slot, profile_id) values (s.slot, uid);
    end if;
  end loop;

  -- One landlord test code at a time: older ones stop working.
  update invite_codes set expires_at = least(expires_at, now())
   where kind = 'landlord_test' and expires_at > now() and id is distinct from old.id;

  if old.id is not null and old.kind = 'landlord_test' then
    -- Same code again: change its settings, keep the joins so far.
    update invite_codes
       set expires_at = p_until, max_uses = greatest(p_max_uses, use_count), used_at = null
     where id = old.id;
    return norm;
  end if;
  if old.id is not null then
    -- An old expired code with the same text: keep its row, free the text.
    update invite_codes set code_hash = code_hash || ':retired:' || id where id = old.id;
  end if;

  insert into invite_codes (house_id, code_hash, expires_at, monthly_fee_centavos, move_in, max_uses, kind)
  values (null, hash, p_until, 0, current_date, p_max_uses, 'landlord_test');
  return norm;
end $function$;
revoke execute on function public.setup_landlord_test_code(text, int, timestamptz) from public, anon, authenticated;
