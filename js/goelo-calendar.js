/** Export calendrier public : rendez-vous en heure de Paris, sans inscription. */
(function (global) {
  'use strict';
  function parts(date) {
    var values = {};
    new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
      .formatToParts(date).forEach(function(p){if(p.type!=='literal')values[p.type]=p.value;});
    return [values.year,values.month,values.day,values.hour,values.minute,values.second].join('');
  }
  function start(route) {
    var date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(route.date || '').trim());
    var time = /^(\d{1,2})[:h](\d{2})(?::00)?$/.exec(String(route.meetTime || route.startTime || route.rideTime || '').trim());
    if (!date || !time || +date[1]<2000 || +time[1]>23 || +time[2]>59) return null;
    var civil=Date.UTC(+date[1],+date[2]-1,+date[3],+time[1],+time[2]), candidate=civil;
    var expected=date[1]+date[2]+date[3]+time[1].padStart(2,'0')+time[2]+'00';
    for(var i=0;i<3;i++){
      var p=parts(new Date(candidate));
      var observed=Date.UTC(+p.slice(0,4),+p.slice(4,6)-1,+p.slice(6,8),+p.slice(8,10),+p.slice(10,12));
      candidate+=civil-observed;
    }
    return parts(new Date(candidate))===expected ? new Date(candidate) : null;
  }
  function escape(value) {
    return String(value || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'')
      .replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
  }
  function stamp(date){return date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');}
  function fold(line) {
    var result='',bytes=0,encoder=new TextEncoder();
    for(var char of line){var size=encoder.encode(char).length;if(bytes+size>75){result+='\r\n ';bytes=1;}result+=char;bytes+=size;}
    return result;
  }
  function finish(route,when) {
    var match=/^(\d{1,2})\s*[:h]\s*([0-5]?\d)\s*(?:min)?$/i.exec(String(route.duration||'').trim());
    if(!match)return null;
    var departure=start({date:route.date,startTime:route.startTime||route.rideTime})||when;
    var end=new Date(departure.getTime()+(Number(match[1])*60+Number(match[2]))*60000);
    return end>when?end:null;
  }
  function build(route, origin, now) {
    if(!route || !route.id || route.status==='cancelled' || route.status==='annulee')return null;
    var when=start(route);now=now || new Date();
    if(!when || when.getTime()<=now.getTime())return null;
    var url=new URL('parcours.html',origin);url.searchParams.set('id',String(route.id));
    var description='Rendez-vous GoëloRides. Consulte la fiche avant le départ pour les mises à jour : '+url.href;
    if(route.startTime || route.rideTime)description+='\nDépart à vélo : '+(route.startTime || route.rideTime);
    var lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//GoeloRides//Sorties//FR','CALSCALE:GREGORIAN',
      'BEGIN:VEVENT','UID:'+encodeURIComponent(route.id)+'@goelorides','DTSTAMP:'+stamp(now),
      'DTSTART:'+stamp(when),'SUMMARY:'+escape(route.title || 'Sortie GoëloRides'),
      'LOCATION:'+escape([route.place,route.city].filter(Boolean).join(', ')),
      'DESCRIPTION:'+escape(description),'URL:'+url.href,'END:VEVENT','END:VCALENDAR'];
    var end=finish(route,when);
    if(end)lines.splice(8,0,'DTEND:'+stamp(end));
    return lines.map(fold).join('\r\n')+'\r\n';
  }
  var previousUrl=null;
  function render(route) {
    var host=document.getElementById('pd-calendar'),link=document.getElementById('pd-calendar-link');
    if(!host || !link)return;
    host.hidden=true;link.removeAttribute('href');
    if(previousUrl){URL.revokeObjectURL(previousUrl);previousUrl=null;}
    try {
      var text=build(route,global.location.origin+'/');
      if(!text)return;
      previousUrl=URL.createObjectURL(new Blob([text],{type:'text/calendar;charset=utf-8'}));
      link.href=previousUrl;link.download='goelorides-'+String(route.id).replace(/[^a-z0-9_-]/gi,'_')+'.ics';
      link.onclick=function(event){event.preventDefault();choose(route);};
      host.hidden=false;
    } catch(_){ /* La fiche et la participation restent disponibles si l’export ne l’est pas. */ }
  }
  function directions(route) {
    var place=String(route.place||'').trim();
    if(!place || place==='—')return '';
    var lat=route.meetLat,lon=route.meetLon;
    var destination=[place,route.city].filter(Boolean).join(', ');
    if(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&(lat||lon)){
      destination=lat+','+lon;
    }else if(!route.city && /^(esplanade du casino|devant le kasino)$/i.test(place)){
      destination+=', Saint-Quay-Portrieux';
    }
    return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination);
  }
  function cardLink(card) {
    if(!card.date || !card.date.getFullYear)return '';
    var d=card.date;
    var date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    var route={id:card.id,title:card.title,date:date,meetTime:card.meetTime,startTime:card.departureTime,
      place:card.place,city:card.city,status:card.status,duration:card.duration};
    var when=start(route);
    if(!when||when<=new Date()||!route.id||route.status==='cancelled'||route.status==='annulee')return '';
    return '<button type="button" class="ride-agenda" data-calendar="'+encodeURIComponent(JSON.stringify(route))+'">Ajouter à mon agenda</button>';
  }
  function choose(route) {
    var text=build(route,global.location.origin+'/');
    if(!text){global.alert('Vérifie la date et l’heure de la sortie avant de l’ajouter.');return;}
    var when=start(route),end=finish(route,when);
    var google=new URL('https://calendar.google.com/calendar/render');
    google.searchParams.set('action','TEMPLATE');
    google.searchParams.set('text',route.title||'Sortie GoëloRides');
    google.searchParams.set('dates',stamp(when)+'/'+stamp(end||when));
    google.searchParams.set('location',[route.place,route.city].filter(Boolean).join(', '));
    google.searchParams.set('details',global.location.origin+'/parcours.html?id='+encodeURIComponent(route.id));
    var dialog=document.createElement('dialog');
    dialog.className='ride-calendar-picker';
    dialog.setAttribute('aria-labelledby','ride-calendar-title');
    dialog.innerHTML='<h2 id="ride-calendar-title">Ajouter à mon agenda</h2><p></p>'+
      '<a target="_blank" rel="noopener noreferrer">Google Agenda</a>'+
      '<a target="_blank" rel="noopener">Ouvrir dans Calendrier (.ics)</a>'+
      '<button type="button" hidden>Partager le fichier .ics</button>'+
      '<a>Télécharger le fichier .ics</a>'+
      '<small role="status">Sur iPhone, si le fichier se télécharge, ouvre-le depuis Téléchargements dans Fichiers.</small>'+
      '<button type="button">Fermer</button>';
    var links=dialog.querySelectorAll('a'),buttons=dialog.querySelectorAll('button');
    dialog.querySelector('p').textContent=route.title+' · '+when.toLocaleString('fr-FR',{timeZone:'Europe/Paris',dateStyle:'medium',timeStyle:'short'})+' (Paris)';
    var name='goelorides-'+String(route.id).replace(/[^a-z0-9_-]/gi,'_')+'.ics';
    var url=URL.createObjectURL(new Blob([text],{type:'text/calendar;charset=utf-8'}));
    links[0].href=google.href;
    links[1].href=url;
    links[2].href=url;
    links[2].download=name;
    if(global.File && navigator.share && navigator.canShare){
      var payload={files:[new File([text],name,{type:'text/calendar'})]};
      if(navigator.canShare(payload)){
        buttons[0].hidden=false;
        buttons[0].onclick=function(){
          navigator.share(payload).catch(function(error){
            if(error.name!=='AbortError')dialog.querySelector('small').textContent='Partage indisponible. Essaie le téléchargement ou Google Agenda.';
          });
        };
      }
    }
    buttons[1].onclick=function(){dialog.close();};
    dialog.onclose=function(){
      dialog.remove();
      setTimeout(function(){URL.revokeObjectURL(url);},30000);
    };
    document.body.appendChild(dialog);
    dialog.showModal();
  }
  if(document.addEventListener)document.addEventListener('click',function(event){
    var button=event.target.closest('button[data-calendar]');
    if(button)choose(JSON.parse(decodeURIComponent(button.dataset.calendar)));
  });
  global.GoeloCalendar={build:build,render:render,directions:directions,cardLink:cardLink};
})(window);
