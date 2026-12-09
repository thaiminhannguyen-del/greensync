"""Browser integration: fake MQTT only; no real broker or camera."""
import re, shutil, json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]; site=root/'site'
html=re.sub(r'<script\b[^>]*>.*?</script>','',(site/'index.html').read_text(),flags=re.I|re.S)
html=re.sub(r'<link\b[^>]*>','',html,flags=re.I)
count=0
def check(name, value):
 global count
 assert value,name
 count+=1;print('PASS',name)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':390,'height':844}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.route('**/*',lambda r:r.abort())
 page.set_content(html)
 page.evaluate('''() => {const m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>m[k]??null,setItem:(k,v)=>m[k]=String(v),removeItem:k=>delete m[k]},configurable:true});window.fetch=async()=>{throw Error('mock offline')};window.__alerts=[];window.addEventListener('agrinova:alert',e=>__alerts.push(e.detail));window.__sent=[];window.mqtt={connect(){const c={connected:true,handlers:{},on(k,f){this.handlers[k]=f;return this},subscribe(t,o,cb){cb(null,t.map(topic=>({topic,qos:0})))},publish(t,v,o,cb){__sent.push([t,v]);cb&&cb(null)},end(){this.connected=false},emit(k,...args){this.handlers[k]?.(...args)}};window.__mqtt=c;setTimeout(()=>c.emit('connect'),0);return c}};}''')
 for css in ['styles.css','v2.css','weather-panel.css']: page.add_style_tag(content=(site/css).read_text())
 page.add_script_tag(content=(site/'farm-config.js').read_text())
 page.evaluate("""() => {const c=SmartFarmConfig.defaults();c.username='test_ai_vision';c.configured=true;localStorage.setItem('greensync.gs1.mqtt.v3',JSON.stringify({config:c,cameraUrl:'192.168.1.50'}));}""")
 for js in ['greensync-http.js','ai-vision.js','scripts.js','greensync-status.js','v2-ui.js']:page.add_script_tag(content=(site/js).read_text())
 page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
 page.wait_for_function("window.__sent.some(x=>x[1].startsWith('GS1:HELLO:'))")
 page.evaluate("""() => {const hello=__sent.find(x=>x[1].startsWith('GS1:HELLO:'));__mqtt.emit('message',hello[0],'GS1:READY:'+hello[1].split(':')[2]+':0123456789abcdef');window.__sendCam=(camera)=>__mqtt.emit('message','test_ai_vision/feeds/V19',JSON.stringify({protocol:'GS1',boot:'0123456789abcdef',config:{mode:'moisture',days:[0,1,2,3,4,5,6],slots:[]},manual_mode:true,clock_ready:true,outputs:{light:false,pump:false,fan:false},sensors:{temperature:29,humidity:65,soilOne:50,light:6,lightLux:60,co2Ppm:500},thresholds:{lightOn:3,lightOff:5,soilDry:40,pumpDuration:5,fanOn:42,fanOff:26},camera}));window.__aiAlerts=()=>__alerts.filter(x=>x.title.startsWith('AI Camera'));}""")
 def send(label,conf,event,status='confirmed'):
  page.evaluate('v=>__sendCam(v)',dict(label=label,confidence=conf,event=event,status=status))
 def alerts():return page.evaluate('__aiAlerts().length')
 send('healthy',99,None); check('healthy displayed',page.locator('#aiVisionState').text_content()=='Khỏe mạnh'); check('healthy silent',alerts()==0)
 send('leaf_spot',90,'1');check('90 percent uncertain and silent',page.locator('#aiVisionState').text_content()=='Chưa đủ tin cậy' and alerts()==0)
 send('leaf_spot',91,'1');check('leaf spot detected and alert',page.locator('#aiVisionState').text_content()=='Đốm lá' and alerts()==1)
 send('leaf_spot',98,'1');check('no repeat alert',alerts()==1)
 send('black_rot',95,'2');check('black rot alert',alerts()==2 and page.locator('#aiVisionState').text_content()=='Thối đen')
 send('downy_mildew',96,'3');check('downy mildew alert',alerts()==3 and page.locator('#aiVisionState').text_content()=='Sương mai')
 check('other classes unknown',page.locator('[data-ai-class=healthy] .ai-score').text_content()=='—')
 check('stream link',page.locator('#cameraOpenStream').get_attribute('href')=='http://192.168.1.50/stream')
 check('camera home link',page.locator('#cameraOpenPage').get_attribute('href')=='http://192.168.1.50/')
 page.locator('[data-nav=monitor]').click();page.locator('#aiVisionPanel').scroll_into_view_if_needed(); page.screenshot(path=str(root/'qa/ai_vision_mobile.png'))
 page.evaluate("__sendCam({status:'no_data'})");check('no data clears state without alert',alerts()==3 and page.locator('#aiVisionState').text_content()=='Chờ dữ liệu camera')
 check('no relay commands',page.evaluate("!__sent.some(x=>/\\/V[567]$/.test(x[0]))"))
 check('no page errors',not errors)
 browser.close()
print(f'Browser MQTT AI integration: {count}/{count} passed')
