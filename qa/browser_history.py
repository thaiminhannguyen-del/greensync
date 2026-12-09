"""Real Chromium UI with offline API fixtures. Not a live Worker/MQTT test."""
import pathlib,json,re
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]; SITE=ROOT/'site'
html=(SITE/'index.html').read_text(); html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html)
mock='''() => {
for(const name of ['localStorage','sessionStorage']){const m=new Map();Object.defineProperty(window,name,{value:{getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}});}
localStorage.setItem('greensync.gs1.mqtt.v3',JSON.stringify({config:{username:'farm_A'}}));sessionStorage.setItem('greensync.monitor.session.v1','monitor-key-123456789');
window.__calls=[];window.__fail=false;window.__empty=false;window.__delay=false;window.__download='';
window.fetch=async(input,o={})=>{const u=String(input);if(u.startsWith('/api/history')){window.__calls.push({url:u,key:o.headers.Authorization});if(window.__delay)await new Promise(r=>setTimeout(r,500));if(window.__fail)return new Response(JSON.stringify({ok:false,error:'Không có quyền'}),{status:401});if(u.startsWith('/api/history/export'))return new Response('timestamp_utc,temperature\\r\\n2026-12-09T06:00:00Z,30',{headers:{'Content-Type':'text/csv'}});let p=new URL(u,'https://example.invalid').searchParams;let metric=p.get('metric'),now=1796796000;return new Response(JSON.stringify({ok:true,username:p.get('username'),metric,step:1,hours:Number(p.get('hours')),start:now-3600,end:now,latest:window.__empty?null:now-60,stats:window.__empty?{avg:null,min:null,max:null,n:0}:{avg:32,min:30,max:34,n:3},points:window.__empty?[]:[{t:now-300,avg:30,n:1},{t:now-240,avg:34,n:1},{t:now-60,avg:32,n:1}]}));}if(u==='/api/monitor/status')return new Response(JSON.stringify({ok:true,model:window.GSMonitorCore.defaultModel(),email:'test@example.com',vision:null,sensorAt:null,delivery:null}));return new Response(JSON.stringify({ok:false,error:'Offline fixture'}),{status:503});};
URL.createObjectURL=blob=>{blob.text().then(t=>window.__download=t);return 'blob:fixture';};URL.revokeObjectURL=()=>{};HTMLAnchorElement.prototype.click=function(){};
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,height in [(390,844),(320,740),(1366,900)]:
  page=browser.new_page(viewport={'width':width,'height':height});page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html,wait_until='domcontentloaded');page.evaluate(mock)
  for name in ['styles.css','v2.css','monitor.css','history.css']:page.add_style_tag(content=(SITE/name).read_text())
  for name in ['ai-vision.js','monitor-core.js','monitor.js','v2-ui.js','history.js']:page.add_script_tag(content=(SITE/name).read_text())
  page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
  assert page.locator('[data-nav]').count()==5
  assert page.locator('#gsTelegramTitle,#telegramEnabled,#telegramLink').count()==0
  assert page.locator('#view-history').is_hidden()
  page.locator('[data-nav=history]').click()
  page.wait_for_function("document.getElementById('gsHistoryAvg').textContent.includes('32')")
  assert page.locator('#gsHistoryUser').input_value()=='farm_A'
  assert page.locator('#gsHistoryChart svg').count()==1
  assert 'M' in page.locator('#gsHistoryChart path').get_attribute('d')
  assert page.locator('#gsHistoryChart path').get_attribute('d').count('M')==2
  assert page.locator('#gsHistoryCount').inner_text()=='3'
  assert page.evaluate("window.__calls[0].key")=='Bearer monitor-key-123456789'
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+2"),width
  if width<=900:
   boxes=page.locator('[data-nav]').evaluate_all('(nodes)=>nodes.map(n=>({y:n.getBoundingClientRect().y,b:n.getBoundingClientRect().bottom}))')
   assert max(b['y'] for b in boxes)-min(b['y'] for b in boxes)<2,boxes
   assert max(b['b'] for b in boxes)<=height+2,boxes
  page.locator('#gsHistoryMetric').select_option('co2Ppm');page.wait_for_function("document.getElementById('gsHistoryChartTitle').textContent==='CO₂'")
  assert 'ppm' in page.locator('#gsHistoryAvg').inner_text()
  page.locator('#gsHistoryHours').select_option('168');page.wait_for_function("window.__calls.some(x=>x.url.includes('hours=168'))")
  page.locator('#gsHistoryExport').click();page.wait_for_function("window.__download.includes('timestamp_utc')")
  page.evaluate('window.__empty=true');page.locator('#gsHistoryReload').click();page.wait_for_function("document.getElementById('gsHistoryCount').textContent==='0'")
  assert page.locator('#gsHistoryAvg').inner_text()=='—'
  assert page.locator('#gsHistoryChart svg').count()==0
  page.evaluate('window.__fail=true');page.locator('#gsHistoryReload').click();page.wait_for_function("document.getElementById('gsHistoryStatus').textContent.includes('Không có quyền')")
  page.evaluate('window.__fail=false;window.__empty=false');page.locator('#gsHistoryUser').fill('farm_B');assert page.locator('#gsHistoryExport').is_disabled();page.locator('#gsHistoryAuth button[type=submit],#gsHistoryAuth button:not([type])').first.click();page.wait_for_function("window.__calls.some(x=>x.url.includes('username=farm_B'))")
  page.locator('[data-nav=settings]').click();assert page.locator('#view-history').is_hidden();assert page.locator('#monitorEmail').count()==1;assert page.locator('#modelUrl').count()==1
  page.locator('[data-nav=history]').click();page.wait_for_function("document.getElementById('gsHistoryCount').textContent==='3'")
  page.locator('#gsHistoryLogout').click();assert page.locator('#gsHistoryExport').is_disabled();assert page.evaluate("!!sessionStorage.getItem('greensync.monitor.session.v1')")
  assert not errors,errors
  page.close()
 browser.close()
print('Offline Chromium: 320/390/1366 px, 5 navigation items, history filters/stats/gaps/CSV/auth, empty/error, farm switch and Telegram removal PASS.')
