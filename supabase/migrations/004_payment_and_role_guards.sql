-- BaHAI 004: payment update guard, role-change block, profile self-update.
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.
-- (010 adds guard_confirm; 011 lets admins change roles.)

-- Boarders may only flip a payment to confirmed; nobody else may change its status.
create or replace function public.guard_payment_update()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if coalesce(auth.role(), 'service_role') = 'service_role' or is_admin() then
    return new;
  end if;
  if exists (select 1 from memberships m
             where m.id = old.membership_id and m.boarder_id = auth.uid()) then
    -- Boarders may only confirm
    if new.status <> 'confirmed'
       or new.amount_centavos <> old.amount_centavos
       or new.paid_at <> old.paid_at
       or new.membership_id <> old.membership_id
       or new.recorded_by <> old.recorded_by
       or new.confirm_by <> old.confirm_by then
      raise exception 'boarders can only confirm a payment';
    end if;
  elsif new.status is distinct from old.status then
    raise exception 'only the boarder can confirm a payment';
  end if;
  return new;
end $function$;

drop trigger if exists payments_a_guard on public.payments;
create trigger payments_a_guard before update on public.payments
  for each row execute function public.guard_payment_update();

-- Users may edit their own profile (name, language) but not their role.
create or replace function public.block_role_change()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if new.role is distinct from old.role
     and coalesce(auth.role(), 'service_role') <> 'service_role'
     and not public.is_admin() then
    raise exception 'role can only be changed by an admin';
  end if;
  return new;
end $function$;

drop trigger if exists profiles_block_role_change on public.profiles;
create trigger profiles_block_role_change before update on public.profiles
  for each row execute function public.block_role_change();

drop policy if exists p_update_self on public.profiles;
create policy p_update_self on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
