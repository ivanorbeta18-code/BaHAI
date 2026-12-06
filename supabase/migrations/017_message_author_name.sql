-- BaHAI 017: show who wrote each chat message.
-- Boarders cannot read other boarders' profiles (Feature 001 isolation), so the sender's name is copied
-- onto the message when it is saved. Names of moved-out boarders stay readable in the history this way.

alter table public.messages add column if not exists author_name text;

create or replace function public.prepare_message()
 returns trigger language plpgsql security definer set search_path = public
as $$
declare pay payments%rowtype;
begin
  if auth.uid() is not null then new.author_id := auth.uid(); end if;
  select name into new.author_name from profiles where id = new.author_id;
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

update public.messages m set author_name = p.name
  from public.profiles p where p.id = m.author_id and m.author_name is null;
