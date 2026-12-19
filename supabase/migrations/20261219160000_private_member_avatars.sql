insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('member-avatars','member-avatars',false,131072,array['image/jpeg']);

create function public.my_avatar_path() returns text language sql stable security definer set search_path='' as $$
 select case when cafe_goelo.member_role() is not null then md5(auth.uid()::text)||'.jpg' end
$$;
revoke all on function public.my_avatar_path() from public,anon;
grant execute on function public.my_avatar_path() to authenticated;
create policy member_photo_read on storage.objects for select to authenticated
 using (bucket_id='member-avatars' and public.my_avatar_path() is not null);
create policy member_photo_write on storage.objects for insert to authenticated
 with check (bucket_id='member-avatars' and name=public.my_avatar_path());
create policy member_photo_change on storage.objects for update to authenticated
 using (bucket_id='member-avatars' and name=public.my_avatar_path())
 with check (bucket_id='member-avatars' and name=public.my_avatar_path());
create policy member_photo_remove on storage.objects for delete to authenticated
 using (bucket_id='member-avatars' and name=public.my_avatar_path());

create or replace function public.cafe_history(p_room text,p_before bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',m.id,'body',m.body,'time',m.posted,'mine',m.author=auth.uid(),
 'sender',md5(m.author::text),'photo',o.updated_at,
 'name',coalesce(nullif(btrim(p.pseudo),''),'Cycliste'),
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

