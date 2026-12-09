"""Attack tests for GreenSync HTTP mode: topic hijack, offline ON queue, optimistic relay UI."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
import re
site=Path(__file__).resolve().parents[1]/'site'
html=(site/'index.html').read_text()
html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.I|re.S)
html=re.sub(r'<link\b[^>]*(?:rel="stylesheet"|rel="preconnect")[^>]*>','',html,flags=re.I)
checks=[]
def check(name,actual,expected):
    ok=actual==expected;checks.append(ok)
    print(('PASS' if ok else 'FAIL'),name,repr(actual))
with sync_playwright() as p:
    b=p.chromium.launch(**({'executable_path': shutil.which('chromium') or shutil.which('google-chrome')} if (shutil.which('chromium') or shutil.which('google-chrome')) else {}),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=b.new_page()
    page.set_content(html)
    errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
    page.evaluate("""() => {
      const saved={};Object.defineProperty(window,'localStorage',{value:{
        getItem:k=>saved[k]??null,setItem:(k,v)=>{saved[k]=String(v)},removeItem:k=>delete saved[k]},configurable:true});
      window.__calls=[];window.__down=false;
      window.__server={ok:true,online:true,receivedAt:Date.now(),hardwareAllowed:false,state:{
        deviceId:'farm-01',bootId:'safe',seq:1,hardwareVerified:false,
        sensors:{temperature:29,humidity:60,soilOne:45,soilTwo:null,light:null,lightLux:33,co2Ppm:750},
        outputs:{light:false,pump:false,fan:false},manualMode:true,irrigationStatus:null}};
      window.fetch=async (url,opts={})=>{
        if(__down)throw new Error('simulated offline');
        __calls.push({method:opts.method||'GET',url:String(url),body:opts.body||''});
        if(opts.method==='POST')return {ok:true,status:202,json:async()=>({ok:true,queued:true})};
        return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(__server))};
      };
    }""")
    for name in ('farm-config.js','greensync-http.js','scripts.js','greensync-status.js'):
        page.add_script_tag(content=(site/name).read_text())
    check('modified GreenSync mapping forced back to V6, not pump V7',page.evaluate("""() => {
      const cfg=SmartFarmConfig.defaults();cfg.provider='greensync';cfg.username='farm-01';
      cfg.bindings.light.value='V7';cfg.bindings.light.aliases=[{kind:'channel',value:'V7'}];
      const safe=SmartFarmConfig.normalize(cfg);
      return SmartFarmConfig.topics(safe,'light')[0]==='greensync/farm-01/feeds/V6' && safe.bindings.light.aliases.length===0;
    }"""),True)
    page.evaluate("""() => {
      const orig=GreenSyncHTTP.connect;
      GreenSyncHTTP.connect=(url,cfg)=>{const x=orig(url,cfg);window.__client=x;return x};
      document.dispatchEvent(new Event('DOMContentLoaded'));
    }""")
    page.evaluate("document.querySelector('[data-settings=connection]').click()")
    page.locator('[data-config="provider"]').select_option('greensync')
    check('no writable topic channel on HTTP provider',page.locator('[data-ref-value]').count(),0)
    page.locator('[data-config="url"]').fill('https://greensync.mock.workers.dev')
    page.locator('[data-config="username"]').fill('farm-01')
    page.locator('[data-config="password"]').fill('test_access_token_987654321')
    page.locator('#settingsForm button[type="submit"]').click()
    page.wait_for_function("() => typeof window.__client!=='undefined' && window.__client.connected")
    page.wait_for_timeout(100)
    check('initial light toggle OFF',page.locator('#lightToggle').is_checked(),False)
    page.evaluate("() => {let e=document.querySelector('#lightToggle'); e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));}")
    page.wait_for_timeout(100)
    check('online light request sent to V6',page.evaluate("__calls.some(c=>c.method==='POST' && JSON.parse(c.body).topic.endsWith('/V6'))"),True)
    check('pending light request not presented as confirmed ON',page.locator('#lightToggle').is_checked(),False)
    page.evaluate("""() => {__server.state.seq++;__server.state.outputs.light=true;__client.updateState(__server)}""")
    check('telemetry confirmation turns light ON',page.locator('#lightToggle').is_checked(),True)
    page.evaluate("""() => {__server.state.seq++;__server.state.outputs.light=false;__client.updateState(__server)}""")
    page.evaluate("window.__down=true;window.__client.poll()")
    page.wait_for_timeout(100)
    check('network failure blanks temperature',page.locator('#temperatureValue').inner_text(),'--°C')
    prev=page.evaluate("__calls.filter(c=>c.method==='POST').length")
    page.evaluate("() => {let e=document.querySelector('#pumpToggle'); e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));}")
    page.wait_for_timeout(60)
    check('offline pump click does not report ON',page.locator('#pumpToggle').is_checked(),False)
    check('offline pump click does not submit command',page.evaluate("__calls.filter(c=>c.method==='POST').length"),prev)
    page.evaluate("window.__down=false;window.__client.poll()")
    page.wait_for_timeout(90)
    check('offline pump request not replayed after reconnect',page.evaluate("__calls.filter(c=>c.method==='POST').length"),prev)
    check('no runtime errors',len(errors),0)
    page.evaluate('window.__client.end()')
    b.close()
print('RESULT',sum(checks),'/',len(checks))
if not all(checks):raise SystemExit(1)
