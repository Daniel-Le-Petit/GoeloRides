// Run with @electric-sql/pglite and a local export of pg_get_functiondef
// for feature_point, activity_admin_cleanup, feature_window, feature_daily, admin_feature_daily.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite()
const definitions = readFileSync(process.argv[2], 'utf8')
await db.exec(`
create schema activity_private;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function public._goelo_caller_is_admin() returns boolean language sql as $$select true$$;
create table profiles(id uuid,role text,pseudo text);
insert into profiles values(auth.uid(),'admin','Daniel');
create table activity_events(created_at timestamptz,actor_id uuid,event_type text,metadata jsonb);
create table activity_private.feature_archive(
 first_at timestamptz,last_at timestamptz,sid bytea,account bytea,automated boolean,tracked boolean,
 feature text,action text,route bytea,failed boolean,joined boolean);
`)
await db.exec(definitions)
await db.exec(`begin;
insert into activity_events
select now()-n*interval '1 month'-interval '2 days'+i*interval '1 minute',
 case when n=0 then auth.uid() end,'FEATURE',
 jsonb_build_object('visitor_session_id','s'||n,'analytics_version',1,'feature','gpx',
 'analytics_action',a,'outcome',case when n=3 then 'error' else 'ok' end)
from generate_series(0,13) n,
 unnest(array['available','exposed','used','used']) with ordinality as actions(a,i);
insert into activity_events values(now(),null,'OTHER','{}');`)
const snapshot = async () => (await db.query('select admin_feature_daily(365,false,false) as stats')).rows[0].stats
const before = await snapshot()
assert.equal(before.daily.length,12)
assert(before.daily.every(d=>d.used===1 && d.seen===1))
let firstCount
for (let pass=1;pass<=2;pass++){
 const result = await db.query('select activity_admin_cleanup()')
 const counts = (await db.query('select (select count(*) from activity_events) raw,count(*) archived from activity_private.feature_archive')).rows[0]
 console.log(pass,result.rows,counts)
 assert.equal(counts.raw,1)
 assert(counts.archived>0)
 if(pass===1) firstCount=counts.archived
 else assert.equal(counts.archived,firstCount)
 assert.deepEqual(await snapshot(),before)
}
await db.close()
