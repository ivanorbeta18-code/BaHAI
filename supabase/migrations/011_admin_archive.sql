-- BaHAI 011: admin tools + archive access requests (Feature 001, P1 admin story and P2 archive story).
-- Admin accounts are still made by hand:  update profiles set role = 'admin' where id = '<user uuid>';

-- 1) Admins may change roles (users still cannot change their own).
create or replace function public.block_role_change() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.role is distinct from old.role
     and coalesce(auth.role(), 'service_role') <> 'service_role'
     and not public.is_admin() then
    raise exception 'role can only be changed by an admin';
  end if;
  return new;
end $$;

-- 2) Archive access requests: a landlord asks to see a moved-out boarder's records; the admin decides.
do $$ begin
  create type access_status as enum ('pending', 'granted', 'denied');
exception when duplicate_object then null; end $$;

create table if not exists public.archive_access_requests (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships on delete cascade,
  landlord_id uuid not null references public.profiles on delete cascade,
  reason text not null check (length(trim(reason)) between 3 and 500),
  status access_status not null default 'pending',
  requested_at timestamptz not null default now(),
  decided_by uuid references public.profiles,
  decided_at timestamptz,
  expires_at timestamptz
);
create index if not exists aar_membership_idx on public.archive_access_requests (membership_id);
create index if not exists aar_landlord_idx on public.archive_access_requests (landlord_id);
create unique index if not exists aar_one_pending on public.archive_access_requests (membership_id, landlord_id)
  where status = 'pending';
alter table public.archive_access_requests enable row level security;
-- Read only. All writes go through the functions below.
drop policy if exists aar_read on public.archive_access_requests;
create policy aar_read on public.archive_access_requests for select
  using (landlord_id = auth.uid() or public.is_admin());

-- True while the signed-in landlord holds an unexpired grant for this archived membership.
create or replace function public.has_archive_grant(p_membership uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from archive_access_requests r
    join memberships m on m.id = r.membership_id
    join boarding_houses b on b.id = m.house_id
    where r.membership_id = p_membership and r.landlord_id = auth.uid()
      and b.landlord_id = auth.uid() and r.status = 'granted'
      and (r.expires_at is null or r.expires_at > now()));
$$;

-- 3) Widen landlord reads to archived records ONLY with a live grant. Read-only: write policies stay active-only.
drop policy if exists m_read on public.memberships;
create policy m_read on public.memberships for select using (
  boarder_id = auth.uid() or public.is_admin()
  or (status = 'active' and public.owns_house(house_id))
  or (status = 'archived' and public.has_archive_grant(id)));

drop policy if exists pay_read on public.payments;
create policy pay_read on public.payments for select using (
  public.is_admin() or exists (
    select 1 from memberships m where m.id = payments.membership_id and (
      m.boarder_id = auth.uid()
      or (m.status = 'active' and public.owns_house(m.house_id))
      or (m.status = 'archived' and public.has_archive_grant(m.id)))));

drop policy if exists p_related on public.profiles;
create policy p_related on public.profiles for select using (
  exists (select 1 from memberships m join boarding_houses b on b.id = m.house_id
          where m.boarder_id = profiles.id and b.landlord_id = auth.uid()
            and (m.status = 'active' or public.has_archive_grant(m.id)))
  or exists (select 1 from memberships m join boarding_houses b on b.id = m.house_id
             where m.boarder_id = auth.uid() and b.landlord_id = profiles.id));

-- 4) Landlord side.
-- Minimal list of moved-out boarders (name, house, date) so the landlord knows what to ask for. No money data.
create or replace function public.my_archived_boarders()
returns table (membership_id uuid, house_name text, boarder_name text, moved_out_on date,
               request_status access_status, expires_at timestamptz)
language sql security definer stable set search_path = public as $$
  select m.id, b.name, p.name, m.moved_out_on, r.status, r.expires_at
  from memberships m
  join boarding_houses b on b.id = m.house_id and b.landlord_id = auth.uid()
  join profiles p on p.id = m.boarder_id
  left join lateral (
    select status, expires_at from archive_access_requests x
    where x.membership_id = m.id and x.landlord_id = auth.uid()
    order by x.requested_at desc limit 1) r on true
  where m.status = 'archived'
  order by m.moved_out_on desc nulls last;
$$;

create or replace function public.request_archive_access(p_membership uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from memberships m join boarding_houses b on b.id = m.house_id
                 where m.id = p_membership and m.status = 'archived' and b.landlord_id = auth.uid()) then
    raise exception 'not_your_archived_boarder';
  end if;
  if public.has_archive_grant(p_membership) then raise exception 'already_granted'; end if;
  insert into archive_access_requests (membership_id, landlord_id, reason)
  values (p_membership, auth.uid(), trim(p_reason))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'already_pending';
end $$;

-- 5) Admin side. Every function checks is_admin() first.
create or replace function public.admin_users()
returns table (id uuid, email text, name text, role user_role, wants_landlord boolean, created_at timestamptz)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_only'; end if;
  return query
    select p.id, u.email::text, p.name, p.role,
           coalesce(u.raw_user_meta_data ->> 'wants_role', '') = 'landlord', u.created_at
    from profiles p join auth.users u on u.id = p.id
    order by (p.role = 'boarder' and coalesce(u.raw_user_meta_data ->> 'wants_role', '') = 'landlord') desc,
             u.created_at desc;
end $$;

create or replace function public.admin_set_role(p_user uuid, p_role user_role) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_only'; end if;
  if p_role = 'admin' then raise exception 'make_admins_in_sql_editor'; end if;
  if p_user = auth.uid() then raise exception 'cannot_change_self'; end if;
  if p_role = 'boarder' and exists (select 1 from boarding_houses where landlord_id = p_user) then
    raise exception 'landlord_has_houses';
  end if;
  update profiles set role = p_role where id = p_user;
end $$;

create or replace function public.admin_create_house(p_landlord uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'admin_only'; end if;
  if not exists (select 1 from profiles where id = p_landlord and role = 'landlord') then
    raise exception 'not_a_landlord';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'name_required'; end if;
  insert into boarding_houses (landlord_id, name) values (p_landlord, trim(p_name)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_decide_archive(p_request uuid, p_grant boolean, p_days int default 30)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_only'; end if;
  update archive_access_requests
     set status = case when p_grant then 'granted'::access_status else 'denied'::access_status end,
         decided_by = auth.uid(), decided_at = now(),
         expires_at = case when p_grant then now() + make_interval(days => greatest(1, least(p_days, 365))) end
   where id = p_request and status = 'pending';
  if not found then raise exception 'not_pending'; end if;
end $$;

-- Admin list of requests with names, for the dashboard.
create or replace function public.admin_archive_requests()
returns table (id uuid, status access_status, reason text, requested_at timestamptz, expires_at timestamptz,
               landlord_name text, boarder_name text, house_name text, moved_out_on date)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_only'; end if;
  return query
    select r.id, r.status, r.reason, r.requested_at, r.expires_at, l.name, bo.name, b.name, m.moved_out_on
    from archive_access_requests r
    join memberships m on m.id = r.membership_id
    join boarding_houses b on b.id = m.house_id
    join profiles l on l.id = r.landlord_id
    join profiles bo on bo.id = m.boarder_id
    order by (r.status = 'pending') desc, r.requested_at desc
    limit 100;
end $$;

-- Only signed-in users may call these (RLS-style checks are inside each function).
revoke execute on function public.my_archived_boarders(), public.request_archive_access(uuid, text),
  public.admin_users(), public.admin_set_role(uuid, user_role), public.admin_create_house(uuid, text),
  public.admin_decide_archive(uuid, boolean, int), public.admin_archive_requests(),
  public.has_archive_grant(uuid) from public, anon;
grant execute on function public.my_archived_boarders(), public.request_archive_access(uuid, text),
  public.admin_users(), public.admin_set_role(uuid, user_role), public.admin_create_house(uuid, text),
  public.admin_decide_archive(uuid, boolean, int), public.admin_archive_requests(),
  public.has_archive_grant(uuid) to authenticated;
