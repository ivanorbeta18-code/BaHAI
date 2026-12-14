-- BaHAI 021: Ask BaHAI gives a question back when it could not answer.
-- claim_ai_question (020) counts a question before the AI runs. If the AI then fails, the backend calls
-- this so the boarder's daily limit is not used up by an error. Backend only (service role).
create or replace function public.release_ai_question(p_user uuid)
 returns void language sql security definer set search_path = public
as $$
  update ai_usage set questions = questions - 1
  where user_id = p_user and day = (now() at time zone 'Asia/Manila')::date and questions > 0;
$$;
revoke execute on function public.release_ai_question(uuid) from public, anon, authenticated;
grant execute on function public.release_ai_question(uuid) to service_role;
