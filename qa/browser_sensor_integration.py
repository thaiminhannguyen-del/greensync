from playwright.sync_api import sync_playwright
import shutil
from pathlib import Path
import re, sys, json
site=Path(__file__).resolve().parents[1]/'site'
html=re.sub(r'<script\b[^>]*>.*?</script>','',(site/'index.html').read_text(),flags=re.I|re.S)
html=re.sub(r'<link\b[^>]*(?:rel="stylesheet"|rel="preconnect")[^>]*>','',html,flags=re.I)
checks=[]
def check(name, actual, expected):
 ok=actual==expected
 checks.append((name,ok,actual,expected))
 print(('PASS' if ok else 'FAIL'),name,'got=',repr(actual),'expected=',repr(expected))
with sync_playwright() as p:
 b=p.chromium.launch(**({'executable_path': shutil.which('chromium') or shutil.which('google-chrome')} if (shutil.which('chromium') or shutil.which('google-chrome')) else {}),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':1365,'height':768})
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html)
 page.evaluate("""() => {
   const saved = {}; Object.defineProperty(window,'localStorage',{value:{
     getItem:(k)=>saved[k]??null, setItem:(k,v)=>{saved[k]=String(v)}, removeItem:(k)=>delete saved[k]},configurable:true});
   window.__storage=saved;
   window.__calls=[];
   window.__networkDown=false;
   window.__state={ok:true,online:true,hardwareAllowed:false,receivedAt:Date.now(),state:{
     deviceId:'farm-01',bootId:'boot_integration',seq:3,hardwareVerified:false,
     sensors:{temperature:29,humidity:64,soilOne:45,soilTwo:null,light:null,lightLux:25,co2Ppm:650},
     outputs:{light:false,pump:false,fan:false},manualMode:true,
     irrigationStatus:{config:{mode:'moisture',days:[0,1,2,3,4,5,6],slots:[]},manual_mode:true,clock_ready:false}
   }};
   window.fetch=async (url,opts={})=>{
     window.__calls.push({url:String(url),method:opts.method||'GET',auth:opts.headers?.Authorization||''});
     if(window.__networkDown) throw Error('simulated network loss');
     return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(window.__state))};
   };
 }""")
 for name in ['farm-config.js','greensync-http.js','scripts.js','greensync-status.js']:
  page.add_script_tag(content=(site/name).read_text())
 page.evaluate("""() => {
  const native=window.GreenSyncHTTP.connect;
  window.GreenSyncHTTP.connect=(base,options)=> { const c=native(base,options); window.__client=c; return c; };
  document.dispatchEvent(new Event('DOMContentLoaded'));
 }""")
 check('no runtime error at startup',len(errors),0)
 check('no real readings at startup',page.locator('#temperatureValue').inner_text(),'--°C')
 page.evaluate("document.querySelector('[data-settings=connection]').click()")
 page.locator('[data-config="provider"]').select_option('greensync')
 page.locator('[data-config="url"]').fill('https://greensync.mock.workers.dev')
 page.locator('[data-config="username"]').fill('farm-01')
 token='test_access_token_123456789'
 page.locator('[data-config="password"]').fill(token)
 page.locator('#settingsForm button[type="submit"]').click()
 page.wait_for_timeout(250)
 check('HTTP provider actually sends GET',page.evaluate("window.__calls.some(c=>c.url.includes('/api/bridge/app/state'))"),True)
 check('HTTP client object active',page.evaluate('Boolean(window.__client)'),True)
 check('token set in memory',page.evaluate('window.GreenSyncHTTP.hasSessionToken()'),True)
 check('token not persisted',page.evaluate("JSON.stringify(window.__storage).includes('test_access_token')"),False)
 check('temperature DHT20',page.locator('#temperatureValue').inner_text(),'29,0°C')
 check('humidity DHT20',page.locator('#humidityValue').inner_text(),'64%')
 check('soil A0',page.locator('#soilOneValue').inner_text(),'45%')
 check('soil B absent',page.locator('#soilTwoValue').inner_text(),'--%')
 check('VEML6040 lux',page.locator('#lightLuxValue').inner_text(),'25 lux')
 check('unconverted light percent',page.locator('#lightValue').inner_text(),'--%')
 check('ACD1100 CO2',page.locator('#co2PpmValue').inner_text(),'650 ppm')
 check('unverified real hardware banner', 'GPIO vật lý bị khóa' in page.locator('#gsSafetyText').inner_text(),True)
 page.evaluate("""() => { window.__client.updateState({online:false,state:null}); }""")
 check('offline removes temperature',page.locator('#temperatureValue').inner_text(),'--°C')
 check('offline removes soilA',page.locator('#soilOneValue').inner_text(),'--%')
 check('offline removes lux',page.locator('#lightLuxValue').inner_text(),'-- lux')
 check('offline removes CO2',page.locator('#co2PpmValue').inner_text(),'-- ppm')
 page.evaluate("window.__client.updateState(window.__state)")
 check('recover temperature',page.locator('#temperatureValue').inner_text(),'29,0°C')
 check('recover lux',page.locator('#lightLuxValue').inner_text(),'25 lux')
 page.evaluate("""() => {window.__networkDown=true; window.__client.poll(); }""")
 page.wait_for_timeout(200)
 check('HTTP network failure clears temperature',page.locator('#temperatureValue').inner_text(),'--°C')
 check('HTTP network failure clears lux',page.locator('#lightLuxValue').inner_text(),'-- lux')
 check('browser runtime error count',len(errors),0)
 page.evaluate("window.__client.end()")
 b.close()
print('RESULT',sum(c[1] for c in checks),'/',len(checks))
if sum(c[1] for c in checks)!=len(checks):sys.exit(1)
