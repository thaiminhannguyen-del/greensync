import test from 'node:test';import assert from 'node:assert/strict';
import {GreenSyncMonitor,handleMonitor,handleTelegramWebhook,monitorWeather,monitorTick} from '../src/monitor.js';
import {BOT_USERNAME,telegramReady,parseTelegramUpdate,sendTelegram,telegramLink,telegramUpdate,telegramState,claimTelegram,telegramTest} from '../src/telegram.js';
import {DEFAULT_MODEL} from '../src/model-schema.js';
const token='123456789:'+ 'a'.repeat(35),hook='b'.repeat(43),pair='test-pairing-code-123456',a='a'.repeat(32),b='b'.repeat(32),c='c'.repeat(32);
class Storage{value;async get(){return structuredClone(this.value);}async put(k,v){this.value=structuredClone(v);}}
function setup(configured=true){const storage=new Storage(),env={PUSH_PAIRING_CODE:pair,...(configured?{TELEGRAM_BOT_TOKEN:token,TELEGRAM_WEBHOOK_SECRET:hook}:{})},obj=new GreenSyncMonitor({storage},env);env.MONITOR_STATE={idFromName:x=>x,get:()=>obj};return {storage,env,obj};}
const req=(p,v,client=a,key=pair)=>new Request('https://farm.workers.dev/api/monitor/'+p,{method:v===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'X-GS-Client':client},...(v===undefined?{}:{body:JSON.stringify(v)})});
const go=(env,p,v,client=a,key=pair,push=async()=>({sent:0}))=>handleMonitor(req(p,v,client,key),env,push);
const update=(nonce,chat=123456789,id=1,command='start',date=Date.now())=>({update_id:id,message:{date:Math.floor(date/1000),chat:{id:chat,type:'private'},from:{id:chat,is_bot:false},text:`/${command}${nonce?' '+nonce:''}`}});
const webhook=(env,v,secret=hook,method='POST')=>handleTelegramWebhook(new Request('https://farm.workers.dev/api/telegram/webhook',{method,headers:{'X-Telegram-Bot-Api-Secret-Token':secret},...(method==='POST'?{body:JSON.stringify(v)}:{})}),env);
const body=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const link=async(env,client=a)=>{const r=await body(await go(env,'telegram-link',{},client));assert.match(r.url,new RegExp('^https://t\\.me/'+BOT_USERNAME+'\\?start=[a-f0-9]{48}$'));return new URL(r.url).searchParams.get('start');};
function fakeTelegram(out){return async (url,opts)=>{assert.equal(url,'https://api.telegram.org/bot'+token+'/sendMessage');const x=JSON.parse(opts.body);assert.equal(opts.redirect,'error');assert.equal(x.parse_mode,undefined);out.push(x);return new Response('{"ok":true,"result":{"message_id":1}}');};}
const sensor=()=>({boot:'a'.repeat(16),sensors:{temperature:45,humidity:10,soilOne:5,light:5},thresholds:{fanOn:30,soilDry:25,lightOn:20},observedAt:Date.now()});
test('Telegram enabled when secrets exist: link via webhook, status, test message, real alert, pause, unlink',async()=>{const {env}=setup(),oldFetch=globalThis.fetch,out=[];globalThis.fetch=fakeTelegram(out);try{
  let st=await body(await go(env,'status',undefined,a));assert.equal(st.telegram.configured,true);assert.equal(st.telegram.linked,false);
  await webhook(env,update(await link(env),111111,1));assert.ok(out.some(x=>x.chat_id==='111111'&&x.text.includes('Liên kết thành công')));
  st=await body(await go(env,'status',undefined,a));assert.equal(st.telegram.linked,true);assert.equal(st.telegram.enabled,true);assert.ok(!JSON.stringify(st).includes('111111'));
  out.length=0;const res=await body(await go(env,'telegram-test',{}));assert.equal(res.delivery[0].telegramStatus,'accepted');assert.equal(out.length,1);assert.equal(out[0].chat_id,'111111');
  out.length=0;await body(await go(env,'sensor',sensor()));assert.ok(out.length>=1);assert.ok(out.every(x=>x.chat_id==='111111'));
  assert.equal((await body(await go(env,'telegram-toggle',{enabled:false}))).telegram.enabled,false);
  out.length=0;assert.equal((await go(env,'telegram-test',{})).status,409);
  await body(await go(env,'telegram-unlink',{}));assert.equal((await body(await go(env,'status'))).telegram.linked,false);
  assert.equal((await webhook(env,update('',111111,9,'help'),'wrong-secret-'+'x'.repeat(30))).status,401);
}finally{globalThis.fetch=oldFetch;}});
test('Telegram without secrets: reported not configured, linking refused, webhook rejected, no bot calls',async()=>{const {env}=setup(false),oldFetch=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return new Response('{}');};try{
  assert.equal((await body(await go(env,'status'))).telegram.configured,false);
  assert.equal((await go(env,'telegram-link',{})).status,503);
  assert.equal((await webhook(env,update('',111111,1,'help'))).status,503);assert.equal(calls,0);
}finally{globalThis.fetch=oldFetch;}});
