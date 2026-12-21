"""Run from repository root with Python Playwright and Chromium. No network or real users."""
from pathlib import Path
from urllib.parse import urlparse
import re
import shutil
from playwright.sync_api import sync_playwright, expect

def intercept(route):
    url = urlparse(route.request.url)
    path = Path(url.path.lstrip('/'))
    if url.hostname != 'test.invalid' or not path.is_file():
        return route.abort()
    if path.suffix == '.html':
        html = re.sub(r'<script\b.*?</script>', '', path.read_text(), flags=re.S | re.I)
        return route.fulfill(body=html, content_type='text/html; charset=utf-8')
    route.fulfill(path=path)

stub = """
window.calls=[]
let joined=false, session=null
const user={id:'mock',user_metadata:{pseudo:'Camille'}}
const profile={select(){return this},eq(){return this},maybeSingle(){return {data:{role:'user'}}},upsert(){return {}}}
window._goeloSbClient={
 from:()=>profile,
 auth:{
  onAuthStateChange(){}, getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),
  signInWithPassword:async()=>({data:session={user}}),
  signUp:async({options})=>{
   sessionStorage.setItem('redirect',options.emailRedirectTo)
   if(window.pendingEmail)return {data:{user,session:null}}
   return {data:{user,session:session={user}}}
  }
 },
 async rpc(name,args){
  if(name!=='guest_pseudo_participation') throw Error(name)
  calls.push(args.p_action)
  if(args.p_action==='join'){
   if(args.p_pseudo==='Taken')return {data:{ok:false,error:'pseudo_taken'}}
   joined=true
  }
  if(args.p_action==='cancel')joined=false
  return {data:{ok:true,joined,pseudo:joined?'Camille':''}}
 }
}
"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    p = browser.new_page(reduced_motion='reduce')
    p.set_default_timeout(3500)
    p.route('**/*',intercept)
    p.on('dialog',lambda d:d.accept())
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    def start(width,height,source):
        p.set_viewport_size(dict(width=width,height=height))
        p.goto('https://test.invalid/'+source+'.html')
        p.add_script_tag(content=stub)
        for script in ['auth','goelo-pseudo-participation','sortie-cards']:
            p.add_script_tag(path='js/'+script+'.js')
        p.evaluate("""() => {
          const card=GoeloSortieCards.fromRouteRow({id:'ride&17',track_name:'GoëloRides #17 – Le retour',front_config:{rideDateIso:'2099-04-13',meetTime:'08:15',rideTime:'08:30',visibility:'public',sortieStatus:'publiee'}})
          const host=document.createElement('div')
          document.body.prepend(host)
          GoeloSortieCards.renderList([card],host,{viewMode:'home'})
        }""")
    def open_modal():
        p.locator('[data-guest-join]').first.evaluate('e=>e.click()')
        expect(p.locator('[data-pseudo-submit]')).to_be_enabled()
        expect(p.locator('[data-pseudo-route]')).to_have_text('GoëloRides #17 – Le retour')
        expect(p.locator('[data-pseudo-time]')).to_contain_text('13 avril 2099 · 08h30')
        assert not p.locator('#go-pseudo-input').evaluate('e=>e===document.activeElement')
        assert p.locator('.go-pseudo-dialog').evaluate('e=>e.scrollWidth<=e.clientWidth')
    for w,h,source in [(320,568,'index'),(390,844,'parcours'),(768,1024,'sorties'),(1440,900,'index')]:
        start(w,h,source)
        open_modal()
        p.locator('[data-pseudo-close]').click()
        expect(p.locator('dialog.go-pseudo-dialog')).not_to_be_visible()
        open_modal()
        p.keyboard.press('Escape')
        open_modal()
        nick=p.locator('#go-pseudo-input')
        nick.fill('A')
        p.locator('[data-pseudo-submit]').click()
        assert 'join' not in p.evaluate('calls')
        nick.fill('Taken')
        p.locator('[data-pseudo-submit]').click()
        expect(p.locator('[data-pseudo-message]')).to_contain_text('déjà utilisé')
        nick.fill('Camille')
        if w<500:
            p.set_viewport_size(dict(width=w,height=340))
            p.wait_for_function("document.querySelector('dialog.go-pseudo-dialog').offsetHeight<=320")
        p.locator('[data-pseudo-submit]').click()
        expect(p.locator('[data-pseudo-title]')).to_have_text('Participation confirmée')
        expect(p.locator('[data-pseudo-account]')).to_be_hidden()
        p.locator('[data-pseudo-close]').click()
        open_modal()
        expect(p.locator('[data-pseudo-cancel]')).to_be_visible()
        assert p.evaluate('calls').count('join')==2
        p.locator('[data-pseudo-cancel]').click()
        expect(nick).to_be_visible()
        print('guest',w)
    for w in [390,1440]:
        start(w,844,'parcours')
        p.evaluate("GoeloPseudoParticipation.open({id:'ride&17',date:'2099-04-13',title:'Le retour',startTime:'08:30',meetTime:'08:15'})")
        expect(p.locator('[data-pseudo-time]')).to_contain_text('13 avril 2099 · 08h30')
        p.locator('[data-pseudo-close]').click()
        for mode in ['login','signup','pending']:
            start(w,844,'sorties')
            open_modal()
            if mode=='pending':
                p.evaluate('window.pendingEmail=true')
            action='login' if mode=='login' else 'signup'
            p.locator('[data-auth-mode='+action+']').click()
            p.fill('#ml-email','test@example.org')
            p.fill('#ml-password','mock-passphrase')
            if action=='signup':
                p.fill('#ml-pseudo','Camille')
                p.fill('#ml-fullname','Camille Test')
                p.select_option('#ml-cyclist-level','confirme')
            assert p.evaluate('calls')==['status']
            p.click('#ml-submit')
            target='https://test.invalid/parcours.html?id=ride%2617'
            if mode=='pending':
                expect(p.locator('#ml-error a')).to_have_attribute('href',target)
                assert p.evaluate('calls')==['status']
            else:
                p.wait_for_url(target)
            if action=='signup':
                assert p.evaluate("sessionStorage.getItem('redirect')")==target
            print(mode,w)
    assert not errors,errors
    browser.close()
