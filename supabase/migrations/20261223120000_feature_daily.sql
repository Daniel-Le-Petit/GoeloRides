-- Compute on demand so cleanup, corrections and filters always apply.
create schema if not exists activity_private;
revoke all on schema activity_private from public, anon;
grant usage on schema activity_private to authenticated;

-- Only cleanup writes these reduced measurements. No raw metadata or public grants.
create table activity_private.feature_archive (
  first_at timestamptz not null, last_at timestamptz not null,
  sid bytea not null, account bytea, automated boolean, tracked boolean,
  feature text, action text, route bytea, failed boolean, joined boolean
);
alter table activity_private.feature_archive enable row level security;
revoke all on activity_private.feature_archive from public, anon, authenticated;
create index feature_archive_time on activity_private.feature_archive(first_at);

-- Both branches use the same projection. Keep timestamps for session boundaries.
create function activity_private.feature_point(
  stamp timestamptz, actor uuid, kind text, m jsonb
) returns activity_private.feature_archive language sql immutable set search_path='' as $$
  select stamp,stamp,
    sha256(convert_to(nullif(trim(m->>'visitor_session_id'),''),'UTF8')),
    sha256(convert_to(coalesce(actor::text,m->>'actor_id',m->>'user_id'),'UTF8')),
    (m->>'user_agent' ~* '(bot\M|crawler|spider|HeadlessChrome|Playwright|Puppeteer|Selenium)'
      or m->>'referrer' ~* '^https?://(localhost|127[.]0[.]0[.]1|\[::1\])(:|/|$)'
      or m->>'automation'='true' or m->>'is_test'='true' or m->>'is_bot'='true'),
    m->'analytics_version'='1'::jsonb,
    case when kind='RIDE_PARTICIPATE_CLICKED' then 'participation'
      when m->'analytics_version'='1'::jsonb and m->>'feature' in (
        'cafe','sprint','sprint_start','profile','my_rides','create_ride','cafe_discussions',
        'cafe_terrace','cafe_rides','cafe_alerts','cafe_me','upcoming','participation','polls',
        'level','gpx','map','messenger','participants','groups','practical','album','album_to_rides'
      ) then m->>'feature' end,
    case when kind='RIDE_PARTICIPATE_CLICKED' and
        (m->>'participation_phase') is distinct from 'result' then 'used'
      when m->'analytics_version'='1'::jsonb and m->>'analytics_action' in
        ('used','available','exposed') then m->>'analytics_action' end,
    sha256(convert_to(m->>'route_id','UTF8')),
    m->>'outcome'='error' or (kind='RIDE_PARTICIPATE_CLICKED' and m->>'participation_result'='error'),
    (kind='RIDE_JOINED' or (kind='RIDE_PARTICIPATE_CLICKED'
      and m->>'participation_phase'='result' and m->>'participation_result'='joined'))
      and coalesce(m->>'status','') not in ('waiting','waitlist')
$$;
revoke all on function activity_private.feature_point(timestamptz,uuid,text,jsonb)
  from public,anon,authenticated;

-- The existing manual cleanup is the only transfer path. DELETE RETURNING and
-- archiving are atomic. An error rolls back both operations.
create or replace function public.activity_admin_cleanup()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  daniel uuid;
  cutoff timestamptz := now()-interval '7 days';
  horizon timestamptz := (((now() at time zone 'Europe/Paris')::date
    - interval '12 months') + interval '1 day') at time zone 'Europe/Paris';
  n_old integer;
  n_daniel integer;
begin
  if auth.uid() is null or public._goelo_caller_is_admin() is not true then
    raise exception 'forbidden' using errcode='42501';
  end if;
  select id into daniel from public.profiles where pseudo='Daniel' limit 1;
  delete from activity_private.feature_archive where first_at<horizon;
  with removed as (
    delete from public.activity_events where created_at<cutoff or actor_id=daniel
    returning created_at,actor_id,event_type,metadata
  ), archived as (
    insert into activity_private.feature_archive
    select min(first_at),max(last_at),sid,account,automated,tracked,feature,action,route,failed,joined
    from removed r cross join lateral activity_private.feature_point(
      r.created_at,r.actor_id,r.event_type,r.metadata) p
    where r.created_at>=horizon and sid is not null
    group by date_bin(interval '15 minutes',first_at,timestamptz '2000-01-01 00:00+00'),
      sid,account,automated,tracked,feature,action,route,failed,joined
  )
  select count(*) filter(where created_at<cutoff),count(*) filter(where created_at>=cutoff)
    into n_old,n_daniel from removed;
  return jsonb_build_object('ok',true,'deleted_old',n_old,'deleted_daniel',n_daniel,
    'deleted_total',n_old+n_daniel,'cutoff_date',cutoff,'daniel_user_id',daniel);
end $$;
revoke all on function public.activity_admin_cleanup() from public,anon;
grant execute on function public.activity_admin_cleanup() to authenticated;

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
      select p.* from public.activity_events r
      cross join lateral activity_private.feature_point(
        r.created_at,r.actor_id,r.event_type,r.metadata) p
      where r.created_at >= (start_day::timestamp at time zone 'Europe/Paris') and r.created_at <= now()
      union all
      select * from activity_private.feature_archive
      where first_at >= (start_day::timestamp at time zone 'Europe/Paris') and first_at <= now()
    ), points as (
      -- A bucket is shorter than the inactivity threshold. Its two endpoints
      -- preserve gaps, first visibility, last use and first use before a join.
      select p.*,x.t, account=sha256(convert_to(caller::text,'UTF8')) as mine
      from source p cross join lateral (
        select first_at as t union all select last_at where last_at<>first_at
      ) x where sid is not null
    ), gaps as (
      select *, t-lag(t) over (partition by sid order by t) as gap from points
    ), visits as (
      select *, count(*) filter(where gap >= interval '30 minutes')
        over (partition by sid order by t) as visit
      from gaps
    ), classified as (
      select *, bool_or(mine) over w as own_visit, bool_or(automated) over w as bot_visit
      from visits window w as (partition by sid,visit)
    ), events as (
      select sid,visit,t,tracked,route,feature,action,failed,joined from classified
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
