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
    create table profiles(id uuid,role text,pseudo text default 'Daniel');
    create function public._goelo_caller_is_admin() returns boolean language sql as $$select exists(select from public.profiles where role='admin' and id=auth.uid())$$;
    create table activity_events(id serial, actor_id uuid, created_at timestamptz, metadata jsonb, event_type text default 'RIDE_INFO_OPENED');
    set timezone='Europe/Paris';
  `);
  await db.exec(fs.readFileSync('supabase/migrations/20261223120000_feature_daily.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261224120000_feature_summary.sql','utf8'));
  await db.exec('set role anon');
  await assert.rejects(report(),{code:'42501'});
  await db.exec('set role authenticated');
  await assert.rejects(report(),{code:'42501'});
  await assert.rejects(db.query('select public.activity_admin_cleanup()'),{code:'42501'});
  await db.exec(`reset role; insert into profiles(id,role) values ('${uid}','admin'); set role authenticated`);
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
  assert.equal(data.previous.visits,0);
  assert.equal(data.offered_visits,5102);
  assert.equal(data.seen_visits,2);
  assert.equal((await report(365)).previous,null);
  assert.equal(data.visits,5102);
  assert.equal(data.browsers,5101);
  assert.equal(data.daily.find(r=>r.feature==='polls').eligible,5100);
  assert.deepEqual(data.daily.filter(r=>r.feature==='cafe').map(r=>[r.eligible,r.seen,r.used,r.after_seen]),[[1,1,1,1],[1,1,1,0]]);
  assert.equal((await report(7,false)).visits,5103);
  assert.equal((await report(7,true,false)).visits,5104);
  assert.equal((await report(7,false,false)).visits,5105);
  assert.equal((await report(365)).visits,5103);
  assert.equal((await report(1)).visits,0);
  await db.exec(`
    reset role;
    insert into activity_events(created_at,metadata)
    select current_date-interval '10 days'+delta::interval,
      jsonb_build_object('visitor_session_id','cross','analytics_version',1,'analytics_action',action,
        'feature','cafe','message','private text')
    from (values ('-1 min','available'),('1 min','exposed'),('2 min','used'),
      ('3 min','used'),('32 min','available')) v(delta,action);
    set role authenticated;
  `);
  const filters = [[365],[365,false],[365,true,false],[365,false,false],[7],[30]];
  const snapshot = () => Promise.all(filters.map(args=>report(...args)));
  const before = await snapshot();
  assert.equal(before[4].previous.visits,1);
  assert.equal(before[4].previous.daily[0].after_seen,1);
  const cleanup = async()=> (await db.query('select public.activity_admin_cleanup() as data')).rows[0].data;
  // An archive failure must also roll back removal of journal entries.
  await db.exec(`reset role;
    alter table activity_private.feature_archive add constraint simulate_failure check(false);
    set role authenticated;`);
  await assert.rejects(cleanup(),{code:'23514'});
  await db.exec(`reset role;
    alter table activity_private.feature_archive drop constraint simulate_failure;
    set role authenticated;`);
  assert.equal((await cleanup()).deleted_total,8);
  assert.deepEqual(await snapshot(),before);
  assert.equal((await cleanup()).deleted_total,0);
  assert.deepEqual(await snapshot(),before);
  await assert.rejects(db.query('select * from activity_private.feature_archive'),{code:'42501'});
  await db.exec('reset role');
  const archive = (await db.query('select * from activity_private.feature_archive')).rows;
  assert.equal(archive.length,6);
  assert(!JSON.stringify(archive).includes('private text'));
  await db.exec(`update activity_private.feature_archive
    set first_at=first_at-interval '2 years',last_at=last_at-interval '2 years';
    set role authenticated;`);
  assert.equal((await report(365)).visits,5103);
  assert.equal((await cleanup()).deleted_total,0);
  await db.exec('reset role');
  assert.equal((await db.query('select * from activity_private.feature_archive')).rows.length,0);
  console.log('Feature SQL and cleanup passed');
}
run().catch(e=>{console.error(e.message,e.position,e.where);process.exitCode=1}).finally(()=>db.close());
