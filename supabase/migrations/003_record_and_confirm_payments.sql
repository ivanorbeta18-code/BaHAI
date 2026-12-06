-- BaHAI 003: record, correct and confirm payments.
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.

create or replace function public.owns_payment(pid uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (select 1 from payments p join memberships m on m.id = p.membership_id
                 where p.id = pid and m.status = 'active' and owns_house(m.house_id))
$function$;

-- Landlord records a payment with line items; the total is the sum of the lines.
create or replace function public.record_payment(p_membership uuid, p_items jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  m memberships%rowtype; h boarding_houses%rowtype; total int; pid uuid;
begin
  select * into m from memberships where id = p_membership and status = 'active';
  if not found then raise exception 'not_found'; end if;
  select * into h from boarding_houses where id = m.house_id;
  if h.landlord_id is distinct from auth.uid() then raise exception 'not_allowed'; end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where coalesce(trim(e->>'label'), '') = ''
                or coalesce((e->>'amount_centavos')::int, 0) <= 0) then
    raise exception 'bad_item';
  end if;

  select sum((e->>'amount_centavos')::int) into total from jsonb_array_elements(p_items) e;

  -- MVP rule: compare against the monthly fee. Replace once amenities/charges exist.
  if total < m.monthly_fee_centavos and not h.accepts_partial then raise exception 'partial_not_accepted'; end if;
  if total > m.monthly_fee_centavos and not h.accepts_advance then raise exception 'advance_not_accepted'; end if;

  insert into payments (membership_id, amount_centavos, recorded_by)
  values (m.id, total, auth.uid()) returning id into pid;

  insert into receipt_items (payment_id, label, amount_centavos)
  select pid, trim(e->>'label'), (e->>'amount_centavos')::int from jsonb_array_elements(p_items) e;

  return pid;
end $function$;

-- Landlord corrects a payment; the log_amendment trigger (001) keeps the old amount.
create or replace function public.amend_payment(p_id uuid, p_items jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  pay payments%rowtype; m memberships%rowtype; h boarding_houses%rowtype; total int;
begin
  select * into pay from payments where id = p_id;
  if not found then raise exception 'not_found'; end if;
  select * into m from memberships where id = pay.membership_id and status = 'active';
  if not found then raise exception 'not_found'; end if;
  select * into h from boarding_houses where id = m.house_id;
  if h.landlord_id is distinct from auth.uid() then raise exception 'not_allowed'; end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where coalesce(trim(e->>'label'), '') = ''
                or coalesce((e->>'amount_centavos')::int, 0) <= 0) then
    raise exception 'bad_item';
  end if;

  select sum((e->>'amount_centavos')::int) into total from jsonb_array_elements(p_items) e;
  -- A correction must change the amount, otherwise it would be a silent edit with no history.
  if total = pay.amount_centavos then raise exception 'no_change'; end if;
  if total < m.monthly_fee_centavos and not h.accepts_partial then raise exception 'partial_not_accepted'; end if;
  if total > m.monthly_fee_centavos and not h.accepts_advance then raise exception 'advance_not_accepted'; end if;

  update payments set amount_centavos = total where id = p_id;   -- trigger logs the amendment
  delete from receipt_items where payment_id = p_id;
  insert into receipt_items (payment_id, label, amount_centavos)
  select p_id, trim(e->>'label'), (e->>'amount_centavos')::int from jsonb_array_elements(p_items) e;
end $function$;

-- Boarder confirms their own pending payment.
create or replace function public.confirm_payment(p_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  update payments p set status = 'confirmed'
   where p.id = p_id and p.status = 'pending'
     and exists (select 1 from memberships m
                 where m.id = p.membership_id and m.boarder_id = auth.uid());
  if not found then
    raise exception 'Payment not found, not yours, or already confirmed';
  end if;
end $function$;

-- Replace 001's broad payment policies with insert/update policies for active memberships only.
drop policy if exists pay_land on public.payments;
drop policy if exists pay_confirm on public.payments;

drop policy if exists pay_ins on public.payments;
create policy pay_ins on public.payments for insert with check (
  recorded_by = auth.uid() and exists (select 1 from memberships m
    where m.id = payments.membership_id and m.status = 'active' and owns_house(m.house_id)));
drop policy if exists pay_land_insert on public.payments;
create policy pay_land_insert on public.payments for insert with check (
  recorded_by = auth.uid() and exists (select 1 from memberships m
    where m.id = payments.membership_id and m.status = 'active' and owns_house(m.house_id)));
drop policy if exists pay_upd on public.payments;
create policy pay_upd on public.payments for update
  using (exists (select 1 from memberships m where m.id = payments.membership_id and m.status = 'active' and owns_house(m.house_id)))
  with check (exists (select 1 from memberships m where m.id = payments.membership_id and m.status = 'active' and owns_house(m.house_id)));
drop policy if exists pay_land_update on public.payments;
create policy pay_land_update on public.payments for update
  using (exists (select 1 from memberships m where m.id = payments.membership_id and m.status = 'active' and owns_house(m.house_id)))
  with check (exists (select 1 from memberships m where m.id = payments.membership_id and m.status = 'active' and owns_house(m.house_id)));

drop policy if exists ri_ins on public.receipt_items;
create policy ri_ins on public.receipt_items for insert with check (owns_payment(payment_id));
drop policy if exists ri_insert_land on public.receipt_items;
create policy ri_insert_land on public.receipt_items for insert with check (
  exists (select 1 from payments p join memberships m on m.id = p.membership_id
          where p.id = receipt_items.payment_id and m.status = 'active' and owns_house(m.house_id)));
