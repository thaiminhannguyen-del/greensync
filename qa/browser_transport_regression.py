"""GreenSync browser transport regressions; requires Playwright Chromium.
Run: python qa/browser_transport_regression.py
Simulates HTTP responses; does not contact actual Worker/ESP32.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil

site=Path(__file__).resolve().parents[1]/'site'
checks=[]
def check(name,actual,expected):
    ok=actual==expected
    checks.append((name,ok))
    print(('PASS' if ok else 'FAIL'),name,repr(actual))

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(**({'executable_path': shutil.which('chromium') or shutil.which('google-chrome')} if (shutil.which('chromium') or shutil.which('google-chrome')) else {}),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.goto('about:blank')
    page.add_script_tag(content=(site/'greensync-http.js').read_text())
    check('reject token shorter than 16',page.evaluate("() => {try{GreenSyncHTTP.setSessionToken('short');return false}catch{return true}}"),True)
    page.evaluate("GreenSyncHTTP.setSessionToken('long_test_session_token_123')")
    page.evaluate("""() => {
      window.__log=[];window.__signals=[];window.__resolution=null;
      window.addEventListener('greensync:bridge-status',e=>__signals.push(e.detail));
      window.__fetchCount=0;
      window.fetch=(url,opts)=>{window.__fetchCount++;
        window.__pendingSignal=opts.signal;
        return new Promise(resolve=>{window.__resolution=resolve});};
      window.__client=GreenSyncHTTP.connect('https://example.workers.dev',{deviceId:'farm-01'});
      window.__client.on('message',(topic,payload)=>__log.push([topic,payload]));
      window.__client.subscribe(['greensync/farm-01/feeds/V1'],null,()=>{});
    }""")
    page.wait_for_function("() => typeof window.__resolution==='function'")
    check('in flight GET started',page.evaluate('window.__fetchCount'),1)
    page.evaluate('window.__client.end()')
    check('end aborts pending GET',page.evaluate('window.__pendingSignal.aborted'),True)
    page.evaluate("""() => window.__resolution({ok:true,status:200,json:async()=>({online:true,state:{seq:1,bootId:'boot',sensors:{temperature:29}}})})""")
    page.wait_for_timeout(75)
    check('closed client cannot emit sensor data',page.evaluate('window.__log.length'),0)
    check('closed client cannot publish status',page.evaluate('window.__signals.length'),0)
    page.evaluate("""() => window.__client.publish('greensync/farm-01/feeds/V7','1',null,err=>{window.__afterEndRejected=!!err})""")
    check('closed client refuses actuator command',page.evaluate('window.__afterEndRejected'),True)
    check('closed client sends zero new network requests',page.evaluate('window.__fetchCount'),1)

    page.evaluate("""() => {
      window.__seen=[];window.__requests=[];window.__missing=[];
      window.addEventListener('greensync:bridge-missing-sensors',e=>__missing.push(e.detail.keys));
      window.__state={ok:true,online:true,hardwareAllowed:false,receivedAt:Date.now(),state:{
        deviceId:'farm-01',bootId:'newboot',seq:3,hardwareVerified:false,
        sensors:{temperature:29,humidity:64,soilOne:45,soilTwo:null,light:null,lightLux:25,co2Ppm:650},
        outputs:{light:false,pump:false,fan:false},manualMode:true,irrigationStatus:null
      }};
      window.fetch=async (url,opts={})=>{
        window.__requests.push({url:String(url),method:opts.method||'GET',auth:opts.headers?.Authorization||'',body:opts.body||''});
        return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(__state))};
      };
      window.__client2=GreenSyncHTTP.connect('https://example.workers.dev',{deviceId:'farm-01'});
      window.__client2.on('message',(t,v)=>window.__seen.push([t,v]));
      window.__client2.subscribe(['greensync/farm-01/feeds/V1','greensync/farm-01/feeds/V2',
        'greensync/farm-01/feeds/V3','greensync/farm-01/feeds/V4','greensync/farm-01/feeds/V5',
        'greensync/farm-01/feeds/V7'],null,()=>{});
    }""")
    page.wait_for_function('() => window.__seen.length>=3')
    check('HTTP GET attaches bearer token',page.evaluate("window.__requests[0].auth"),'Bearer long_test_session_token_123')
    check('DHT20 temp routed to V1',page.evaluate("window.__seen.some(([t,v])=>t.endsWith('/V1')&&v==='29')"),True)
    check('DHT20 humidity routed to V2',page.evaluate("window.__seen.some(([t,v])=>t.endsWith('/V2')&&v==='64')"),True)
    check('A0 wetness routed to V3',page.evaluate("window.__seen.some(([t,v])=>t.endsWith('/V3')&&v==='45')"),True)
    check('missing soil B cannot invent V4',page.evaluate("window.__seen.some(([t,v])=>t.endsWith('/V4'))"),False)
    check('uncalibrated lux cannot invent V5 percent',page.evaluate("window.__seen.some(([t,v])=>t.endsWith('/V5'))"),False)
    page.evaluate("() => {window.__client2.updateState(window.__state);}")
    check('same sequence does not double publish temp',page.evaluate("window.__seen.filter(([t,v])=>t.endsWith('/V1')).length"),1)
    page.evaluate("() => {window.__client2.updateState({online:false,state:null});}")
    check('offline clears essential readings',page.evaluate("window.__missing.at(-1).includes('temperature') && window.__missing.at(-1).includes('soilOne')"),True)
    page.evaluate("() => {window.__client2.updateState(window.__state);}")
    check('recovery with same boot/seq publishes temp again',page.evaluate("window.__seen.filter(([t,v])=>t.endsWith('/V1')).length"),2)
    page.evaluate("""() => window.__client2.publish('greensync/farm-01/feeds/V7','1',null,err=>window.__postError=!!err)""")
    page.wait_for_function('() => window.__postError === false')
    check('manual pump posts to bridge command endpoint',page.evaluate("window.__requests.some(x=>x.method==='POST'&&x.url.endsWith('/api/bridge/app/command')&&JSON.parse(x.body).topic.endsWith('/V7'))"),True)
    const_before=page.evaluate('window.__requests.length')
    page.evaluate("""() => window.__client2.publish('greensync/farm-01/feeds/V10','ARE U HERE',null,()=>{})""")
    page.wait_for_timeout(30)
    check('heartbeat never queues command',page.evaluate('window.__requests.length'),const_before)
    page.evaluate('window.__client2.end()')
    check('browser runtime errors',len(errors),0)
    browser.close()

passed=sum(ok for _,ok in checks)
print('RESULT',passed,'/',len(checks))
if passed!=len(checks):raise SystemExit(1)
