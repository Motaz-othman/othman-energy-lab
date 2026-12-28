-- Building Model AI ledger: separate from OEnergy Studio's ai_reservations / ai_usage (Studio's ceiling is not charged).
-- Proposed for the shared Supabase project; NOT applied. Additive: creates new objects only, changes nothing of Studio's.
-- Rollback: drop function bm_ai_reserve, bm_ai_settle, bm_ai_release, bm_ai_count; drop table bm_ai_reservations, bm_ai_counts, bm_ai_settings;
create table if not exists bm_ai_settings (id int primary key default 1 check (id = 1), killed boolean not null default true,
  product_month_usd numeric not null default 200, other_committed_usd numeric not null default 0 check (other_committed_usd between 0 and 200), updated_at timestamptz not null default now());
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
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare since timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc'; s bm_ai_settings; used numeric; r bm_ai_reservations;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9:#._-]{8,120}$' then return jsonb_build_object('ok', false, 'error', 'key'); end if;
  if p_user is null or p_project is null or p_request_cap is null or p_user_month is null or p_project_month is null
    or p_max is null or p_max <= 0 or p_max > 200 then return jsonb_build_object('ok', false, 'error', 'estimate'); end if;
  perform pg_advisory_xact_lock(hashtext('bm_ai_reserve'));
  select * into r from bm_ai_reservations where key = p_key;
  if found then return jsonb_build_object('ok', r.status <> 'released', 'duplicate', true, 'status', r.status); end if;
  select * into s from bm_ai_settings where id = 1;
  if s.killed is distinct from false then return jsonb_build_object('ok', false, 'error', 'ai-switched-off'); end if;
  if p_max > p_request_cap then return jsonb_build_object('ok', false, 'error', 'request-cap'); end if;
  select coalesce(sum(case status when 'open' then max_usd when 'settled' then coalesce(actual_usd, max_usd) else 0 end), 0) into used from bm_ai_reservations where (created_at >= since or status = 'open');
  if used + s.other_committed_usd + p_max > least(s.product_month_usd, 200) then return jsonb_build_object('ok', false, 'error', 'product-month-cap'); end if;
  select coalesce(sum(case status when 'open' then max_usd when 'settled' then coalesce(actual_usd, max_usd) else 0 end), 0) into used from bm_ai_reservations where (created_at >= since or status = 'open') and user_id = p_user;
  if used + p_max > p_user_month then return jsonb_build_object('ok', false, 'error', 'user-month-cap'); end if;
  select coalesce(sum(case status when 'open' then max_usd when 'settled' then coalesce(actual_usd, max_usd) else 0 end), 0) into used from bm_ai_reservations where (created_at >= since or status = 'open') and project_id = p_project;
  if used + p_max > p_project_month then return jsonb_build_object('ok', false, 'error', 'project-month-cap'); end if;
  insert into bm_ai_reservations (key, user_id, project_id, max_usd) values (p_key, p_user, p_project, p_max);
  return jsonb_build_object('ok', true);
end $$;
-- settle once: a second settle of the same key changes nothing
create or replace function bm_ai_settle(p_key text, p_actual numeric) returns void language sql security definer set search_path = pg_catalog, public, pg_temp as $$
  update bm_ai_reservations set status = 'settled', actual_usd = p_actual, settled_at = now() where key = p_key and status = 'open' and p_actual between 0 and max_usd; $$;
create or replace function bm_ai_release(p_key text) returns void language sql security definer set search_path = pg_catalog, public, pg_temp as $$
  update bm_ai_reservations set status = 'released', settled_at = now() where key = p_key and status = 'open'; $$;
-- daily allowance: counts and checks in one statement
create or replace function bm_ai_count(p_user text, p_kind text, p_limit int) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v int;
begin
  insert into bm_ai_counts (user_id, kind, day, n) values (p_user, p_kind, (now() at time zone 'utc')::date, 1)
    on conflict (user_id, kind, day) do update set n = bm_ai_counts.n + 1 where bm_ai_counts.n < p_limit returning n into v;
  return jsonb_build_object('ok', v is not null, 'n', v);
end $$;
revoke all on function bm_ai_reserve, bm_ai_settle, bm_ai_release, bm_ai_count from public;

-- Only this entry point is used by the controller. The trusted backend supplies
-- the session tier and stable opaque IDs. No drawing content is persisted.
alter table bm_ai_settings add column if not exists verified_month date;
alter table bm_ai_settings add column if not exists day_usd numeric not null default 10;
alter table bm_ai_reservations add column if not exists workflow text;
alter table bm_ai_reservations add column if not exists kind text;
alter table bm_ai_reservations add column if not exists credits int not null default 0;
create index if not exists bm_ai_workflow on bm_ai_reservations(workflow);

create or replace function bm_ai_admit(p_key text, p_user text, p_project text, p_max numeric,
  p_request numeric, p_user_month numeric, p_project_month numeric, p_kind text, p_tier text, p_credits int)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  s bm_ai_settings; r bm_ai_reservations; decision jsonb;
  w text := split_part(p_key,'#',1);
  first_call boolean := split_part(p_key,'#',2) = '0';
  today timestamptz; since timestamptz; quota int;
begin
  perform pg_advisory_xact_lock(hashtext('bm_ai_reserve'));
  today := date_trunc('day',now(),'UTC');
  since := date_trunc('month',now(),'UTC');
  select * into s from bm_ai_settings where id=1 for update;
  if s.killed is distinct from false or s.verified_month is distinct from (since at time zone 'UTC')::date
    or s.other_committed_usd not between 0 and 200 or s.day_usd not between 0 and 200 then
    return '{"ok":false,"error":"unverified-budget"}';
  end if;
  if (p_key ~ '^[A-Za-z0-9:._-]{6,116}#([0-9]|1[01])$' and length(p_user)>0 and length(p_project)>0
    and p_kind in ('quick','advanced') and p_tier in ('guest','registered')
    and (p_tier='registered' or p_kind='quick')
    and p_credits between 0 and 500 and (first_call or p_credits=0)
    and p_request between 0 and 200 and p_user_month between 0 and 200 and p_project_month between 0 and 200) is not true then
    return '{"ok":false,"error":"invalid-request"}';
  end if;
  if exists(select 1 from bm_ai_reservations where key=p_key) then
    return '{"ok":false,"error":"duplicate"}';
  end if;
  if not first_call then
    select * into r from bm_ai_reservations where key=w||'#'||(split_part(p_key,'#',2)::int-1)::text;
    if not found or r.workflow is distinct from w or r.user_id<>p_user or r.project_id<>p_project
      or r.kind is distinct from p_kind or r.status<>'settled' or r.created_at<today then
      return '{"ok":false,"error":"workflow"}';
    end if;
  end if;
  quota := case when p_tier='guest' then 10 when p_kind='advanced' then 5 else 100 end;
  if first_call and (select count(*) from bm_ai_reservations where user_id=p_user and kind=p_kind
    and created_at>=today and key like '%#0') >= quota then return '{"ok":false,"error":"daily-allowance"}'; end if;
  if (select coalesce(sum(credits),0) from bm_ai_reservations where user_id=p_user and created_at>=since)
    + p_credits > 500 then return '{"ok":false,"error":"monthly-credits"}'; end if;
  if (select count(*) from bm_ai_reservations where status='open' and user_id=p_user)>=2
    or (select count(*) from bm_ai_reservations where status='open')>=12
    or (select count(*) from bm_ai_reservations where user_id=p_user and created_at>now()-interval '1 minute')>=30
    then return '{"ok":false,"error":"busy"}'; end if;
  if (select coalesce(sum(coalesce(actual_usd,max_usd)),0) from bm_ai_reservations
    where status='open' or (created_at>=today and status='settled')) + p_max > s.day_usd
    then return '{"ok":false,"error":"day-cap"}'; end if;
  select bm_ai_reserve(p_key,p_user,p_project,p_max,
    p_request-(select coalesce(sum(actual_usd),0) from bm_ai_reservations where workflow=w),
    p_user_month,p_project_month) into decision;
  if decision->>'ok'='true' and not (decision ? 'duplicate') then
    update bm_ai_reservations set workflow=w,kind=p_kind,credits=p_credits where key=p_key;
  end if;
  return decision;
end $$;
revoke all on function bm_ai_admit from public;
