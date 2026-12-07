-- BaHAI 018: push each chat message at most once (review fix I2).
-- The push route asks claim_message_push before sending. It says yes only once per message, only for its
-- author, only within 2 minutes of sending, and only if the author can still write in that chat
-- (a moved-out boarder cannot push old house-chat messages to the house).

alter table public.messages add column if not exists notified_at timestamptz;

create or replace function public.claim_message_push(p_message uuid, p_user uuid)
 returns boolean language plpgsql security definer set search_path = public
as $$
declare m messages%rowtype; may_send boolean;
begin
  select * into m from messages where id = p_message for update;
  if not found or m.author_id <> p_user or m.notified_at is not null
     or m.created_at < now() - interval '2 minutes' then
    return false;
  end if;
  if m.membership_id is null then
    may_send := exists (select 1 from boarding_houses where id = m.house_id and landlord_id = p_user)
             or exists (select 1 from memberships where house_id = m.house_id and boarder_id = p_user and status = 'active');
  else
    may_send := exists (select 1 from memberships x join boarding_houses b on b.id = x.house_id
                        where x.id = m.membership_id and x.status = 'active'
                          and (x.boarder_id = p_user or b.landlord_id = p_user));
  end if;
  if not may_send then return false; end if;
  update messages set notified_at = now() where id = p_message;
  return true;
end $$;

revoke execute on function public.claim_message_push(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_message_push(uuid, uuid) to service_role;
