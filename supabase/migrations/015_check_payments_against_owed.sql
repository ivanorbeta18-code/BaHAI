-- BaHAI 015: check partial/advance payments against what the boarder owes, not the monthly fee.
-- Before: a full rent-plus-amenities payment was refused as an "advance" in itemized houses,
-- and a boarder two months behind could not pay both months unless the house took advances.
-- Owed = all charges up to this month (ensure_charges) minus all payments so far.

-- What a membership owes before this payment. A correction passes its own payment id so the
-- old amount is left out. Called only from record_payment / amend_payment.
create or replace function public.owed_before(p_membership uuid, p_exclude_payment uuid default null)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare charged bigint; paid bigint;
begin
  perform ensure_charges(p_membership);
  select coalesce(sum(amount_centavos), 0) into charged from charges where membership_id = p_membership;
  select coalesce(sum(amount_centavos), 0) into paid from payments
   where membership_id = p_membership and (p_exclude_payment is null or id <> p_exclude_payment);
  return greatest(charged - paid, 0)::int;
end $function$;

revoke execute on function public.owed_before(uuid, uuid) from public, anon, authenticated;

create or replace function public.record_payment(p_membership uuid, p_items jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  m memberships%rowtype; h boarding_houses%rowtype; total int; due int; pid uuid;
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

  due := owed_before(m.id);
  if total < due and not h.accepts_partial then raise exception 'partial_not_accepted'; end if;
  if total > due and not h.accepts_advance then raise exception 'advance_not_accepted'; end if;

  insert into payments (membership_id, amount_centavos, recorded_by)
  values (m.id, total, auth.uid()) returning id into pid;

  insert into receipt_items (payment_id, label, amount_centavos)
  select pid, trim(e->>'label'), (e->>'amount_centavos')::int from jsonb_array_elements(p_items) e;

  return pid;
end $function$;

create or replace function public.amend_payment(p_id uuid, p_items jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  pay payments%rowtype; m memberships%rowtype; h boarding_houses%rowtype; total int; due int;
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
  due := owed_before(m.id, p_id);
  if total < due and not h.accepts_partial then raise exception 'partial_not_accepted'; end if;
  if total > due and not h.accepts_advance then raise exception 'advance_not_accepted'; end if;

  update payments set amount_centavos = total where id = p_id;   -- trigger logs the amendment
  delete from receipt_items where payment_id = p_id;
  insert into receipt_items (payment_id, label, amount_centavos)
  select p_id, trim(e->>'label'), (e->>'amount_centavos')::int from jsonb_array_elements(p_items) e;
end $function$;
