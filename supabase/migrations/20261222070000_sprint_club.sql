create schema if not exists sprint_private;
revoke all on schema sprint_private from public,anon;
grant usage on schema sprint_private to authenticated;

create table sprint_private.riders (
 rider uuid primary key references auth.users(id) on delete cascade,
 points bigint not null default 0,
 races int not null default 0,
 ticket uuid, started timestamptz, difficulty int
);
alter table sprint_private.riders enable row level security;
revoke all on sprint_private.riders from public,anon,authenticated;

-- Only the session owner can start or settle their single outstanding race.
create function sprint_private.club(action text, difficulty_id int, race_id uuid, place_no int, stars int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 nickname text;
 entry sprint_private.riders;
 result jsonb;
 earned int;
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'login required'; end if;
 select trim(p.pseudo) into nickname from public.profiles p where p.id=uid;
 if coalesce(nickname,'')='' or nickname like '%@%' then return jsonb_build_object('needs_profile',true); end if;
 if action='start' then
  if difficulty_id is null or difficulty_id not between 0 and 2 then raise exception 'difficulty'; end if;
  insert into sprint_private.riders(rider,started,ticket,difficulty)
  values(uid,now(),gen_random_uuid(),difficulty_id)
  on conflict(rider) do update set started=now(),ticket=excluded.ticket,difficulty=excluded.difficulty
  returning * into entry;
  return jsonb_build_object('ticket',entry.ticket);
 elsif action='finish' then
  select * into entry from sprint_private.riders where rider=uid for update;
  if race_id is null or entry.ticket is distinct from race_id or
     now()-entry.started < interval '11 seconds' or now()-entry.started > interval '2 hours'
     or place_no is null or place_no not between 1 and 8 or stars is null or stars not between 0 and 53
     or stars > 1+floor((extract(epoch from now()-entry.started)*(array[66,84,102])[entry.difficulty+1]/3.6-22)/(array[23,20,18])[entry.difficulty+1])
  then raise exception 'invalid race'; end if;
  earned:=((array[500,350,250,180,120,80,40,20])[place_no]+50*stars)*(entry.difficulty+1);
  update sprint_private.riders set points=points+earned,races=races+1,ticket=null where rider=uid;
 elsif action is distinct from 'board' then raise exception 'action'; end if;
 select jsonb_agg(to_jsonb(t) order by t.pos,t.name) into result from (
  select trim(p.pseudo) as name,r.points,r.races,r.rider=uid as me,rank() over(order by r.points desc) as pos
  from sprint_private.riders r join public.profiles p on p.id=r.rider
  where r.races>0 and trim(p.pseudo)<>'' and p.pseudo not like '%@%'
 ) t;
 return jsonb_build_object('name',nickname,'rows',coalesce(result,'[]'::jsonb));
end $$;
revoke all on function sprint_private.club from public, anon;
grant execute on function sprint_private.club to authenticated;
create function public.sprint_club(action text default 'board',difficulty_id int default null,race_id uuid default null,place_no int default null,stars int default null)
returns jsonb language sql security invoker set search_path='' as $$
 select sprint_private.club(action,difficulty_id,race_id,place_no,stars)
$$;
revoke all on function public.sprint_club from public,anon;
grant execute on function public.sprint_club to authenticated;
