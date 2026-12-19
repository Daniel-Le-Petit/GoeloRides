const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('le Dashboard ne contient que son titre et ses dix cadres regroupés, sans détail ni requête d’activité',()=>{
 const html=read('admin.html');const main=html.slice(html.indexOf('<div id="gtr-admin-panel"'),html.indexOf('</div><!-- /#gtr-admin-panel -->'));
 assert.equal((main.match(/<a href=/g)||[]).length,10);assert(!/<section|<details|<table|<textarea/.test(main));
 for(const id of ['id="act-dashboard"','id="admin-home-alerts"','id="admin-participation-panel"'])assert(!main.includes(id));
 for(const script of ['gestion-team-rider-admin.js','goelo-admin-activity.js','admin-home-alerts.js','admin-participation-notifications.js','goelo-onesignal.js'])assert(!html.includes('src="js/'+script)&&!html.includes('src="'+script));
 for(const target of ['admin-participations.html','admin-alertes-accueil.html','admin-activite.html'])assert(main.includes('href="'+target+'"'));
});
test('chaque page de détail conserve ses contrôles, son module et un retour Dashboard',()=>{
 for(const [file,id,script] of [['admin-participations.html','admin-participation-panel','admin-participation-notifications.js'],['admin-alertes-accueil.html','admin-home-alerts','admin-home-alerts.js'],['admin-activite-vue.html','act-dashboard','goelo-admin-activity.js']]){
  const html=read(file);assert(html.includes('href="admin.html">← Retour au Dashboard')||html.includes('href="admin.html">Dashboard'));assert(html.includes('id="'+id+'"'));assert(html.includes('src="js/'+script));assert(html.includes('src="js/admin-page.js'));
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length,file+' : identifiant dupliqué');
 }
 assert(read('admin-participations.html').includes('data-apn-page="true"'));
 assert(read('admin-activite-outils.html').includes('id="act-export-btn"'));assert(read('admin-activite-utilisateurs.html').includes('data-activity-view="members"'));
});
function setup({file='admin.html',hash='',admin=false,activity=false}={}){
 const elements=new Map(),handlers={},redirects=[];let initialized=0;
 const el=id=>{if(!elements.has(id))elements.set(id,{style:{},hidden:true,textContent:'',addEventListener(){}});return elements.get(id)};
 const link=el('link');const c={document:{readyState:'complete',getElementById:id=>id==='act-dashboard'&&!activity?null:el(id),querySelectorAll:()=>[link]},location:{pathname:'/'+file,hash,replace:to=>redirects.push(to)},GOELO_ROLE:admin?'admin':'visitor',GOELO_USER:admin?{id:'admin'}:null,GOELO_DISPLAY_NAME:'Daniel',addEventListener:(name,fn)=>handlers[name]=fn,GoeloAdminActivity:{init:()=>initialized++}};c.window=c;vm.createContext(c);vm.runInContext(read('js/admin-page.js'),c);return {c,el,handlers,redirects,initialized:()=>initialized};
}
test('l’accès au contenu exige une session admin, y compris après un changement de rôle',()=>{
 const a=setup();assert.equal(a.el('gtr-admin-panel').style.display,'none');assert.equal(a.initialized(),0);
 a.c.GOELO_ROLE='admin';a.c.GOELO_USER={id:'admin'};a.handlers['goelo:role-ready']();assert.equal(a.el('gtr-admin-panel').style.display,'block');assert.equal(a.initialized(),0);
 a.c.GOELO_ROLE='user';a.handlers['goelo:auth-state']();assert.equal(a.el('gtr-admin-panel').style.display,'none');assert.equal(a.el('link').hidden,true);
 const b=setup({admin:true,activity:true,file:'admin-activite.html'});assert.equal(b.initialized(),1);b.handlers['goelo:role-ready']();assert.equal(b.initialized(),1);
});
test('les anciens favoris profonds restent utilisables sans charger le détail sur le hub',()=>{
 for(const [hash,target] of [['#act-dashboard','admin-activite.html'],['#admin-home-alerts','admin-alertes-accueil.html'],['#admin-participation-panel','admin-participations.html']]){
  const a=setup({hash});assert.deepEqual(a.redirects,[target]);assert.equal(a.initialized(),0);
 }
});

function dashboardReturn({page='allrides.html',search='',referrer='',role='visitor'}={}){
 const handlers={},host={children:[],firstChild:null,insertBefore(link){if(!this.children.includes(link))this.children.unshift(link);link.parentNode=this;this.firstChild=this.children[0]},removeChild(link){this.children=this.children.filter(n=>n!==link);link.parentNode=null;this.firstChild=this.children[0]||null}};
 const c={URL,URLSearchParams,location:{pathname:'/'+page,search,origin:'https://goelorides.onrender.com'},document:{readyState:'complete',referrer,querySelector:()=>host,createElement:()=>({parentNode:null})},GOELO_ROLE:role,addEventListener:(key,fn)=>handlers[key]=fn};c.window=c;vm.createContext(c);vm.runInContext(read('js/admin-dashboard-return.js'),c);return {c,host,handlers};
}
test('retour explicite pour les pages appelées depuis le Dashboard, même après rechargement',()=>{
 for(const page of ['allrides.html','gestion-sorties.html','admin-approbations.html','admin-cyclistes.html','team-rider.html','community-manager.html']){
  const a=dashboardReturn({page,search:'?mode=create&from=admin'});assert.equal(a.host.children.length,1);assert.equal(a.host.children[0].href,'admin.html');assert.equal(a.host.children[0].textContent,'← Retour au Dashboard');
  const b=dashboardReturn({page,referrer:'https://goelorides.onrender.com/admin.html'});assert.equal(b.host.children.length,1);
 }
 assert.equal(dashboardReturn({page:'admin-sondages.html'}).host.children.length,1);
});
test('les vues publiques et Ride Leader ordinaires ne montrent pas de lien admin ; le rôle tardif est pris en compte',()=>{
 const a=dashboardReturn();assert.equal(a.host.children.length,0);a.c.GOELO_ROLE='admin';a.handlers['goelo:role-ready']();assert.equal(a.host.children.length,1);a.c.GOELO_ROLE='user';a.handlers['goelo:auth-state']();assert.equal(a.host.children.length,0);
 assert.equal(dashboardReturn({page:'gestion-sorties.html',role:'team_rider'}).host.children.length,0);assert.equal(dashboardReturn({page:'sorties.html',role:'admin'}).host.children.length,0);
 for(const file of ['gestion-sorties.html','allrides.html','admin-sondages.html'])assert(read(file).includes('js/admin-dashboard-return.js?v=20261103'));
});

test('Activité est un hub de six liens, sans compteur, filtre, tableau ni module analytique',()=>{
 const html=read('admin-activite.html'),main=html.slice(html.indexOf('<div id="gtr-admin-panel"'),html.indexOf('</div><!-- /#gtr-admin-panel -->'));
 assert.equal((main.match(/class="activity-hub-card"/g)||[]).length,6);
 for(const token of ['id="act-dashboard"','id="act-export-btn"','id="act-period"','data-act-tab=','<table','<details'])assert(!main.includes(token));
 for(const script of ['goelo-admin-activity.js','goelo-activity.js','goelo-network-insights.js'])assert(!html.includes('src="js/'+script));
});
test('chaque cadre ouvre une page dédiée avec une seule rubrique et ses retours',()=>{
 const pages={vue:'overview',parcours:'journeys',fonctionnalites:'features',reseaux:'networks',utilisateurs:'members',outils:'tools'};
 const hub=read('admin-activite.html');
 for(const [slug,view]of Object.entries(pages)){
  const file='admin-activite-'+slug+'.html',html=read(file);assert(hub.includes('href="'+file+'"'));assert(html.includes('data-activity-view="'+view+'"'));assert(html.includes('href="admin-activite.html">← Retour à Activité'));assert(html.includes('href="admin.html">Dashboard'));
  assert(!html.includes('data-act-tab='));
  assert.equal(html.includes('id="act-export-btn"'),view==='tools');
  assert.equal(html.includes('id="act-cleanup-btn"'),view==='tools');
  assert.equal(html.includes('id="act-period"'),view!=='tools');
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size,file);
 }
});

test('toutes les anciennes destinations du menu sont accessibles depuis les cadres, sans liste dupliquée en haut',()=>{
 const html=read('admin.html'),targets=[...html.matchAll(/<a href="([^"]+)"><strong>/g)].map(m=>m[1].split('?')[0]);
 for(const page of ['admin-activite.html','admin-participations.html','admin-approbations.html','admin-cyclistes.html','admin-sondages.html','admin-alertes-accueil.html','admin-photos.html','allrides.html','team-rider.html','community-manager.html'])assert(targets.includes(page),page);
 assert.equal(new Set(targets).size,10);assert.equal((html.match(/class="admin-hub-group"/g)||[]).length,3);
 for(const page of ['admin.html','admin-activite.html','admin-participations.html','admin-alertes-accueil.html','admin-approbations.html','admin-cyclistes.html','admin-sondages.html','community-manager.html','admin-activite-vue.html','admin-activite-parcours.html','admin-activite-fonctionnalites.html','admin-activite-reseaux.html','admin-activite-utilisateurs.html','admin-activite-outils.html'])assert(!read(page).includes('<nav class="topbar-nav"'),page);
});
test('les quatre nouvelles destinations ont un retour Dashboard dans leur espace protégé',()=>{
 for(const page of ['admin-approbations.html','admin-cyclistes.html','team-rider.html','community-manager.html']){
  const html=read(page);assert(html.includes('js/admin-dashboard-return.js?v=20261103-menu'));assert(html.includes('css/components/admin-dashboard-return.css?v=20261103-menu'));
  const a=dashboardReturn({page,search:'?from=admin'});assert.equal(a.host.children[0].textContent,'← Retour au Dashboard');
  const visitor=dashboardReturn({page,role:'visitor'});assert.equal(visitor.host.children.length,0);
 }
});

test('Mes sorties : aucun raccourci de création, quel que soit le rôle',()=>{
 const hub=read('admin.html'),page=read('team-rider.html');
 assert(!hub.includes('<strong>Gérer les sorties</strong>'));assert(!hub.includes('<strong>＋ Créer une sortie</strong>'));
 assert.equal((hub.match(/<strong>Mes sorties<\/strong>/g)||[]).length,1);
 assert(page.includes('<h1>Mes sorties</h1>'));
 assert(!page.includes('tr-outings-create'));
 assert(!page.includes('data-authorized-create-sortie'));
 assert(!page.includes('gestion-sorties.html?mode=create'));
 assert(!read('js/team-rider.js').includes('syncAuthorizedCreate'));
 assert(page.indexOf('class="tr-outings-tools"')>page.indexOf('id="sorties-list"'));
 assert(page.includes('id="urgence-section"'));assert(page.includes('id="demands-section"'));
});

test('le raccourci d’accueil reste disponible pour Ride Leaders et admins authentifiés',()=>{
 const actions={hidden:true},group={classList:{toggle(){}}};let sync;
 const context={document:{readyState:'complete',querySelector:selector=>selector==='[data-home-admin-actions]'?actions:group},window:{GoeloAuthState:{getState:()=>({pending:true,role:'visitor',user:null}),subscribe:fn=>sync=fn},addEventListener(){}}};
 vm.runInNewContext(read('js/home-admin-actions.js'),context);
 for(const [role,user,pending,hidden] of [['visitor',null,false,true],['user',{id:'u'},false,true],['team_rider',{id:'r'},false,false],['admin',{id:'a'},false,false],['admin',{id:'a'},true,true]]){sync({role,user,pending});assert.equal(actions.hidden,hidden);}
});

test('Mes sorties : aucun écran vide, même si le rôle est déjà résolu ou arrive plus tard', async()=>{
 const html=read('team-rider.html');
 assert.match(html,/<div id="gate-panel">/);
 assert.match(html,/<main class="main" id="dashboard" style="display:none">/);
 assert.match(html,/<div class="topbar-badge go-role-badge" id="role-badge" style="display:none"><\/div>/);
 function setup(initial,readyState='complete'){
  const elements=new Map(), listeners={}, links=[{style:{},hidden:true},{style:{},hidden:true}];
  const el=id=>{if(!elements.has(id))elements.set(id,{style:{},textContent:'',innerHTML:''});return elements.get(id)};
  let state=initial, subscriber, timeout;
  const c={console:{log(){},warn(){},error(){}},setTimeout:fn=>{timeout=fn},document:{readyState,getElementById:el,querySelectorAll:()=>links,addEventListener:(name,fn)=>listeners[name]=fn},addEventListener(){},goeloGetSb:()=>null,GoeloAuthState:{getState:()=>state,subscribe:fn=>subscriber=fn}};
  c.window=c;
  vm.runInNewContext(read('js/team-rider.js'),c);
  if(readyState==='loading')listeners.DOMContentLoaded();
  return {el,links,change(value){state=value;subscriber(state)},timeout:()=>timeout()};
 }
 const visitor={role:'visitor',user:null,pending:false},pending={...visitor,pending:true};
 const a=setup(pending,'loading');
 assert.equal(a.el('gate-panel').style.display,'block');assert.equal(a.el('dashboard').style.display,'none');assert.match(a.el('gate-status').textContent,/Vérification/);
 a.timeout();assert.match(a.el('gate-status').textContent,/trop de temps/);
 a.change(visitor);assert.equal(a.el('gate-panel').style.display,'block');assert.match(a.el('gate-status').textContent,/Connecte-toi/);
 const b=setup(visitor);assert.equal(b.el('gate-panel').style.display,'block');
 for(const role of ['team_rider','admin']){
  const state={role,user:{id:role},pending:false};a.change(state);
  assert.equal(a.el('dashboard').style.display,'block');assert.equal(a.el('gate-panel').style.display,'none');
  const fresh=setup(state);assert.equal(fresh.el('dashboard').style.display,'block');
  await Promise.resolve();
 }
 a.change({role:'user',user:{id:'cyclist'},pending:false});assert.equal(a.el('dashboard').style.display,'none');assert.equal(a.el('gate-panel').style.display,'block');assert.equal(a.el('demands-section').style.display,'none');
 a.change({role:'team_rider',user:{id:'rl'},pending:false});assert.equal(a.el('dashboard').style.display,'block');
 a.change(visitor);assert.equal(a.el('dashboard').style.display,'none');
});

test('Le menu personnel contient Mes sorties une seule fois sous Mon profil, sans Mes inscriptions',()=>{
 const html=read('profile.html'),source=read('js/goelo-navbar.js');
 assert(!html.includes('class="ac-account-nav"'));
 assert(html.includes('class="ac-outings-link" href="my-bookings.html"'));
 const init=source.slice(source.indexOf('  var NAV_LINKS'),source.indexOf('  function collectExtras'));
 const builders=vm.runInNewContext(init+'\n({buildNavbarHtml,buildDrawerHtml})');
 const desktop=builders.buildNavbarHtml('home','default'), mobile=builders.buildDrawerHtml('home');
 for(const menu of [desktop,mobile]){
  assert.equal((menu.match(/>Mes sorties<\/a>/g)||[]).length,1);
  assert(!menu.includes('Mes inscriptions'));
  assert(menu.indexOf('>Mon profil</a>')<menu.indexOf('>Mes sorties</a>'));
  assert(menu.indexOf('>Mes sorties</a>')>menu.indexOf('>Le Café du Goëlo</a>'));
  assert.match(menu,/data-goelo-my-rides hidden style="display:none"/);
 }
 const anchor={tagName:'A',style:{}},child={href:''},item={tagName:'LI',style:{},querySelector:()=>child};
 const syncCode=source.match(/  function syncMyRides\([\s\S]*?\n  }\n/)[0];
 const sync=vm.runInNewContext(syncCode+'\n syncMyRides',{global:{document:{querySelectorAll:()=>[anchor,item]}}});
 for(const [role,pending,user,href,hidden] of [['visitor',false,null,'my-bookings.html',true],['user',false,{id:'u'},'my-bookings.html',false],['team_rider',false,{id:'r'},'team-rider.html',false],['admin',false,{id:'a'},'team-rider.html',false],['admin',true,{id:'a'},'team-rider.html',true]]){
  sync(role,user,pending);assert.equal(anchor.href,href);assert.equal(child.href,href);assert.equal(anchor.hidden,hidden);assert.equal(item.hidden,hidden);
 }
});

test('Café du Goëlo : Moi affiche Mes sorties et respecte la destination du rôle',()=>{
 const source=read('js/cafe.js');
 const draw=source.slice(source.indexOf('function drawList(){'),source.indexOf('function drawChat('));
 const list={innerHTML:''},nav={innerHTML:''},state={role:'user',pseudo:'Test'};
 const context={window:{GoeloAuthState:{getState:()=>state}},rooms:[],tab:3,admin:false,$:s=>s==='nav'?nav:list,button:()=>'',icon:()=>'',badge:()=>'',esc:s=>s};
 const render=vm.runInNewContext(draw+'\n drawList',context);
 for(const [role,href] of [['user','my-bookings.html'],['team_rider','team-rider.html'],['admin','team-rider.html']]){
  state.role=role;render();
  assert(list.innerHTML.includes('href="'+href+'">Mes sorties</a>'));
  assert(!list.innerHTML.includes('Mes inscriptions'));
  assert(list.innerHTML.includes('href="profile.html">Mon profil</a>'));
 }
});
