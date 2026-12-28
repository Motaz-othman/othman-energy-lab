-- Supabase grants new public tables and functions to anon and authenticated by default. Remove those grants: the AI ledger
-- is used only by the server (service role); guests get nothing on bm_projects; signed-in users keep their own projects
-- (row-level security) and the storage-limit helper. Rollback: not needed (restores the intended access only).
revoke all on public.bm_ai_settings, public.bm_ai_reservations, public.bm_ai_counts from anon, authenticated;
revoke execute on function public.bm_ai_reserve(text, text, text, numeric, numeric, numeric, numeric), public.bm_ai_settle(text, numeric),
  public.bm_ai_release(text), public.bm_ai_count(text, text, int) from anon, authenticated, public;
revoke all on public.bm_projects from anon;
revoke execute on function public.bm_projects_guard() from anon, authenticated, public;
revoke execute on function public.bm_storage_used(uuid) from anon, public;
