"""Chromium UI smoke for new weather panel/soil monitor, fully mocked network.
Never claims a live Cloudflare or hardware test.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re, sys, shutil, base64, json
root=Path(__file__).resolve().parents[1]; site=root/'site'; out=root/'qa'
html=(site/'index.html').read_text()
html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.I|re.S)
html=re.sub(r'<link\b[^>]*(?:rel="stylesheet"|rel="preconnect")[^>]*>','',html,flags=re.I)
logo=base64.b64encode((site/'logo.png').read_bytes()).decode('ascii')
html=html.replace('src="logo.png"','src="data:image/png;base64,'+logo+'"')
checks=[]
def check(name,actual,expected=True):
    passed=(actual==expected)
    checks.append((name,passed))
    print(('PASS' if passed else 'FAIL'),name,'got',repr(actual),'expected',repr(expected))
now=__import__('datetime').datetime(2026,11,20,6,tzinfo=__import__('datetime').timezone.utc).timestamp()*1000
weather={
 'ok':True,'location':'Cà Mau','source':'Open-Meteo','stale':False,'updatedAt':now,
 'current':{'temperature':29.5,'humidity':77,'description':'Có mây'},
 'today':{'minTemperature':25,'maxTemperature':34},
 'next6h':{'maxRainProbability':80,'expectedRainMm':4.5,'maxWindGustKmh':33},
 'hourly':[{'time':now+i*3600000,'temperature':29+i%3,'rainProbability':70+i%10} for i in range(12)],
 'brief':{'id':'weather:2026-11-20:daily','title':'Dự báo hôm nay','body':'Cà Mau: 25–34°C.','level':'info','t':now},
 'alerts':[{'id':'weather:2026-11-20:rain','title':'Dự báo mưa trong 6 giờ','body':'Xác suất mưa 80%, dự kiến 4.5 mm.','level':'warning','t':now}]
}
with sync_playwright() as p:
    b=p.chromium.launch(**({'executable_path':shutil.which('chromium')} if shutil.which('chromium') else {}),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for label,width,height in [('desktop',1365,768),('mobile',390,844),('small-mobile',360,740)]:
        page=b.new_page(viewport={'width':width,'height':height})
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content(html)
        page.evaluate('''() => {const m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>m[k]??null,setItem:(k,v)=>m[k]=String(v),removeItem:k=>delete m[k]},configurable:true});
          window.__weatherRequests=0;window.__commandRequests=0;window.__outage=false;
          window.fetch=async(url,opts={})=>{const u=String(url);if(u.endsWith('/api/weather')){window.__weatherRequests++;if(window.__outage)throw Error('offline');return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(window.__weatherData))};}
            if(u.includes('/api/bridge/app/command'))window.__commandRequests++;throw Error('Unexpected endpoint: '+u);};}
        ''')
        page.evaluate('(data)=>{window.__weatherData=data}',weather)
        for css in ['styles.css','v2.css','weather-panel.css']:
            page.add_style_tag(content=(site/css).read_text())
        for js in ['farm-config.js','greensync-http.js','ai-vision.js','scripts.js','greensync-status.js','v2-ui.js']:
            page.add_script_tag(content=(site/js).read_text())
        page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
        page.add_script_tag(content=(site/'weather-panel.js').read_text())
        page.wait_for_timeout(300)
        check(label+' weather panel above environmental metrics',page.evaluate("document.getElementById('gsWeather').compareDocumentPosition(document.querySelector('.v2-section-label')) & Node.DOCUMENT_POSITION_FOLLOWING ? true : false"))
        check(label+' source is Open-Meteo',page.locator('#gsWeather').inner_text().find('Open-Meteo')!=-1)
        check(label+' forecast temperature',page.locator('#gsWeatherTemperature').inner_text(),'29.5°C')
        check(label+' rain forecast',page.locator('#gsWeatherRain').inner_text(),'80%')
        check(label+' twelve hourly tiles',page.locator('.gs-weather__hour').count(),12)
        check(label+' weather alert + daily information visible',page.locator('#gsWeatherAlerts .gs-weather__alert').count(),2)
        check(label+' notification bell gets warning',page.locator('#notificationBadge').inner_text(),'1')
        check(label+' data from forecast not shown as sensor',page.locator('#temperatureValue').inner_text(),'--°C')
        check(label+' no hardware command sent',page.evaluate('window.__commandRequests'),0)
        check(label+' no JavaScript runtime errors',len(errors),0)
        check(label+' no horizontal page overflow',page.evaluate('document.documentElement.scrollWidth-window.innerWidth <= 3'))
        page.locator('[data-nav="monitor"]').click()
        check(label+' monitor shows one soil condition',page.locator('#view-monitor .sensor-row').filter(has_text='Tình trạng đất').count(),1)
        check(label+' monitor hides soil zone A/B labels',page.locator('#view-monitor .sensor-row').filter(has_text='Đất khu').count(),0)
        check(label+' existing raw soil IDs retained for overview mirror',page.locator('#soilOneValue').count()==1 and page.locator('#soilTwoValue').count()==1)
        page.evaluate("document.querySelector('[data-nav=overview]').click()")
        if label=='desktop':
            page.screenshot(path=str(out/'weather_desktop.png'),full_page=False)
            page.evaluate('window.__outage=true')
            page.locator('#gsWeatherRefresh').click();page.wait_for_timeout(100)
            check('weather outage is handled in panel', 'Chưa lấy được dự báo' in page.locator('#gsWeatherSummary').inner_text())
            check('outage leaves sensors untouched',page.locator('#temperatureValue').inner_text(),'--°C')
            page.evaluate('window.__outage=false')
            page.locator('#gsWeatherRefresh').click();page.wait_for_timeout(100)
            check('forecast recovers after connectivity',page.locator('#gsWeatherTemperature').inner_text(),'29.5°C')
            check('repeat refresh no duplicate local inbox event',page.locator('#notificationBadge').inner_text(),'1')
        if label=='mobile':page.screenshot(path=str(out/'weather_mobile.png'),full_page=False)
        page.close()
    b.close()
print('RESULT',sum(x[1] for x in checks),'/',len(checks))
if any(not ok for _,ok in checks):sys.exit(1)
