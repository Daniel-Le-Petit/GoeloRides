/** Parcours mobile isolé : aucune requête ni modification en production. */
const {chromium,webkit,devices}=require('@playwright/test'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
(async()=>{
 const iphone=process.env.ADMIN_WEBKIT==='1';
 const browser=iphone ? await webkit.launch({executablePath:process.env.WEBKIT_PATH}) : await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const page=await browser.newPage(iphone ? devices['iPhone 13'] : {viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.hostname!=='admin.test')return route.fulfill({body:'',contentType:'text/javascript'});
  if(u.pathname==='/js/auth.js')return route.fulfill({contentType:'text/javascript',body:`
   window.adminCalls=[];const params=new URLSearchParams(location.search),visitor=params.has('visitor'),role=visitor?'visitor':params.has('leader')?'team_rider':'admin';
   window.GoeloAuthState.setState({pending:false,role,user:visitor?null:{id:'11111111-1111-4111-8111-111111111111'},pseudo:visitor?null:'Daniel'});
   window.GOELO_ROLE=role;window.GOELO_USER=visitor?null:{id:'11111111-1111-4111-8111-111111111111'};window.GOELO_DISPLAY_NAME='Daniel';
   window.goeloGetSb=()=>({rpc:async(name,args)=>{adminCalls.push(name);
    if(name==='admin_participation_notifications_list')return {data:{ok:true,items:[],unread_count:0,device_enabled:false,service:{configured:false}}};
    if(name==='admin_home_alerts_list')return {data:[{route_id:'r1',title:'Boucle des falaises',date:'2099-04-13',departure:'09:00',group:'Groupe vert',visible:false}]};
    if(name==='admin_feature_daily')return {data:{start:'2026-11-28',end:'2026-12-27',days:2,first:'2026-12-01',last:'2026-12-02',visits:32,browsers:23,daily:[{feature:'cafe',eligible:32,seen:20,used:8,after_seen:6,unseen:12,without_use:12,errors:0,followed:0}]}};
    if(name==='admin_activity_accounts')return {data:[{name:'Camille',login:new Date(Date.now()-3600000).toISOString(),events:['22222222-2222-4222-8222-222222222222']}]};
    if(name==='activity_admin_dashboard')return {data:{stats:{rides_active:1},events:[]}};
    if(name==='admin_activity_network_links')return {data:(args.p_event_ids||[]).map(event_id=>({event_id,network_key:'a'.repeat(64),period:new Date().toISOString().slice(0,7)}))};
    return {data:{ok:true}};
   },from:(table)=>{
    if(location.pathname==='/admin.html'){
      adminCalls.push(table);
      const data=table==='routes'?[{day:'2099-04-13',departure:'09:00',track_name:'Goëlo'},{day:'2099-01-01',status:'cancelled'}]:[{first_name:'Camille'}];
      const q={select:()=>q,eq:()=>q,gte:()=>q,lte:()=>q,order:()=>q,limit:()=>q,data,count:data.length};return q;
    }
    if(table==='rides')return {select:()=>({order:async()=>({data:[{id:'one',title:'Boucle du Goëlo',distance_km:45,elevation_gain:400},{id:'two',title:'Les falaises',distance_km:60,elevation_gain:600}]})})};
    adminCalls.push('history');const q={select:()=>q,gte:()=>q,lte:()=>q,order:()=>q,range:async()=>({data:[
    ...(location.pathname==='/admin-activite.html'?['sprint','cafe'].map((feature,i)=>({id:'demo'+i,event_type:'RIDE_INFO_OPENED',created_at:new Date().toISOString(),metadata:{visitor_session_id:'browser-real',analytics_version:1,page:'home',feature,analytics_action:i?'exposed':'used',outcome:i?null:'clicked'}})):[]),
    {id:'11111111-1111-4111-8111-111111111111',event_type:'PAGE_PARCOURS_VIEWED',created_at:new Date(Date.now()-3600000).toISOString(),metadata:{visitor_session_id:'browser-real',actor_pseudo:'Camille'}},
    {id:'22222222-2222-4222-8222-222222222222',event_type:'PAGE_HOME_VIEWED',created_at:new Date().toISOString(),metadata:{visitor_session_id:'browser-real',actor_pseudo:'Camille'}}
   ]})};return q;}});
   window.goeloSignOut=async()=>{};
  `});
  if(u.pathname==='/goelo-onesignal.js')return route.fulfill({contentType:'text/javascript',body:'window.goeloOneSignalInitPromise=async()=>null;'});
  const file=path.resolve(root,'.'+decodeURIComponent(u.pathname));if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
  return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'application/octet-stream'});
 });
 const overflow=async()=>{const issue=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth?null:{url:location.pathname,width:innerWidth,nodes:Array.from(document.querySelectorAll('body *')).filter(el=>{const r=el.getBoundingClientRect();return r.width&&r.right>innerWidth+1}).slice(0,8).map(el=>({tag:el.tagName,class:el.className,id:el.id,right:el.getBoundingClientRect().right}))});assert.equal(issue,null,JSON.stringify(issue));};
 await page.goto('http://admin.test/admin.html');await page.locator('#gtr-admin-panel').waitFor({state:'visible'});
 assert.equal(await page.locator('.ride-tools a').count(),5);assert.equal(await page.locator('.ride-grid .ride-stat').count(),6);assert.equal(await page.locator('.topbar-nav').count(),0);assert.equal(await page.locator('#act-dashboard,#admin-home-alerts,#admin-participation-panel').count(),0);assert.equal(await page.locator('#stat-rides strong').textContent(),'1');await overflow();await page.screenshot({path:'/tmp/admin-hub-mobile.png',fullPage:true});
 assert.deepEqual(await page.locator('.ride-stat strong').allTextContents(),['13','0','1','1','—','1']);
 for(const key of ['next','alerts','requests']){
   await page.locator('#stat-'+key).click();await page.locator('#sheet-'+key).waitFor();await overflow();
   await page.getByRole('button',{name:/Fermer/}).click();
 }
 await page.locator('.ride-tools').getByRole('link',{name:'Itinéraires',exact:false}).click();
 await page.locator('#ar-rides-list .ar-ride-card').last().waitFor({state:'visible'});
 assert.equal(await page.locator('#ar-rides-list .ar-ride-card').count(),2);
 for(const width of [320,390,1100]){
  await page.setViewportSize({width,height:844});await overflow();
  const spacing=await page.evaluate(()=>{const list=document.querySelector('#ar-rides-list > .go-sc-list'),cards=[...list.querySelectorAll('.ar-ride-card')],style=getComputedStyle(cards[0]);return {gap:parseFloat(getComputedStyle(list).gap),border:parseFloat(style.borderTopWidth),accent:parseFloat(style.borderLeftWidth)};});
  assert(spacing.gap>=24);assert.equal(spacing.border,2);assert.equal(spacing.accent,4);
 }
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/admin-itineraires-mobile.png',fullPage:true});
 await page.getByRole('link',{name:'← Retour au Dashboard'}).click();await page.locator('.ride-grid').first().waitFor();
 await page.locator('#stat-rides').click();
 await page.getByRole('heading',{name:'Mes sorties',exact:true}).waitFor();
 assert.equal(await page.locator('a[href*="gestion-sorties.html?mode=create"], .tr-outings-create, [data-authorized-create-sortie]').count(),0);
 assert.equal(await page.locator('.tr-outings-tools').evaluate(el=>el.open),false);
 assert(await page.locator('#sorties-list').isVisible());
 for(const width of [320,390,1100]){await page.setViewportSize({width,height:844});await overflow();assert.equal(await page.locator('a[href*="gestion-sorties.html?mode=create"],.tr-outings-create,[data-authorized-create-sortie]').count(),0);}
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/admin-mes-sorties-mobile.png',fullPage:true});
 await page.getByRole('link',{name:'← Retour au Dashboard'}).click();await page.locator('.ride-grid').first().waitFor();

 await page.locator('#stat-alerts').click();await page.getByRole('link',{name:/Alertes de participation/}).last().click();await page.locator('#admin-participation-panel').waitFor({state:'visible'});assert(await page.getByRole('button',{name:'Activer les alertes sur cet appareil'}).isVisible());await overflow();await page.screenshot({path:'/tmp/admin-participations-mobile.png',fullPage:true});
 await page.getByRole('link',{name:'← Retour au Dashboard'}).click();await page.locator('.ride-grid').first().waitFor();assert.equal(await page.locator('#stat-rides strong').textContent(),'1');
 await page.locator('.ride-tools').getByRole('link',{name:/Alertes de l’accueil/}).click();await page.locator('.admin-ha-card').waitFor();assert(await page.locator('[data-alert-action=show]').isVisible());await overflow();await page.screenshot({path:'/tmp/admin-alertes-accueil-mobile.png',fullPage:true});

 await page.getByRole('link',{name:'← Retour au Dashboard'}).click();await page.locator('#stat-events').click();
 await page.locator('.metric').first().waitFor();
 assert.equal(await page.locator('.activity-hub-card').count(),6);
 assert.deepEqual(await page.locator('.metric b').allTextContents(),['1','2','1','1']);
 await page.locator('.metric').first().click();await page.locator('#pulse-body .pulse-row').click();
 assert((await page.locator('#pulse-name').innerText()).includes('Camille'));
 await page.keyboard.press('Escape');
 await page.locator('.metric').last().click();await page.locator('#pulse-body .pulse-row').click();
 assert((await page.locator('#pulse-name').innerText()).includes('Café'));
 await page.locator('#pulse-detail button').first().click();
 await page.locator('#pulse-period').selectOption('30');
 await overflow();await page.screenshot({path:'/tmp/admin-activite-mobile.png',fullPage:true});
 for(const width of [320,390,1100]){await page.setViewportSize({width,height:844});await overflow();}
 await page.setViewportSize({width:390,height:844});
 await page.locator('.pulse-more summary').click();await page.locator('.activity-hub-grid').getByRole('link',{name:/Vue d’ensemble/}).click();await page.getByRole('heading',{name:'Ce qui se passe sur le site'}).waitFor();assert.equal(await page.locator('[data-act-tab]').count(),0);
 await page.locator('#act-period').selectOption('7');await page.locator('[data-act-review-journeys=viewed]').click();await page.waitForURL('**/admin-activite-parcours.html?*');
 assert.equal(await page.locator('#act-period').inputValue(),'7');assert.equal(await page.locator('#act-journey-filter').inputValue(),'viewed');await page.locator('.act-visit-card').waitFor();
 const realCount=await page.locator('.act-visit-card').count(),realPanel=await page.locator('#act-analytics-panel').innerHTML();
 await page.locator('#act-demo-album').click();await page.getByRole('heading',{name:'Démonstration fictive'}).waitFor();
 assert((await page.locator('#act-session-detail').textContent()).includes('Photo 2/5 ouverte'));
 assert((await page.locator('#act-session-detail').textContent()).includes('Album apparu à l’écran : GoëloRides #15'));
 assert.equal(await page.locator('.act-visit-card').count(),realCount);assert.equal(await page.locator('#act-analytics-panel').innerHTML(),realPanel);
 assert.equal((await page.evaluate(()=>window.adminCalls)).filter(name=>name==='activity_event_log').length,0);
 await page.screenshot({path:'/tmp/admin-album-demo-mobile.png',fullPage:true});
 await page.getByRole('button',{name:'Fermer le détail'}).click();assert(await page.locator('#act-session-detail').isHidden());assert.equal(await page.locator('#act-demo-album').getAttribute('aria-expanded'),'false');

 await page.getByRole('link',{name:'← Retour à Activité'}).click();await page.locator('.metric').first().waitFor();
 assert(await page.locator('#pulse-features').isVisible());
 assert.equal(await page.locator('.pulse-more').evaluate(el=>el.open),false);
 assert.equal(await page.locator('.pulse-section .pulse-summary-link').getAttribute('href'),'http://admin.test/admin-activite-fonctionnalites.html');
 await page.locator('#pulse-features').click();
 await page.getByRole('heading',{name:'Synthèse'}).waitFor();
 assert.equal(await page.locator('#act-period').isVisible(),false);
 await page.locator('.ride-filters summary').click();assert(await page.locator('#act-period').isVisible());
 await page.locator('.ride-filters summary').click();
 const cards=page.locator('.feature-summary dl > div');
 assert.equal(await cards.count(),8);
 assert.deepEqual(await cards.locator('dt').allTextContents(),['Visites analysées','Fonctionnalités suivies','Part vue','Part utilisée après affichage','La plus utilisée','La moins découverte','À surveiller','Évolution des visites']);
 for(const width of [320,390,430,1100]){
  await page.setViewportSize({width,height:844});await overflow();
  assert(await cards.evaluateAll(items=>items.every(el=>el.clientHeight>0 && el.scrollWidth<=el.clientWidth+1)));
 }
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'/tmp/admin-features-mobile.png',fullPage:true});
 assert.deepEqual(await page.evaluate(()=>window.adminCalls),['admin_feature_daily']);
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 await page.waitForFunction(()=>window.adminCalls.length===2);
 await page.locator('.ft-toggle button').first().click();
 assert(await page.locator('.ft-detail').first().isVisible());
 await page.getByRole('link',{name:'← Retour à Activité'}).click();await page.locator('.pulse-more summary').click();await page.locator('.activity-hub-grid').getByRole('link',{name:/Retours réseau/}).click();await page.getByRole('heading',{name:'Visites répétées depuis un même réseau'}).waitFor();
 await page.locator('[data-act-network]').click();await page.waitForURL('**/admin-activite-parcours.html?*');await page.locator('[data-act-clear-network]').waitFor();assert.equal(new URL(page.url()).searchParams.get('network'),'a'.repeat(64));
 await page.getByRole('link',{name:'← Retour à Activité'}).click();await page.locator('.pulse-more summary').click();await page.locator('.activity-hub-grid').getByRole('link',{name:/Activité des utilisateurs/}).click();await page.locator('#act-member-category').waitFor();await overflow();
 await page.getByRole('link',{name:'← Retour à Activité'}).click();await page.locator('.pulse-more summary').click();await page.locator('.activity-hub-grid').getByRole('link',{name:/Exporter et nettoyer/}).click();await page.locator('#act-export-btn').waitFor();assert.equal(await page.locator('#act-period,#act-analytics-panel').count(),0);assert.deepEqual(await page.evaluate(()=>window.adminCalls),[]);
 await page.getByRole('link',{name:'Dashboard',exact:true}).click();await page.locator('.ride-grid').first().waitFor();
 await page.goto('http://admin.test/team-rider.html?leader=1');await page.locator('#dashboard').waitFor({state:'visible'});assert.equal(await page.locator('a[href*="gestion-sorties.html?mode=create"],.tr-outings-create,[data-authorized-create-sortie]').count(),0);await overflow();
 await page.goto('about:blank');
 await page.goto('http://admin.test/admin.html#admin-participation-panel');await page.waitForURL('**/admin-participations.html');await page.locator('#admin-participation-panel').waitFor({state:'visible'});
 for(const file of ['admin.html','admin-participations.html','admin-alertes-accueil.html','admin-activite.html','admin-activite-vue.html','admin-activite-parcours.html','admin-activite-fonctionnalites.html','admin-activite-reseaux.html','admin-activite-utilisateurs.html','admin-activite-outils.html']){await page.goto('http://admin.test/'+file+'?visitor=1');assert(await page.locator('#gtr-admin-panel').isHidden());assert(await page.locator('#gtr-admin-gate').isVisible());assert.deepEqual(await page.evaluate(()=>window.adminCalls),[]);}
 assert.deepEqual(errors,[]);await browser.close();console.log('PASS : Dashboard avec indicateurs et panneaux, navigation mobile des trois pages, retour, favoris historiques et contrôle admin.');
})().catch(e=>{console.error(e);process.exit(1)});
