(() => {
  'use strict';
  let user, revision = 0;
  const cards = document.querySelectorAll('.ride-stat');
  for (const card of cards) {
    card.dataset.caption = card.querySelector('small').textContent;
    const sheet = document.getElementById(card.getAttribute('aria-controls'));
    if (sheet) card.onclick = () => sheet.showModal();
  }

  function show(key, value, caption, lines = []) {
    const card = document.getElementById('stat-' + key);
    card.querySelector('strong').textContent = value.toLocaleString('fr-FR');
    card.querySelector('small').textContent = caption || card.dataset.caption;
    const list = document.querySelector('#sheet-' + key + ' ul');
    if (list) list.replaceChildren(...lines.map(line => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }));
  }

  function schedule(rows, now) {
    const zone = { timeZone:'Europe/Paris' };
    const today = now.toLocaleDateString('sv-SE', zone);
    const time = now.toLocaleTimeString('fr-FR', zone).slice(0,5);
    const upcoming = rows.filter(r =>
      (r.visibility || 'public') === 'public' &&
      !/^(cancelled|canceled|annulee|annulée|brouillon|draft)$/i.test(r.status) &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.day) &&
      (r.day > today || (r.day === today && r.departure?.slice(0,5) >= time))
    ).sort((a,b) => (a.day + (a.departure || '99')).localeCompare(b.day + (b.departure || '99')));
    show('rides', upcoming.length);
    const ride = upcoming[0];
    if (!ride) return show('next','—','Aucune prévue',['Aucune sortie publique à venir.']);
    const date = new Date(ride.day + 'T12:00Z');
    const label = date.toLocaleDateString('fr-FR',{...zone,weekday:'long',day:'numeric',month:'long',year:'numeric'});
    show('next', ride.day.slice(8), date.toLocaleDateString('fr-FR',{...zone,month:'long'}) +
      (ride.departure ? ' · ' + ride.departure.slice(0,5) : ''),
      [ride.track_name, label, ride.departure && 'Départ à ' + ride.departure, ride.group_label, ride.place].filter(Boolean));
  }

  window.GoeloAdminStats = id => {
    if (user === id) return;
    user = id;
    const version = ++revision;
    document.querySelectorAll('.ride-sheet[open]').forEach(sheet => sheet.close());
    cards.forEach(card => show(card.id.slice(5),'…',null,['Chargement…']));
    if (!id) return;
    const now = new Date();
    async function load(keys, query, render) {
      try {
        const result = await query(window.goeloGetSb());
        if (version !== revision) return;
        if (result.error || result.data?.ok === false) throw Error();
        render(result.data, result.count);
      } catch {
        if (version === revision) keys.forEach(key => show(key,'—','Indisponible',['Données indisponibles.']));
      }
    }
    load(['next','rides'], sb => sb.from('routes')
      .select('track_name,group_label,day:front_config->>rideDateIso,departure:front_config->>rideTime,place:front_config->>meetPlace,status:front_config->>sortieStatus,visibility:front_config->>visibility',{count:'exact'})
      .eq('is_active',true).gte('front_config->>rideDateIso',now.toLocaleDateString('sv-SE',{timeZone:'Europe/Paris'})),
      (rows,count) => {
        if (rows.length !== count) throw Error();
        schedule(rows,now);
      });
    load(['alerts'], sb => sb.rpc('admin_participation_notifications_list',{p_subscription_id:null}), data => {
      if (!Number.isInteger(data.unread_count)) throw Error();
      const lines = data.items.filter(n => !n.is_read).slice(0,5).map(n =>
        [n.participant_name, n.action === 'account_created' ? 'a créé son compte' :
          n.action === 'joined' ? 'participe à' : 's’est désinscrit·e de', n.route_title].filter(Boolean).join(' '));
      show('alerts',data.unread_count,null,lines.length ? lines :
        [data.unread_count ? 'Consulte les alertes pour voir les messages plus anciens.' : 'Aucune alerte non lue.']);
    });
    load(['requests'], sb => sb.from('demandes').select('first_name,last_name',{count:'exact'})
      .eq('status','pending').order('created_at',{ascending:false}).limit(5), (rows,count) => {
      if (!Number.isInteger(count)) throw Error();
      show('requests',count,null,count ? rows.map(r => [r.first_name,r.last_name].filter(Boolean).join(' ') || 'Nom indisponible') : ['Aucune demande en attente.']);
    });
    load(['members'], sb => sb.rpc('admin_profiles_list'), data => {
      const profiles = data.profiles || data;
      if (!Array.isArray(profiles)) throw Error();
      show('members',profiles.length);
    });
    load(['events'], sb => sb.from('activity_feed_human').select('id',{head:true,count:'exact'})
      .gte('created_at',new Date(now - 86400000).toISOString()).lte('created_at',now.toISOString()), (_,count) => {
      if (!Number.isInteger(count)) throw Error();
      show('events',count);
    });
  };
})();
