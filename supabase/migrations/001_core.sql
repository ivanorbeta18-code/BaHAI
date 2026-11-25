-- BaHAI Feature 001 core schema. Money is integer centavos.
create type user_role as enum ('admin','landlord','boarder');
create type member_status as enum ('active','archived');
create type pay_status as enum ('pending','confirmed');

create table profiles (id uuid primary key references auth.users on delete cascade, role user_role not null default 'boarder', name text not null, lang text not null default 'en');
create table boarding_houses (id uuid primary key default gen_random_uuid(), landlord_id uuid not null references profiles, name text not null, accepts_partial bool not null default false, accepts_advance bool not null default false);
create table memberships (id uuid primary key default gen_random_uuid(), house_id uuid not null references boarding_houses, boarder_id uuid not null references profiles, move_in date not null, monthly_fee_centavos int not null check (monthly_fee_centavos >= 0), status member_status not null default 'active');
create table invite_codes (id uuid primary key default gen_random_uuid(), house_id uuid not null references boarding_houses, code_hash text not null, expires_at timestamptz not null, used_at timestamptz);
create table payments (id uuid primary key default gen_random_uuid(), membership_id uuid not null references memberships, amount_centavos int not null check (amount_centavos > 0), paid_at timestamptz not null default now(), recorded_by uuid not null references profiles, status pay_status not null default 'pending', confirm_by timestamptz not null default now() + interval '5 days');
create table receipt_items (id uuid primary key default gen_random_uuid(), payment_id uuid not null references payments on delete cascade, label text not null, amount_centavos int not null);
create table payment_amendments (id uuid primary key default gen_random_uuid(), payment_id uuid not null references payments, old_amount_centavos int not null, new_amount_centavos int not null, changed_by uuid, changed_at timestamptz not null default now());

create function is_admin() returns bool language sql security definer stable as $$ select exists(select 1 from profiles where id = auth.uid() and role = 'admin') $$;
create function owns_house(h uuid) returns bool language sql security definer stable as $$ select exists(select 1 from boarding_houses where id = h and landlord_id = auth.uid()) $$;

-- History is written by trigger, so overwrites always keep the old amount.
create function log_amendment() returns trigger language plpgsql security definer as $$
begin
  if new.amount_centavos <> old.amount_centavos then
    insert into payment_amendments(payment_id, old_amount_centavos, new_amount_centavos, changed_by)
    values (old.id, old.amount_centavos, new.amount_centavos, auth.uid());
    new.status := 'pending'; new.confirm_by := now() + interval '5 days';
  end if;
  return new;
end $$;
create trigger payments_amend before update on payments for each row execute function log_amendment();

alter table profiles enable row level security;
alter table boarding_houses enable row level security;
alter table memberships enable row level security;
alter table invite_codes enable row level security;
alter table payments enable row level security;
alter table receipt_items enable row level security;
alter table payment_amendments enable row level security;

create policy p_self on profiles for select using (id = auth.uid() or is_admin());
create policy h_read on boarding_houses for select using (landlord_id = auth.uid() or is_admin()
  or exists(select 1 from memberships m where m.house_id = id and m.boarder_id = auth.uid()));
create policy h_admin on boarding_houses for all using (is_admin()) with check (is_admin());
-- Landlords see only ACTIVE members; archived rows stay with the boarder and admin.
create policy m_read on memberships for select using (boarder_id = auth.uid() or is_admin()
  or (status = 'active' and owns_house(house_id)));
create policy m_write on memberships for all using (status = 'active' and owns_house(house_id)) with check (owns_house(house_id));
create policy i_land on invite_codes for all using (owns_house(house_id)) with check (owns_house(house_id));
create policy pay_read on payments for select using (is_admin()
  or exists(select 1 from memberships m where m.id = membership_id and (m.boarder_id = auth.uid() or (m.status='active' and owns_house(m.house_id)))));
create policy pay_land on payments for all using (exists(select 1 from memberships m where m.id = membership_id and m.status='active' and owns_house(m.house_id)))
  with check (recorded_by = auth.uid());
create policy pay_confirm on payments for update using (exists(select 1 from memberships m where m.id = membership_id and m.boarder_id = auth.uid()));
create policy ri_read on receipt_items for select using (exists(select 1 from payments p where p.id = payment_id));
create policy am_read on payment_amendments for select using (exists(select 1 from payments p where p.id = payment_id));
-- No insert/update/delete policies on payment_amendments: only the trigger writes.
