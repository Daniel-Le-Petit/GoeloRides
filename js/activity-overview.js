/** Tableau de bord réservé à l'administration. Les identités viennent du serveur. */
(() => {
  'use strict';
  const $ = id => document.getElementById('pulse-' + id);
  const GA = window.GoeloActivity, insights = window.GoeloJourneyInsights;
  const dialog = $('detail'), content = $('content');
  const clock = new Intl.DateTimeFormat('fr-FR', {day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Paris'});
  const date = value => clock.format(new Date(value));
  let owner, version = 0, snapshot;
  function admin() {
    const s = window.GoeloAuthState.getState();
    return !s.pending && s.role === 'admin' && s.user?.id;
  }
  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  const hint = text => el('p', text, 'hint');
  function button(text, fn, cls) {
    const b = el('button', text, cls);
    b.type = 'button';
    b.onclick = fn;
    b.setAttribute('aria-haspopup','dialog');
    return b;
  }
  function popup(title, ...nodes) {
    if (!owner || admin() !== owner) return;
    $('name').textContent = title;
    $('body').replaceChildren(...nodes);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector('button').focus();
  }
  function label(e) {
    if (e.event_type === 'USER_LOGIN') return e.entity_type === 'demande' ? 'Demande d’accès' : 'Activité du compte';
    if (e.metadata.feature === 'sprint_start' && e.metadata.analytics_action === 'used') return 'Course du Sprint démarrée';
    const action = GA.detailTimelineLabel(e);
    const text = !action || action === 'Autre action enregistrée' ? GA.eventLabel(e) : action;
    return text + (e.route_title && !text.includes(e.route_title) ? ' · ' + e.route_title : '');
  }
  function useful(e) {
    return !GA.isScrollDepthEvent(e.event_type) && !['available','exposed'].includes(e.metadata.analytics_action);
  }
  function timeline(items,owners) {
    const list = el('div');
    for (const e of items.slice().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))) {
      const row = el('div',null,'step');
      row.append(el('time',date(e.created_at)+(owners?' · '+(owners.get(e)||'Non identifié'):'')),label(e));
      list.append(row);
    }
    if (!list.childElementCount) list.append(hint('Aucune action enregistrée sur cette période.'));
    return list;
  }
  function disclosure(title, build) {
    const d = el('details');
    d.append(el('summary',title));
    d.ontoggle = () => { if (d.open && d.children.length === 1) d.append(build()); };
    return d;
  }
  function row(title, sub, value, open, portion) {
    const b = button(null,open,'pulse-row'), left = el('span');
    left.append(el('b',title),el('small',sub));
    if (portion != null) {
      const bar = el('span',null,'track'), fill = el('i');
      fill.style.width = portion*100 + '%';
      bar.append(fill); left.append(bar);
    }
    b.append(left);
    if (value) b.append(el('strong',value));
    return b;
  }
  function metric(value, caption, fn) {
    const b = button(null,fn,'metric');
    b.append(el('b',value),caption);
    return b;
  }
  function featureLink() {
    const link = el('a','Voir la synthèse ›','pulse-summary-link');
    link.href = $('features').href;
    return link;
  }
  function panel(title, fn) {
    const section = el('section',null,'pulse-section'), head = el('header');
    head.append(el('h2',title),fn ? button('Tout voir ›',fn,'more') : featureLink());
    section.append(head);
    return section;
  }
  function render() {
    if (!snapshot || admin() !== owner) return;
    const {events,accounts,partial,now} = snapshot;
    const since = now - Number($('period').value)*86400000;
    const filtered = events.filter(e=>Date.parse(e.created_at)>=since);
    const byId = new Map(filtered.map(e=>[String(e.id),e]));
    const owners = new Map();
    const people = (accounts || []).map(a=>{
      const items = a.events.map(id=>byId.get(id)).filter(Boolean);
      items.forEach(e=>owners.set(e,a.name));
      const login = Date.parse(a.login)>=since ? a.login : null;
      const actions = items.filter(useful).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
      return {name:a.name,login,actions,last:Math.max(Date.parse(login)||0,...actions.map(e=>Date.parse(e.created_at)))};
    }).filter(a=>a.last).sort((a,b)=>b.last-a.last);
    const logins = people.filter(p=>p.login).sort((a,b)=>Date.parse(b.login)-Date.parse(a.login));
    const summary = insights.summarize(filtered,GA);
    const visits = summary.sessions;
    const features = summary.features.sort((a,b)=>b.used-a.used || b.seen-a.seen);
    const used = features.filter(f=>f.used);
    const gaps = features.filter(f=>f.seen && !f.used);
    function accountRow(p,compact=false) {
      const last = p.actions[0];
      const login = p.login ? 'Connexion le '+date(p.login) : 'Pas de connexion enregistrée sur la période';
      const recent = last && Date.parse(last.created_at)===p.last ? label(last) : 'Connexion';
      return row(compact?p.name+' · '+date(p.last):p.name,compact?recent:login,'',()=>{
        popup(p.name,hint(login),el('h3','Actions du compte'),timeline(p.actions));
      });
    }
    function accountsList(onlyLogin) {
      const list = onlyLogin ? logins : people;
      popup(onlyLogin?'Dernières connexions':'Comptes actifs',
        hint(accounts ? 'Une seule date de connexion est conservée par compte. Une session déjà ouverte permet aussi d’agir.' : 'Connexions indisponibles.'),
        ...list.map(p=>accountRow(p)),...(!list.length && accounts ? [hint('Aucun compte sur la période.')] : []));
    }
    function visitList() {
      popup('Visites',hint('Une nouvelle visite commence après 30 minutes d’inactivité. Les actions sans identifiant de visite sont exclues de ce compteur.'),
        ...visits.map(v=>{
          const actions = v.items.filter(useful);
          const names = new Set(v.items.map(e=>owners.get(e)).filter(Boolean));
          const who = names.size ? 'Compte observé · '+Array.from(names).join(', ') : 'Visite non identifiée';
          return disclosure(date(v.items[0].created_at)+' · '+who+' · '+actions.length+' action(s)',()=>{
            const list = el('div');
            for (const e of actions) {
              const step = el('div',null,'step');
              step.append(el('time',date(e.created_at)+' · '+(owners.get(e)||'Non identifié')),label(e));
              list.append(step);
            }
            return actions.length?list:hint('Aucune action détaillée.');
          });
        }));
    }
    function featureDetail(f) {
      const actions = filtered.filter(e=>e.visitor_session_id && ((e.metadata.feature===f.key && e.metadata.analytics_action==='used') ||
        (f.key==='participation' && e.event_type==='RIDE_PARTICIPATE_CLICKED')));
      const breakdown = new Map();
      for (const e of actions) {
        const text = label(e);
        breakdown.set(text,(breakdown.get(text)||0)+1);
      }
      popup(f.label,hint(f.eligible ? 'Par visite · '+f.eligible+' avec mesure, '+f.seen+' avec affichage, '+f.used+' avec interaction.' : 'Aucune mesure disponible.'),
        el('h3','Comment elle est utilisée'),
        ...Array.from(breakdown,([text,n])=>el('div',text+' × '+n,'step')),
        hint(f.seenWithoutUse+' visite(s) avec affichage sans interaction. '+f.unseen+' sans affichage ni interaction observés. '+f.errors+' avec erreur.'),
        hint(f.suggestion),el('h3','Actions enregistrées'),timeline(actions,owners));
    }
    function featureRow(f) {
      const info = f.seen ? f.seen+' affichage'+(f.seen>1?'s':'')+' · '+f.seenWithoutUse+' sans interaction' :
        f.used ? 'Interaction sans affichage mesuré' : f.eligible ? 'Affichage non observé' : 'Aucune mesure';
      return row(f.label,info,
        f.eligible ? f.used+' / '+f.eligible : '—',()=>featureDetail(f),f.eligible?f.used/f.eligible:null);
    }
    function featureList(list,title) {
      popup(title,featureLink(),hint('Visites avec interaction sur les visites mesurées pour chaque fonctionnalité. Un clic ne garantit pas la réussite.'),
        ...(list.length ? list.map(featureRow) : [hint('Aucun résultat sur la période.')]));
    }
    const metrics = el('div',null,'pulse-metrics');
    metrics.append(metric(accounts?logins.length:'—','Comptes connectés',()=>accountsList(true)),
      metric(visits.length,'Visites',visitList),
      metric(used.length,'Fonctionnalités utilisées',()=>featureList(used,'Fonctionnalités utilisées')),
      metric(gaps.length,'Vues sans interaction',()=>featureList(gaps,'Vues sans aucune interaction')));
    const panels = el('div',null,'pulse-panels');
    const activity = panel('Dernières activités',()=>accountsList(false));
    activity.append(hint('Heure de Paris · Comptes identifiés'));
    people.slice(0,6).forEach(p=>activity.append(accountRow(p,true)));
    if (!people.length) activity.append(hint(accounts?'Aucun compte actif sur la période. Voir les visites non identifiées.':'Comptes indisponibles.'));
    activity.append(button('Voir les visites ›',visitList,'more'));
    const tools = panel('Aperçu des usages');
    tools.append(hint('Visites avec interaction / visites mesurées · Activités administrateur incluses'));
    used.slice(0,4).forEach(f=>tools.append(featureRow(f)));
    if (!used.length) tools.append(hint('Aucune utilisation mesurée.'));
    if (gaps.length) {
      tools.append(el('h3','Vues sans interaction'));
      gaps.slice(0,2).forEach(f=>tools.append(featureRow(f)));
    }
    tools.append(button('Détail des visites par fonctionnalité ›',()=>featureList(features,'Toutes les fonctionnalités'),'more'));
    panels.append(activity,tools);
    content.replaceChildren(metrics,panels);
    $('status').textContent='Mis à jour le '+date(now)+' · Robots détectés exclus'+(partial?' · Historique partiel, 5 000 événements maximum':'')+(accounts?'':' · Connexions indisponibles');
  }
  async function load() {
    if (!owner || admin()!==owner) return;
    const token=++version, now=Date.now();
    $('refresh').disabled=true;
    $('status').textContent='Chargement…';
    try {
      const sb=window.goeloGetSb();
      const [history,users]=await Promise.allSettled([insights.collect(sb,now),sb.rpc('admin_activity_accounts')]);
      if (token!==version || admin()!==owner) return;
      if (history.status!=='fulfilled') throw Error();
      const rows=history.value.rows.filter(Boolean);
      const events=GA.formatEvents(rows).filter(e=>!insights.automated(e));
      events.forEach((e,i)=>{ e.entity_type=rows[i].entity_type; });
      const accounts=Array.isArray(users.value?.data)?users.value.data:null;
      snapshot={events,accounts,partial:history.value.partial,now};
      render();
    } catch {
      if (token===version) $('status').textContent=snapshot?'Actualisation impossible. Données précédentes affichées.':'Lecture impossible. Réessaie avec Actualiser.';
    } finally { if (token===version) $('refresh').disabled=false; }
  }
  function sync() {
    const next=admin();
    if (owner===next) return;
    version++; owner=next; snapshot=null;
    dialog.close(); $('body').replaceChildren(); $('name').textContent='';
    content.replaceChildren(); $('status').textContent='';
    if (owner) load();
  }
  $('period').onchange=render;
  $('refresh').onclick=load;
  window.addEventListener('goelo:role-ready',sync);
  window.addEventListener('goelo:auth-state',sync);
  sync();
})();
