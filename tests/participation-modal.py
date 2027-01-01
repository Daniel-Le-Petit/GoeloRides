"""Run from repository root with Python Playwright and Chromium. Add --webkit for mobile WebKit. No network or real users."""
from pathlib import Path
from urllib.parse import urlparse, unquote
import re
import shutil
import sys
import os
from playwright.sync_api import sync_playwright, expect

def intercept(route):
    url = urlparse(route.request.url)
    path = Path(unquote(url.path.lstrip('/')))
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
    mobile = '--webkit' in sys.argv
    browser = pw.webkit.launch(executable_path=os.getenv("WEBKIT_EXECUTABLE")) if mobile else pw.chromium.launch(executable_path=shutil.which('chromium'))
    options = dict(pw.devices['iPhone 13']) if mobile else {}
    options.pop('default_browser_type', None)
    p = browser.new_page(reduced_motion='reduce', **options)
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
    for w,h,source in [] if mobile else [(320,568,'index'),(390,844,'parcours'),(768,1024,'sorties'),(1440,900,'index')]:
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
    for w in [] if mobile else [390,1440]:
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
    # Actual detail controller with a simulated public route and guest RPC.
    from hashlib import sha256
    import xml.etree.ElementTree as ET
    if not mobile:
        p.set_viewport_size(dict(width=390,height=844))
    press = p.tap if mobile else p.click
    p.goto('https://test.invalid/parcours.html?id=c_7b004427302342b4')
    p.add_script_tag(content=stub+"""
      _goeloSbClient.auth.getUser=async()=>({data:{user:null}})
      profile.single=()=>({data:{id:'c_7b004427302342b4',is_active:true,
        track_name:'GoëloRides #17 - Avril 2027 - Le retour',
        group_label:'Groupe Blanc',pace_label:'18–22 km/h',
        front_config:{niveau:'',levelClass:'level-blanc',stats:{totalKm:16.8,elevGainM:200},
          file:'GoeloRides#13-20KM.gpx',rideDateIso:'2027-04-20',
          meetTime:'09:00',rideTime:'09:00',visibility:'public',sortieStatus:'publiee'}}})
    """)
    for script in ['auth','goelo-pseudo-participation','goelo-gpx','goelo-ride-level','parcours']:
        p.add_script_tag(path='js/'+script+'.js')
    p.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
    expect(p.locator('#pd-title')).to_contain_text('#17')
    expect(p.locator('#pd-metric-group')).to_have_text('Groupe Blanc')
    press('#pd-level-shortcut')
    expect(p.locator('#pd-level-shortcut')).to_have_attribute('aria-expanded','true')
    group=p.locator('[data-level-group]')
    expect(group).to_be_visible()
    expect(group).to_contain_text('Découverte')
    summary=p.locator('[data-level-summary]')
    for metric in ['16,8 km','200 m D+','18–22 km/h']:
        expect(summary).to_contain_text(metric)
    expect(summary).not_to_contain_text('niveau requis')
    press('[aria-controls="pd-level-panel"].pd-acc__head')
    with p.expect_download(timeout=5000) as download:
        press('#pd-gpx-btn')
    assert download.value.suggested_filename.lower().endswith('.gpx')
    path=download.value.path()
    assert sha256(path.read_bytes()).hexdigest()=='94418aeea60479552c025532ef25cecc870ba0ec3af963e81bfbc7cac1904056'
    assert len(ET.parse(path).findall('.//{*}trkpt'))==419
    press('#pd-join-btn')
    p.fill('#go-pseudo-input','Camille')
    press('[data-pseudo-submit]')
    expect(p.locator('[data-pseudo-title]')).to_have_text('Participation confirmée')
    press('[data-pseudo-close]')
    press('#pd-join-btn')
    press('[data-pseudo-cancel]')
    expect(p.locator('#go-pseudo-input')).to_be_visible()
    assert [a for a in p.evaluate('calls') if a!='status']==['join','cancel']
    assert not p.evaluate("GoeloPseudoParticipation.hasLocal('c_7b004427302342b4')")
    print(browser.browser_type.name, 'detail #17, GPX, guest', p.viewport_size)
    assert not errors,errors
    browser.close()
