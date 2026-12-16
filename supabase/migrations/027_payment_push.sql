-- BaHAI 027: one push per recorded payment.
--
-- Bug: when a landlord recorded a payment, the boarder got no alert, so they didn't know a receipt
-- was waiting for them to confirm. Chat messages and amount corrections already send a push.
--
-- Fix: the landlord's app asks the backend (/api/notify/payment) to push the boarder right after
-- record_payment. This table lets the backend send that push once per payment: the backend inserts
-- the payment's id before it sends, and a second insert for the same payment fails.
-- Only the backend (service role) reads or writes it. Safe to re-run.

create table if not exists public.payment_pushes (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.payment_pushes enable row level security;
revoke all on public.payment_pushes from anon, authenticated;
