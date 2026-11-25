-- BaHAI 010: close landlord self-confirm, add push tokens, reminder log, amendment notified flag.
-- Review before running. I have not seen migrations 002-004, so check record_payment / confirm_payment still work.

-- 1) Only the boarder who owns the membership may confirm a payment.
--    The service role (cron) and the SQL editor have auth.uid() = null and are allowed.
--    Landlords also cannot back-date confirm_by to trigger an early auto-confirm.
create or replace function guard_confirm() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') then
      if not exists (select 1 from memberships m where m.id = new.membership_id and m.boarder_id = auth.uid()) then
        raise exception 'only_boarder_can_confirm';
      end if;
    end if;
    if (tg_op = 'INSERT' or new.confirm_by is distinct from old.confirm_by)
       and new.confirm_by < now() + interval '5 days' - interval '1 minute' then
      raise exception 'confirm_by_locked';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_guard_confirm on payments;
create trigger payments_guard_confirm before insert or update on payments
  for each row execute function guard_confirm();

-- 2) Push tokens. Written only through the RPC so a phone that changes accounts moves cleanly.
create table if not exists push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  token text not null unique,
  platform text,
  updated_at timestamptz not null default now()
);
alter table push_tokens enable row level security;
create policy pt_read on push_tokens for select using (user_id = auth.uid());
create policy pt_delete on push_tokens for delete using (user_id = auth.uid());

create or replace function register_push_token(p_token text, p_platform text) returns void
language sql security definer set search_path = public as $$
  insert into push_tokens(user_id, token, platform) values (auth.uid(), p_token, p_platform)
  on conflict (token) do update set user_id = auth.uid(), platform = excluded.platform, updated_at = now()
  where auth.uid() is not null;
$$;

-- 3) Reminder log (service role only: RLS on, no policies).
create table if not exists reminder_log (
  membership_id uuid not null references memberships on delete cascade,
  due_date date not null,
  kind text not null check (kind in ('before','on')),
  sent_at timestamptz not null default now(),
  primary key (membership_id, due_date, kind)
);
alter table reminder_log enable row level security;

-- 4) Mark which corrections the boarder has been pushed about. Existing rows count as done.
alter table payment_amendments add column if not exists notified_at timestamptz;
update payment_amendments set notified_at = now() where notified_at is null;
