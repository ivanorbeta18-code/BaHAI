-- BaHAI 005: amenities, per-boarder amenities, monthly charges, bundled vs itemized rent.
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.

do $$ begin
  create type public.rent_mode as enum ('bundled', 'itemized');
exception when duplicate_object then null; end $$;

alter table public.boarding_houses
  add column if not exists rent_mode public.rent_mode not null default 'bundled';

create or replace function public.is_house_member(h uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists(select 1 from memberships m where m.house_id = h and m.boarder_id = auth.uid() and m.status = 'active')
$function$;

create table if not exists public.amenities (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.boarding_houses(id) on delete cascade,
  name text not null,
  price_centavos int not null check (price_centavos >= 0),
  active boolean not null default true,
  starts_on date not null default (date_trunc('month', now() at time zone 'Asia/Manila'))::date,
  unique (house_id, name)
);

create table if not exists public.membership_amenities (
  membership_id uuid not null references public.memberships(id) on delete cascade,
  amenity_id uuid not null references public.amenities(id) on delete cascade,
  primary key (membership_id, amenity_id)
);

-- One row per membership, month and label. Filled by ensure_charges (006).
create table if not exists public.charges (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships(id),
  period date not null,
  label text not null,
  amount_centavos int not null check (amount_centavos >= 0),
  created_at timestamptz not null default now(),
  unique (membership_id, period, label)
);

alter table public.amenities enable row level security;
alter table public.membership_amenities enable row level security;
alter table public.charges enable row level security;

drop policy if exists a_read on public.amenities;
create policy a_read on public.amenities for select
  using (owns_house(house_id) or is_admin() or is_house_member(house_id));
drop policy if exists a_write on public.amenities;
create policy a_write on public.amenities for all
  using (owns_house(house_id)) with check (owns_house(house_id));

drop policy if exists ma_read on public.membership_amenities;
create policy ma_read on public.membership_amenities for select
  using (exists (select 1 from memberships m where m.id = membership_amenities.membership_id));
drop policy if exists ma_write on public.membership_amenities;
create policy ma_write on public.membership_amenities for all
  using (exists (select 1 from memberships m where m.id = membership_amenities.membership_id
                 and m.status = 'active' and owns_house(m.house_id)))
  with check (exists (select 1 from memberships m where m.id = membership_amenities.membership_id
                      and m.status = 'active' and owns_house(m.house_id)));

-- Read only for everyone; charges are written by ensure_charges.
drop policy if exists c_read on public.charges;
create policy c_read on public.charges for select
  using (exists (select 1 from memberships m where m.id = charges.membership_id));

-- Landlords change their own house settings (rent mode, partial/advance).
drop policy if exists h_land_update on public.boarding_houses;
create policy h_land_update on public.boarding_houses for update
  using (landlord_id = auth.uid()) with check (landlord_id = auth.uid());
