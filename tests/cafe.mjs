import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
const run=s=>db.exec(s)
const one=async s=>(await db.query('select '+s+' as v')).rows[0].v
const uid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const login=n=>run("reset role; set role authenticated; set app.uid='"+uid(n)+"'")
await run(`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('is_anonymous',current_setting('app.guest',true)='yes')$$;
create table auth.users(id uuid primary key);
create table profiles(id uuid primary key,role text,pseudo text);
create table routes(id uuid primary key,track_name text,is_active boolean,front_config jsonb);
insert into routes values('${uid(8)}','Test',true,'{"visibility":"public","sortieStatus":"publiee"}'),
('${uid(9)}','Brouillon',true,'{"visibility":"draft","sortieStatus":"publiee"}');
create publication supabase_realtime;`)
for(const n of [1,2,3])await run(`insert into auth.users values('${uid(n)}');insert into profiles values('${uid(n)}','${n===3?'admin':'user'}','P${n}')`)
await run(readFileSync('supabase/migrations/20261219130000_cafe_goelo.sql','utf8'))
await run('set role anon')
await assert.rejects(one('cafe_list()'),/permission denied/)
await login(4)
assert.equal((await one('cafe_list()')).rooms.length,0)
await login(1)
await run("set app.guest='yes'")
await assert.rejects(one("cafe_action('general','post',null,'x')"),/refusé/)
await run("set app.guest='no'")
assert.equal((await one('cafe_list()')).rooms.length,2)
await assert.rejects(one(`cafe_action('${uid(9)}','post',null,'x')`))
await one("cafe_action('general','post',null,'bonjour')")
await assert.rejects(one(`cafe_action('${uid(8)}','post',1,'x')`))
await login(2)
await assert.rejects(run('select * from cafe_goelo.messages'))
assert.equal((await one('cafe_list()')).rooms[0].unread,1)
await one("cafe_action('general','read',1)")
await one("cafe_action('general','mute')")
const room=(await one('cafe_list()')).rooms[0]
assert.equal(room.unread,0);assert(room.muted)
await assert.rejects(one("cafe_action('general','delete',1)"),/refusée/)
await one("cafe_action('general','like',1)")
await one("cafe_action('general','post',1,'salut')")
const history=await one("cafe_history('general')")
assert.equal(history[0].likes,1);assert.equal(history[1].quote,'bonjour')
await login(3);await one("cafe_action('general','delete',1)")
assert.equal((await one("cafe_history('general')"))[0].quote,null)
await one(`cafe_action('${uid(8)}','post',null,'test')`)
await run("reset role; update routes set is_active=false")
await login(2)
assert.deepEqual(await one(`cafe_history('${uid(8)}')`),[])
assert.equal(await one('(select count(*) from cafe_activity)'),1)
await db.close()
console.log('Café SQL OK')
