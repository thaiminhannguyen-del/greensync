"""Desktop/mobile DOM-CSS smoke test, no live services, via inline assets.
Used when browser administrator blocks localhost navigation.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
import base64,re

site=Path(__file__).resolve().parents[1]/'site'
html=(site/'index.html').read_text()
html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.I|re.S)
html=re.sub(r'<link\b[^>]*(?:rel="stylesheet"|rel="preconnect")[^>]*>','',html,flags=re.I)
logo=base64.b64encode((site/'logo.png').read_bytes()).decode('ascii')
html=html.replace('src="logo.png"','src="data:image/png;base64,'+logo+'"')
checks=[]
def check(name,actual,expected=True):
    ok=(actual==expected)
    checks.append((name,ok))
    print(('PASS' if ok else 'FAIL'),name,repr(actual),'expected',repr(expected))
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(**({'executable_path': shutil.which('chromium') or shutil.which('google-chrome')} if (shutil.which('chromium') or shutil.which('google-chrome')) else {}),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for label,width,height in [('desktop',1365,768),('mobile',390,844),('small-mobile',360,740)]:
        page=browser.new_page(viewport={'width':width,'height':height})
        errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.set_content(html,wait_until='domcontentloaded')
        page.evaluate("""() => {const m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>m[k]??null,setItem:(k,v)=>m[k]=String(v),removeItem:k=>delete m[k]},configurable:true})}""")
        for css in ['styles.css','v2.css']:
            page.add_style_tag(content=(site/css).read_text())
        for js in ['farm-config.js','greensync-http.js','scripts.js','greensync-status.js','v2-ui.js']:
            page.add_script_tag(content=(site/js).read_text())
        page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
        page.wait_for_timeout(300)
        check(label+' correct brand', 'NHÀ KÍNH XANH THÔNG MINH' in page.locator('body').inner_text())
        check(label+' logo loaded',page.locator('.brand__logo').evaluate('(e)=>e.complete&&e.naturalWidth>0'))
        check(label+' no unhandled JS errors',len(errors),0)
        check(label+' no fake sensor on boot',page.locator('#temperatureValue').inner_text(),'--°C')
        overflow=page.evaluate('document.documentElement.scrollWidth-window.innerWidth')
        check(label+' no horizontal overflow',overflow<=3)
        page.screenshot(path=str(Path(__file__).parent/('smoke_'+label+'.png')),full_page=False)
        page.close()
    browser.close()
print('RESULT',sum(ok for _,ok in checks),'/',len(checks))
if not all(ok for _,ok in checks):raise SystemExit(1)
