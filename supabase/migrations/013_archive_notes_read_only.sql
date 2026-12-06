-- BaHAI 013: notes on moved-out boarders' payments are read-only for the landlord.
-- Before: notes followed read access, so a landlord with an archive grant could add notes.
-- Now: a boarder may note their own payments (also after moving out); a landlord only payments
-- of current boarders. Tested 2026-12-07 (5 cases, in a rolled-back transaction).

drop policy if exists pn_insert on public.payment_notes;
create policy pn_insert on public.payment_notes for insert with check (
  author_id = auth.uid() and exists (
    select 1 from payments p join memberships m on m.id = p.membership_id
    where p.id = payment_notes.payment_id
      and (m.boarder_id = auth.uid() or (m.status = 'active' and owns_house(m.house_id)))));
