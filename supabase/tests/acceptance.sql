-- BaHAI acceptance tests: checks for each user story (Features 001-007), run against the real database.
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
-- Everything happens inside one transaction that ends with ROLLBACK: the test admin, landlords,
-- boarders, houses and payments it creates are all removed again, and no real data is changed.
-- Each check signs in as a test user (role "authenticated" + their user id), so Row Level
-- Security applies exactly as in the app. Result: one row per check; every row should say PASS.
--
-- Not covered here: sending push alerts and rent reminders (the Vercel backend does that),
-- and the language switch (app only).

begin;

create temp table r (n serial, story text, check_name text, result text, detail text);
grant all on r to authenticated, anon;
grant usage, select on sequence r_n_seq to authenticated, anon;

-- Record one check.
create function pg_temp.ok(p_story text, p_name text, p_cond boolean, p_detail text default null)
returns void language plpgsql as $$
begin
  insert into r (story, check_name, result, detail)
  values (p_story, p_name, case when p_cond then 'PASS' else 'FAIL' end, p_detail);
end $$;

-- Run SQL that must fail with an error containing p_expect.
create function pg_temp.fails(p_story text, p_name text, p_sql text, p_expect text)
returns void language plpgsql as $$
begin
  execute p_sql;
  perform pg_temp.ok(p_story, p_name, false, 'was allowed; expected error: ' || p_expect);
exception when others then
  perform pg_temp.ok(p_story, p_name, sqlerrm ilike '%' || p_expect || '%', sqlerrm);
end $$;

-- Act as a signed-in app user, or as the backend (service role, no user).
create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '{}', true);
end $$;

-- Test accounts. Sign-up trigger makes them boarders; admin and landlords are promoted directly.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@bahai-test.invalid',    '{"full_name":"Test Admin"}',     now(), now()),
  ('00000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'landlord@bahai-test.invalid', '{"full_name":"Test Landlord"}',  now(), now()),
  ('00000000-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'landlord2@bahai-test.invalid','{"full_name":"Other Landlord"}', now(), now()),
  ('00000000-0000-4000-8000-00000000000d', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'boarder1@bahai-test.invalid', '{"full_name":"Boarder One"}',    now(), now()),
  ('00000000-0000-4000-8000-00000000000e', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'boarder2@bahai-test.invalid', '{"full_name":"Boarder Two"}',    now(), now());
update profiles set role = 'admin'    where id = '00000000-0000-4000-8000-00000000000a';
update profiles set role = 'landlord' where id in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c');

do $$
declare
  A  uuid := '00000000-0000-4000-8000-00000000000a';
  L  uuid := '00000000-0000-4000-8000-00000000000b';
  L2 uuid := '00000000-0000-4000-8000-00000000000c';
  B1 uuid := '00000000-0000-4000-8000-00000000000d';
  B2 uuid := '00000000-0000-4000-8000-00000000000e';
  h uuid; h2 uuid; m1 uuid; m2 uuid; m3 uuid; p1 uuid; p_adv uuid; p_b2 uuid; req uuid; mh uuid; mp uuid;
  code text; months int; due int; n bigint; t record; s text;
  r1 uuid; r2 uuid; r3 uuid; ts timestamptz; i int;
  dh uuid; dcode text; dm uuid; dm2 uuid; T1 uuid := '00000000-0000-4000-8000-0000000000f1'; T2 uuid := '00000000-0000-4000-8000-0000000000f2';
  T3 uuid := '00000000-0000-4000-8000-0000000000f3'; T4 uuid := '00000000-0000-4000-8000-0000000000f4';
  lh uuid; lh2 uuid; lcode text; ana uuid;
begin
  -- Months charged so far for a November 2026 move-in (through the current month, Manila time).
  select count(*) into months from generate_series(
    date_trunc('month', timestamp '2026-11-01'),
    date_trunc('month', now() at time zone 'Asia/Manila'), interval '1 month');

  ------------------------------------------------------------------
  s := 'P1 Admin creates a boarding house for a landlord';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'a landlord cannot create houses', format('select admin_create_house(%L, %L)', L, 'Sneaky'), 'admin_only');
    perform pg_temp.as_user(A);
    h := admin_create_house(L, 'Test House A');
    perform pg_temp.ok(s, 'admin creates a house for a landlord', exists (select 1 from boarding_houses where id = h and landlord_id = L));
    perform pg_temp.fails(s, 'the owner must be a landlord', format('select admin_create_house(%L, %L)', B1, 'Nope'), 'not_a_landlord');
    perform pg_temp.fails(s, 'admin cannot make admins in the app', format('select admin_set_role(%L, %L)', B1, 'admin'), 'make_admins_in_sql_editor');
    h2 := admin_create_house(L2, 'Test House B');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  -- Set up rent: house A is rent + amenities (WiFi), house B is one bundled rent.
  perform pg_temp.as_user(L);
  update boarding_houses set rent_mode = 'itemized' where id = h;
  insert into amenities (house_id, name, price_centavos, starts_on) values (h, 'WiFi', 30000, date '2026-11-01');
  perform pg_temp.as_user(L2);
  insert into amenities (house_id, name, price_centavos, starts_on) values (h2, 'Aircon', 50000, date '2026-11-01');

  ------------------------------------------------------------------
  s := 'P1 Invite code; boarder confirms and joins one or more houses';
  begin
    perform pg_temp.as_user(L);
    code := create_invite(h, 350000, date '2026-11-01', 7);
    perform pg_temp.ok(s, 'landlord gets an 8-character code', length(code) = 8, code);
    perform pg_temp.ok(s, 'only a hash of the code is stored', not exists (select 1 from invite_codes where code_hash = code));
    perform pg_temp.as_user(L2);
    perform pg_temp.fails(s, 'another landlord cannot invite to this house', format('select create_invite(%L, 100000)', h), 'not_your_house');
    perform pg_temp.as_user(B1);
    perform pg_temp.ok(s, 'boarder joins with the code (lower case, with a dash)',
      redeem_invite(lower(left(code, 4)) || '-' || lower(right(code, 4))) = h);
    select id into m1 from memberships where house_id = h and boarder_id = B1 and status = 'active';
    perform pg_temp.ok(s, 'fee and move-in date come from the invite',
      exists (select 1 from memberships where id = m1 and monthly_fee_centavos = 350000 and move_in = date '2026-11-01'));
    perform pg_temp.as_user(B2);
    perform pg_temp.fails(s, 'a code works only once', format('select redeem_invite(%L)', code), 'invalid_code');
    perform pg_temp.as_user(L);
    code := create_invite(h, 350000, date '2026-11-01', 7);
    perform pg_temp.fails(s, 'landlords cannot join as boarders', format('select redeem_invite(%L)', code), 'boarders_only');
    perform pg_temp.as_system();
    update invite_codes set expires_at = now() - interval '1 minute' where house_id = h and used_at is null;
    perform pg_temp.as_user(B2);
    perform pg_temp.fails(s, 'an expired code is refused', format('select redeem_invite(%L)', code), 'invalid_code');
    perform pg_temp.as_user(L2);
    code := create_invite(h2, 200000, date '2026-11-01', 7);
    perform pg_temp.as_user(B1);
    perform redeem_invite(code);
    select id into m3 from memberships where house_id = h2 and boarder_id = B1;
    perform pg_temp.ok(s, 'a boarder can belong to two houses',
      (select count(*) from memberships where boarder_id = B1 and status = 'active') = 2);
    -- Boarder Two joins house A too (used by later stories).
    perform pg_temp.as_user(L);
    code := create_invite(h, 350000, date '2026-11-01', 7);
    perform pg_temp.as_user(B2);
    perform redeem_invite(code);
    select id into m2 from memberships where house_id = h and boarder_id = B2;
    perform pg_temp.ok(s, 'a second boarder joins the same house', m2 is not null);
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P1 Move-in date, monthly fee, bundled rent or rent plus amenities';
  begin
    perform pg_temp.as_user(B1);
    select * into t from my_dues() where membership_id = m1;
    perform pg_temp.ok(s, 'rent + amenities house charges rent and WiFi every month',
      t.charged_centavos = months * 380000, format('%s month(s), charged %s', months, t.charged_centavos));
    select * into t from my_dues() where membership_id = m3;
    perform pg_temp.ok(s, 'bundled house charges the monthly fee only',
      t.charged_centavos = months * 200000, format('%s month(s), charged %s', months, t.charged_centavos));
    perform pg_temp.ok(s, 'charges start at the move-in month',
      (select min(period) from charges where membership_id = m1) = date '2026-11-01');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P1 Record payment; partial/advance per house; itemized receipt';
  begin
    due := months * 380000;
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'a boarder cannot record payments',
      format('select record_payment(%L, %L::jsonb)', m1, '[{"label":"Rent","amount_centavos":1000}]'), 'not_allowed');
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'less than owed is refused when partial payments are off',
      format('select record_payment(%L, %L::jsonb)', m1, jsonb_build_array(jsonb_build_object('label', 'Rent', 'amount_centavos', due - 100))), 'partial_not_accepted');
    perform pg_temp.fails(s, 'more than owed is refused when advance payments are off',
      format('select record_payment(%L, %L::jsonb)', m1, jsonb_build_array(jsonb_build_object('label', 'Rent', 'amount_centavos', due + 100))), 'advance_not_accepted');
    perform pg_temp.fails(s, 'a line with no amount is refused',
      format('select record_payment(%L, %L::jsonb)', m1, '[{"label":"Rent","amount_centavos":0}]'), 'bad_item');
    p1 := record_payment(m1, jsonb_build_array(
      jsonb_build_object('label', 'Rent', 'amount_centavos', months * 350000),
      jsonb_build_object('label', 'WiFi', 'amount_centavos', months * 30000)));
    perform pg_temp.ok(s, 'paying exactly what is owed (rent + WiFi) is accepted', p1 is not null);
    perform pg_temp.ok(s, 'receipt lines add up to the payment total',
      (select sum(amount_centavos) from receipt_items where payment_id = p1) = (select amount_centavos from payments where id = p1));
    update boarding_houses set accepts_partial = true, accepts_advance = true where id = h;
    p_adv := record_payment(m1, '[{"label":"Advance","amount_centavos":100000}]');
    perform pg_temp.as_user(B1);
    select * into t from my_dues() where membership_id = m1;
    perform pg_temp.ok(s, 'an advance shows as advance, not as owed', t.owed_centavos = 0 and t.advance_centavos = 100000,
      format('owed %s, advance %s', t.owed_centavos, t.advance_centavos));
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P1 Boarder sees own dues, receipts and history only';
  begin
    perform pg_temp.as_user(L);
    p_b2 := record_payment(m2, '[{"label":"Rent","amount_centavos":50000}]');
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'sees own payment', exists (select 1 from payments where id = p_b2));
    perform pg_temp.ok(s, 'cannot see another boarder''s payments', not exists (select 1 from payments where membership_id = m1));
    perform pg_temp.ok(s, 'cannot see another boarder''s receipt lines', not exists (select 1 from receipt_items where payment_id = p1));
    perform pg_temp.ok(s, 'cannot see another boarder''s membership', not exists (select 1 from memberships where id = m1));
    perform pg_temp.ok(s, 'cannot see another boarder''s profile', not exists (select 1 from profiles where id = B1));
    perform pg_temp.ok(s, '"You owe" lists only own houses', (select count(*) from my_dues()) = 1);
    perform pg_temp.as_user(L2);
    perform pg_temp.ok(s, 'another landlord cannot see this house''s payments', not exists (select 1 from payments where membership_id in (m1, m2)));
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P1 Boarder confirms; auto-confirm after 5 days';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'landlord cannot confirm', format('update payments set status = %L where id = %L', 'confirmed', p1), 'permission denied');
    perform pg_temp.fails(s, 'landlord cannot shorten the 5-day window', format('update payments set confirm_by = now() where id = %L', p1), 'permission denied');
    perform pg_temp.as_user(B2);
    perform pg_temp.fails(s, 'another boarder cannot confirm', format('select confirm_payment(%L)', p1), 'not found');
    perform pg_temp.as_user(B1);
    perform confirm_payment(p1);
    perform pg_temp.ok(s, 'boarder confirms own payment', (select status from payments where id = p1) = 'confirmed');
    -- Same update the daily job makes (bahai-backend/app/api/cron/daily/route.ts) with the service role.
    perform pg_temp.as_system();
    update payments set confirm_by = now() - interval '1 minute' where id = p_adv;
    update payments set status = 'confirmed' where status = 'pending' and confirm_by <= now() and id = p_adv;
    perform pg_temp.ok(s, 'the daily job confirms payments left pending for 5 days', (select status from payments where id = p_adv) = 'confirmed');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P1 Landlord corrects a payment; history kept; boarder alerted and can question';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'a correction must change the total',
      format('select amend_payment(%L, %L::jsonb)', p_adv, '[{"label":"Advance","amount_centavos":100000}]'), 'no_change');
    perform amend_payment(p_adv, '[{"label":"Advance","amount_centavos":150000}]');
    perform pg_temp.ok(s, 'old and new amounts are kept, with who changed it', exists (select 1 from payment_amendments
      where payment_id = p_adv and old_amount_centavos = 100000 and new_amount_centavos = 150000 and changed_by = L));
    perform pg_temp.ok(s, 'a corrected payment needs confirming again', (select status from payments where id = p_adv) = 'pending');
    perform pg_temp.ok(s, 'the correction is queued for a push alert', (select notified_at from payment_amendments where payment_id = p_adv) is null);
    perform pg_temp.as_user(B1);
    perform pg_temp.ok(s, 'boarder sees the correction history', exists (select 1 from payment_amendments where payment_id = p_adv));
    insert into messages (house_id, membership_id, body, payment_id) values (h, m1, 'Why did this change?', p_adv);
    perform pg_temp.ok(s, 'boarder can ask about the payment in the private chat', exists (select 1 from messages where payment_id = p_adv));
    begin
      delete from payment_amendments where payment_id = p_adv;
    exception when others then null;
    end;
    perform pg_temp.ok(s, 'boarder cannot erase the history', exists (select 1 from payment_amendments where payment_id = p_adv));
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'other boarders see neither history nor notes',
      not exists (select 1 from payment_amendments where payment_id = p_adv) and not exists (select 1 from messages where payment_id = p_adv));
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P2 Rent reminders (database part; sending is in the backend)';
  begin
    perform pg_temp.as_system();
    insert into reminder_log (membership_id, due_date, kind) values (m1, date '2026-12-01', 'before');
    begin
      insert into reminder_log (membership_id, due_date, kind) values (m1, date '2026-12-01', 'before');
      perform pg_temp.ok(s, 'the same reminder cannot be sent twice', false, 'second log row was accepted');
    exception when unique_violation then
      perform pg_temp.ok(s, 'the same reminder cannot be sent twice', true);
    end;
    perform pg_temp.as_user(B1);
    begin
      select count(*) into n from reminder_log;
    exception when others then n := 0;
    end;
    perform pg_temp.ok(s, 'app users cannot read the reminder log', n = 0);
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P2 Landlord overview per house';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'lists every current boarder', (select count(*) from house_dues(h)) = 2);
    select owed_centavos into n from house_dues(h) where membership_id = m2;
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'landlord and boarder see the same amount owed',
      n = (select owed_centavos from my_dues() where membership_id = m2), format('owed %s', n));
    perform pg_temp.as_user(L2);
    perform pg_temp.fails(s, 'another landlord cannot see it', format('select * from house_dues(%L)', h), 'not allowed');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P1 Landlord moves a boarder out; records archived';
  begin
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'a boarder cannot move anyone out', format('select move_out(%L)', m2), 'not allowed');
    perform pg_temp.as_user(L);
    perform move_out(m2);
    perform pg_temp.ok(s, 'landlord no longer sees the moved-out boarder''s records',
      not exists (select 1 from memberships where id = m2) and not exists (select 1 from payments where id = p_b2));
    perform pg_temp.fails(s, 'no new payments for a moved-out boarder',
      format('select record_payment(%L, %L::jsonb)', m2, '[{"label":"Rent","amount_centavos":1000}]'), 'not_found');
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'boarder still sees own records, marked moved out',
      exists (select 1 from memberships where id = m2 and status = 'archived' and moved_out_on is not null)
      and exists (select 1 from payments where id = p_b2));
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'P2 Archive access via admin request';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'landlord sees the moved-out boarder in Past boarders', exists (select 1 from my_archived_boarders() where membership_id = m2));
    req := request_archive_access(m2, 'Need receipts for a dispute');
    perform pg_temp.fails(s, 'one pending request at a time', format('select request_archive_access(%L, %L)', m2, 'Again please'), 'already_pending');
    perform pg_temp.ok(s, 'records stay hidden until the admin decides', not exists (select 1 from payments where id = p_b2));
    perform pg_temp.fails(s, 'landlord cannot grant own request', format('select admin_decide_archive(%L, true, 30)', req), 'admin_only');
    perform pg_temp.as_user(L2);
    perform pg_temp.fails(s, 'only that house''s landlord can ask', format('select request_archive_access(%L, %L)', m2, 'Let me see'), 'not_your_archived_boarder');
    perform pg_temp.as_user(A);
    perform admin_decide_archive(req, true, 30);
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'with a grant the landlord can read the records', exists (select 1 from payments where id = p_b2));
    perform pg_temp.fails(s, '...but cannot correct them',
      format('select amend_payment(%L, %L::jsonb)', p_b2, '[{"label":"Rent","amount_centavos":1}]'), 'not_found');
    perform pg_temp.fails(s, '...or write in that boarder''s private chat',
      format('insert into messages (house_id, membership_id, body) values (%L, %L, %L)', h, m2, 'hello'), 'row-level security');
    perform pg_temp.as_system();
    update archive_access_requests set expires_at = now() - interval '1 minute' where id = req;
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'after the grant expires the records are hidden again', not exists (select 1 from payments where id = p_b2));
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  -- Feature 002. By now Boarder One lives in houses A (m1) and B (m3);
  -- Boarder Two has moved out of house A (m2).
  s := 'F002 House chat';
  begin
    perform pg_temp.as_user(B1);
    insert into messages (house_id, body) values (h, 'Water is off tomorrow 8-10am') returning id into mh;
    perform pg_temp.ok(s, 'a boarder posts in the house chat', mh is not null);
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'the landlord reads it', exists (select 1 from messages where id = mh));
    insert into messages (house_id, body) values (h, 'Noted, thanks') returning id into mp;
    perform pg_temp.ok(s, 'the landlord posts in the house chat', mp is not null);
    perform pg_temp.as_user(B1);
    perform pg_temp.ok(s, 'members see who wrote each message', (select author_name from messages where id = mp) = 'Test Landlord');
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'a moved-out boarder cannot read the house chat', not exists (select 1 from messages where id = mh));
    perform pg_temp.fails(s, 'a moved-out boarder cannot post',
      format('insert into messages (house_id, body) values (%L, %L)', h, 'still here?'), 'row-level security');
    perform pg_temp.as_user(L2);
    perform pg_temp.ok(s, 'another landlord cannot read it', not exists (select 1 from messages where id = mh));
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'a blank message is refused',
      format('insert into messages (house_id, body) values (%L, %L)', h, '   '), 'check constraint');
    perform pg_temp.fails(s, 'a message over 1,000 characters is refused',
      format('insert into messages (house_id, body) values (%L, %L)', h, repeat('x', 1001)), 'check constraint');
    insert into messages (house_id, body) values (h2, 'Hello house B') returning id into mp;
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'chats of two houses never mix', not exists (select 1 from messages where id = mp));
    perform pg_temp.as_user(B1);
    begin
      update messages set body = 'edited' where id = mh;
    exception when others then null;
    end;
    perform pg_temp.ok(s, 'messages cannot be edited', (select body from messages where id = mh) = 'Water is off tomorrow 8-10am');
    begin
      delete from messages where id = mh;
    exception when others then null;
    end;
    perform pg_temp.ok(s, 'messages cannot be deleted', exists (select 1 from messages where id = mh));
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F002 Private chat';
  begin
    perform pg_temp.as_user(B1);
    insert into messages (house_id, membership_id, body, payment_id) values (h, m1, 'Is this right?', p1) returning id into mp;
    perform pg_temp.ok(s, 'a boarder asks about a payment privately', mp is not null);
    perform pg_temp.ok(s, 'the payment card copies the amount',
      (select payment_amount_centavos from messages where id = mp) = (select amount_centavos from payments where id = p1));
    perform pg_temp.fails(s, 'another boarder''s payment cannot be attached',
      format('insert into messages (house_id, membership_id, body, payment_id) values (%L, %L, %L, %L)', h, m1, 'sneaky', p_b2), 'payment_not_in_chat');
    perform pg_temp.fails(s, 'a private chat must belong to that house',
      format('insert into messages (house_id, membership_id, body) values (%L, %L, %L)', h, m3, 'wrong house'), 'row-level security');
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'the landlord reads it', exists (select 1 from messages where id = mp));
    insert into messages (house_id, membership_id, body) values (h, m1, 'Let me check') returning id into mh;
    perform pg_temp.ok(s, 'the landlord replies privately', mh is not null);
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'other boarders cannot read it', not exists (select 1 from messages where id = mp));
    perform pg_temp.as_user(L2);
    perform pg_temp.ok(s, 'other landlords cannot read it', not exists (select 1 from messages where id = mp));
    perform pg_temp.as_system();
    insert into messages (house_id, membership_id, author_id, body) values (h, m2, L, 'Sent before move-out') returning id into mh;
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'after move-out the boarder still reads the private chat', exists (select 1 from messages where id = mh));
    perform pg_temp.fails(s, '...but the boarder cannot send in it',
      format('insert into messages (house_id, membership_id, body) values (%L, %L, %L)', h, m2, 'hi'), 'row-level security');
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'after move-out the landlord still reads the private chat', exists (select 1 from messages where id = mh));
    perform pg_temp.fails(s, '...but the landlord cannot send in it',
      format('insert into messages (house_id, membership_id, body) values (%L, %L, %L)', h, m2, 'hi'), 'row-level security');
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'old payment notes take no new messages',
      format('insert into payment_notes (payment_id, body) values (%L, %L)', p1, 'hi'), 'permission denied');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F002 Chat list and unread counts';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'the landlord has unread messages in the house chat',
      coalesce((select unread from my_chats() where house_id = h and membership_id is null), 0) >= 1);
    perform mark_chat_read(h, null);
    perform pg_temp.ok(s, 'opening the chat clears the count',
      (select unread from my_chats() where house_id = h and membership_id is null) = 0);
    perform pg_temp.ok(s, 'the landlord''s list keeps the moved-out boarder, read only',
      exists (select 1 from my_chats() where membership_id = m2 and read_only));
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'a moved-out boarder keeps the private chat, read only',
      exists (select 1 from my_chats() where house_id = h and membership_id = m2 and read_only));
    perform pg_temp.ok(s, 'a moved-out boarder loses the house chat',
      not exists (select 1 from my_chats() where house_id = h and membership_id is null));
    perform pg_temp.fails(s, 'a chat without access cannot be marked read', format('select mark_chat_read(%L, null)', h2), 'not_allowed');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  -- The push route calls claim_message_push (service role) before sending; true = send, false = skip.
  s := 'F002 Push alerts are sent once';
  begin
    perform pg_temp.as_user(B1);
    insert into messages (house_id, body) values (h, 'Push me once') returning id into mp;
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'the author''s first request sends', claim_message_push(mp, B1));
    perform pg_temp.ok(s, 'repeating the request sends nothing', not claim_message_push(mp, B1));
    perform pg_temp.as_user(B1);
    insert into messages (house_id, body) values (h, 'Not yours to push') returning id into mp;
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'only the author can trigger it', not claim_message_push(mp, L));
    update messages set created_at = now() - interval '3 minutes' where id = mp;
    perform pg_temp.ok(s, 'old messages are never pushed', not claim_message_push(mp, B1));
    insert into messages (house_id, author_id, body) values (h, B2, 'Old message from before move-out') returning id into mh;
    perform pg_temp.ok(s, 'a moved-out boarder cannot push to the house', not claim_message_push(mh, B2));
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'the app cannot call it directly', format('select claim_message_push(%L, %L)', mp, B1), 'permission denied');
  exception when others then perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  -- Security hardening (migration 019): the app writes only through checked functions, so direct
  -- table writes that could bypass those checks are refused outright.
  s := 'SEC Direct writes are closed';
  begin
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'a landlord cannot hand a boarder''s place to another user',
      format('update memberships set boarder_id = %L where id = %L', B2, m1), 'permission denied');
    perform pg_temp.fails(s, 'a landlord cannot move a payment to another boarder',
      format('update payments set membership_id = %L where id = %L', m1, p1), 'permission denied');
    perform pg_temp.fails(s, 'a landlord cannot add receipt lines after the fact',
      format('insert into receipt_items (payment_id, label, amount_centavos) values (%L, %L, 1)', p1, 'Extra'), 'permission denied');
    perform pg_temp.fails(s, 'a landlord cannot give the house to another landlord',
      format('update boarding_houses set landlord_id = %L where id = %L', L2, h), 'permission denied');
    perform pg_temp.fails(s, 'a landlord cannot add a membership directly',
      format('insert into memberships (house_id, boarder_id, move_in, monthly_fee_centavos) values (%L, %L, current_date, 1)', h, B2), 'permission denied');
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'a chat message cannot be backdated',
      format('insert into messages (house_id, body, created_at) values (%L, %L, %L)', h, 'old news', '2020-01-01'), 'permission denied');
    perform pg_temp.fails(s, 'a message of only line breaks is refused',
      format('insert into messages (house_id, body) values (%L, %L)', h, E'\n\n\t'), 'check constraint');
    perform pg_temp.fails(s, 'the app cannot call trigger functions', 'select guard_payment_update()', 'permission denied');
    perform pg_temp.as_system();
    perform set_config('role', 'anon', true);
    perform pg_temp.fails(s, 'a signed-out visitor cannot read payments', 'select count(*) from payments', 'permission denied');
    perform pg_temp.fails(s, 'a signed-out visitor cannot read profiles', 'select count(*) from profiles', 'permission denied');
    perform pg_temp.as_system();
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  -- Feature 004. Boarder One lives in houses A (m1) and B (m3); Boarder Two moved out of A (m2).
  -- The old single text box (boarding_houses.rules) is replaced by a list the landlord edits through functions.
  s := 'F004 Landlord writes house rules';
  begin
    perform pg_temp.as_user(L);
    r1 := save_house_rule(h, 'curfew', '  Gate closes at 11 PM.  ');
    r2 := save_house_rule(h, 'quiet', 'Quiet hours 10 PM to 6 AM.');
    perform pg_temp.ok(s, 'the landlord adds two rules', (select count(*) from house_rules where house_id = h) = 2);
    perform pg_temp.ok(s, 'the text is trimmed', (select body from house_rules where id = r1) = 'Gate closes at 11 PM.');
    perform pg_temp.ok(s, 'new rules come after the old ones',
      (select position from house_rules where id = r2) > (select position from house_rules where id = r1));
    perform pg_temp.ok(s, 'the house shows when its rules changed', (select rules_updated_at from boarding_houses where id = h) is not null);
    perform pg_temp.fails(s, 'a blank rule is refused', format('select save_house_rule(%L, %L, %L)', h, 'other', E' \n\t'), 'rule_empty');
    perform pg_temp.fails(s, 'a rule over 300 characters is refused',
      format('select save_house_rule(%L, %L, %L)', h, 'other', repeat('x', 301)), 'rule_too_long');
    perform pg_temp.fails(s, 'an unknown category is refused', format('select save_house_rule(%L, %L, %L)', h, 'fines', 'No pets'), 'bad_category');
    perform pg_temp.fails(s, 'the app cannot insert rules directly',
      format('insert into house_rules (house_id, category, body) values (%L, %L, %L)', h, 'other', 'Sneaky'), 'permission denied');
    perform pg_temp.fails(s, 'the app cannot change rules directly',
      format('update house_rules set body = %L where id = %L', 'Sneaky', r1), 'permission denied');
    perform pg_temp.fails(s, 'the app cannot delete rules directly', format('delete from house_rules where id = %L', r1), 'permission denied');
    perform pg_temp.fails(s, 'the old text box is read only now',
      format('update boarding_houses set rules = %L where id = %L', 'Old way', h), 'permission denied');
    perform pg_temp.as_user(L2);
    r3 := save_house_rule(h2, 'visitors', 'Visitors until 8 PM.');
    perform pg_temp.ok(s, 'another landlord cannot read them', not exists (select 1 from house_rules where house_id = h));
    perform pg_temp.fails(s, 'another landlord cannot add to them', format('select save_house_rule(%L, %L, %L)', h, 'other', 'Hijacked'), 'not_allowed');
    perform pg_temp.fails(s, 'another landlord cannot edit them',
      format('select save_house_rule(%L, %L, %L, %L)', h, 'other', 'Hijacked', r1), 'not_allowed');
    perform pg_temp.fails(s, 'another landlord cannot delete them', format('select delete_house_rule(%L)', r1), 'not_allowed');
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'a rule cannot be moved in from another house',
      format('select save_house_rule(%L, %L, %L, %L)', h, 'other', 'Mine now', r3), 'not_found');
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F004 Boarders read the rules';
  begin
    perform pg_temp.as_user(B1);
    perform pg_temp.ok(s, 'a boarder reads the rules of their house', (select count(*) from house_rules where house_id = h) = 2);
    perform pg_temp.ok(s, '...and of their other house', (select count(*) from house_rules where house_id = h2) = 1);
    perform pg_temp.ok(s, 'a boarder sees when the rules changed', (select rules_updated_at from boarding_houses where id = h) is not null);
    perform pg_temp.ok(s, 'nothing is marked read at first', not exists (select 1 from house_rule_reads where membership_id = m1));
    perform pg_temp.fails(s, 'a boarder cannot add rules', format('select save_house_rule(%L, %L, %L)', h, 'other', 'No rent'), 'not_allowed');
    perform pg_temp.fails(s, 'a boarder cannot delete rules', format('select delete_house_rule(%L)', r1), 'not_allowed');
    perform mark_house_rules_read(m1);
    perform pg_temp.ok(s, 'a boarder marks the rules as read',
      (select read_at from house_rule_reads where membership_id = m1) >= (select rules_updated_at from boarding_houses where id = h));
    perform pg_temp.fails(s, 'a boarder cannot mark rules read for someone else', format('select mark_house_rules_read(%L)', m2), 'not_allowed');
    perform pg_temp.fails(s, 'the app cannot write read marks directly',
      format('insert into house_rule_reads (membership_id) values (%L)', m3), 'permission denied');
    perform pg_temp.as_user(B2);
    perform pg_temp.ok(s, 'a boarder who moved out no longer reads the rules', not exists (select 1 from house_rules where house_id = h));
    perform pg_temp.fails(s, '...and cannot mark them read', format('select mark_house_rules_read(%L)', m2), 'not_allowed');
    perform pg_temp.as_user(A);
    perform pg_temp.ok(s, 'the admin can read the rules', (select count(*) from house_rules where house_id = h) = 2);
    perform pg_temp.as_system();
    perform set_config('role', 'anon', true);
    perform pg_temp.fails(s, 'a signed-out visitor cannot read rules', 'select count(*) from house_rules', 'permission denied');
    perform pg_temp.as_system();
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F004 Landlord sees who read the latest rules';
  begin
    perform pg_temp.as_user(L);
    select * into t from house_rule_readers(h) where membership_id = m1;
    perform pg_temp.ok(s, 'a boarder who read them is up to date', t.up_to_date and t.boarder_name = 'Boarder One');
    perform pg_temp.ok(s, 'only current boarders are listed', (select count(*) from house_rule_readers(h)) = 1);
    ts := (select rules_updated_at from boarding_houses where id = h);
    perform save_house_rule(h, 'curfew', 'Gate closes at 11 PM.', r1);
    perform pg_temp.ok(s, 'saving a rule with no change is not an update', (select rules_updated_at from boarding_houses where id = h) = ts);
    perform save_house_rule(h, 'curfew', 'Gate closes at 10 PM.', r1);
    perform pg_temp.ok(s, 'an edit changes the rule', (select body from house_rules where id = r1) = 'Gate closes at 10 PM.');
    perform pg_temp.ok(s, 'an edit counts as an update', (select rules_updated_at from boarding_houses where id = h) > ts);
    perform pg_temp.ok(s, 'the boarder must read them again', not (select up_to_date from house_rule_readers(h) where membership_id = m1));
    perform delete_house_rule(r2);
    perform pg_temp.ok(s, 'the landlord deletes a rule', not exists (select 1 from house_rules where id = r2));
    perform pg_temp.as_user(L2);
    perform pg_temp.fails(s, 'another landlord cannot see who read them', format('select * from house_rule_readers(%L)', h), 'not_allowed');
    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'a boarder cannot see who read them', format('select * from house_rule_readers(%L)', h), 'not_allowed');
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F004 At most 50 rules per house';
  begin
    perform pg_temp.as_user(L);
    for i in 1..(50 - (select count(*) from house_rules where house_id = h)) loop
      perform save_house_rule(h, 'other', 'Rule ' || i);
    end loop;
    perform pg_temp.ok(s, 'a house can have 50 rules', (select count(*) from house_rules where house_id = h) = 50);
    perform pg_temp.fails(s, 'the 51st is refused', format('select save_house_rule(%L, %L, %L)', h, 'other', 'One more'), 'too_many_rules');
    perform pg_temp.ok(s, 'editing still works at the limit', save_house_rule(h, 'other', 'Rule 1 changed', r1) = r1);
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F003 Daily question limit';
  begin
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'first question under the limit is allowed', claim_ai_question(B1, 2));
    perform pg_temp.ok(s, 'second question is allowed', claim_ai_question(B1, 2));
    perform pg_temp.ok(s, 'the third is refused at a limit of 2', not claim_ai_question(B1, 2));
    perform pg_temp.ok(s, 'other users have their own count', claim_ai_question(B2, 2));
    perform pg_temp.as_user(B1);
    perform pg_temp.ok(s, 'a boarder sees own count', (select questions from ai_usage where user_id = B1) = 2);
    perform pg_temp.ok(s, '...but not anyone else''s', not exists (select 1 from ai_usage where user_id = B2));
    perform pg_temp.fails(s, 'the app cannot add questions itself', format('select claim_ai_question(%L, 1000)', B1), 'permission denied');
    perform pg_temp.fails(s, 'the app cannot reset its count', format('update ai_usage set questions = 0 where user_id = %L', B1), 'permission denied');
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F005 Survey test house: one shared code, sample records, testers kept apart';
  begin
    perform pg_temp.as_system();
    insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
      (T1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tester1@bahai-test.invalid', '{"full_name":"Tester One"}', now(), now()),
      (T2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tester2@bahai-test.invalid', '{"full_name":"Tester Two"}', now(), now());
    perform pg_temp.as_user(A);
    dh := admin_create_house(L, 'Survey Test House');
    perform pg_temp.fails(s, 'the app cannot run the setup', format('select setup_survey_test_house(%L, %L, 300000, 2, now() + interval ''1 day'')', dh, 'ACCTEST1'), 'permission denied');
    perform pg_temp.as_system();
    perform pg_temp.fails(s, 'a house with boarders cannot become a test house', format('select setup_survey_test_house(%L, %L, 300000, 2, now() + interval ''1 day'')', h, 'ACCTEST1'), 'house_has_boarders');
    dcode := setup_survey_test_house(dh, 'acc-test-1', 300000, 2, now() + interval '1 day');
    perform pg_temp.ok(s, 'setup returns the shared code', dcode = 'ACCTEST1', dcode);
    perform pg_temp.ok(s, 'setup adds sample rules and a WiFi charge',
      (select count(*) from house_rules where house_id = dh) = 7 and exists (select 1 from amenities where house_id = dh and name = 'WiFi'));

    perform pg_temp.as_user(T1);
    perform pg_temp.ok(s, 'a tester joins with the shared code', redeem_invite('acctest1') = dh);
    select id into dm from memberships where house_id = dh and boarder_id = T1;
    perform pg_temp.ok(s, 'tester has a paid, confirmed receipt for last month',
      exists (select 1 from payments where membership_id = dm and status = 'confirmed' and amount_centavos = 330000));
    perform pg_temp.ok(s, 'tester has a part payment to confirm this month',
      exists (select 1 from payments where membership_id = dm and status = 'pending' and amount_centavos = 150000));
    perform pg_temp.ok(s, 'tester owes the rest of this month', (select owed_centavos from my_dues() where membership_id = dm) = 180000);
    perform pg_temp.ok(s, 'welcome message comes from the landlord with the payment attached',
      exists (select 1 from messages where membership_id = dm and author_id = L and payment_id is not null and author_name = 'Test Landlord'));
    perform confirm_payment((select id from payments where membership_id = dm and status = 'pending'));
    perform pg_temp.ok(s, 'tester can confirm the sample payment', not exists (select 1 from payments where membership_id = dm and status = 'pending'));
    perform pg_temp.fails(s, 'joining twice is refused', 'select redeem_invite(''ACCTEST1'')', 'already_member');
    perform pg_temp.ok(s, 'no house group chat for testers', not can_read_chat(dh, null) and not exists (select 1 from my_chats() where house_id = dh and membership_id is null));
    perform pg_temp.fails(s, 'tester cannot post in the house group chat', format('insert into messages (house_id, body) values (%L, %L)', dh, 'hi all'), 'row-level security');
    insert into messages (house_id, membership_id, body) values (dh, dm, 'Hello landlord');
    perform pg_temp.ok(s, 'tester can message the landlord privately', exists (select 1 from messages where membership_id = dm and author_id = T1));

    perform pg_temp.as_user(T2);
    perform pg_temp.ok(s, 'a second tester joins with the same code', redeem_invite('ACCTEST1') = dh);
    select id into dm2 from memberships where house_id = dh and boarder_id = T2;
    perform pg_temp.ok(s, 'testers cannot see each other''s payments', not exists (select 1 from payments where membership_id = dm));
    perform pg_temp.ok(s, 'testers cannot see each other''s messages', not exists (select 1 from messages where membership_id = dm));
    perform pg_temp.ok(s, 'testers cannot see each other''s membership', not exists (select 1 from memberships where id = dm));
    perform pg_temp.as_user(B2);
    perform pg_temp.fails(s, 'the code stops at its join limit', 'select redeem_invite(''ACCTEST1'')', 'code_full');

    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'the shared code is not used up like a one-use code',
      exists (select 1 from invite_codes where house_id = dh and max_uses = 2 and use_count = 2 and used_at is null));
    perform pg_temp.ok(s, 'the landlord sees both testers', (select count(*) from memberships where house_id = dh and status = 'active') = 2);
    perform pg_temp.ok(s, 'the landlord still has the house chat', can_send_chat(dh, null));
    perform pg_temp.fails(s, 'a landlord cannot switch the test flag', format('update boarding_houses set is_demo = false where id = %L', dh), 'permission denied');

    perform pg_temp.as_system();
    dcode := setup_survey_test_house(dh, 'ACCTEST1', 300000, 3, now() + interval '2 days');
    perform pg_temp.ok(s, 'setup runs again with the same code: new limit, joins kept, one live code',
      dcode = 'ACCTEST1'
      and (select count(*) from invite_codes where house_id = dh and max_uses is not null and expires_at > now()) = 1
      and exists (select 1 from invite_codes where house_id = dh and max_uses = 3 and use_count = 2 and expires_at > now() + interval '1 day'));
    for i in 1..10 loop perform claim_ai_question(T1, 30); end loop;
    perform pg_temp.ok(s, 'a tester gets at most 10 AI questions a day', not claim_ai_question(T1, 30));
    for i in 1..11 loop perform claim_ai_question(B1, 30); end loop;
    perform pg_temp.ok(s, 'real boarders keep the full daily limit', (select questions from ai_usage where user_id = B1) >= 11);
    update invite_codes set expires_at = now() - interval '1 minute' where house_id = dh;
    perform pg_temp.as_user(B2);
    perform pg_temp.fails(s, 'an expired shared code is refused', 'select redeem_invite(''ACCTEST1'')', 'invalid_code');
    perform pg_temp.as_system();
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  s := 'F006 Landlord test code: each tester gets a sample boarding house of their own';
  begin
    perform pg_temp.as_system();
    insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
      (T3, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tester3@bahai-test.invalid', '{"full_name":"Tester Three"}', now(), now()),
      (T4, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tester4@bahai-test.invalid', '{"full_name":"Tester Four"}', now(), now());
    perform pg_temp.as_user(T3);
    perform pg_temp.fails(s, 'the app cannot run the setup', 'select setup_landlord_test_code(''TRYLANDLORD'', 2, now() + interval ''1 day'')', 'permission denied');
    perform pg_temp.fails(s, 'the app cannot make a sample house directly', format('select seed_test_landlord(%L)', gen_random_uuid()), 'permission denied');
    perform pg_temp.as_system();
    perform setup_landlord_test_code('TRYLANDLORD', 5, now() + interval '1 day');
    lcode := setup_landlord_test_code('try-landlord', 2, now() + interval '1 day');
    perform pg_temp.ok(s, 'setup returns the code', lcode = 'TRYLANDLORD', lcode);
    perform pg_temp.ok(s, 'running setup twice keeps three sample boarders and one live code',
      (select count(*) from demo_sample_boarders) = 3
      and (select count(*) from invite_codes where kind = 'landlord_test' and expires_at > now()) = 1);
    perform pg_temp.ok(s, 'nobody can sign in as a sample boarder',
      not exists (select 1 from auth.users u join demo_sample_boarders d on d.profile_id = u.id where nullif(to_jsonb(u) ->> 'encrypted_password', '') is not null));

    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'a real boarder cannot use it', 'select redeem_invite(''TRYLANDLORD'')', 'has_real_house');
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'a real landlord cannot use it', 'select redeem_invite(''TRYLANDLORD'')', 'boarders_only');

    perform pg_temp.as_user(T3);
    lh := redeem_invite('trylandlord');
    perform pg_temp.ok(s, 'a new account becomes a landlord', (select role from profiles where id = T3) = 'landlord');
    perform pg_temp.ok(s, 'they own a new test house', exists (select 1 from boarding_houses where id = lh and landlord_id = T3 and is_demo));
    perform pg_temp.ok(s, 'the house has three sample boarders', (select count(*) from memberships where house_id = lh and status = 'active') = 3);
    perform pg_temp.ok(s, 'the landlord sees the sample boarders'' names',
      (select count(*) from profiles p join memberships m on m.boarder_id = p.id where m.house_id = lh and p.name like '%(sample)') = 3);
    perform pg_temp.ok(s, 'last month is paid and confirmed for all three',
      (select count(*) from payments p join memberships m on m.id = p.membership_id
        where m.house_id = lh and p.status = 'confirmed' and p.paid_at < date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila') = 3);
    perform pg_temp.ok(s, 'Juan has a part payment waiting for his confirmation',
      exists (select 1 from payments p join memberships m on m.id = p.membership_id
               where m.house_id = lh and p.status = 'pending' and p.amount_centavos = 125000));
    perform pg_temp.fails(s, 'the app cannot read the sample boarder list', 'select * from demo_sample_boarders', 'permission denied');
    perform pg_temp.as_system();
    select m.id into ana from memberships m join demo_sample_boarders d on d.profile_id = m.boarder_id where m.house_id = lh and d.slot = 3;
    perform pg_temp.as_user(T3);
    perform pg_temp.ok(s, 'Ana has not paid this month',
      not exists (select 1 from payments where membership_id = ana and paid_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'));
    perform pg_temp.ok(s, 'Ana''s unread message waits in the landlord''s chats',
      exists (select 1 from my_chats() where house_id = lh and membership_id = ana and unread = 1));
    perform pg_temp.ok(s, 'house rules are there, read by two of three',
      (select count(*) from house_rules where house_id = lh) = 7
      and (select count(*) from house_rule_reads r join memberships m on m.id = r.membership_id where m.house_id = lh) = 2);
    perform record_payment(ana, '[{"label":"Rent","amount_centavos":150000}]'::jsonb);
    perform pg_temp.ok(s, 'the landlord can record a payment for a sample boarder',
      exists (select 1 from payments where membership_id = ana and amount_centavos = 150000 and recorded_by = T3));
    perform pg_temp.ok(s, 'the landlord can make an invite code for the sample house', length(create_invite(lh, 300000)) = 8);
    perform pg_temp.fails(s, 'the landlord cannot switch the test flag', format('update boarding_houses set is_demo = false where id = %L', lh), 'permission denied');
    perform pg_temp.fails(s, 'using the code twice is refused', 'select redeem_invite(''TRYLANDLORD'')', 'boarders_only');

    perform pg_temp.as_user(T4);
    lh2 := redeem_invite('TRYLANDLORD');
    perform pg_temp.ok(s, 'a second tester gets a separate house', lh2 <> lh and exists (select 1 from boarding_houses where id = lh2 and landlord_id = T4));
    perform pg_temp.ok(s, 'testers cannot see each other''s houses', not exists (select 1 from boarding_houses where id = lh));
    perform pg_temp.ok(s, 'testers cannot see each other''s payments or messages',
      not exists (select 1 from payments where membership_id = ana) and not exists (select 1 from messages where membership_id = ana));
    perform pg_temp.as_user(T2);
    perform pg_temp.fails(s, 'the code stops at its join limit', 'select redeem_invite(''TRYLANDLORD'')', 'code_full');
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'boarder codes still need a house',
      (select count(*) from invite_codes where kind = 'boarder' and house_id is null) = 0);
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  ------------------------------------------------------------------
  s := 'F007 Delete account sets the account inactive';
  begin
    perform pg_temp.as_user(B1);
    perform pg_temp.ok(s, 'a user can read that their account is active',
      (select active from profiles where id = B1) and (select deactivated_at from profiles where id = B1) is null);
    perform pg_temp.fails(s, 'the app cannot switch the flag directly',
      format('update profiles set active = false where id = %L', B1), 'permission denied');
    update profiles set name = 'Boarder Uno' where id = B1;
    perform pg_temp.ok(s, 'a user can still change their own name', (select name from profiles where id = B1) = 'Boarder Uno');
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'signed-out visitors cannot delete accounts',
      not has_function_privilege('anon', 'public.deactivate_my_account()', 'execute'));

    -- On a database that already has a real admin, the test admin is not the last one.
    if exists (select 1 from profiles where role = 'admin' and active and id <> A) then
      perform pg_temp.ok(s, 'the last admin cannot delete their account', true, 'skipped: another admin exists');
    else
      perform pg_temp.as_user(A);
      perform pg_temp.fails(s, 'the last admin cannot delete their account', 'select deactivate_my_account()', 'last_admin');
    end if;
    perform pg_temp.as_user(L);
    perform pg_temp.fails(s, 'a landlord with boarders moves them out first', 'select deactivate_my_account()', 'landlord_has_boarders');

    -- Boarder One lives in two houses, has a phone registered and is signed in.
    perform pg_temp.as_system();
    insert into push_tokens (user_id, token, platform) values (B1, 'ExponentPushToken[f007-test]', 'android');
    insert into auth.sessions (id, user_id) values (gen_random_uuid(), B1);
    perform pg_temp.as_user(B1);
    perform deactivate_my_account();
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'the account is marked inactive, with the time',
      exists (select 1 from profiles where id = B1 and not active and deactivated_at is not null));
    perform pg_temp.ok(s, 'the boarder has left every house',
      not exists (select 1 from memberships where boarder_id = B1 and status = 'active')
      and (select count(*) from memberships where boarder_id = B1 and status = 'archived' and moved_out_on is not null) >= 2);
    perform pg_temp.ok(s, 'payments and receipts are kept',
      exists (select 1 from payments where membership_id = m1));
    perform pg_temp.ok(s, 'sign-in is blocked', (select banned_until from auth.users where id = B1) = 'infinity');
    perform pg_temp.ok(s, 'every session is ended', not exists (select 1 from auth.sessions where user_id = B1));
    perform pg_temp.ok(s, 'no more push alerts', not exists (select 1 from push_tokens where user_id = B1));
    perform pg_temp.ok(s, 'the profile is still there for old records', exists (select 1 from profiles where id = B1));

    perform pg_temp.as_user(L);
    perform pg_temp.ok(s, 'the landlord no longer sees them as an active boarder',
      not exists (select 1 from memberships where boarder_id = B1 and status = 'active'));
    perform pg_temp.ok(s, 'the landlord finds them under past boarders',
      exists (select 1 from my_archived_boarders() where membership_id = m1));

    perform pg_temp.as_user(B1);
    perform pg_temp.fails(s, 'an account is deleted only once', 'select deactivate_my_account()', 'already_inactive');

    perform pg_temp.as_user(T3);
    perform deactivate_my_account();
    perform pg_temp.as_system();
    perform pg_temp.ok(s, 'a landlord with only a sample house can delete their account',
      exists (select 1 from profiles where id = T3 and not active));
  exception when others then perform pg_temp.as_system(); perform pg_temp.ok(s, 'story ran to the end', false, sqlerrm);
  end;

  perform pg_temp.as_system();
end $$;

select story, check_name, result, detail from r order by n;

rollback;
