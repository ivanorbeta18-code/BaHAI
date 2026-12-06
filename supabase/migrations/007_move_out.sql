-- BaHAI 007: move-out. Archives a membership; the landlord then loses sight of its records.
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.

alter table public.memberships add column if not exists moved_out_on date;

-- A boarder can have only one active membership per house (they may rejoin after moving out).
create unique index if not exists one_active_membership
  on public.memberships (house_id, boarder_id) where status = 'active';

create or replace function public.move_out(p_membership uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare m memberships%rowtype;
begin
  select * into m from memberships where id = p_membership and status = 'active';
  if not found then raise exception 'membership not found'; end if;
  if not owns_house(m.house_id) then raise exception 'not allowed'; end if;
  update memberships
     set status = 'archived', moved_out_on = (now() at time zone 'Asia/Manila')::date
   where id = p_membership;
end $function$;

-- 001's m_write let landlords insert and delete memberships directly; now only updates on active rows.
drop policy if exists m_write on public.memberships;
drop policy if exists m_upd on public.memberships;
create policy m_upd on public.memberships for update
  using (status = 'active' and owns_house(house_id)) with check (owns_house(house_id));
