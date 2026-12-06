-- BaHAI 006: real "You owe" totals. Charges are filled month by month from move-in.
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.

create or replace function public.ensure_charges(p_membership uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  m memberships%rowtype;
  h boarding_houses%rowtype;
  per date;
begin
  select * into m from memberships where id = p_membership and status = 'active';
  if not found then return; end if;
  select * into h from boarding_houses where id = m.house_id;
  if not (m.boarder_id = auth.uid() or h.landlord_id = auth.uid() or is_admin()) then
    raise exception 'not allowed';
  end if;

  for per in
    select g::date from generate_series(
      date_trunc('month', m.move_in::timestamp),
      date_trunc('month', now() at time zone 'Asia/Manila'),
      interval '1 month') g
  loop
    insert into charges(membership_id, period, label, amount_centavos)
      values (m.id, per, 'Rent', m.monthly_fee_centavos)
      on conflict do nothing;

    if h.rent_mode = 'itemized' then
      insert into charges(membership_id, period, label, amount_centavos)
        select m.id, per, a.name, a.price_centavos
        from amenities a
        where a.house_id = m.house_id and a.active and a.starts_on <= per
        on conflict do nothing;
    end if;
  end loop;
end $function$;

-- Boarder: charged, paid, owed and advance per active house.
create or replace function public.my_dues()
 returns table(membership_id uuid, house_name text, charged_centavos bigint, paid_centavos bigint, owed_centavos bigint, advance_centavos bigint)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r record;
begin
  for r in select mm.id from memberships mm where mm.boarder_id = auth.uid() and mm.status = 'active' loop
    perform ensure_charges(r.id);
  end loop;

  return query
  select m.id, h.name,
         coalesce(c.t, 0)::bigint, coalesce(p.t, 0)::bigint,
         greatest(coalesce(c.t, 0) - coalesce(p.t, 0), 0)::bigint,
         greatest(coalesce(p.t, 0) - coalesce(c.t, 0), 0)::bigint
  from memberships m
  join boarding_houses h on h.id = m.house_id
  left join lateral (select sum(ch.amount_centavos) t from charges ch where ch.membership_id = m.id) c on true
  left join lateral (select sum(pa.amount_centavos) t from payments pa where pa.membership_id = m.id) p on true
  where m.boarder_id = auth.uid() and m.status = 'active';
end $function$;

-- Landlord: the same per boarder in one house.
create or replace function public.house_dues(p_house uuid)
 returns table(membership_id uuid, charged_centavos bigint, paid_centavos bigint, owed_centavos bigint)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r record;
begin
  if not (owns_house(p_house) or is_admin()) then raise exception 'not allowed'; end if;
  for r in select mm.id from memberships mm where mm.house_id = p_house and mm.status = 'active' loop
    perform ensure_charges(r.id);
  end loop;

  return query
  select m.id,
         coalesce(c.t, 0)::bigint, coalesce(p.t, 0)::bigint,
         greatest(coalesce(c.t, 0) - coalesce(p.t, 0), 0)::bigint
  from memberships m
  left join lateral (select sum(ch.amount_centavos) t from charges ch where ch.membership_id = m.id) c on true
  left join lateral (select sum(pa.amount_centavos) t from payments pa where pa.membership_id = m.id) p on true
  where m.house_id = p_house and m.status = 'active';
end $function$;
