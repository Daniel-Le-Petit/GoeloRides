-- Only return display names, last sign-ins and matching activity IDs.
create schema if not exists activity_private;
revoke all on schema activity_private from public,anon;
grant usage on schema activity_private to authenticated;
create function activity_private.recent_accounts()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin')
 then raise exception 'admin required' using errcode='42501'; end if;
 return (
  with recent as (
   select actor_id,id from public.activity_events
   where created_at>=now()-interval '30 days'
   order by created_at desc,id desc limit 5000
  ), matches as (
   select actor_id,jsonb_agg(id::text) as ids from recent where actor_id is not null group by actor_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
   'name',coalesce(nullif(trim(p.pseudo),''),nullif(trim(p.username),''),'Membre sans pseudo'),
   'login',u.last_sign_in_at,'events',coalesce(m.ids,'[]'::jsonb)
  ) order by u.last_sign_in_at desc nulls last),'[]'::jsonb)
  from auth.users u left join public.profiles p on p.id=u.id left join matches m on m.actor_id=u.id
  where not coalesce(u.is_anonymous,false) and u.deleted_at is null
  and (u.last_sign_in_at>=now()-interval '30 days' or m.ids is not null)
 );
end $$;
revoke all on function activity_private.recent_accounts() from public,anon;
grant execute on function activity_private.recent_accounts() to authenticated;
create function public.admin_activity_accounts()
returns jsonb language sql stable security invoker set search_path='' as $$
 select activity_private.recent_accounts()
$$;
revoke all on function public.admin_activity_accounts() from public,anon;
grant execute on function public.admin_activity_accounts() to authenticated;
