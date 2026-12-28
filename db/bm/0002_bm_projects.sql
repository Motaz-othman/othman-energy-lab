-- Building Model cloud projects in the shared Supabase project (applied 2026-12-28 after a logical backup; Studio's sign-in and accounts are reused; Studio's own
-- tables, buckets and policies are not changed). Additive. Rollback: drop table public.bm_projects cascade;
-- drop function public.bm_projects_guard, public.bm_storage_used; delete the bm-projects bucket and its policies.
-- What is saved: the processed engineering model (.oelbm); original drawings only when the user ticks
-- "Include original drawings in cloud storage". Limits per user: 5 projects, 250 MB in total.
create table if not exists public.bm_projects (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null default 'Building model' check (length(name) between 1 and 120),
  version int not null default 1 check (version >= 1),            -- optimistic concurrency: each save sends version = old + 1
  model_bytes bigint not null default 0 check (model_bytes >= 0),
  originals_bytes bigint not null default 0 check (originals_bytes >= 0),
  include_originals boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists bm_projects_owner on public.bm_projects (owner);
alter table public.bm_projects enable row level security;
create policy "bm own projects: read" on public.bm_projects for select to authenticated using (auth.uid() = owner);
create policy "bm own projects: create" on public.bm_projects for insert to authenticated with check (auth.uid() = owner);
create policy "bm own projects: change" on public.bm_projects for update to authenticated using (auth.uid() = owner) with check (auth.uid() = owner);
create policy "bm own projects: delete" on public.bm_projects for delete to authenticated using (auth.uid() = owner);
grant select, insert, update, delete on public.bm_projects to authenticated;

-- limits and stale saves, checked in the database (one decision per user at a time)
create or replace function public.bm_projects_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; total bigint;
begin
  if tg_op = 'UPDATE' then
    if new.owner <> old.owner or new.id <> old.id then raise exception 'bm-owner-fixed'; end if;
    if new.version <> old.version + 1 then raise exception 'bm-stale-save' using errcode = '40001'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('bm_projects:' || new.owner::text));
  select count(*), coalesce(sum(model_bytes + originals_bytes), 0) into n, total from public.bm_projects where owner = new.owner and id <> new.id;
  if tg_op = 'INSERT' and n >= 5 then raise exception 'bm-quota-projects'; end if;
  if total + new.model_bytes + new.originals_bytes > 250000000 then raise exception 'bm-quota-storage'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists bm_projects_guard on public.bm_projects;
create trigger bm_projects_guard before insert or update on public.bm_projects for each row execute function public.bm_projects_guard();

-- files: private bucket, <user id>/<project id>/...; a user writes only into a project of their own, and not past 250 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bm-projects', 'bm-projects', false, 250000000, null) on conflict (id) do nothing;
create or replace function public.bm_storage_used(p_user uuid) returns bigint language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id = 'bm-projects' and (storage.foldername(name))[1] = p_user::text $$;
revoke all on function public.bm_storage_used(uuid) from public, anon;
grant execute on function public.bm_storage_used(uuid) to authenticated;
create policy "bm own files: read" on storage.objects for select to authenticated using (bucket_id = 'bm-projects' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bm own files: upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'bm-projects' and (storage.foldername(name))[1] = auth.uid()::text
  and exists (select 1 from public.bm_projects p where p.owner = auth.uid() and p.id::text = (storage.foldername(objects.name))[2])   -- objects.name: bm_projects also has a name column
  and public.bm_storage_used(auth.uid()) + coalesce((objects.metadata->>'size')::bigint, 0) <= 250000000);   -- includes the new file when its size is known
create policy "bm own files: replace" on storage.objects for update to authenticated using (bucket_id = 'bm-projects' and (storage.foldername(name))[1] = auth.uid()::text) with check (bucket_id = 'bm-projects' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bm own files: delete" on storage.objects for delete to authenticated using (bucket_id = 'bm-projects' and (storage.foldername(name))[1] = auth.uid()::text);
