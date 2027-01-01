-- Read-only. Run from a privileged SQL session. All results must be true.
select
  (select relrowsecurity from pg_class where oid='public.profiles'::regclass) as rls_enabled,
  not exists (
    select from (values ('authenticated'),('anon')) as clients(client)
    cross join (values ('INSERT'),('UPDATE')) as ops(op)
    where has_column_privilege(client,'public.profiles','role',op)
  ) as role_protected,
  (select bool_and(has_column_privilege('authenticated','public.profiles',col,op))
   from unnest(array['id','pseudo','username','cyclist_level','city','display_name']) as fields(col)
   cross join (values ('INSERT'),('UPDATE')) as ops(op)) as profile_editable,
  (select count(*)=7 and count(distinct proname)=7 and bool_and(
    case when proname='_goelo_caller_is_admin'
      then prosrc like '%public.profiles%' and prosrc like '%role = ''admin''%' and prosrc not like '%auth.jwt%'
      else prosrc like '%public._goelo_caller_is_admin()%'
    end)
   from pg_proc where pronamespace='public'::regnamespace and proname in (
    '_goelo_caller_is_admin','_goelo_jwt_is_admin','_home_alerts_is_admin',
    'goelo_admin_set_team_rider','route_create','route_update','route_delete'
   )) as admin_guards_present;
