-- BaHAI 024: a landlord test code for survey respondents (the landlord side of migration 023).
--
-- What changes:
--   * invite_codes.kind: 'boarder' (every code until now) or 'landlord_test'. A landlord test code
--     belongs to no house (house_id is null) and is always a shared code (max_uses set).
--   * redeem_invite: a new account that enters a landlord test code becomes a landlord and gets a
--     sample boarding house of its own, so every tester tries the landlord screens alone:
--       - 3 sample boarders (accounts nobody can sign in to), each moved in at the start of last month;
--       - last month paid and confirmed for all three;
--       - this month: Maria paid in full and confirmed, Juan part-paid and not yet confirmed,
--         Ana not paid yet, with a message from Ana asking to pay on Friday;
--       - the sample house rules, read by Maria and Juan, and a WiFi charge.
--     It is a test house (is_demo), so it never mixes with real houses.
--     Only a plain boarder account with no real boarding house may use it, once.
--   * setup_landlord_test_code(): run from the SQL editor to make (or replace) the code and the
--     three sample boarder accounts. Not callable from the app.

-- 1. Code kinds.
alter table public.invite_codes
  add column if not exists kind text not null default 'boarder';
do $$ begin
  alter table public.invite_codes add constraint invite_codes_kind_check
    check (kind in ('boarder', 'landlord_test'));
exception when duplicate_object then null; end $$;
alter table public.invite_codes alter column house_id drop not null;
do $$ begin
  alter table public.invite_codes add constraint invite_codes_kind_house_check
    check ((kind = 'boarder' and house_id is not null)
        or (kind = 'landlord_test' and house_id is null and max_uses is not null));
exception when duplicate_object then null; end $$;
comment on column public.invite_codes.kind is
  'boarder = join a house (house_id set). landlord_test = become a landlord of a new sample house (migration 024).';

-- 2. The three sample boarders every sample house uses. Nobody can sign in as them.
create table if not exists public.demo_sample_boarders (
  slot int primary key check (slot between 1 and 3),
  profile_id uuid not null unique references public.profiles(id) on delete cascade
);
alter table public.demo_sample_boarders enable row level security;
revoke all on public.demo_sample_boarders from anon, authenticated;
comment on table public.demo_sample_boarders is
  'Sample boarder accounts for landlord test houses (migration 024). No app access.';

-- 3. Joining: same as 023 for boarder codes; landlord test codes make a sample house instead.
create or replace function public.redeem_invite(p_code text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  norm text; inv invite_codes%rowtype; h boarding_houses%rowtype; mid uuid;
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
  if inv.max_uses is not null and inv.use_count >= inv.max_uses then raise exception 'code_full'; end if;

  if inv.kind = 'landlord_test' then
    return seed_test_landlord(inv.id);
  end if;

  if exists (select 1 from memberships
             where house_id = inv.house_id and boarder_id = auth.uid() and status = 'active') then
    raise exception 'already_member';
  end if;

  select * into h from boarding_houses where id = inv.house_id;
  insert into memberships (house_id, boarder_id, move_in, monthly_fee_centavos)
  values (inv.house_id, auth.uid(),
          case when h.is_demo
               then (date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month')::date
               else inv.move_in end,
          inv.monthly_fee_centavos)
  returning id into mid;

  if inv.max_uses is null then
    update invite_codes set used_at = now(), used_by = auth.uid() where id = inv.id;
  else
    update invite_codes set use_count = use_count + 1 where id = inv.id;
  end if;

  if h.is_demo then perform seed_test_boarder(mid); end if;
  return inv.house_id;
end $function$;

-- 4. The sample house for one landlord tester. Called only from redeem_invite.
create or replace function public.seed_test_landlord(p_invite uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  me uuid := auth.uid(); inv invite_codes%rowtype; hid uuid; claims text;
  this_month date; last_month date;
  b record; mid uuid; pid uuid; last_total int; ana_mid uuid;
begin
  select * into inv from invite_codes where id = p_invite and kind = 'landlord_test';
  if not found or me is null then raise exception 'not_allowed'; end if;
  if not exists (select 1 from profiles where id = me and role = 'boarder') then raise exception 'boarders_only'; end if;
  -- Real boarders keep their boarder screens: the code is for new accounts.
  if exists (select 1 from memberships m join boarding_houses x on x.id = m.house_id
              where m.boarder_id = me and m.status = 'active' and not x.is_demo) then
    raise exception 'has_real_house';
  end if;
  if exists (select 1 from boarding_houses where landlord_id = me) then raise exception 'already_has_sample_house'; end if;
  if (select count(*) from demo_sample_boarders) <> 3 then raise exception 'not_set_up'; end if;

  this_month := date_trunc('month', now() at time zone 'Asia/Manila')::date;
  last_month := (this_month - interval '1 month')::date;

  -- Become a landlord. The role guard lets only the system change roles, so act as the system here.
  claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claims', '{}', true);
  update profiles set role = 'landlord' where id = me;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);

  insert into boarding_houses (landlord_id, name, is_demo, accepts_partial, accepts_advance, rent_mode)
  values (me, 'Sample Boarding House', true, true, true, 'itemized')
  returning id into hid;
  insert into amenities (house_id, name, price_centavos, starts_on) values (hid, 'WiFi', 30000, date '2026-01-01');
  insert into house_rules (house_id, category, body, position) values
    (hid, 'curfew',    'The gate closes at 10:00 PM. Tell the landlord ahead if you will be late.', 1),
    (hid, 'visitors',  'Visitors are welcome until 8:00 PM and stay in the sala. No overnight guests.', 2),
    (hid, 'quiet',     'Quiet hours are from 10:00 PM to 6:00 AM.', 3),
    (hid, 'payments',  'Rent is due on your move-in day each month. Partial payments are accepted.', 4),
    (hid, 'utilities', 'Turn off lights, fans and the aircon when you leave your room.', 5),
    (hid, 'cleaning',  'Wash your own dishes right after eating. Kitchen clean-up follows the posted schedule.', 6),
    (hid, 'safety',    'No cooking inside rooms. Keep the fire exit clear.', 7);
  update boarding_houses set rules_updated_at = now() - interval '2 days' where id = hid;

  for b in
    select d.slot, d.profile_id,
           case d.slot when 2 then 250000 else 300000 end as fee
      from demo_sample_boarders d order by d.slot
  loop
    insert into memberships (house_id, boarder_id, move_in, monthly_fee_centavos)
    values (hid, b.profile_id, last_month, b.fee)
    returning id into mid;
    perform ensure_charges(mid);
    -- Sample payments are written as the system: only a boarder may mark a payment confirmed.
    perform set_config('request.jwt.claims', '{}', true);

    -- Last month: paid in full on the 5th and confirmed.
    select coalesce(sum(amount_centavos), 0) into last_total from charges where membership_id = mid and period = last_month;
    insert into payments (membership_id, amount_centavos, paid_at, recorded_by, status)
    values (mid, last_total, ((last_month + 4)::timestamp + time '09:00') at time zone 'Asia/Manila', me, 'confirmed')
    returning id into pid;
    insert into receipt_items (payment_id, label, amount_centavos)
    select pid, label || ' (' || to_char(last_month, 'FMMonth YYYY') || ')', amount_centavos
      from charges where membership_id = mid and period = last_month and amount_centavos > 0;

    if b.slot = 1 then
      -- Maria: this month paid in full and confirmed.
      insert into payments (membership_id, amount_centavos, paid_at, recorded_by, status)
      select mid, sum(amount_centavos), now() - interval '3 days', me, 'confirmed'
        from charges where membership_id = mid and period = this_month
      returning id into pid;
      insert into receipt_items (payment_id, label, amount_centavos)
      select pid, label || ' (' || to_char(this_month, 'FMMonth YYYY') || ')', amount_centavos
        from charges where membership_id = mid and period = this_month and amount_centavos > 0;
    elsif b.slot = 2 then
      -- Juan: half of this month's rent, recorded yesterday, not confirmed by him yet.
      insert into payments (membership_id, amount_centavos, paid_at, recorded_by)
      values (mid, b.fee / 2, now() - interval '1 day', me)
      returning id into pid;
      insert into receipt_items (payment_id, label, amount_centavos)
      values (pid, 'Rent (' || to_char(this_month, 'FMMonth YYYY') || ', part)', b.fee / 2);
    else
      ana_mid := mid;
    end if;

    if b.slot in (1, 2) then
      insert into house_rule_reads (membership_id, read_at) values (mid, now() - interval '1 day');
    end if;
    perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  end loop;

  -- Ana asks the landlord in their private chat. The message trigger signs messages as the caller,
  -- so act as the system to write Ana as the author.
  perform set_config('request.jwt.claims', '{}', true);
  insert into messages (house_id, membership_id, author_id, body, created_at)
  select hid, ana_mid, d.profile_id,
         'Hi po! My allowance comes on Friday. Can I pay my rent for this month then?',
         now() - interval '2 hours'
    from demo_sample_boarders d where d.slot = 3;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);

  update invite_codes set use_count = use_count + 1 where id = inv.id;
  return hid;
end $function$;
revoke execute on function public.seed_test_landlord(uuid) from public, anon, authenticated;

-- 5. One-time setup, from the SQL editor only. Makes the three sample boarder accounts if missing,
-- and makes (or replaces) the landlord test code.
-- Example: select setup_landlord_test_code('TRYLANDLORD', 300, '2027-01-31 23:59+08');
create or replace function public.setup_landlord_test_code(p_code text, p_max_uses int, p_until timestamptz)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare norm text; s record; uid uuid;
begin
  if auth.uid() is not null then raise exception 'sql_editor_only'; end if;
  norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(norm) < 6 then raise exception 'code_too_short'; end if;
  if p_max_uses <= 0 or p_until <= now() then raise exception 'bad_settings'; end if;
  if exists (select 1 from invite_codes where code_hash = encode(digest(norm, 'sha256'), 'hex')
              and kind <> 'landlord_test' and used_at is null and expires_at > now()) then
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
   where kind = 'landlord_test' and expires_at > now();
  insert into invite_codes (house_id, code_hash, expires_at, monthly_fee_centavos, move_in, max_uses, kind)
  values (null, encode(digest(norm, 'sha256'), 'hex'), p_until, 0, current_date, p_max_uses, 'landlord_test');
  return norm;
end $function$;
revoke execute on function public.setup_landlord_test_code(text, int, timestamptz) from public, anon, authenticated;
