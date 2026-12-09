"""Offline DOM integration. Real Chromium DOM, mocked network/model/camera. No real camera, Internet, or deployed worker."""
import pathlib, re, json, hashlib, io, base64
from playwright.sync_api import sync_playwright
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parents[1]
DEFAULT='https://teachablemachine.withgoogle.com/models/QaF13FUWm/'
NEW='https://teachablemachine.withgoogle.com/models/New123/'
labels=['Healthy','Leaf Spot','Black Rot','Downy Mildew']
new_labels=['Leaf Wilt','<img src=x onerror=alert(1)>','Bình thường','__proto__','Nhãn mới']
meta=lambda names:json.dumps({'packageName':'@teachablemachine/image','labels':names},ensure_ascii=False,separators=(',',':'))
metadata={DEFAULT:meta(labels),NEW:meta(new_labels)}
tags={k:hashlib.sha256(v.encode()).hexdigest() for k,v in metadata.items()}
b=io.BytesIO();Image.new('RGB',(64,48),(50,120,20)).save(b,'JPEG');frame=base64.b64encode(b.getvalue()).decode()
fixture=json.dumps({'metadata':metadata,'tags':tags,'frame':frame,'default':DEFAULT},ensure_ascii=False)
mock=r'''(f)=>{
window.__fixture=f;window.__writes=[];window.__model={url:f.default,labels:[],alerts:[],revision:0,version:0,metadataTag:null};window.__vision=null;window.__badModel=false;window.__confidence=.96;window.__frameFail=false;
window.prompt=()=>"test-pairing-code-12345";
for(const name of ['localStorage','sessionStorage']){const m=new Map();Object.defineProperty(window,name,{value:{getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}});}
// about:blank has no secure-origin digest on some Chromium versions. The fixture digest was computed independently in Python.
if(!crypto.subtle)Object.defineProperty(crypto,'subtle',{value:{digest:async(_,bytes)=>{const m=new TextDecoder().decode(bytes);const u=Object.keys(f.metadata).find(u=>f.metadata[u]===m);if(!u)throw Error('bad mock metadata');return Uint8Array.from(f.tags[u].match(/../g),x=>parseInt(x,16)).buffer;}}});
window.fetch=async(input,opts={})=>{const s=String(input);if(s.startsWith('/api/monitor/')){const p=s.split('/').pop(),d=opts.body?JSON.parse(opts.body):{};let c=window.__model;if(p==='model'){if(!f.metadata[d.url])return new Response(JSON.stringify({ok:false,error:'Không tải được metadata'}),{status:422});const labs=JSON.parse(f.metadata[d.url]).labels;c={url:d.url,labels:labs,alerts:labs.filter(x=>c.revision?c.alerts.includes(x):x==='Leaf Spot'),version:c.version+1,revision:c.revision+1,metadataTag:f.tags[d.url]};window.__model=c;window.__vision=null;}if(p==='model-translate'){const known={'Healthy':'Khỏe mạnh','Leaf Spot':'Đốm lá','Black Rot':'Thối đen','Downy Mildew':'Sương mai','Leaf Wilt':'Héo lá'};const viNames=c.labels.map((x,i)=>d.labels.includes(x)?{name:Object.hasOwn(known,x)?known[x]:x,kind:Object.hasOwn(known,x)?'auto':'fallback'}:c.viNames?.[i]||null);c={...c,version:c.version+1,viNames};window.__model=c;}if(p==='model-names'){const viNames=c.labels.map((x,i)=>{const e=d.entries.find(a=>a.label===x);return e?{name:e.name,kind:'manual'}:c.viNames?.[i]||null;});c={...c,version:c.version+1,viNames};window.__model=c;}if(p==='model-alerts'){c={...c,version:c.version+1,alerts:d.alerts};window.__model=c;}if(p==='vision'){window.__writes.push(d);if(d.modelRevision!==c.revision)return new Response(JSON.stringify({ok:false,error:'old'}),{status:409});window.__vision={...d,source:'model',label:c.labels.reduce((a,b)=>d.scores[b]>d.scores[a]?b:a),confidence:Math.max(...Object.values(d.scores)),at:Date.now()};}return new Response(JSON.stringify({ok:true,model:c,email:'',vision:window.__vision,sensorAt:null,delivery:null}),{headers:{'Content-Type':'application/json'}});}
if(s.startsWith('/camera/frame?')&&window.__frameFail)throw Error('mock camera offline');if(s.startsWith('/camera/frame?'))return new Response(Uint8Array.from(atob(f.frame),x=>x.charCodeAt(0)),{headers:{'Content-Type':'image/jpeg'}});
const u=new URL(s),base=u.href.split(/(?:metadata\.json|model\.json|weights\.bin)/)[0];if(!f.metadata[base])throw Error('unexpected file '+s);if(opts.cache!=='no-store'||!u.searchParams.has('gs'))throw Error('missing fresh fetch');if(u.pathname.endsWith('metadata.json'))return new Response(f.metadata[base]);return new Response('{}');};
window.tf={loadLayersModel:async(url,opts)=>{await opts.fetchFunc(url);await opts.fetchFunc(new URL('weights.bin',url).href);return {dispose:()=>{}};}};
window.tmImage={CustomMobileNet:class{constructor(model,metadata){this.model=model;this.metadata=metadata;}getClassLabels(){return this.metadata.labels;}getTotalClasses(){return this.metadata.labels.length+(window.__badModel?1:0);}async predict(){const n=this.metadata.labels.length;return this.metadata.labels.map((className,i)=>({className,probability:i===0?window.__confidence:(1-window.__confidence)/(n-1)})).reverse();}}};
}'''
html=(ROOT/'site/camera-station.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':390,'height':844});page.set_default_timeout(9000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(html,wait_until='domcontentloaded');page.evaluate(mock,json.loads(fixture))
    for name in ('styles.css','v2.css','monitor.css'):page.add_style_tag(content=(ROOT/'site'/name).read_text())
    for name in ('ai-vision.js','monitor-core.js','monitor.js'):page.add_script_tag(content=(ROOT/'site'/name).read_text())
    page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
    assert page.locator('#modelUrl').input_value()==DEFAULT
    assert page.locator('#aiVisionState').inner_text()=='' and page.locator('#aiVisionConfidence').inner_text()==''
    assert page.locator('#aiTopTrack').is_hidden() and page.locator('#aiClassList').count()==0
    page.locator('#monitorUnlock').click();page.wait_for_function("window.__model.viNames?.every(x=>x!==null)")
    assert page.locator('#modelNames label > span').all_text_contents()==labels
    assert page.locator('#aiVisionState').inner_text()==''
    page.locator('#stationCameraIp').fill('192.168.1.50');page.locator('#cameraStart').click();page.wait_for_function("document.querySelector('#aiVisionState').textContent==='Khỏe mạnh'")
    assert page.locator('#aiVisionConfidence').inner_text()=='96,0%'
    page.evaluate('window.__confidence=.60');page.wait_for_function("document.querySelector('#aiVisionConfidence').textContent==='60,0%'")
    assert page.locator('#aiVisionState').inner_text()=='Khỏe mạnh'
    page.evaluate('window.__confidence=.96');page.locator('#modelUrl').fill(NEW);page.locator('#modelSave').click();page.wait_for_function("window.__model.labels.length===5&&window.__model.viNames?.every(x=>x!==null)")
    assert page.locator('#modelNames label > span').all_text_contents()==new_labels
    page.wait_for_function("document.querySelector('#aiVisionState').textContent==='Héo lá'")
    assert page.locator('#aiVisionConfidence').inner_text()=='96,0%';assert page.locator('#modelNames img').count()==0
    page.wait_for_function("window.__writes.some(x=>x.modelRevision===2&&x.scores['Leaf Wilt']===96)",timeout=15000)
    page.locator('#modelNames input').first.fill('Cây héo');page.locator('#modelSaveNames').click();page.wait_for_function("document.querySelector('#aiVisionState').textContent==='Cây héo'")
    page.locator('#modelAlerts input').first.check();page.locator('#modelSaveAlerts').click();page.wait_for_function("document.querySelector('#modelStatus').textContent.includes('Đã lưu nhãn cần gửi cảnh báo')")
    page.locator('#modelUrl').fill('https://teachablemachine.withgoogle.com/models/NotFound/');page.locator('#modelSave').click();page.wait_for_function("document.querySelector('#modelStatus').textContent.includes('Không tải được metadata')")
    assert page.locator('#modelNames label').count()==5
    page.evaluate("window.__frameFail=true;window.__vision=null;window.__advance=Date.now;Date.now=()=>window.__advance()+31000")
    page.wait_for_function("document.querySelector('#aiVisionState').textContent===''&&document.querySelector('#aiVisionConfidence').textContent===''")
    assert page.locator('#aiTopTrack').is_hidden()
    page.locator('#cameraStop').click();assert page.locator('#cameraStart').is_enabled();page.close();browser.close();assert not errors,errors
print('Offline Chromium top-1 DOM: empty initially, 96% and 60% top results, 4->5 labels, translations, XSS text-only, auto restart, manual name, selected alert, invalid update, expired result blank: PASS (mock data).')
