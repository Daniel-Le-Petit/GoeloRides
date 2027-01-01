-- Read-only. A NULL result means STOP. Keep the output private.
with expected(name, fingerprint) as (values
  ('_goelo_caller_is_admin', 'd819434410c8c7666fc5a659137d581c'),
  ('_goelo_jwt_is_admin', 'b6f29d4d1ffd9636662ea8b7a46317d0'),
  ('_home_alerts_is_admin', '821263851d59174334651fd09eb0428b'),
  ('goelo_admin_set_team_rider', 'c7dd6e77e3b1cd4ff81156c2073e4178'),
  ('route_create', 'd068fdf0a3428603948cd16c7a547ffa'),
  ('route_delete', 'bf01609b886b27073409c57bd9f0ccd1'),
  ('route_update', '86348a3b8bac7c3a6e018e5cca0b2358')
), funcs as (
  select e.name, e.fingerprint, pg_get_functiondef(p.oid) as def
  from expected e left join pg_proc p on p.proname=e.name
    and p.pronamespace='public'::regnamespace
), grants_before as (
  select grantee,privilege_type,is_grantable
  from information_schema.table_privileges
  where table_schema='public' and table_name='profiles'
    and grantee in ('PUBLIC','authenticated','anon')
    and privilege_type in ('INSERT','UPDATE')
)
select case when count(*)=7 and count(def)=7 and bool_and(md5(def)=fingerprint)
  and (select count(*)=4 and bool_and(grantee <> 'PUBLIC' and is_grantable='NO')
       and count(distinct (grantee,privilege_type))=4 from grants_before)
  and not exists (select from pg_attribute where attrelid='public.profiles'::regclass
                  and attacl is not null)
  and (select relrowsecurity from pg_class where oid='public.profiles'::regclass)
then 'begin;' || chr(10) ||
  string_agg(def || ';',chr(10) order by name) ||
  $restore$
revoke insert(id,pseudo,username,cyclist_level,city,display_name),
       update(id,pseudo,username,cyclist_level,city,display_name)
on public.profiles from authenticated;
grant insert,update on public.profiles to authenticated,anon;
commit;
$restore$ end as rollback_sql
from funcs;
