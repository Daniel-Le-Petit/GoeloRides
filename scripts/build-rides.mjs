import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const origin = 'https://goelorides.onrender.com/';
const read = file => readFileSync(file, 'utf8');
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const text = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';
const paris = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short'
});

// Match the editor's scheduled local time. Skip ambiguous or missing DST times.
function departure(date, time) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
  const choices = ['+01:00', '+02:00'].map(offset => date + 'T' + time + ':00' + offset)
    .filter(iso => Number.isFinite(Date.parse(iso)) && paris.format(new Date(iso)) === date + ' ' + time);
  if (choices.length === 1) return choices[0];
}

export function project(row, now = Date.now()) {
  const id = String(row.id ?? '');
  if (!/^(?:\d+|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.test(id) ||
      row.is_active !== true || row.visibility !== 'public' ||
      !['publiee', 'published', 'open'].includes(row.status)) return;
  const startDate = departure(row.date, row.time);
  const name = text(row.track_name);
  if (!name || !startDate || Date.parse(startDate) <= now) return;
  const metric = (v, unit) => /^\d+(?:\.\d+)?$/.test(v) ? Number(v).toLocaleString('fr-FR') + unit : '';
  return { id, name, startDate, group: text(row.group_label), city: text(row.city),
    place: text(row.place), km: metric(row.total ?? row.km, ' km'),
    gain: metric(row.gain ?? row.dplus, ' m') };
}

export async function fetchRides() {
  const config = read('js/goelo-config.js');
  const url = new URL('/rest/v1/routes', config.match(/SUPABASE_URL:\s*"([^"]+)"/)[1]);
  const key = config.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/)[1];
  // Project only public fields at the API boundary, never the entire front_config.
  const select = ['id','is_active','track_name','group_label','visibility:front_config->>visibility',
    'status:front_config->>sortieStatus','date:front_config->>rideDateIso','time:front_config->>rideTime',
    'place:front_config->>meetPlace','city:front_config->>city','km:front_config->>km',
    'dplus:front_config->>dplus','total:front_config->stats->>totalKm','gain:front_config->stats->>elevGainM'];
  url.search = new URLSearchParams({select: select.join(','), is_active: 'eq.true',
    'front_config->>visibility': 'eq.public', 'front_config->>sortieStatus': 'in.(publiee,published,open)',
    'front_config->>rideDateIso': 'gte.' + paris.format(new Date()).slice(0,10), order: 'id.asc', limit: '100'});
  const rides = [];
  for (let offset = 0; ; ) {
    url.searchParams.set('offset', offset);
    const response = await fetch(url, {headers: {apikey: key, Authorization: 'Bearer ' + key},
      signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw Error('Public routes HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw Error('Invalid public routes response');
    for (const row of rows) {
      const ride = project(row);
      if (ride) rides.push(ride);
    }
    if (rows.length < 100) break;
    offset += rows.length;
  }
  return rides.sort((a,b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
}

const filename = r => 'sortie-' + r.id + '.html';
const label = r => [r.name, r.km, r.startDate.slice(0,10).split('-').reverse().join('/')].filter(Boolean).join(' · ');
const digest = rides => createHash('sha256').update(json(rides)).digest('hex');

export function page(template, r) {
  const url = origin + filename(r);
  const title = label(r) + ' · GoëloRides';
  const date = new Date(r.startDate).toLocaleString('fr-FR', {
    timeZone:'Europe/Paris', dateStyle:'long', timeStyle:'short'});
  const calendar = unit => new Date(r.startDate).toLocaleDateString('fr-FR',
    { timeZone:'Europe/Paris', [unit]:unit === 'day' ? 'numeric' : 'short' });
  const place = [r.place,r.city].filter(Boolean).join(', ');
  const description = ['Sortie vélo', date, place, r.group, r.km, r.gain && 'Dénivelé ' + r.gain].filter(Boolean).join(' · ');
  const schema = {'@context':'https://schema.org', '@type':'WebPage', name:r.name, description, url, inLanguage:'fr-FR'};
  if (r.place && r.city) schema.mainEntity = {
    '@type':'SportsEvent', name:r.name, sport:'Cyclisme', startDate:r.startDate, description, url,
    eventStatus:'https://schema.org/EventScheduled', image:origin+'assets/hero-accueil.png',
    location:{'@type':'Place',name:r.place,address:{'@type':'PostalAddress',addressLocality:r.city}},
    organizer:{'@type':'Organization',name:'GoëloRides',url:origin}
  };
  const tags = `<meta name="goelo-ride-id" content="${r.id}">
  <link rel="canonical" href="${url}">
  <meta property="og:url" content="${url}">
  <meta property="og:locale" content="fr_FR">
  <meta property="og:site_name" content="GoëloRides">
  <script type="application/ld+json">${json(schema)}</script>`;
  let html = template.replace('<meta name="robots" content="noindex, follow">', () => tags)
    .replace(/<title>.*?<\/title>/, () => '<title>' + escape(title) + '</title>')
    .replace(/(<meta (?:name="description"|property="og:(?:description|title)") content=")[^"]*/g,
      (_, prefix) => prefix + escape(prefix.includes('og:title') ? title : description));
  for (const [field, value] of Object.entries({title:r.name,datetime:date,'metric-group':r.group,
    'cal-day':calendar('day'),'cal-month':calendar('month'),'cal-wd':calendar('weekday'),
    'metric-sport':'Vélo',km:r.km,dplus:r.gain,place,start:r.startDate.slice(11,16)})) {
    if (value) html = html.replace(new RegExp('(id="pd-' + field + '">)[^<]*'), (_, tag) => tag + escape(value));
  }
  if (!html.includes(tags) || html.includes('name="robots"')) throw Error('Unexpected ride template');
  return html;
}

export function build(rides, out = 'public-build') {
  // Always start from a clean checkout. Never reuse stale generated pages.
  mkdirSync(out);
  for (const file of readdirSync('.')) {
    if (['.git','.github','node_modules',out,'public-build'].includes(file) || file.startsWith('.env')) continue;
    cpSync(file,join(out,file),{recursive:true,filter:src => !['scripts/build-rides.mjs','scripts/build-rides.test.mjs','scripts/README-public-rides.md'].includes(src)});
  }
  const save = (file, content) => writeFileSync(join(out,file),content);
  const template = read('parcours.html');
  for (const ride of rides) save(filename(ride),page(template,ride));
  save('sitemap.xml',read('sitemap.xml').replace('</urlset>',rides.map(r =>
    '  <url><loc>' + origin + filename(r) + '</loc></url>\n').join('') + '</urlset>'));
  for (const file of ['index.html','sorties.html']) {
    let html = read(file).replace('</head>', '<script>window.goeloPublicRideIds=' + json(rides.map(r=>r.id)) + '</script>\n</head>')
      .replace(/js\/sortie-cards.js\?v=[\w-]+/g,'js/sortie-cards.js?v=public-rides-1');
    if (file === 'sorties.html' && rides.length) {
      const list = rides.map(r => '<li><a href="' + filename(r) + '">' + escape(label(r)) + '</a></li>').join('\n');
      html = html.replace('</main>', () => '<noscript><ul>' + list + '</ul></noscript>\n</main>')
        .replace(/(<script type="application\/ld\+json">)([\s\S]*?)<\/script>/, (_, tag, data) =>
          tag + json({...JSON.parse(data),mainEntity:{'@type':'ItemList',itemListElement:rides.map((r,i) =>
            ({'@type':'ListItem',position:i+1,name:label(r),url:origin+filename(r)}))}}) + '</script>');
    }
    save(file,html);
  }
  save('rides-version.txt',digest(rides));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const check = process.argv.includes('--check');
  const rides = await fetchRides().catch(error => {
    if (check) throw error;
    console.error('Publishing without ride snapshots:',error.message);
    return [];
  });
  if (check) {
    const current = await fetch(origin+'rides-version.txt',{signal:AbortSignal.timeout(15000)});
    if (!current.ok) throw Error('No deployed ride version');
    console.log((await current.text()).trim() === digest(rides) ? 'current' : 'changed');
  } else {
    build(rides);
    console.log('Public rides:', rides.length);
  }
}
