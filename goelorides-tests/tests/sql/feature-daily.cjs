// Run from repository root with @electric-sql/pglite installed. In-memory database only.
const {PGlite} = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const db = new PGlite();
const uid = '11111111-1111-1111-1111-111111111111';
async function report(days=7, own=true, bots=true) {
  return (await db.query('select public.admin_feature_daily($1,$2,$3) as data',[days,own,bots])).rows[0].data;
}
async function run() {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;
    create table profiles(id uuid,role text);
    create table activity_events(id serial, actor_id uuid, created_at timestamptz, metadata jsonb, event_type text default 'RIDE_INFO_OPENED');
    set timezone='Europe/Paris';
  `);
  await db.exec(fs.readFileSync('supabase/migrations/20261223120000_feature_daily.sql','utf8'));
  await db.exec('set role anon');
  await assert.rejects(report(),{code:'42501'});
  await db.exec('set role authenticated');
  await assert.rejects(report(),{code:'42501'});
  await db.exec(`reset role; insert into profiles values ('${uid}','admin'); set role authenticated`);
  await assert.rejects(report(99),{code:'22023'});
  assert.deepEqual((await report()).daily,[]);
  await db.exec(`
    reset role;
    insert into activity_events(created_at,metadata)
    select current_date-interval '2 days', jsonb_build_object('visitor_session_id',n,'analytics_version',1,
      'analytics_action','available','feature','polls') from generate_series(1,5100) n;
    insert into activity_events(created_at,actor_id,metadata)
    select current_date-interval '1 day'+delta::interval,actor::uuid,
      jsonb_build_object('visitor_session_id',sid,'analytics_version',1,'analytics_action',action,
        'feature','cafe','user_agent',ua,'is_test',sid='test')
    from (values
      ('a','-2 min','available',null,null),('a','-1 min','exposed',null,null),
      ('a','1 min','available',null,null),('a','2 min','used',null,null),
      ('a','32 min','available',null,null),('a','33 min','used',null,null),
      ('a','34 min','exposed',null,null),('b','1 min','available',null,null),
      ('b','2 min','used','${uid}',null),('c','3 min','available',null,'Googlebot'),
      ('test','4 min','available',null,null),('old','-200 days','available',null,null),
      ('older','-400 days','available',null,null),(null,'1 min','available',null,null)
    ) v(sid,delta,action,actor,ua);
    set role authenticated;
  `);
  const data = await report();
  assert.equal(data.visits,5102);
  assert.equal(data.browsers,5101);
  assert.equal(data.daily.find(r=>r.feature==='polls').eligible,5100);
  assert.deepEqual(data.daily.filter(r=>r.feature==='cafe').map(r=>[r.eligible,r.seen,r.used,r.after_seen]),[[1,1,1,1],[1,1,1,0]]);
  assert.equal((await report(7,false)).visits,5103);
  assert.equal((await report(7,true,false)).visits,5104);
  assert.equal((await report(7,false,false)).visits,5105);
  assert.equal((await report(365)).visits,5103);
  assert.equal((await report(1)).visits,0);
  console.log('Feature SQL passed');
}
run().catch(e=>{console.error(e.message,e.position,e.where);process.exitCode=1}).finally(()=>db.close());
