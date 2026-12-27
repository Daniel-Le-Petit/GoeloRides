-- Compute on demand so cleanup, corrections and filters always apply.
create schema if not exists activity_private;
revoke all on schema activity_private from public, anon;
grant usage on schema activity_private to authenticated;

create function activity_private.feature_daily(p_days integer, p_hide_own boolean, p_hide_bots boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  today date := (now() at time zone 'Europe/Paris')::date;
  start_day date;
begin
  if caller is null or not exists (
    select 1 from public.profiles where id=caller and role='admin'
  ) then raise exception 'admin required' using errcode='42501'; end if;
  if p_days is null or p_days not in (1,7,30,90,365) then
    raise exception 'invalid period' using errcode='22023';
  end if;
  start_day := case when p_days=365 then (today - interval '12 months')::date + 1
                    else today - p_days + 1 end;
  return (
    with source as (
      select id, created_at as t, event_type, metadata as m,
        nullif(trim(metadata->>'visitor_session_id'),'') as sid,
        coalesce(actor_id::text,metadata->>'actor_id',metadata->>'user_id')=caller::text as mine,
        (metadata->>'user_agent' ~* '(bot\M|crawler|spider|HeadlessChrome|Playwright|Puppeteer|Selenium)'
         or metadata->>'referrer' ~* '^https?://(localhost|127[.]0[.]0[.]1|\[::1\])(:|/|$)'
         or metadata->>'automation'='true' or metadata->>'is_test'='true'
         or metadata->>'is_bot'='true') as automated
      from public.activity_events
      where created_at >= (start_day::timestamp at time zone 'Europe/Paris') and created_at <= now()
    ), gaps as (
      select *, t-lag(t) over (partition by sid order by t,id) as gap
      from source where sid is not null
    ), visits as (
      select *, count(*) filter(where gap >= interval '30 minutes')
        over (partition by sid order by t,id rows unbounded preceding) as visit
      from gaps
    ), classified as (
      select *, bool_or(mine) over w as own_visit, bool_or(automated) over w as bot_visit,
        m->'analytics_version'='1'::jsonb as tracked
      from visits window w as (partition by sid,visit)
    ), events as (
      select sid,visit,t,event_type,tracked,m->>'route_id' as route,
        case when event_type='RIDE_PARTICIPATE_CLICKED' then 'participation'
             when tracked then m->>'feature' end as feature,
        case when event_type='RIDE_PARTICIPATE_CLICKED' and
          (m->>'participation_phase') is distinct from 'result' then 'used'
          when tracked then m->>'analytics_action' end as action,
        m->>'outcome'='error' or (event_type='RIDE_PARTICIPATE_CLICKED'
          and m->>'participation_result'='error') as failed,
        (event_type='RIDE_JOINED' or (event_type='RIDE_PARTICIPATE_CLICKED'
          and m->>'participation_phase'='result' and m->>'participation_result'='joined'))
          and coalesce(m->>'status','') not in ('waiting','waitlist') as joined
      from classified
      where (p_hide_own is false or own_visit is not true)
        and (p_hide_bots is false or bot_visit is not true)
    ), measured as (
      select sid,visit,min(t) as first_at,max(t) as last_at
      from events where tracked group by sid,visit
    ), joins as (
      select sid,visit,route,max(t) as last_join from events where joined
      group by sid,visit,route
    ), facts as (
      select e.sid,e.visit,e.feature,
        min(t) filter(where action='available') as offered,
        min(t) filter(where action='exposed') as seen,
        max(t) filter(where action='used') as used,
        bool_or(failed) as failed,
        bool_or(action='used' and t<last_join) as followed
      from events e join measured using(sid,visit)
      left join joins j on j.sid=e.sid and j.visit=e.visit and (e.route is null or e.route=j.route)
      where e.feature is not null
      group by e.sid,e.visit,e.feature
    ), daily as (
      -- Assign each feature once, on its first availability, even across midnight.
      select (offered at time zone 'Europe/Paris')::date as day,feature,
        count(*) as eligible, count(seen) as seen, count(used) as used,
        count(*) filter(where used>seen) as after_seen,
        count(*) filter(where seen is null) as unseen,
        count(*) filter(where seen is not null and used is null) as without_use,
        count(*) filter(where failed) as errors, count(*) filter(where followed) as followed
      from facts where offered is not null group by 1,2
    ), coverage as (
      select (t at time zone 'Europe/Paris')::date as day,min(t) as first_at,max(t) as last_at
      from events where tracked group by 1
    )
    select jsonb_build_object('start',start_day,'end',today,
      'first',(select min(first_at) from coverage),'last',(select max(last_at) from coverage),
      'days',(select count(*) from coverage),'visits',count(*),'browsers',count(distinct sid),
      'daily',coalesce((select jsonb_agg(d order by day,feature) from daily d),'[]'::jsonb))
    from measured
  );
end $$;
revoke all on function activity_private.feature_daily(integer,boolean,boolean) from public,anon;
grant execute on function activity_private.feature_daily(integer,boolean,boolean) to authenticated;

create function public.admin_feature_daily(p_days integer,p_hide_own boolean,p_hide_bots boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select activity_private.feature_daily(p_days,p_hide_own,p_hide_bots)
$$;
revoke all on function public.admin_feature_daily(integer,boolean,boolean) from public,anon;
grant execute on function public.admin_feature_daily(integer,boolean,boolean) to authenticated;
