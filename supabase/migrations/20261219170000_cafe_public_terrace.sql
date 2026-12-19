-- Separate public conversation. No access to private threads or photos.
create table cafe_goelo.terrace (
 id bigint generated always as identity primary key,
 posted timestamptz not null default now(),
 member uuid references auth.users(id) on delete cascade,
 guest bytea,
 nickname text not null,
 body text not null check (length(body) between 1 and 600),
 check ((member is null) <> (guest is null))
);
alter table cafe_goelo.terrace enable row level security;
revoke all on cafe_goelo.terrace from public,anon,authenticated;
create index terrace_recent on cafe_goelo.terrace(posted);

create function public.cafe_terrace(p_nick text,p_key text,p_body text default null,p_remove bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid;
 nickname text;
 fingerprint bytea;
 moderator boolean := coalesce(cafe_goelo.member_role()='admin',false);
begin
 if cafe_goelo.member_role() is not null then
  if p_nick is not null then raise exception 'Session modifiée'; end if;
  uid:=auth.uid();
  select coalesce(nullif(btrim(p.pseudo),''),'Cycliste') into nickname from public.profiles p where p.id=uid;
 else
  nickname:=btrim(p_nick);
  if nickname is null or length(nickname) not between 2 and 24 or nickname ~ '[[:cntrl:]<>]' or nickname !~ '[[:alnum:]]'
    or p_key is null or p_key !~ '^[a-f0-9]{64}$' then raise exception 'pseudo'; end if;
  fingerprint:=sha256(convert_to(p_key,'UTF8'));
 end if;
 if p_remove is not null then
  delete from cafe_goelo.terrace t where t.id=p_remove and (moderator or t.member=uid or t.guest=fingerprint);
  if not found then raise exception 'Suppression refusée'; end if;
 elsif p_body is not null then
  if length(p_body)>600 or p_body !~ '[^[:space:]]' then raise exception 'Message invalide'; end if;
  perform pg_advisory_xact_lock(hashtext('goelo-terrace'));
  if (select count(*) from cafe_goelo.terrace t where t.posted>now()-interval '1 minute' and (t.member=uid or t.guest=fingerprint))>=8
   or (uid is null and (select count(*) from cafe_goelo.terrace t where t.member is null and t.posted>now()-interval '1 minute')>=40)
   then raise exception 'Patiente un instant'; end if;
  insert into cafe_goelo.terrace(member,guest,nickname,body) values(uid,fingerprint,nickname,btrim(p_body));
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.nickname,'member',t.member is not null,
 'mine',coalesce(t.member=uid or t.guest=fingerprint,false),'admin',moderator,'body',t.body,'time',t.posted) order by t.id),'[]'::jsonb)
 from (select * from cafe_goelo.terrace order by id desc limit 60) t);
end $$;
revoke all on function public.cafe_terrace(text,text,text,bigint) from public;
grant execute on function public.cafe_terrace(text,text,text,bigint) to anon,authenticated;