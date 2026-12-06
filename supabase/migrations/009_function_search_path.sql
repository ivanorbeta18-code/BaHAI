-- BaHAI 009: pin search_path on 001's helper functions (Supabase security advisor).
-- Reconstructed on 2026-12-07 from the live database. Safe to re-run.

alter function public.is_admin() set search_path = public;
alter function public.owns_house(uuid) set search_path = public;
alter function public.log_amendment() set search_path = public;
