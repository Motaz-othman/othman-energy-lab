-- Reverts 9001: the admission function exactly as in 0004_bm_admission.sql, and the override table removed.
begin;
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
revoke execute on function public.bm_ai_admit from anon, authenticated;
grant execute on function public.bm_ai_admit, public.bm_ai_settle, public.bm_ai_release to service_role;
drop table if exists bm_ai_test_override;
commit;
