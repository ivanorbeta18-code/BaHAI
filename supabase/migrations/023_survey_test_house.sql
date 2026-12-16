-- BaHAI 023: a test boarding house for survey respondents (one shared, reusable join code).
--
-- What changes:
--   * boarding_houses.is_demo marks a house used only for testing. Only the SQL editor can set it.
--   * invite_codes.max_uses / use_count: a code with max_uses set is a shared code. Many boarders can
--     join with it until it reaches max_uses or expires. Ordinary codes stay one-use, as before.
--   * redeem_invite: a boarder who joins a test house gets sample records of their own right away
--     (last month's rent paid and confirmed, this month part-paid and waiting for their confirmation,
--     and a welcome message from the landlord with that payment attached), so no screen is empty.
--   * In a test house, boarders do not get the house group chat: testers never see each other's names
--     or messages. Their private chat with the landlord works as usual.
--   * Ask BaHAI: someone who is only in test houses gets at most 10 questions a day (instead of the
--     backend's 30), so survey testers cannot use up the free AI quota that real boarders share.
--   * setup_survey_test_house(): run once from the SQL editor to turn a house into the test house and
--     make its shared code. Not callable from the app.

-- 1. Columns.
alter table public.boarding_houses add column if not exists is_demo boolean not null default false;
comment on column public.boarding_houses.is_demo is
  'Test house for survey respondents (migration 023). Set only from the SQL editor.';

alter table public.invite_codes
  add column if not exists max_uses int check (max_uses is null or max_uses > 0),
  add column if not exists use_count int not null default 0 check (use_count >= 0);
comment on column public.invite_codes.max_uses is
  'Null = one-use invite. A number = shared code that many boarders may use, up to this many joins.';

-- 2. Joining. Same checks as before; shared codes count joins instead of being used up.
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
  if exists (select 1 from memberships
             where house_id = inv.house_id and boarder_id = auth.uid() and status = 'active') then
    raise exception 'already_member';
  end if;

  select * into h from boarding_houses where id = inv.house_id;
  insert into memberships (house_id, boarder_id, move_in, monthly_fee_centavos)
  values (inv.house_id, auth.uid(),
          -- A tester "moved in" at the start of last month, so there is a paid month and a current one.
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

-- 3. Sample records for one new tester. Called only from redeem_invite.
create or replace function public.seed_test_boarder(p_membership uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  m memberships%rowtype; h boarding_houses%rowtype;
  last_month date; this_month date; last_total int; p_paid uuid; p_open uuid; part int; claims text;
begin
  select * into m from memberships where id = p_membership and boarder_id = auth.uid() and status = 'active';
  if not found then raise exception 'not_allowed'; end if;
  select * into h from boarding_houses where id = m.house_id and is_demo;
  if not found then raise exception 'not_allowed'; end if;

  perform ensure_charges(m.id);
  this_month := date_trunc('month', now() at time zone 'Asia/Manila')::date;
  last_month := (this_month - interval '1 month')::date;

  -- Last month: paid in full on the 5th, itemized like the charges, already confirmed by the boarder.
  select coalesce(sum(amount_centavos), 0) into last_total from charges where membership_id = m.id and period = last_month;
  if last_total > 0 then
    insert into payments (membership_id, amount_centavos, paid_at, recorded_by, status)
    values (m.id, last_total, ((last_month + 4)::timestamp + time '09:00') at time zone 'Asia/Manila', h.landlord_id, 'confirmed')
    returning id into p_paid;
    insert into receipt_items (payment_id, label, amount_centavos)
    select p_paid, label || ' (' || to_char(last_month, 'FMMonth YYYY') || ')', amount_centavos
      from charges where membership_id = m.id and period = last_month and amount_centavos > 0;
  end if;

  -- This month: part of the rent paid yesterday, waiting for the boarder to confirm or question it.
  part := (m.monthly_fee_centavos / 2 / 100) * 100;
  if part > 0 then
    insert into payments (membership_id, amount_centavos, paid_at, recorded_by)
    values (m.id, part, now() - interval '1 day', h.landlord_id)
    returning id into p_open;
    insert into receipt_items (payment_id, label, amount_centavos)
    values (p_open, 'Rent (' || to_char(this_month, 'FMMonth YYYY') || ', part)', part);
  end if;

  -- Welcome message from the landlord in the private chat, with the open payment attached.
  -- The message trigger signs messages as the caller, so the landlord is written as author here.
  claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claims', '{}', true);
  insert into messages (house_id, membership_id, author_id, body, payment_id)
  values (m.house_id, m.id, h.landlord_id,
    'Welcome to the BaHAI test boarding house! Everything here is sample data for trying the app. '
    || 'I recorded a part payment of your rent for this month: please check it and confirm it, '
    || 'or tap "Question this amount". You can also read the house rules and ask Ask BaHAI about your rent.',
    p_open);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
end $function$;

revoke execute on function public.seed_test_boarder(uuid) from public, anon, authenticated;

-- 4. No house group chat for boarders of a test house (the landlord keeps it).
create or replace function public.can_read_chat(p_house uuid, p_membership uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case
    when p_membership is null then owns_house(p_house) or is_admin()
      or (is_house_member(p_house) and not exists (select 1 from boarding_houses b where b.id = p_house and b.is_demo))
    else exists (
      select 1 from memberships m
      where m.id = p_membership and m.house_id = p_house
        and (m.boarder_id = auth.uid() or owns_house(m.house_id) or is_admin()))
  end
$function$;

create or replace function public.can_send_chat(p_house uuid, p_membership uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case
    when p_membership is null then owns_house(p_house)
      or (is_house_member(p_house) and not exists (select 1 from boarding_houses b where b.id = p_house and b.is_demo))
    else exists (
      select 1 from memberships m
      where m.id = p_membership and m.house_id = p_house and m.status = 'active'
        and (m.boarder_id = auth.uid() or owns_house(m.house_id)))
  end
$function$;

create or replace function public.my_chats()
 returns table(house_id uuid, membership_id uuid, house_name text, title text, read_only boolean,
               last_body text, last_at timestamptz, unread int)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with chats as (
    select b.id as hid, null::uuid as mid, b.name as hname, b.name as ttl, false as ro
      from boarding_houses b where b.landlord_id = auth.uid()
    union all
    select b.id, m.id, b.name, p.name, m.status = 'archived'
      from boarding_houses b join memberships m on m.house_id = b.id join profiles p on p.id = m.boarder_id
     where b.landlord_id = auth.uid()
    union all
    select b.id, null::uuid, b.name, b.name, false
      from memberships m join boarding_houses b on b.id = m.house_id
     where m.boarder_id = auth.uid() and m.status = 'active' and not b.is_demo
    union all
    select b.id, m.id, b.name, l.name, m.status = 'archived'
      from memberships m join boarding_houses b on b.id = m.house_id join profiles l on l.id = b.landlord_id
     where m.boarder_id = auth.uid()
  )
  select c.hid, c.mid, c.hname, c.ttl, c.ro, lm.body, lm.created_at,
         (select count(*)::int from messages x
           where x.house_id = c.hid and x.membership_id is not distinct from c.mid
             and x.author_id <> auth.uid()
             and x.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz))
  from chats c
  left join chat_reads r
    on r.user_id = auth.uid() and r.house_id = c.hid and r.membership_id is not distinct from c.mid
  left join lateral (
    select x.body, x.created_at from messages x
     where x.house_id = c.hid and x.membership_id is not distinct from c.mid
     order by x.created_at desc limit 1) lm on true
  order by lm.created_at desc nulls last, c.ttl
$function$;

-- 5. Ask BaHAI: at most 10 questions a day for someone whose only active houses are test houses.
create or replace function public.claim_ai_question(p_user uuid, p_limit int)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare n int; d date := (now() at time zone 'Asia/Manila')::date; lim int := p_limit;
begin
  if exists (select 1 from memberships m join boarding_houses b on b.id = m.house_id
              where m.boarder_id = p_user and m.status = 'active' and b.is_demo)
     and not exists (select 1 from memberships m join boarding_houses b on b.id = m.house_id
                      where m.boarder_id = p_user and m.status = 'active' and not b.is_demo) then
    lim := least(p_limit, 10);
  end if;
  insert into ai_usage (user_id, day, questions) values (p_user, d, 1)
  on conflict (user_id, day) do update set questions = ai_usage.questions + 1
    where ai_usage.questions < lim
  returning questions into n;
  return n is not null and n <= lim;
end $function$;
revoke execute on function public.claim_ai_question(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_ai_question(uuid, int) to service_role;

-- 6. One-time setup, from the SQL editor only. Turns an existing house into the test house and makes
-- (or replaces) its shared code. Adds sample rules and a WiFi charge only if the house has none.
-- Example: select setup_survey_test_house('<house id>', 'TRYBAHAI', 300000, 300, '2027-01-31 23:59+08');
create or replace function public.setup_survey_test_house(
  p_house uuid, p_code text, p_fee int, p_max_uses int, p_until timestamptz)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare norm text; h boarding_houses%rowtype;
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
   where house_id = p_house and max_uses is not null and expires_at > now();
  insert into invite_codes (house_id, code_hash, expires_at, monthly_fee_centavos, move_in, max_uses)
  values (p_house, encode(digest(norm, 'sha256'), 'hex'), p_until, p_fee, current_date, p_max_uses);
  return norm;
end $function$;
revoke execute on function public.setup_survey_test_house(uuid, text, int, int, timestamptz) from public, anon, authenticated;
