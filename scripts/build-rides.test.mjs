import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { project, build, fetchRides } from './build-rides.mjs';

const row = { id:'123', track_name:'Boucle du Goëlo', group_label:'Bleu', visibility:'public',
  status:'publiee', is_active:true, date:'2027-07-18', time:'09:15', place:'Kasino',
  city:'Saint-Quay-Portrieux', total:'65.5', gain:720, captain:'PRIVATE', signups:['PRIVATE'] };
const ride = overrides => project({...row,...overrides}, Date.parse('2027-01-01'));
test('fail closed on nonpublic, invalid, past or cancelled rides', () => {
  for (const change of [{visibility:'draft'},{visibility:null},{visibility:'private'},{is_active:false},
    {id:'../test'},{date:'2026-07-18'},{date:'2027-02-29'},{time:''},{date:'2027-03-28',time:'02:10'},
    {date:'2027-10-31',time:'02:10'},...['brouillon','cancelled','annulee','annulée','closed',null].map(status=>({status}))]) {
    assert.equal(ride(change),undefined,JSON.stringify(change));
  }
  assert.equal(ride().startDate,'2027-07-18T09:15:00+02:00');
  assert.equal(ride({date:'2027-02-01',status:'published'}).startDate,'2027-02-01T09:15:00+01:00');
});
test('public HTML, links and sitemap agree, empty build drops old rides', () => {
  const temp=mkdtempSync(join(tmpdir(),'goelo-'));
  try {
    for (const rides of [[ride({track_name:'A & B "</script><img src=x> $&'})],[]]) {
      const out=join(temp,String(rides.length));
      build(rides,out);
      const read=file=>readFileSync(join(out,file),'utf8');
      assert.equal(read('sitemap.xml').includes('sortie-123.html'),!!rides.length);
      assert.equal(read('sorties.html').includes('href="sortie-123.html"'),!!rides.length);
      assert.match(read('parcours.html'),/noindex/);
      if (!rides.length) continue;
      const html=read('sortie-123.html');
      assert.doesNotMatch(html,/PRIVATE|<img src=x>|noindex/);
      assert.match(html,/id="pd-km">65,5 km/);
      assert.match(html,/goelo-ride-id" content="123"/);
      const data=JSON.parse(html.match(/application\/ld\+json">([^<]+)/)[1]);
      assert.equal(data.mainEntity.name,rides[0].name);
      assert.equal(data.mainEntity['@type'],'SportsEvent');
      assert.ok(html.includes('rel="canonical" href="'+data.url+'"'));
      assert.ok(html.includes('property="og:url" content="'+data.url+'"'));
    }
  } finally { rmSync(temp,{recursive:true,force:true}); }
});
test('anonymous query uses field projection and rechecks eligibility', async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url.searchParams.get('front_config->>visibility'),'eq.public');
    assert.doesNotMatch(url.searchParams.get('select'),/\*|captain|signups|gpx|description|front_config,/);
    return Response.json([{...row,date:'2099-07-18'},{...row,date:'2099-07-18',visibility:'draft'}]);
  });
  assert.equal((await fetchRides()).length,1);
});
