-- Building Model AI ledger: separate from OEnergy Studio's ai_reservations / ai_usage (Studio's ceiling is not charged).
-- Applied to the shared Supabase project (oenergy-studio-db) 2026-12-28 after a logical backup. Additive: creates new objects only, changes nothing of Studio's.
-- Rollback: drop function bm_ai_reserve, bm_ai_settle, bm_ai_release, bm_ai_count; drop table bm_ai_reservations, bm_ai_counts, bm_ai_settings;
create table if not exists bm_ai_settings (id int primary key default 1 check (id = 1), killed boolean not null default true,
  product_month_usd numeric not null default 200, other_committed_usd numeric not null default 0, updated_at timestamptz not null default now());
insert into bm_ai_settings (id) values (1) on conflict do nothing;   -- starts switched OFF
create table if not exists bm_ai_reservations (
  key text primary key check (key ~ '^[A-Za-z0-9:#._-]{8,120}$'),
  user_id text not null, project_id text not null,
  max_usd numeric not null check (max_usd > 0), actual_usd numeric check (actual_usd >= 0),
  status text not null default 'open' check (status in ('open', 'settled', 'released')),
  created_at timestamptz not null default now(), settled_at timestamptz);
create index if not exists bm_ai_res_month on bm_ai_reservations (created_at);
create table if not exists bm_ai_counts (user_id text not null, kind text not null check (kind in ('quick', 'advanced')), day date not null, n int not null default 0, primary key (user_id, kind, day));
-- no direct access from browsers: only the server (service role) calls the functions below
alter table bm_ai_settings enable row level security; alter table bm_ai_reservations enable row level security; alter table bm_ai_counts enable row level security;

-- atomic check-and-reserve: open reservations count at their worst case, settled at actual; one decision at a time
create or replace function bm_ai_reserve(p_key text, p_user text, p_project text, p_max numeric, p_request_cap numeric, p_user_month numeric, p_project_month numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare since timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc'; s bm_ai_settings; used numeric; r bm_ai_reservations;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9:#._-]{8,120}$' then return jsonb_build_object('ok', false, 'error', 'key'); end if;
  if p_max is null or p_max <= 0 then return jsonb_build_object('ok', false, 'error', 'estimate'); end if;
  perform pg_advisory_xact_lock(hashtext('bm_ai_reserve'));
  select * into r from bm_ai_reservations where key = p_key;
  if found then return jsonb_build_object('ok', r.status <> 'released', 'duplicate', true, 'status', r.status); end if;
  select * into s from bm_ai_settings where id = 1;
  if s.killed then return jsonb_build_object('ok', false, 'error', 'ai-switched-off'); end if;
  if p_max > p_request_cap then return jsonb_build_object('ok', false, 'error', 'request-cap'); end if;
  select coalesce(sum(case status when 'open' then max_usd when 'settled' then coalesce(actual_usd, max_usd) else 0 end), 0) into used from bm_ai_reservations where created_at >= since;
  if used + s.other_committed_usd + p_max > s.product_month_usd then return jsonb_build_object('ok', false, 'error', 'product-month-cap'); end if;
  select coalesce(sum(case status when 'open' then max_usd when 'settled' then coalesce(actual_usd, max_usd) else 0 end), 0) into used from bm_ai_reservations where created_at >= since and user_id = p_user;
  if used + p_max > p_user_month then return jsonb_build_object('ok', false, 'error', 'user-month-cap'); end if;
  select coalesce(sum(case status when 'open' then max_usd when 'settled' then coalesce(actual_usd, max_usd) else 0 end), 0) into used from bm_ai_reservations where created_at >= since and project_id = p_project;
  if used + p_max > p_project_month then return jsonb_build_object('ok', false, 'error', 'project-month-cap'); end if;
  insert into bm_ai_reservations (key, user_id, project_id, max_usd) values (p_key, p_user, p_project, p_max);
  return jsonb_build_object('ok', true);
end $$;
-- settle once: a second settle of the same key changes nothing
create or replace function bm_ai_settle(p_key text, p_actual numeric) returns void language sql security definer set search_path = public as $$
  update bm_ai_reservations set status = 'settled', actual_usd = greatest(0, p_actual), settled_at = now() where key = p_key and status = 'open'; $$;
create or replace function bm_ai_release(p_key text) returns void language sql security definer set search_path = public as $$
  update bm_ai_reservations set status = 'released', settled_at = now() where key = p_key and status = 'open'; $$;
-- daily allowance: counts and checks in one statement
create or replace function bm_ai_count(p_user text, p_kind text, p_limit int) returns jsonb language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into bm_ai_counts (user_id, kind, day, n) values (p_user, p_kind, (now() at time zone 'utc')::date, 1)
    on conflict (user_id, kind, day) do update set n = bm_ai_counts.n + 1 where bm_ai_counts.n < p_limit returning n into v;
  return jsonb_build_object('ok', v is not null, 'n', v);
end $$;
revoke all on function bm_ai_reserve, bm_ai_settle, bm_ai_release, bm_ai_count from public;
