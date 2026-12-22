create table sprint_private.guests (
 handle text primary key, label text not null, owner_hash bytea not null,
 points bigint not null default 0, races int not null default 0,
 ticket uuid, started timestamptz, difficulty int
);
alter table sprint_private.guests enable row level security;
revoke all on sprint_private.guests from public,anon,authenticated;
grant usage on schema sprint_private to anon;

create function sprint_private.open_race(action text,difficulty_id int,race_id uuid,place_no int,stars int,alias_name text,device_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 nickname text;
 guest_name text:=trim(alias_name);
 ident text:=lower(guest_name);
 proof bytea:=sha256(uuid_send(device_key));
 entry sprint_private.guests;
 result jsonb;
 earned int;
begin
 if uid is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
  select trim(p.pseudo) into nickname from public.profiles p where p.id=uid and trim(p.pseudo)<>'' and p.pseudo not like '%@%';
 end if;
 if nickname is not null then
  if action<>'board' then
   result:=sprint_private.club(action,difficulty_id,race_id,place_no,stars);
   if action='start' then return result; end if;
  end if;
 elsif action in ('start','finish') then
  if proof is null or guest_name is null or length(guest_name) not between 1 and 24
     or guest_name ~ '[[:cntrl:]@<>]' then raise exception 'invalid_alias'; end if;
  if action='start' then
   if difficulty_id is null or difficulty_id not between 0 and 2 then raise exception 'difficulty'; end if;
   if exists(select from sprint_private.riders r join public.profiles p on p.id=r.rider where lower(trim(p.pseudo))=ident and r.races>0)
    then raise exception 'alias_taken'; end if;
   insert into sprint_private.guests(handle,label,owner_hash,ticket,started,difficulty)
    values(ident,guest_name,proof,gen_random_uuid(),now(),difficulty_id)
    on conflict(handle) do update set ticket=excluded.ticket,started=now(),difficulty=excluded.difficulty,owner_hash=excluded.owner_hash,label=excluded.label
    where guests.owner_hash=proof or (guests.races=0 and guests.started<now()-interval '2 hours')
    returning * into entry;
   if not found then raise exception 'alias_taken'; end if;
   return jsonb_build_object('ticket',entry.ticket);
  end if;
  select * into entry from sprint_private.guests where handle=ident and owner_hash=proof for update;
  if race_id is null or entry.ticket is distinct from race_id or
     now()-entry.started < interval '11 seconds' or now()-entry.started > interval '2 hours'
     or place_no is null or place_no not between 1 and 8 or stars is null or stars not between 0 and 53
     or stars > 1+floor((extract(epoch from now()-entry.started)*(array[66,84,102])[entry.difficulty+1]/3.6-22)/(array[23,20,18])[entry.difficulty+1])
  then raise exception 'invalid race'; end if;
  earned:=((array[500,350,250,180,120,80,40,20])[place_no]+50*stars)*(entry.difficulty+1);
  update sprint_private.guests set points=points+earned,races=races+1,ticket=null where handle=ident and owner_hash=proof;
 elsif action is distinct from 'board' then raise exception 'action'; end if;
 select jsonb_agg(to_jsonb(t) order by t.pos,t.name) into result from (
  select x.*,rank() over(order by x.points desc) as pos from (
   select trim(p.pseudo) as name,r.points,r.races,coalesce(r.rider=uid,false) as me,false as guest
   from sprint_private.riders r join public.profiles p on p.id=r.rider
   where r.races>0 and trim(p.pseudo)<>'' and p.pseudo not like '%@%'
   union all
   select label,points,races,coalesce(nickname is null and owner_hash=proof,false),true from sprint_private.guests where races>0
  ) x
 ) t;
 return jsonb_build_object('name',nickname,'rows',coalesce(result,'[]'::jsonb));
end $$;
revoke all on function sprint_private.open_race from public;
grant execute on function sprint_private.open_race to anon,authenticated;
create function public.sprint_open(action text default 'board',difficulty_id int default null,race_id uuid default null,place_no int default null,stars int default null,alias_name text default null,device_key uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select sprint_private.open_race(action,difficulty_id,race_id,place_no,stars,alias_name,device_key)
$$;
revoke all on function public.sprint_open from public;
grant execute on function public.sprint_open to anon,authenticated;
