import '../../../js/goelo-calendar.js';

// Public calendar links must work without the app session. Use only anonymous reads.
Deno.serve(async function(request){
  if(request.method!=='GET' && request.method!=='HEAD')return new Response(null,{status:405});
  var path=new URL(request.url).pathname;
  var match=/\/([a-zA-Z0-9_-]{1,128})\.ics$/.exec(path);
  function unavailable(){
    return new Response('Cette sortie publique est indisponible ou passée.',{status:404});
  }
  if(!match)return unavailable();
  try{
    var url=new URL('/rest/v1/routes',Deno.env.get('SUPABASE_URL'));
    var key=Deno.env.get('SUPABASE_ANON_KEY');
    url.searchParams.set('id','eq.'+match[1]);
    url.searchParams.set('is_active','eq.true');
    url.searchParams.set('front_config->>visibility','eq.public');
    var fields=['visibility','sortieStatus','rideDateIso','meetTime','startTime','rideTime','meetPlace','meet_place','city','estimatedDurationHm','estimated_duration_hm'];
    url.searchParams.set('select','id,track_name,'+fields.map(function(field){
      return field+':front_config->>'+field;
    }).join(','));
    var result=await fetch(url,{headers:{apikey:key,Authorization:'Bearer '+key},signal:AbortSignal.timeout(8000)});
    if(!result.ok)throw Error('routes');
    var row=(await result.json())[0];
    if(!row||row.visibility!=='public'||!['publiee','published','open','active','confirmed'].includes(String(row.sortieStatus||'open').toLowerCase()))return unavailable();
    var text=globalThis.GoeloCalendar.build({
      id:row.id,title:row.track_name,date:row.rideDateIso,meetTime:row.meetTime,
      startTime:row.startTime||row.rideTime,place:row.meetPlace||row.meet_place,
      city:row.city,duration:row.estimatedDurationHm||row.estimated_duration_hm
    },'https://goelorides.onrender.com/');
    if(!text)return unavailable();
    return new Response(request.method==='HEAD'?null:text,{headers:{
      'Content-Type':'text/calendar; charset=utf-8',
      'Content-Disposition':'inline; filename="goelorides-'+match[1]+'.ics"',
      'Cache-Control':'no-store'
    }});
  }catch(error){
    return new Response('Agenda indisponible. Réessaie dans un instant.',{status:503});
  }
});
