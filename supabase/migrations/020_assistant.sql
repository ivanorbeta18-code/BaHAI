-- BaHAI 020: Feature 003, the AI assistant ("Ask BaHAI").
-- The assistant itself runs on Vercel and reads the boarder's data with the boarder's own token, so
-- RLS decides what it can see. The database adds two things:
--   * house rules the landlord writes, which the boarders of that house can read;
--   * a per-user daily question limit, counted only by the backend (service role), to cap AI cost
--     and stop a stolen token from running up the bill.

alter table public.boarding_houses add column if not exists rules text
  check (rules is null or char_length(rules) <= 2000);
grant update (rules) on public.boarding_houses to authenticated;   -- h_land_update limits it to the owner

create table if not exists public.ai_usage (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  questions int not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
create policy ai_usage_own on public.ai_usage for select to authenticated using (user_id = auth.uid());

-- Counts one question for p_user today (Manila date). Returns false once p_limit is reached.
create or replace function public.claim_ai_question(p_user uuid, p_limit int)
 returns boolean language plpgsql security definer set search_path = public
as $$
declare n int; d date := (now() at time zone 'Asia/Manila')::date;
begin
  insert into ai_usage (user_id, day, questions) values (p_user, d, 1)
  on conflict (user_id, day) do update set questions = ai_usage.questions + 1
    where ai_usage.questions < p_limit
  returning questions into n;
  return n is not null and n <= p_limit;
end $$;
revoke execute on function public.claim_ai_question(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_ai_question(uuid, int) to service_role;
