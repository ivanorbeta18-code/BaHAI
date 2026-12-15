-- BaHAI 022 (Feature 004): house rules as a list that boarders can read.
-- Spec: docs/superpowers/specs/2026-12-15-house-rules-design.md
--
--   * house_rules: one row per rule (category, text, order). Read by the house's landlord, its current
--     boarders and the admin. Written only through save_house_rule / delete_house_rule (landlord only).
--   * boarding_houses.rules_updated_at: when the list last changed.
--   * house_rule_reads: when each boarder last tapped "I've read the rules" (one row per membership).
--   * The old single text box (boarding_houses.rules, migration 020) is copied into the list, one rule
--     per line, and becomes read only. It is kept so older app versions keep working until they update.
-- Safe to re-run.

-- 0. Bring h_read in line with the live database: in a fresh setup the policy compared memberships.id
--    with memberships.house_id, so boarders could not read their own house's row.
drop policy if exists h_read on public.boarding_houses;
create policy h_read on public.boarding_houses for select using (
  landlord_id = auth.uid() or is_admin()
  or exists (select 1 from public.memberships m where m.house_id = boarding_houses.id and m.boarder_id = auth.uid()));

-- 1. Tables.
alter table public.boarding_houses add column if not exists rules_updated_at timestamptz;

create table if not exists public.house_rules (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.boarding_houses(id) on delete cascade,
  category text not null default 'other'
    check (category in ('curfew', 'visitors', 'quiet', 'utilities', 'cleaning', 'payments', 'safety', 'other')),
  body text not null check (body ~ '\S' and char_length(body) <= 300),
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists house_rules_house_idx on public.house_rules (house_id, position);

create table if not exists public.house_rule_reads (
  membership_id uuid primary key references public.memberships(id) on delete cascade,
  read_at timestamptz not null default now()
);

alter table public.house_rules enable row level security;
alter table public.house_rule_reads enable row level security;

-- 2. Who reads what. Writes go through the functions below only.
drop policy if exists hr_read on public.house_rules;
create policy hr_read on public.house_rules for select to authenticated
  using (owns_house(house_id) or is_house_member(house_id) or is_admin());

drop policy if exists hrr_read on public.house_rule_reads;
create policy hrr_read on public.house_rule_reads for select to authenticated using (
  exists (select 1 from public.memberships m where m.id = membership_id
          and (m.boarder_id = auth.uid() or (m.status = 'active' and owns_house(m.house_id)) or is_admin())));

revoke all on public.house_rules, public.house_rule_reads from anon;
revoke insert, update, delete on public.house_rules, public.house_rule_reads from authenticated;
grant select on public.house_rules, public.house_rule_reads to authenticated;

-- The old text box is read only now (house_rules replaces it).
revoke update (rules) on public.boarding_houses from authenticated;
comment on column public.boarding_houses.rules is 'Replaced by house_rules in migration 022. Read only; kept for older app versions.';

-- 3. Functions. clock_timestamp() so several changes in one transaction keep their order.

-- Adds a rule (p_id null) or edits one of this house's rules. Landlord of the house only. Returns the rule id.
create or replace function public.save_house_rule(p_house uuid, p_category text, p_body text, p_id uuid default null)
 returns uuid language plpgsql security definer set search_path = public
as $$
declare v_body text := btrim(coalesce(p_body, ''), E' \t\r\n'); v_id uuid; v_old house_rules%rowtype;
begin
  if auth.uid() is null or not owns_house(p_house) then raise exception 'not_allowed'; end if;
  if v_body !~ '\S' then raise exception 'rule_empty'; end if;
  if char_length(v_body) > 300 then raise exception 'rule_too_long'; end if;
  if p_category is null or p_category not in ('curfew', 'visitors', 'quiet', 'utilities', 'cleaning', 'payments', 'safety', 'other') then
    raise exception 'bad_category';
  end if;

  if p_id is null then
    perform 1 from boarding_houses where id = p_house for update;  -- one save at a time per house, so the limit holds
    if (select count(*) from house_rules where house_id = p_house) >= 50 then raise exception 'too_many_rules'; end if;
    insert into house_rules (house_id, category, body, position)
    values (p_house, p_category, v_body,
            coalesce((select max(position) + 1 from house_rules where house_id = p_house), 0))
    returning id into v_id;
  else
    select * into v_old from house_rules where id = p_id and house_id = p_house for update;
    if not found then raise exception 'not_found'; end if;
    if v_old.body = v_body and v_old.category = p_category then return p_id; end if;  -- nothing changed
    update house_rules set body = v_body, category = p_category, updated_at = clock_timestamp() where id = p_id;
    v_id := p_id;
  end if;

  update boarding_houses set rules_updated_at = clock_timestamp() where id = p_house;
  return v_id;
end $$;

-- Removes one rule. Landlord of the house only.
create or replace function public.delete_house_rule(p_id uuid)
 returns void language plpgsql security definer set search_path = public
as $$
declare v_house uuid;
begin
  select house_id into v_house from house_rules where id = p_id;
  if auth.uid() is null or v_house is null or not owns_house(v_house) then raise exception 'not_allowed'; end if;
  delete from house_rules where id = p_id;
  update boarding_houses set rules_updated_at = clock_timestamp() where id = v_house;
end $$;

-- "I've read the rules": the boarder's own current membership only.
create or replace function public.mark_house_rules_read(p_membership uuid)
 returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from memberships where id = p_membership and boarder_id = auth.uid() and status = 'active') then
    raise exception 'not_allowed';
  end if;
  insert into house_rule_reads (membership_id, read_at) values (p_membership, clock_timestamp())
  on conflict (membership_id) do update set read_at = excluded.read_at;
end $$;

-- For the landlord: each current boarder, when they last read the rules, and whether that was after the last change.
create or replace function public.house_rule_readers(p_house uuid)
 returns table(membership_id uuid, boarder_name text, read_at timestamptz, up_to_date boolean)
 language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not (owns_house(p_house) or is_admin()) then raise exception 'not_allowed'; end if;
  return query
    select m.id, p.name, r.read_at,
           r.read_at is not null and (b.rules_updated_at is null or r.read_at >= b.rules_updated_at)
      from memberships m
      join boarding_houses b on b.id = m.house_id
      join profiles p on p.id = m.boarder_id
      left join house_rule_reads r on r.membership_id = m.id
     where m.house_id = p_house and m.status = 'active'
     order by p.name;
end $$;

-- 4. Copy the old text box into the list: one rule per line, bullets and numbers removed,
--    long lines split at 300 characters, category "other". Only for houses with no list yet.
insert into public.house_rules (house_id, category, body, position)
select l.house_id, 'other', substr(l.line, (k - 1) * 300 + 1, 300), (l.n * 100 + k)::int
  from (
    select b.id as house_id, x.n,
           btrim(regexp_replace(x.line, '^\s*([-*•]|\d+[.)])\s*', ''), E' \t\r') as line
      from public.boarding_houses b
      cross join lateral regexp_split_to_table(b.rules, E'\n') with ordinality as x(line, n)
     where b.rules ~ '\S'
       and not exists (select 1 from public.house_rules r where r.house_id = b.id)
  ) l
  cross join lateral generate_series(1, ceil(char_length(l.line) / 300.0)::int) as k
 where l.line ~ '\S'
   and substr(l.line, (k - 1) * 300 + 1, 300) ~ '\S';

update public.boarding_houses b set rules_updated_at = now()
 where rules_updated_at is null and exists (select 1 from public.house_rules r where r.house_id = b.id);

-- 5. Function access (pattern of 012 and 016).
revoke execute on function public.save_house_rule(uuid, text, text, uuid), public.delete_house_rule(uuid),
  public.mark_house_rules_read(uuid), public.house_rule_readers(uuid) from public, anon;
grant execute on function public.save_house_rule(uuid, text, text, uuid), public.delete_house_rule(uuid),
  public.mark_house_rules_read(uuid), public.house_rule_readers(uuid) to authenticated, service_role;
