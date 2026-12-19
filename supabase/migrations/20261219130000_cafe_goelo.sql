-- Le Café Goëlo. No changes to routes, signups, profiles or existing publications' tables.
begin;
create schema cafe_goelo;
revoke all on schema cafe_goelo from public, anon, authenticated;
create table cafe_goelo.messages (
 id bigint generated always as identity primary key,
 room text not null,
 author uuid not null references auth.users(id) on delete cascade,
 body text not null check (char_length(btrim(body)) between 1 and 1200),
 parent bigint references cafe_goelo.messages(id) on delete set null,
 posted timestamptz not null default now()
);
create index cafe_room_order on cafe_goelo.messages(room,id desc);
create index cafe_author_time on cafe_goelo.messages(author,posted);
create index cafe_parent on cafe_goelo.messages(parent);
create table cafe_goelo.likes (
 message bigint references cafe_goelo.messages(id) on delete cascade,
 member uuid references auth.users(id) on delete cascade,
 primary key(message,member)
);
create table cafe_goelo.preferences (
 member uuid references auth.users(id) on delete cascade,
 room text not null,
 last_read bigint not null default 0,
 muted boolean not null default false,
 primary key(member,room)
);
alter table cafe_goelo.messages enable row level security;
alter table cafe_goelo.likes enable row level security;
alter table cafe_goelo.preferences enable row level security;
revoke all on all tables in schema cafe_goelo from public, anon, authenticated;

-- Only verified sessions with a profile. No user-editable metadata used for roles.
create function cafe_goelo.member_role() returns text language sql stable
set search_path = '' as $$
 select coalesce(p.role::text,'user') from public.profiles p
 where p.id=auth.uid() and coalesce(auth.jwt()->>'is_anonymous','false')='false'
 and coalesce(p.role::text,'user') in ('user','team_rider','admin')
$$;
create function cafe_goelo.rooms() returns table(room text,title text,ride_day text)
language sql stable set search_path = '' as $$
 select 'general','Le café des cyclistes',null::text
 union all
 select r.id::text,coalesce(nullif(btrim(r.track_name),''),'Sortie'),r.front_config->>'rideDateIso'
 from public.routes r where r.is_active is true and r.front_config->>'visibility'='public'
 and r.front_config->>'sortieStatus' in ('publiee','published','open','complete','closed')
$$;

-- Realtime sends only an activity marker. No messages or user IDs are broadcast.
create table public.cafe_activity(room text primary key, changed timestamptz not null);
alter table public.cafe_activity enable row level security;
revoke all on public.cafe_activity from public, anon, authenticated;
grant select on public.cafe_activity to authenticated;
create function public.cafe_allowed(p_room text) returns boolean language sql stable
security definer set search_path = '' as $$
 select cafe_goelo.member_role() is not null and exists(select from cafe_goelo.rooms() where room=p_room)
$$;
create policy cafe_members on public.cafe_activity for select to authenticated
 using (public.cafe_allowed(room));
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.cafe_activity;
 end if;
end $$;

create function public.cafe_list() returns jsonb language sql stable
security definer set search_path = '' as $$
 select jsonb_build_object('admin',cafe_goelo.member_role()='admin',
 'rooms',coalesce(jsonb_agg(jsonb_build_object(
 'key',r.room,'title',r.title,'day',r.ride_day,'muted',coalesce(p.muted,false),
 'last',m.id,'preview',left(m.body,96),'time',m.posted,
 'unread',(select count(*) from cafe_goelo.messages u where u.room=r.room
 and u.id>coalesce(p.last_read,0) and u.author<>auth.uid()))
 order by (r.room='general') desc,m.id desc nulls last,r.ride_day desc nulls last,r.room),'[]'::jsonb))
 from cafe_goelo.rooms() r
 left join cafe_goelo.preferences p on p.room=r.room and p.member=auth.uid()
 left join lateral (select * from cafe_goelo.messages x where x.room=r.room order by id desc limit 1) m on true
 where cafe_goelo.member_role() is not null
$$;

create function public.cafe_history(p_room text,p_before bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',m.id,'body',m.body,'time',m.posted,'mine',m.author=auth.uid(),
 'name',coalesce(nullif(btrim(p.pseudo),''),'Cycliste'),
 'quote',left(q.body,120),'likes',(select count(*) from cafe_goelo.likes l where l.message=m.id),
 'liked',exists(select from cafe_goelo.likes l where l.message=m.id and l.member=auth.uid()))
 order by m.id),'[]'::jsonb)
 from (select * from cafe_goelo.messages where room=p_room and
 (p_before is null or id<p_before) order by id desc limit 50) m
 left join public.profiles p on p.id=m.author
 left join cafe_goelo.messages q on q.id=m.parent and q.room=p_room
 where public.cafe_allowed(p_room)
$$;

create function public.cafe_action(p_room text,p_action text,p_id bigint default null,p_body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
 if not public.cafe_allowed(p_room) then raise exception 'Accès refusé' using errcode='42501'; end if;
 if p_id is not null and not exists(select from cafe_goelo.messages where room=p_room and id=p_id)
 then raise exception 'Message indisponible'; end if;
 if p_action='read' and p_id is not null then
  insert into cafe_goelo.preferences as p(member,room,last_read) values(uid,p_room,p_id)
   on conflict(member,room) do update set last_read=greatest(p.last_read,excluded.last_read);
  return;
 elsif p_action in ('mute','unmute') then
  insert into cafe_goelo.preferences(member,room,muted) values(uid,p_room,p_action='mute')
   on conflict(member,room) do update set muted=excluded.muted;
  return;
 elsif p_action='post' then
  perform pg_advisory_xact_lock(hashtext(uid::text));
  if (select count(*) from cafe_goelo.messages where author=uid and posted>now()-interval '1 minute')>=20
  then raise exception 'Trop de messages. Réessaie dans une minute.'; end if;
  if p_body is null or p_body !~ '[^[:space:]]' then raise exception 'Message vide'; end if;
  insert into cafe_goelo.messages(room,author,body,parent) values(p_room,uid,btrim(p_body),p_id);
 elsif p_action='delete' then
  delete from cafe_goelo.messages where room=p_room and id=p_id
   and (author=uid or cafe_goelo.member_role()='admin');
  if not found then raise exception 'Suppression refusée' using errcode='42501'; end if;
 elsif p_action='like' then
  insert into cafe_goelo.likes values(p_id,uid) on conflict do nothing;
 elsif p_action='unlike' then
  delete from cafe_goelo.likes where message=p_id and member=uid;
 else raise exception 'Action inconnue'; end if;
 insert into public.cafe_activity values(p_room,clock_timestamp())
 on conflict(room) do update set changed=excluded.changed;
end $$;
revoke execute on function public.cafe_allowed(text),public.cafe_list(),public.cafe_history(text,bigint),
 public.cafe_action(text,text,bigint,text) from public,anon;
grant execute on function public.cafe_allowed(text),public.cafe_list(),public.cafe_history(text,bigint),
 public.cafe_action(text,text,bigint,text) to authenticated;
commit;
