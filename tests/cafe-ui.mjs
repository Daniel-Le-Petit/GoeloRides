import { JSDOM } from 'jsdom'
import assert from 'node:assert/strict'
import {readFileSync as file} from 'node:fs'
const dom=new JSDOM(file('cafe.html','utf8'),{url:'https://test.invalid/cafe.html',runScripts:'outside-only',pretendToBeVisual:true})
const w=dom.window,q=s=>w.document.querySelector(s)
const pause=()=>new Promise(resolve=>setTimeout(resolve,10))
let unavailable=false,listener,change,history=[],signed={user:null},calls=[]
w.matchMedia=()=>({matches:false})
w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
w.HTMLDialogElement.prototype.close=function(){this.open=false}
w.GoeloAuthState={subscribe:f=>listener=f,getState:()=>signed}
w.goeloGetSb=()=>({
 channel(){return {on(a,b,f){change=f;return this},subscribe(){return this}}},removeChannel(){},
 async rpc(method,args){
 calls.push(method)
 if(unavailable)return {error:{code:'PGRST202'}}
 if(method==='cafe_guest'){
  assert.equal(args.p_room,'5')
  assert.equal(args.p_token,'a'.repeat(64))
  return {data:args.p_preview?{title:'Plouha',pseudo:'Lou'}:[{body:args.p_body||'Bienvenue',name:'Lou'}]}
 }
 if(method==='cafe_list')return {data:{rooms:[{key:'general',title:'Café',unread:0},{key:'5',title:'Plouha',unread:1}]}}
 if(method==='cafe_history')return {data:history.slice()}
 if(args.p_action==='post')history.push({body:args.p_body,id:1,mine:true,name:'Moi'})
 return {}
 }
})
w.eval(file('js/cafe.js','utf8'))
assert(q('#app').hidden);assert.equal(calls.length,0)
listener(signed={user:{id:'1'}});await pause()
q('[data-action="open1"]').click();await pause()
q('#input').value='<img src=x>'
q('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await pause()
assert.equal(q('.copy').textContent,'<img src=x>');assert(!q('.bubble img'))
history.push({id:2,body:'Salut',name:'Léa'})
change();await pause()
q('[data-action="msg2"]').click()
assert(!q('[data-action="remove"]'))
q('[data-action="reply"]').click()
assert(q('#quote').textContent.includes('Salut'))
w.localStorage.setItem('goelo-guest-pseudo:5',JSON.stringify({joined:true,token:'a'.repeat(64)}))
listener(signed={user:{id:'guest',is_anonymous:true}})

assert(q('#app').hidden);assert(!q('#messages').textContent);assert(!q('#quote').textContent)

await pause()
q('#gate section button').click()
await pause()
assert.match(q('#public-log').textContent,/Bienvenue/)
q('#publish input').value='Merci'
q('#publish').dispatchEvent(new w.Event('submit',{cancelable:true}))
await pause()
assert.match(q('#public-log').textContent,/Merci/)

unavailable=true
listener({user:{id:'2'}});await pause()
assert(q('#app').hidden)
assert(q('#gate').textContent.includes('Ouverture prochaine'))
dom.window.close()
console.log('Café UI OK')
