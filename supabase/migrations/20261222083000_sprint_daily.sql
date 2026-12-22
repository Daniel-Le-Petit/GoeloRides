create table sprint_private.daily (
 day date not null, player text not null, label text not null,
 ticket uuid, started timestamptz, best_ms int, attempts int not null default 0,
 primary key(day,player)
);
alter table sprint_private.daily enable row level security;
revoke all on sprint_private.daily from public,anon,authenticated;

create function sprint_private.challenge(action text,alias_name text,device_key uuid,race_id uuid,place_no int,stars int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 today date:=(now() at time zone 'Europe/Paris')::date;
 nick text;
 ident text;
 response jsonb;
 ranked jsonb;
 elapsed int;
begin
 if auth.uid() is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
  select trim(p.pseudo) into nick from public.profiles p where p.id=auth.uid() and trim(p.pseudo)<>'' and p.pseudo not like '%@%';
 end if;
 ident:=case when nick is not null then 'u:'||auth.uid()::text
  else 'g:'||encode(sha256(uuid_send(device_key)||convert_to(lower(trim(alias_name)),'UTF8')),'hex') end;
 if action='start' then
  response:=sprint_private.open_race('start',1,null,null,null,alias_name,device_key);
  insert into sprint_private.daily(day,player,label,ticket,started)
  values(today,ident,coalesce(nick,trim(alias_name)),(response->>'ticket')::uuid,clock_timestamp())
  on conflict(day,player) do update set label=excluded.label,ticket=excluded.ticket,started=excluded.started;
  return response||jsonb_build_object('day',today);
 elsif action='finish' then
  select day,round(extract(epoch from (clock_timestamp()-started))*1000)::int into today,elapsed
    from sprint_private.daily where player=ident and ticket=race_id for update;
  if elapsed is null or elapsed<21000 or elapsed>7200000 or stars not between 0 and 24 then raise exception 'invalid challenge'; end if;
  response:=sprint_private.open_race('finish',1,race_id,place_no,stars,alias_name,device_key);
  update sprint_private.daily set ticket=null,best_ms=least(best_ms,elapsed),attempts=attempts+1 where day=today and player=ident;
 elsif action='board' then
  response:='{}'::jsonb;
 else raise exception 'action'; end if;
 select jsonb_agg(to_jsonb(r) order by r.pos,r.name) into ranked from (
  select label as name,best_ms,attempts,coalesce(player=ident,false) as me,rank() over(order by best_ms) as pos
  from sprint_private.daily where day=today and best_ms is not null
 ) r;
 return response||jsonb_build_object('day',today,'elapsed',elapsed,'daily',coalesce(ranked,'[]'::jsonb));
end $$;
revoke all on function sprint_private.challenge from public;
grant execute on function sprint_private.challenge to anon,authenticated;
create function public.sprint_daily(action text default 'board',alias_name text default null,device_key uuid default null,race_id uuid default null,place_no int default null,stars int default null)
returns jsonb language sql security invoker set search_path='' as $$
 select sprint_private.challenge(action,alias_name,device_key,race_id,place_no,stars)
$$;
revoke all on function public.sprint_daily from public;
grant execute on function public.sprint_daily to anon,authenticated;
