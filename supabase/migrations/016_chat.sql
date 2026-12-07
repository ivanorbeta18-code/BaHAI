-- BaHAI 016 (Feature 002): house chat (one per boarding house) and private chat (one per boarder per house).
-- Spec: docs/superpowers/specs/2026-12-07-house-chat-design.md
-- messages.membership_id null = house chat; set = that boarder's private chat with the landlord.

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.boarding_houses(id) on delete cascade,
  membership_id uuid references public.memberships(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles(id),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  payment_id uuid references public.payments(id),
  payment_amount_centavos int,
  payment_paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_chat_idx on public.messages (house_id, membership_id, created_at desc);

create table if not exists public.chat_reads (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  house_id uuid not null references public.boarding_houses(id) on delete cascade,
  membership_id uuid references public.memberships(id) on delete cascade,
  last_read_at timestamptz not null default now()
);
create unique index if not exists chat_reads_one
  on public.chat_reads (user_id, house_id, (coalesce(membership_id, '00000000-0000-0000-0000-000000000000'::uuid)));

alter table public.messages enable row level security;
alter table public.chat_reads enable row level security;

-- Who may read a chat. House chat: the landlord and boarders living there (admin read only).
-- Private chat: that boarder and the landlord, also after move-out (admin read only).
create or replace function public.can_read_chat(p_house uuid, p_membership uuid)
 returns boolean language sql stable security definer set search_path = public
as $$
  select case
    when p_membership is null then owns_house(p_house) or is_house_member(p_house) or is_admin()
    else exists (
      select 1 from memberships m
      where m.id = p_membership and m.house_id = p_house
        and (m.boarder_id = auth.uid() or owns_house(m.house_id) or is_admin()))
  end
$$;

-- Who may send. Private chats close for both sides when the boarder moves out.
create or replace function public.can_send_chat(p_house uuid, p_membership uuid)
 returns boolean language sql stable security definer set search_path = public
as $$
  select case
    when p_membership is null then owns_house(p_house) or is_house_member(p_house)
    else exists (
      select 1 from memberships m
      where m.id = p_membership and m.house_id = p_house and m.status = 'active'
        and (m.boarder_id = auth.uid() or owns_house(m.house_id)))
  end
$$;

-- Sets the author, and fills the payment card from the payment itself (only a payment of this private chat).
create or replace function public.prepare_message()
 returns trigger language plpgsql security definer set search_path = public
as $$
declare pay payments%rowtype;
begin
  if auth.uid() is not null then new.author_id := auth.uid(); end if;
  new.payment_amount_centavos := null;
  new.payment_paid_at := null;
  if new.payment_id is not null then
    select * into pay from payments where id = new.payment_id;
    if not found or new.membership_id is null or pay.membership_id <> new.membership_id then
      raise exception 'payment_not_in_chat';
    end if;
    new.payment_amount_centavos := pay.amount_centavos;
    new.payment_paid_at := pay.paid_at;
  end if;
  return new;
end $$;

drop trigger if exists messages_before_insert on public.messages;
create trigger messages_before_insert before insert on public.messages
  for each row execute function public.prepare_message();

drop policy if exists msg_read on public.messages;
create policy msg_read on public.messages for select using (can_read_chat(house_id, membership_id));
drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert
  with check (author_id = auth.uid() and can_send_chat(house_id, membership_id));
-- No update or delete policies: messages are never changed or removed by app users.
revoke update, delete on public.messages from anon, authenticated;

drop policy if exists cr_read on public.chat_reads;
create policy cr_read on public.chat_reads for select using (user_id = auth.uid());
revoke insert, update, delete on public.chat_reads from anon, authenticated;

create or replace function public.mark_chat_read(p_house uuid, p_membership uuid default null)
 returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not can_read_chat(p_house, p_membership) then raise exception 'not_allowed'; end if;
  insert into chat_reads (user_id, house_id, membership_id, last_read_at)
  values (auth.uid(), p_house, p_membership, now())
  on conflict (user_id, house_id, (coalesce(membership_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  do update set last_read_at = excluded.last_read_at;
end $$;

-- Every chat the caller has, with the last message and how many messages from others are unread.
create or replace function public.my_chats()
 returns table(house_id uuid, membership_id uuid, house_name text, title text, read_only boolean,
               last_body text, last_at timestamptz, unread int)
 language sql stable security definer set search_path = public
as $$
  with chats as (
    -- landlord: one house chat per owned house
    select b.id as hid, null::uuid as mid, b.name as hname, b.name as ttl, false as ro
      from boarding_houses b where b.landlord_id = auth.uid()
    union all
    -- landlord: one private chat per boarder, also after move-out (read only)
    select b.id, m.id, b.name, p.name, m.status = 'archived'
      from boarding_houses b join memberships m on m.house_id = b.id join profiles p on p.id = m.boarder_id
     where b.landlord_id = auth.uid()
    union all
    -- boarder: house chat while living there
    select b.id, null::uuid, b.name, b.name, false
      from memberships m join boarding_houses b on b.id = m.house_id
     where m.boarder_id = auth.uid() and m.status = 'active'
    union all
    -- boarder: private chat with the landlord, also after move-out (read only)
    select b.id, m.id, b.name, l.name, m.status = 'archived'
      from memberships m join boarding_houses b on b.id = m.house_id join profiles l on l.id = b.landlord_id
     where m.boarder_id = auth.uid()
  )
  select c.hid, c.mid, c.hname, c.ttl, c.ro, lm.body, lm.created_at,
         (select count(*)::int from messages x
           where x.house_id = c.hid and x.membership_id is not distinct from c.mid
             and x.author_id <> auth.uid()
             and x.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz))
  from chats c
  left join chat_reads r
    on r.user_id = auth.uid() and r.house_id = c.hid and r.membership_id is not distinct from c.mid
  left join lateral (
    select x.body, x.created_at from messages x
     where x.house_id = c.hid and x.membership_id is not distinct from c.mid
     order by x.created_at desc limit 1) lm on true
  order by lm.created_at desc nulls last, c.ttl
$$;

-- Live updates: Realtime sends new rows to subscribers who pass msg_read.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- Move the old "Questions about this payment" notes into the private chats, then close the notes.
insert into public.messages (house_id, membership_id, author_id, body, payment_id, created_at)
select m.house_id, m.id, n.author_id, n.body, n.payment_id, n.created_at
from public.payment_notes n
join public.payments p on p.id = n.payment_id
join public.memberships m on m.id = p.membership_id
where not exists (select 1 from public.messages x
                  where x.payment_id = n.payment_id and x.author_id = n.author_id and x.created_at = n.created_at);
drop policy if exists pn_insert on public.payment_notes;

-- Function access (pattern of 012).
revoke execute on function public.can_read_chat(uuid, uuid), public.can_send_chat(uuid, uuid),
  public.mark_chat_read(uuid, uuid), public.my_chats(), public.prepare_message() from public, anon;
grant execute on function public.can_read_chat(uuid, uuid), public.can_send_chat(uuid, uuid),
  public.mark_chat_read(uuid, uuid), public.my_chats() to authenticated;
revoke execute on function public.prepare_message() from authenticated;
grant execute on function public.can_read_chat(uuid, uuid), public.can_send_chat(uuid, uuid),
  public.mark_chat_read(uuid, uuid), public.my_chats(), public.prepare_message() to service_role;
