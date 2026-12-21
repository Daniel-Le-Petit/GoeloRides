(() => {
'use strict'
const $=s=>document.querySelector(s)
const paths={cup:'M3 9H17V14Q17 20 10 20T3 14ZM17 10H19Q24 13 17 16M6 3L7 6M11 3L12 6M2 22H20',chat:'M3 4H21V18H9L3 22ZM7 9H17M7 13H14',calendar:'M3 5H21V21H3ZM7 3V7M17 3V7M3 10H21',bell:'M3 18H21Q18 15 18 10A6 6 0 0 0 6 10Q6 15 3 18M10 21Q12 23 14 21M12 2V4',user:'M7 7a5 5 0 1 1 10 0a5 5 0 1 1-10 0M3 22Q3 14 12 14T21 22',send:'M3 4L22 12 3 20 6 12ZM6 12H21',back:'M15 5L8 12 15 19',more:'M5 12h1m5 0h1m5 0h1'}
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const sb=window.goeloGetSb?.()
const wide=matchMedia('(min-width:761px)')
const app=$('#app'), gate=$('#gate'), log=$('#messages'), input=$('#input'), modal=$('dialog')
const format=t=>t?new Date(t).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''
const button=(action,label,cls='')=>'<button type="button" class="'+cls+'" data-action="'+action+'">'+label+'</button>'
const badge=n=>n?'<span class="badge">'+n+'</span>':''
const room=()=>rooms.find(r=>r.key===key)
const active=()=>!document.hidden&&(wide.matches||document.body.classList.contains('chat'))
const route=k=>'parcours.html?id='+encodeURIComponent(k)
const deepLink=new URLSearchParams(location.search).get('sortie')
let user='',key='general',rooms=[],messages=[],tab=0,filter=0,admin=false
let reply,selected,channel,interval,timer,epoch=0,sequence=0,more=false,busy=false
const drafts=new Map()
function toast(s){
 clearTimeout(timer);$('#toast').textContent=s
 timer=setTimeout(()=>$('#toast').textContent='',3500)
}
function show(html){$('#options').innerHTML=html;if(!modal.open)modal.showModal()}
function fail(text){
 app.hidden=true;gate.hidden=false
 gate.innerHTML='<h1>Le Café du Goëlo</h1><p>'+esc(text)+'</p><a href="profile.html">Mon profil · Connexion →</a><a href="index.html">Retour à l’accueil</a>'+button('retry','Réessayer','pill')
}
async function rpc(name,args={}){
 const {data,error}=await sb.rpc('cafe_'+name,args)
 if(error)throw error
 return data
}
function action(type,id=null,body=null){
 return rpc('action',{p_room:key,p_action:type,p_id:id,p_body:body})
}
function drawList(){
 const total=rooms.reduce((n,r)=>n+r.unread,0)
 const alerts=rooms.filter(r=>!r.muted&&r.unread)
 $('nav').innerHTML=['Discussions','Sorties','Alertes','Moi'].map((label,i)=>
  button('tab'+i,icon(['chat','calendar','bell','user'][i])+label+badge(i===0?total:i===2?alerts.length:0),i===tab?'active':'')).join('')
 let html=''
 if(tab===3){
  const role=window.GoeloAuthState.getState().role
  const myRides=role==='admin'||role==='team_rider'?'team-rider.html':'my-bookings.html'
  html='<h2>Mon espace</h2><div class="card"><b>'+esc(window.GoeloAuthState.getState().pseudo||'Cycliste')+'</b><p>'+(admin?'Administration · Tu peux retirer un message en appuyant dessus.':'Appuie sur un message pour répondre, réagir ou retirer tes propres messages.')+'</p><a class="block" href="profile.html">Mon profil</a><a class="block" href="'+myRides+'">Mes sorties</a><a class="block" href="index.html">Retour à l’accueil</a></div>'
 }else{
  html=tab===0?'<div class="actions">'+['Tout','Non lus'].map((s,i)=>button('filter'+i,s,i===filter?'active':'')).join('')+'</div>':tab===1?'<h2>Sorties</h2>':'<h2>Alertes</h2><p class="card">Discussions non lues hors mode silencieux. Les alertes restent dans le Café.</p>'
  if(tab===0&&!filter){
   html+=button('terrace','<span class="avatar">'+icon('chat')+'</span>'+
    '<div class="fill"><div class="row"><b class="cut">La terrasse</b></div>'+
    '<span class="last" style="display:block">Discussion publique · Invités inclus</span>'+
    '<small class="green">Rejoindre la discussion →</small></div>','thread')
  }
  const items=rooms.map((r,i)=>{
   if((tab===0&&filter&&!r.unread)||(tab===1&&!i)||(tab===2&&!alerts.includes(r)))return ''
   const avatar='<span class="avatar">'+icon(i?'calendar':'cup')+'</span>'
   const date=r.day?String(r.day).split('-').reverse().join('/'):''
   return button('open'+i,avatar+'<div class="fill"><div class="row"><b class="cut">'+esc(r.title)+'</b>'+badge(r.unread)+'</div><span class="cut last">'+esc(r.preview||'Lancer la discussion')+'</span><small>'+esc([date,format(r.time),r.muted?'Silencieux':''].filter(Boolean).join(' · '))+'</small></div>','thread'+(r.key===key?' current':''))
  }).join('')
  html+=items||'<p class="card">'+(tab===1?'Aucune sortie publiée.':'Tout est lu !')+'</p>'
 }
 $('#list').innerHTML=html
}
function drawChat(stick=false){
 const r=room()
 if(!r)return
 $('header').innerHTML='<button data-action="back" class="icon" aria-label="Retour" id="back">'+icon('back')+'</button><span class="avatar">'+icon(key==='general'?'cup':'calendar')+'</span><div class="fill"><b class="cut">'+esc(r.title)+'</b><small>'+(r.muted?'Silencieux':'Réservé aux membres')+'</small></div><button data-action="settings" class="icon" aria-label="Options">'+icon('more')+'</button>'
 $('#context').innerHTML=key==='general'?'':'<a href="'+route(key)+'">Voir la sortie · '+esc(r.day||r.title)+' →</a>'
 const y=log.scrollTop
 log.innerHTML=(more?button('older','Messages précédents','pill'):'')+(messages.map((m,i)=>{
  const prev=messages[i-1]
  const grouped=m.sender && prev?.sender===m.sender && Date.parse(m.time)-Date.parse(prev.time)<300000
  const by=esc(m.name)
  const photo=m.photo && /^[0-9a-f]{32}$/.test(m.sender)?' data-photo="'+m.sender+'"':''
  const face='<span aria-hidden="true" class="avatar"'+(grouped?'':photo)+'>'+esc(Array.from(m.name)[0])+'</span>'
  const text=(grouped?'':'<span class="sender green">'+by+'</span>')+(m.quote?'<blockquote>'+esc(m.quote)+'</blockquote>':'')+'<span class="copy">'+esc(m.body)+'</span><time>'+(m.likes?'👍 '+Number(m.likes)+' · ':'')+format(m.time)+'</time>'
  return '<div class="msg '+(m.mine?'mine ':'')+(grouped?'continued':'')+'">'+face+button('msg'+m.id,text,'bubble')+'</div>'
 }).join('')||'<p class="day">À toi de lancer la discussion !</p>')
 const downloads=new Map()
 for(const node of log.querySelectorAll('[data-photo]')){
  const path=node.dataset.photo+'.jpg'
  if(!downloads.has(path)) downloads.set(path,sb.storage.from('member-avatars').download(path))
  downloads.get(path).then(({data,error})=>{
   if(error||!data||!node.isConnected)return
   const img=new Image(),url=URL.createObjectURL(data)
   img.alt=''
   img.onload=()=>{ URL.revokeObjectURL(url);node.replaceChildren(img) }
   img.onerror=()=>URL.revokeObjectURL(url)
   img.src=url
  }).catch(()=>{})
 }
 $('#quote').innerHTML=reply?'<div class="row"><span class="cut">'+esc(reply.name+' · '+reply.body)+'</span>'+button('unquote','✕','icon')+'</div>':''
 log.scrollTop=stick?log.scrollHeight:y
}
async function refresh(force=false){
 if(!user)return
 const token=++sequence
 try{
  const result=await rpc('list')
  if(token!==sequence)return
  if(!result.rooms.length){clear();fail('Un profil membre est nécessaire.');return}
  const previous=rooms
  rooms=result.rooms;admin=result.admin
  if(!room()){
   key='general';reply=null;messages=[];input.value='';modal.close()
   toast('Cette sortie n’est pas accessible.');force=true
  }
  for(const r of rooms){
   const old=previous.find(p=>p.key===r.key)
   if(old&&r.unread>old.unread&&!r.muted&&(r.key!==key||!active()))toast('Nouveau message · '+r.title)
  }
  const next=await rpc('history',{p_room:key})
  if(token!==sequence)return
  const bottom=force||log.scrollHeight-log.scrollTop-log.clientHeight<60
  const unchanged=messages.length>50&&messages.at(-1)?.id===next.at(-1)?.id
  // Preserve the reader's position during periodic checks, drop stale pages on change.
  if(!unchanged||force||JSON.stringify(messages.slice(-50))!==JSON.stringify(next)){
   messages=next;more=next.length===50
  }
  if(reply&&!messages.some(m=>m.id===reply.id))reply=null
  if(!interval){
 interval=setInterval(()=>{if(!document.hidden)refresh()},45000)
 channel=sb.channel('cafe-activity').on('postgres_changes',{event:'*',schema:'public',table:'cafe_activity'},()=>refresh()).subscribe()
  }
  gate.hidden=true;app.hidden=false;$('#writing').textContent=''
  if(active()&&bottom&&room().unread&&next.length){
   await action('read',next.at(-1).id)
   if(token!==sequence)return
   room().unread=0
  }
  drawList();drawChat(bottom)
 }catch(e){
  if(token!==sequence)return
  if(e.code==='PGRST202'||e.code==='PGRST205'){
   clear()
   gate.hidden=false
   gate.innerHTML='<a href="index.html">← GoëloRides</a><h1>Le Café du Goëlo<span>.</span></h1><p class="green">Ouverture prochaine</p><p>Tu pourras bientôt échanger avec les autres membres, préparer les parcours et organiser les départs. La messagerie n’est pas encore activée.</p><a href="sorties.html">Voir les sorties →</a>'+button('retry','Actualiser','pill')
   return
  }
  if(app.hidden||e.code==='42501'){clear();fail('Discussion indisponible. Vérifie ta connexion et ton profil.')}
  else $('#writing').textContent='Connexion interrompue · Nouvelle tentative automatique'
 }
}
function openRoom(k){
 drafts.set(key,input.value);key=k;input.value=drafts.get(k)||''
 reply=null;messages=[];more=false
 document.body.classList.add('chat');drawChat(true);refresh(true)
}
async function mutate(type,id=null,body=null){
 if(busy)return
 const token=epoch,origin=key
 busy=true
 try{
  await action(type,id,body)
  if(token!==epoch)return
  if(type==='post'){
   if(origin===key){if(input.value.trim()===body)input.value='';reply=null}
   else if(drafts.get(origin)?.trim()===body)drafts.delete(origin)
  }
  await refresh(type==='post'&&origin===key)
 }catch(e){
  if(token===epoch)toast(e.message?.startsWith('Trop de messages')?e.message:'Action impossible. Vérifie la discussion.')
 }finally{if(token===epoch)busy=false}
}
$('form').onsubmit=e=>{
 e.preventDefault()
 if(input.value.trim())mutate('post',reply?.id||null,input.value.trim())
}
document.addEventListener('click',async e=>{
 const a=e.target.closest('[data-action]')?.dataset.action
 if(!a)return
 if(a==='terrace'&&user)return openTerrace(null)
 if(a==='retry'){location.reload();return}
 const n=Number(a.replace(/\D/g,''))
 if(a.startsWith('open'))return openRoom(rooms[n].key)
 if(a.startsWith('filter')){filter=n;return drawList()}
 if(a.startsWith('tab')){tab=n;drawList();$('#list').scrollTop=0;return}
 if(a==='back'){document.body.classList.remove('chat');drawList();return}
 if(a==='settings')return show(button(room().muted?'unmute':'mute',room().muted?'Réactiver les alertes':'Mettre en silencieux')+'<a class="block" href="index.html">Retour à l’accueil</a>')
 if(a==='older'){
  const token=sequence,first=messages[0].id
  try{
   const older=await rpc('history',{p_room:key,p_before:first})
   if(token!==sequence||first!==messages[0]?.id)return
   const height=log.scrollHeight
   more=older.length===50;messages=older.concat(messages);drawChat();log.scrollTop+=log.scrollHeight-height
  }catch{toast('Historique indisponible')}
  return
 }
 if(a.startsWith('msg')){
  selected=messages.find(m=>m.id===n)
  if(!selected)return
  return show(button('reply','Répondre')+button(selected.liked?'unlike':'like',selected.liked?'Retirer 👍':'Réagir 👍')+((admin||selected.mine)?button('remove','Supprimer','danger'):''))
 }
 if(a==='remove')return show(button('delete','Confirmer la suppression','danger'))
 modal.close()
 if(a==='reply'||a==='unquote'){reply=a==='reply'?selected:null;drawChat();input.focus()}
 if(['delete','like','unlike'].includes(a))mutate(a,selected.id)
 if(['mute','unmute'].includes(a))mutate(a)
})
let terrace=null
function welcome(){
 clear()
 gate.hidden=false
 gate.innerHTML='<h1>Le Café du Goëlo</h1><p>Une question avant ta première sortie ? Discute avec les cyclistes sur la terrasse, sans créer de compte.</p>'+
 '<form id="enter" style="display:grid;padding:12px 0"><label for="nickname">Ton pseudo invité</label><input id="nickname" minlength="2" maxlength="24" autocomplete="nickname" required placeholder="Ex. Lou22"><button class="pill" style="background:var(--acid);color:#101210;padding:13px">Entrer sur la terrasse →</button></form>'+
 '<small>Salon public · Les invités et les membres peuvent lire tes messages. Évite les coordonnées personnelles.</small><a href="profile.html">Connexion membre · Discussions privées →</a><a href="index.html">Retour à l’accueil</a>'
 const rides=document.createElement('section')
 $('#enter').before(rides)
 const session=epoch
 const prefix='goelo-guest-pseudo:'
 try{
  for(const key of Object.keys(localStorage)){
   if(!key.startsWith(prefix))continue
   try{
    const record=JSON.parse(localStorage.getItem(key))
    if(!record?.joined||!/^[a-f0-9]{64}$/.test(record.token))continue
    const params={p_room:decodeURIComponent(key.slice(prefix.length)),p_token:record.token}
    loadRide(params)
   }catch{}
  }
 }catch{}
 async function loadRide(params){
  try{
   const {data,error}=await sb.rpc('cafe_guest',{...params,p_preview:true})
   if(session!==epoch)return
   if(error)throw error
   if(!data)return
   const enter=()=>openTerrace(data.pseudo,{params,title:data.title})
   if(params.p_room===deepLink)return enter()
   const link=document.createElement('button')
   link.className='pill'
   if(!rides.querySelector('button')){
    $('#gate p').textContent='Bonjour '+data.pseudo+' !'
    rides.innerHTML='<h2>Mes discussions</h2>'
    $('#nickname').value=data.pseudo.slice(0,24)
    $('#enter label').textContent='Ton pseudo sur la terrasse publique'
   }
   const date=data.day?new Date(data.day.slice(0,10)+'T12:00:00'):null
   const day=date&&Number.isFinite(date.getTime())?date.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'}):''
   link.style.cssText='display:block;width:100%;text-align:left;padding:16px;margin:12px 0;background:#141819'
   link.innerHTML='<strong>'+esc(data.title)+'</strong><br>'+esc(day)+'<br><span class="green">Accéder à la discussion →</span>'
   link.onclick=enter
   rides.append(link)
  }catch{
   if(session===epoch)rides.append('Impossible de charger la discussion. Recharge la page.')
  }
 }
 $('#enter').onsubmit=e=>{
  e.preventDefault()
  const nick=$('#nickname').value.trim()
  if(!/[\p{L}\p{N}]/u.test(nick)||nick.length<2||/[<>]/.test(nick))return toast('Choisis un pseudo de 2 à 24 caractères avec une lettre ou un chiffre.')
  openTerrace(nick)
 }
}
function openTerrace(nick,ride=null){
 clear()
 terrace=window.GoeloAuthState.getState().user?.id||''
 const session=epoch
 let token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
 if(nick&&!ride){
  try{
   token=sessionStorage.getItem('terrace-session')||token
   sessionStorage.setItem('terrace-session',token)
  }catch{}
 }
 gate.hidden=false
 gate.style.cssText='display:flex;flex-direction:column;height:100dvh;min-height:0;padding:16px;max-width:820px;background:#0d1011;margin:auto'
 gate.innerHTML='<div class="row"><button id="leave" class="pill">← Café</button><b>'+esc(ride?.title||'La terrasse')+'</b></div>'+
 '<p style="margin:10px 0"><strong class="green">'+(ride?'Discussion de la sortie':'Salon public')+'</strong> · '+(nick?'Invité · '+esc(nick):'Membre · Ton pseudo sera visible')+'</p>'+
 '<div id="public-log" role="log" style="flex:1;overflow:auto;min-height:0"></div><small role="status" id="notice"></small>'+
 '<form id="publish" style="padding-inline:0"><input required maxlength="600" placeholder="Message public…" aria-label="Message public"><button class="send" aria-label="Envoyer">'+icon('send')+'</button></form>'
 if(ride){
  const field=$('#publish input')
  field.placeholder='Message à la sortie…'
  field.setAttribute('aria-label','Message à la sortie')
  field.maxLength=1200
 }
 $('#leave').onclick=()=>location.assign('cafe.html')
 const feed=$('#public-log'), field=$('#publish input'), notice=$('#notice')
 let working=false,last=''
 async function update(body=null,remove=null){
  if(working||session!==epoch)return
  working=true
  try{
   const {data,error}=ride
    ?await sb.rpc('cafe_guest',{...ride.params,p_body:body,p_remove:remove})
    :await sb.rpc('cafe_terrace',{p_nick:nick,p_key:token,p_body:body,p_remove:remove})
   if(session!==epoch)return
   if(error)throw error
   if(ride&&!data){
    clearInterval(interval)
    feed.textContent='Cette discussion nécessite une inscription active.'
    $('#publish').hidden=true
    field.disabled=true
    return
   }
   if(body&&field.value.trim()===body)field.value=''
   notice.textContent=''
   const snapshot=JSON.stringify(data)
   if(snapshot===last)return
   last=snapshot
   const bottom=body||feed.scrollHeight-feed.scrollTop-feed.clientHeight<70
   feed.innerHTML=data.map(m=>'<div class="msg '+(m.mine?'mine':'')+'"><div class="bubble"><strong class="sender">'+esc(m.name)+' · '+(m.member?'Membre':'Invité')+'</strong>'+esc(m.body)+'<time>'+format(m.time)+(m.mine||m.admin?' <button style="color:inherit" data-remove="'+Number(m.id)+'">Supprimer</button>':'')+'</time></div></div>').join('')||'<p>Qui lance la discussion ?</p>'
   if(bottom)feed.scrollTop=feed.scrollHeight
  }catch(e){
   notice.textContent=e.message==='pseudo'?'Pseudo invalide. Reviens au Café pour le modifier.':e.message==='Patiente un instant'?'Trop de messages. Patiente une minute.':'Connexion impossible. Réessaie dans un instant.'
  }finally{working=false}
 }
 $('#publish').onsubmit=e=>{
  e.preventDefault()
  if(working)return toast('Patiente puis renvoie ton message.')
  if(field.value.trim())update(field.value.trim())
 }
 feed.onclick=e=>{
  const id=Number(e.target.dataset.remove)
  if(id&&!working&&confirm('Supprimer ce message ?'))update(null,id)
 }
 update()
 interval=setInterval(()=>{if(!document.hidden)update()},12000)
}
function clear(){
 terrace=null
 gate.style.cssText=''
 gate.textContent=''
 epoch++;sequence++;user='';admin=false;busy=false;rooms=[];messages=[];reply=selected=null
 drafts.clear();input.value='';modal.close();app.hidden=true;document.body.classList.remove('chat')
 for(const s of ['#list','nav','header','#context','#messages','#quote','#options','#toast','#writing'])$(s).textContent=''
 clearInterval(interval);interval=null
 if(channel)sb.removeChannel(channel)
 channel=null
}
function sync(state){
 if(state.pending)return
 const who=state.user?.id
 if(terrace===(who||''))return
 if(!who||state.user.is_anonymous){
  if(!$('#enter'))welcome()
  return
 }
 if(who===user){if(tab===3)drawList();return}
 clear();user=who;key=deepLink||'general';tab=filter=0
 if(deepLink)document.body.classList.add('chat')
 refresh(true)

}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
wide.onchange=()=>refresh(true)
$('.send').innerHTML=icon('send')
if(sb&&window.GoeloAuthState){
 window.GoeloAuthState.subscribe(sync)
 sync(window.GoeloAuthState.getState())
}else fail('Connexion indisponible.')
})()
