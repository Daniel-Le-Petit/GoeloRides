create function activity_private.feature_window(p_days integer, p_hide_own boolean, p_hide_bots boolean, cutoff timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  today date := (cutoff at time zone 'Europe/Paris')::date;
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
      where r.created_at >= (start_day::timestamp at time zone 'Europe/Paris') and r.created_at <= cutoff
      union all
      select * from activity_private.feature_archive
      where first_at >= (start_day::timestamp at time zone 'Europe/Paris') and first_at <= cutoff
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
      'offered_visits',(select count(distinct (sid,visit)) from facts where offered is not null),
      'seen_visits',(select count(distinct (sid,visit)) from facts where offered is not null and seen is not null),
      'daily',coalesce((select jsonb_agg(d order by day,feature) from daily d),'[]'::jsonb))
    from measured
  );
end $$;

revoke all on function activity_private.feature_window(integer,boolean,boolean,timestamptz)
  from public,anon,authenticated;

-- Rebuild visits separately so a journey spanning the two windows cannot leak events.
create or replace function activity_private.feature_daily(p_days integer,p_hide_own boolean,p_hide_bots boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  current_data jsonb;
  previous_data jsonb;
  previous_end timestamptz;
begin
  current_data := activity_private.feature_window(p_days,p_hide_own,p_hide_bots,now());
  if p_days <> 365 then
    previous_end := ((now() at time zone 'Europe/Paris') - make_interval(days=>p_days))
      at time zone 'Europe/Paris';
    -- Never infer the contents of a compressed interval across the cutoff.
    if not exists (select from activity_private.feature_archive
                   where first_at<=previous_end and last_at>previous_end) then
      previous_data := activity_private.feature_window(p_days,p_hide_own,p_hide_bots,previous_end);
    end if;
  end if;
  return current_data || jsonb_build_object('previous',previous_data);
end $$;
