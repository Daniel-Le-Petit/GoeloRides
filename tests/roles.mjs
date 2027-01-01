// From repository root with @electric-sql/pglite 0.6.4. No external connection.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
await import(resolve('js/goelo-auth-state.js'))
const roleFor = globalThis.GoeloAuthState.resolveRoleFromUserAndProfile
const user = {app_metadata:{goelo_admin:true,goelo_super_admin:true}}
assert.equal(roleFor(null,null),'visitor')
assert.equal(roleFor(user,null),'user')
const db = new PGlite()
await db.exec(`
create role authenticated;
create role anon;
create schema auth;
grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql as
$$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.role() returns text language sql as
$$select current_setting('role')$$;
create function auth.jwt() returns jsonb language sql as
$$select jsonb_build_object('app_metadata',jsonb_build_object('goelo_admin',
 current_setting('test.flag',true)='yes'))$$;
create table profiles(id uuid primary key, role text not null default 'user',
 pseudo text,username text,cyclist_level text,city text,display_name text);
alter table profiles enable row level security;
create policy own on profiles to authenticated using (id=auth.uid()) with check(id=auth.uid());
grant select,insert,update on profiles to authenticated;
grant insert,update on profiles to anon;
`)
// Optional private export of the seven baseline functions (JWT helper first).
// Only run reviewed SQL. This database is in memory.
const capture = async () => (await db.query(
  readFileSync('supabase/proposals/roles-preflight.sql','utf8')
)).rows[0].rollback_sql
const check = async () => (await db.query(
  readFileSync('supabase/proposals/roles-check.sql','utf8')
)).rows[0]
let rollback
if (process.argv[2]) {
  await db.exec(readFileSync(process.argv[2],'utf8'))
  rollback = await capture()
  assert.ok(rollback, 'Unexpected baseline')
}
await db.exec(readFileSync('supabase/proposals/roles.sql','utf8'))
assert.equal(await capture(), null)
assert.deepEqual(await check(), {
  rls_enabled:true,role_protected:true,profile_editable:true,admin_guards_present:true
})
const row = async sql => (await db.query(sql)).rows[0]
const denied = sql => assert.rejects(db.query(sql),{code:'42501'})
await db.exec('set role anon')
assert.equal((await row('select _goelo_caller_is_admin() ok')).ok,false)
await denied('select * from profiles')
for(const [i,[role,flag]] of [['admin',false],['team_rider',true],['user',true],
                              ['team_rider',false],[null,true]].entries()){
  const id='00000000-0000-0000-0000-00000000000'+i
  await db.exec(`reset role; set test.uid='${id}'; set test.flag='${flag?'yes':'no'}'`)
  if(role) await db.query('insert into profiles values(auth.uid(),$1)',[role])
  await db.exec('set role authenticated')
  assert.equal(roleFor(user,{role}),role||'user')
  const admin=role==='admin'
  const edit=admin || (role==='team_rider' && flag)
  // Invalid inputs distinguish authorization from subsequent validation.
  const checks=await row(`select _goelo_caller_is_admin() a,_goelo_jwt_is_admin() b,
    _home_alerts_is_admin() c,route_delete('')->>'error' d,
    goelo_admin_set_team_rider('')->>'error' e,
    route_create('','','','{}',0::smallint)->>'error' f,
    route_update('','','','','{}',0::smallint)->>'error' g`)
  const manage=admin?'invalid_input':'forbidden'
  const write=edit?'invalid_input':'forbidden'
  assert.deepEqual(checks,{a:admin,b:admin,c:admin,d:manage,e:admin?'invalid_email':'forbidden',f:write,g:write})
  await denied("insert into profiles(id,role) values(auth.uid(),'admin')")
  await denied("update profiles set role='admin' where id=auth.uid()")
  await db.exec("insert into profiles(id,pseudo) values(auth.uid(),'Test') on conflict(id) do update set id=excluded.id,pseudo=excluded.pseudo")
  assert.deepEqual(await row('select role,pseudo from profiles'),{role:role||'user',pseudo:'Test'})
  console.log(role,flag,'OK')
}
if (rollback) {
  await db.exec('reset role')
  await db.exec(rollback)
  assert.equal(await capture(), rollback)
  assert.equal((await check()).role_protected,false)
  console.log('Baseline functions and permissions restored')
}
await db.close()
