-- Pending. Restrict project table privileges to the four operations controlled by RLS.
begin;
revoke all on public.bm_projects from authenticated;
grant select, insert, update, delete on public.bm_projects to authenticated;
alter function public.bm_projects_guard() set search_path=pg_catalog, public, pg_temp;
create or replace function public.bm_storage_used(p_user uuid) returns bigint
language sql stable security definer set search_path=pg_catalog, public, storage, pg_temp as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects
    where p_user=auth.uid() and bucket_id='bm-projects' and (storage.foldername(name))[1]=p_user::text
$$;
commit;
