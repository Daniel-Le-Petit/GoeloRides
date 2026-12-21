begin;
alter table cafe_goelo.messages
 alter column author drop not null,
 add column guest uuid,
 add column guest_name text,
 add constraint cafe_sender check (
 (author is not null and guest is null and guest_name is null) or
 (author is null and guest is not null and guest_name is not null));
create index cafe_guest_time on cafe_goelo.messages(guest,posted) where guest is not null;

create or replace function cafe_goelo.rooms() returns table(room text,title text,ride_day text)
language sql stable set search_path = '' as $$
 select 'general','Le café des cyclistes',null::text
 union all
 select r.id::text,coalesce(nullif(btrim(r.track_name),''),'Sortie'),r.front_config->>'rideDateIso'
 from public.routes r where r.is_active is true and r.front_config->>'visibility'='public'
 and r.front_config->>'sortieStatus' in ('publiée','publiee','published','open','complete','closed')
$$;

create or replace function public.cafe_list() returns jsonb language sql stable
security definer set search_path = '' as $$
 select jsonb_build_object('admin',cafe_goelo.member_role()='admin',
 'rooms',coalesce(jsonb_agg(jsonb_build_object(
 'key',r.room,'title',r.title,'day',r.ride_day,'muted',coalesce(p.muted,false),
 'last',m.id,'preview',left(m.body,96),'time',m.posted,
 'unread',(select count(*) from cafe_goelo.messages u where u.room=r.room
 and u.id>coalesce(p.last_read,0) and u.author is distinct from auth.uid()))
 order by (r.room='general') desc,m.id desc nulls last,r.ride_day desc nulls last,r.room),'[]'::jsonb))
 from cafe_goelo.rooms() r
 left join cafe_goelo.preferences p on p.room=r.room and p.member=auth.uid()
 left join lateral (select * from cafe_goelo.messages x where x.room=r.room order by id desc limit 1) m on true
 where cafe_goelo.member_role() is not null
$$;

create or replace function public.cafe_history(p_room text,p_before bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',m.id,'body',m.body,'time',m.posted,'mine',coalesce(m.author=auth.uid(),false),
 'sender',md5(coalesce(m.author,m.guest)::text),'photo',o.updated_at,
 'name',coalesce(m.guest_name || ' · Invité',nullif(btrim(p.pseudo),''),'Cycliste'),
 'quote',left(q.body,120),'likes',(select count(*) from cafe_goelo.likes l where l.message=m.id),
 'liked',exists(select from cafe_goelo.likes l where l.message=m.id and l.member=auth.uid()))
 order by m.id),'[]'::jsonb)
 from (select * from cafe_goelo.messages where room=p_room and
 (p_before is null or id<p_before) order by id desc limit 50) m
 left join storage.objects o on o.bucket_id='member-avatars' and o.name=md5(m.author::text)||'.jpg'
 left join public.profiles p on p.id=m.author
 left join cafe_goelo.messages q on q.id=m.parent and q.room=p_room
 where public.cafe_allowed(p_room)
$$;


create function public.cafe_guest(p_room text,p_token text,p_preview boolean default false,
 p_body text default null,p_remove bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 reg record;
begin
 select g.guest_id,g.pseudo,r.title,r.ride_day into reg
 from public.guest_pseudo_registrations g join cafe_goelo.rooms() r on r.room=g.route_id
 where g.route_id=p_room and p_room<>'general' and g.guest_id is not null
 and g.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if not found then return null; end if;
 if p_preview then
  return jsonb_build_object('title',reg.title,'day',reg.ride_day,'pseudo',reg.pseudo);
 end if;
 if p_remove is not null then
  delete from cafe_goelo.messages where room=p_room and guest=reg.guest_id and id=p_remove;
 elsif p_body is not null then
  perform pg_advisory_xact_lock(hashtext(reg.guest_id::text));
  if (select count(*) from cafe_goelo.messages where guest=reg.guest_id and posted>now()-interval '1 minute')>=20
  then raise exception 'Patiente un instant'; end if;
  if p_body !~ '[^[:space:]]' then raise exception 'Message vide'; end if;
  insert into cafe_goelo.messages(room,guest,guest_name,body)
  values(p_room,reg.guest_id,reg.pseudo,btrim(p_body));
 end if;
 if p_remove is not null or p_body is not null then
  insert into public.cafe_activity values(p_room,clock_timestamp())
  on conflict(room) do update set changed=excluded.changed;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'name',coalesce(m.guest_name,nullif(btrim(p.pseudo),''),'Cycliste'),
  'member',m.author is not null,'mine',coalesce(m.guest=reg.guest_id,false),
  'time',m.posted,'body',m.body) order by m.id),'[]'::jsonb)
  from (select * from cafe_goelo.messages where room=p_room order by id desc limit 50) m
  left join public.profiles p on p.id=m.author);
end $$;
revoke all on function public.cafe_guest(text,text,boolean,text,bigint) from public;
grant execute on function public.cafe_guest(text,text,boolean,text,bigint) to anon,authenticated;
commit;
