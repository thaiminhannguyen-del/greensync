"""Chromium DOM smoke test with real UI and explicitly mocked Worker/Telegram responses."""
import pathlib, re
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
html=(ROOT/'site/index.html').read_text()
sections=[re.search(r'<section class="panel gs-notify-panel" aria-labelledby="'+x+r'">.*?</section>',html,re.S).group() for x in ['gsNotifyTitle','gsTelegramTitle']]
mock=r'''()=>{
window.prompt=()=>"test-pairing-code-12345";for(const n of ['localStorage','sessionStorage']){const m=new Map();Object.defineProperty(window,n,{value:{getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}});}
window.__tg={configured:true,username:'GreenSync_HTK_STEM_CM_bot',linked:false,enabled:false,pendingUntil:null};window.__bad=false;window.__calls=[];const cfg={url:'https://teachablemachine.withgoogle.com/models/QaF13FUWm/',labels:['A','B'],alerts:[],revision:1,version:1,metadataTag:'a'.repeat(64)};
window.fetch=async(input,opts)=>{const p=String(input).split('/').pop();window.__calls.push(p);let result={ok:true,model:cfg,telegram:window.__tg,email:'',vision:null};if(p==='telegram-link'){window.__tg={...window.__tg,pendingUntil:Date.now()+600000};result.url=window.__bad?'https://evil.invalid/':'https://t.me/GreenSync_HTK_STEM_CM_bot?start='+'a'.repeat(48);result.expiresAt=window.__tg.pendingUntil;}if(p==='telegram-toggle'){window.__tg={...window.__tg,enabled:JSON.parse(opts.body).enabled};result.telegram=window.__tg;}if(p==='telegram-test'){result.delivery=[{telegramStatus:'accepted'}];}if(p==='telegram-unlink'){window.__tg={...window.__tg,linked:false,enabled:false,pendingUntil:null};}return new Response(JSON.stringify(result));};
}'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':390,'height':844});page.set_default_timeout(14000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<main>'+''.join(sections)+'<div id="aiVisionPanel"></div></main>');page.evaluate(mock)
    for name in ('styles.css','v2.css','monitor.css'):page.add_style_tag(content=(ROOT/'site'/name).read_text())
    for name in ('ai-vision.js','monitor-core.js','monitor.js'):page.add_script_tag(content=(ROOT/'site'/name).read_text())
    page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
    page.locator('label[for=telegramEnabled]').click();page.wait_for_function("document.querySelector('#telegramOpen').href.includes('?start=')")
    assert page.locator('#telegramPending').is_visible();assert page.locator('#telegramTest').is_disabled();assert page.locator('#telegramOpen').get_attribute('rel')=='noopener noreferrer'
    page.evaluate("window.__tg={...window.__tg,linked:true,enabled:true,pendingUntil:null}")
    page.wait_for_function("document.querySelector('#telegramStatus').textContent.includes('Đã liên kết')")
    assert page.locator('#telegramPending').is_hidden();assert page.locator('#telegramTest').is_enabled();assert page.locator('#telegramLink').is_disabled()
    assert page.locator('#telegramEnabled').is_checked()
    page.locator('label[for=telegramEnabled]').click();page.wait_for_function("document.querySelector('#telegramStatus').textContent.includes('đang tắt')")
    assert not page.locator('#telegramEnabled').is_checked();assert page.locator('#telegramTest').is_disabled();assert page.locator('#telegramLink').is_disabled()
    page.locator('label[for=telegramEnabled]').click();page.wait_for_function("document.querySelector('#telegramStatus').textContent.includes('đang nhận')")
    assert page.locator('#telegramEnabled').is_checked();assert page.locator('#telegramTest').is_enabled()
    assert page.evaluate("window.__calls.filter(x=>x==='telegram-link').length")==1
    page.locator('#telegramTest').click();page.wait_for_function("document.querySelector('#telegramActionStatus').textContent.includes('chấp nhận')")
    page.locator('#telegramUnlink').click();page.wait_for_function("document.querySelector('#telegramStatus').textContent==='Chưa liên kết Telegram.'")
    assert page.locator('#telegramTest').is_disabled();assert page.locator('#telegramLink').is_enabled()
    page.evaluate('window.__bad=true');page.locator('#telegramLink').click();page.wait_for_function("document.querySelector('#telegramActionStatus').textContent.includes('không hợp lệ')")
    assert page.locator('#telegramOpen').get_attribute('href') is None;assert not errors,errors
    browser.close()
print('Telegram offline Chromium DOM: link, wait, poll, linked, pause/resume without relinking, send-test, unlink, unsafe URL rejected: PASS (mocked Worker).')
