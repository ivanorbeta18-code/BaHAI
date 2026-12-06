-- BaHAI 008: "Questions about this payment" - notes between boarder and landlord.
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.
-- (013 makes notes on archived payments read-only.)

create table if not exists public.payment_notes (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles(id),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists payment_notes_payment_idx on public.payment_notes (payment_id, created_at);

alter table public.payment_notes enable row level security;

-- Anyone who can see the payment can read and add notes on it.
drop policy if exists pn_read on public.payment_notes;
create policy pn_read on public.payment_notes for select
  using (exists (select 1 from payments p where p.id = payment_notes.payment_id));
drop policy if exists pn_insert on public.payment_notes;
create policy pn_insert on public.payment_notes for insert
  with check (author_id = auth.uid() and exists (select 1 from payments p where p.id = payment_notes.payment_id));
