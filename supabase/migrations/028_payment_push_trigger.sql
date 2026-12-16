-- BaHAI 028: the database asks for the payment push, so every app version sends it.
--
-- Bug (after 027): the payment push was asked for by the landlord's app right after record_payment.
-- A landlord on an older APK, or on the web app in a tab opened before the update, never asked,
-- so the boarder got no alert (seen Dec 17 with the web app on a computer).
--
-- Fix: after a payment row is added, the database itself posts the payment's id to the backend
-- (/api/notify/payment) with pg_net. The post goes out only after the payment is saved.
-- Only real recordings count: the payment is pending, dated in the last 5 minutes and recorded by
-- the person who is signed in (the sample receipts of the test codes are dated days earlier).
-- The backend still checks everything itself and sends at most one push per payment (027),
-- so the app's own request (if any) and this one never send twice. Safe to re-run.

create extension if not exists pg_net with schema extensions;

create or replace function public.ask_payment_push()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.status = 'pending'
     and new.paid_at > now() - interval '5 minutes'
     and auth.uid() is not null
     and new.recorded_by = auth.uid() then
    begin
      perform net.http_post(
        url := 'https://bahai-backend.vercel.app/api/notify/payment',
        body := jsonb_build_object('paymentId', new.id),
        headers := '{"Content-Type": "application/json"}'::jsonb
      );
    exception when others then
      null; -- an alert must never stop a payment from being saved
    end;
  end if;
  return new;
end $function$;

revoke all on function public.ask_payment_push() from public, anon, authenticated;

drop trigger if exists payments_ask_push on public.payments;
create trigger payments_ask_push after insert on public.payments
  for each row execute function public.ask_payment_push();
