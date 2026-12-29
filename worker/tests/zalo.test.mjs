import test from 'node:test';import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {GreenSyncMonitor} from '../src/monitor.js';
import {zaloSecret,sendZalo,claimZalo,zaloLink,zaloUpdate,MAX_DAILY,MAX_REPLIES} from '../src/zalo.js';
const token='123456789:abc-xyz_12345',pair='test-pairing-code-123456',a='a'.repeat(32),b='b'.repeat(32);
class Storage{async get(){return structuredClone(this.value);}async put(k,v){this.value=structuredClone(v);}}
function setup(vars={ZALO_BOT_TOKEN:token}){const env={PUSH_PAIRING_CODE:pair,URL:'https://farm.netlify.app',...vars},obj=new GreenSyncMonitor({storage:new Storage()},env);env.MONITOR_STATE={idFromName:x=>x,get:()=>obj};return env;}
const go=(env,p,v,client=a)=>worker.fetch(new Request('https://preview--farm.netlify.app/api/monitor/'+p,{method:v===undefined?'GET':'POST',headers:{Authorization:'Bearer '+pair,'X-GS-Client':client},...(v===undefined?{}:{body:JSON.stringify(v)})}),env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const event=(text,id='m1',chat='6ede9afa66b88fe6d6a9',type='PRIVATE')=>({event_name:'message.text.received',message:{message_id:id,date:Date.now(),chat:{id:chat,chat_type:type},from:{id:chat,is_bot:false},text}});
const hook=async(env,raw,secret)=>worker.fetch(new Request('https://farm.netlify.app/api/zalo/webhook',{method:'POST',headers:{'X-Bot-Api-Secret-Token':secret??await zaloSecret(env)},body:typeof raw==='string'?raw:JSON.stringify(raw)}),env);
const sensor=()=>({boot:'a'.repeat(16),sensors:{temperature:45,humidity:10,soilOne:5,light:5},thresholds:{fanOn:30,soilDry:25,lightOn:20},observedAt:Date.now()});
async function mocked(run,answer=()=>null){const old=globalThis.fetch,calls=[];globalThis.fetch=async(url,opts)=>{const prefix='https://bot-api.zaloplatforms.com/bot'+token+'/';assert.ok(url.startsWith(prefix),url);const method=url.slice(prefix.length),data=JSON.parse(opts.body);calls.push({method,...data});return answer(method,data)||new Response(JSON.stringify({ok:true,result:method==='getMe'?{account_name:'Bot GreenSync'}:{message_id:'x'}}));};try{await run(calls);}finally{globalThis.fetch=old;}}
const sent=calls=>calls.filter(c=>c.method==='sendMessage');

test('Zalo: link by code, test message, real alert, pause, resume, STOP',()=>mocked(async calls=>{
  const env=setup();const r=await ok(await go(env,'zalo-link',{}));
  assert.match(r.code,/^GS-[2-9A-HJ-NP-Z]{6}$/);assert.equal(r.bot,'Bot GreenSync');
  const reg=calls.find(c=>c.method==='setWebhook');assert.equal(reg.url,'https://farm.netlify.app/api/zalo/webhook');assert.equal(reg.secret_token,await zaloSecret(env));assert.ok(!reg.secret_token.includes(token));
  let st=await ok(await go(env,'status'));assert.ok(st.zalo.pendingUntil&&!st.zalo.linked);assert.ok(!JSON.stringify(st).includes(r.code.slice(3)));
  // Dạng bọc trong "result", chữ thường, không gạch nối.
  await ok(await hook(env,{ok:true,result:event(' '+r.code.toLowerCase().replace('-',''))}));
  assert.match(sent(calls)[0].text,/Liên kết thành công/);assert.equal(sent(calls)[0].chat_id,'6ede9afa66b88fe6d6a9');
  st=await ok(await go(env,'status'));assert.ok(st.zalo.linked&&st.zalo.enabled);assert.ok(!JSON.stringify(st).includes('6ede9afa'));
  assert.equal((await ok(await go(env,'status',undefined,b))).zalo.linked,false);
  calls.length=0;assert.equal((await ok(await go(env,'zalo-test',{}))).delivery[0].zaloStatus,'accepted');assert.equal((await go(env,'zalo-test',{})).status,429);
  assert.equal(sent(calls).length,1);
  calls.length=0;await ok(await go(env,'sensor',sensor()));assert.equal(sent(calls).length,2);assert.ok(sent(calls).some(c=>c.text.startsWith('Đất khô')));
  assert.equal((await ok(await go(env,'zalo-toggle',{enabled:false}))).zalo.enabled,false);
  assert.equal((await go(env,'zalo-test',{})).status,409);
  assert.equal((await ok(await go(env,'zalo-toggle',{enabled:true}))).zalo.enabled,true);
  await ok(await hook(env,event('stop','m2')));assert.equal((await ok(await go(env,'status'))).zalo.linked,false);
}));
test('Zalo webhook: rejects bad secret, tolerates verification ping, ignores groups, chatter and replays',()=>mocked(async calls=>{
  const env=setup(),{code}=await ok(await go(env,'zalo-link',{}));calls.length=0;
  assert.equal((await hook(env,event(code),'x'.repeat(64))).status,403);
  await ok(await hook(env,'ping'));await ok(await hook(env,{test:true}));
  await ok(await hook(env,event('xin chào','m1')));await ok(await hook(env,event(code,'m2','group123','GROUP')));assert.equal(calls.length,0);
  await ok(await hook(env,event('GS-ZZZZZZ','m3')));await ok(await hook(env,event('GS-ZZZZZZ','m3')));assert.equal(calls.length,1);
  assert.equal((await ok(await go(env,'status'))).zalo.linked,false);
}));
test('Zalo not configured or rejected: clear status, no code issued',async()=>{
  await mocked(async calls=>{for(const [vars,problem] of [[{},'token_missing'],[{ZALO_BOT_TOKEN:'abc'},'token_format']]){const env=setup(vars);assert.equal((await ok(await go(env,'status'))).zalo.problem,problem);assert.equal((await go(env,'zalo-link',{})).status,503);assert.equal((await hook(env,event('x'),'y')).status,503);}assert.equal(calls.length,0);});
  await mocked(async()=>{const env=setup(),r=await go(env,'zalo-link',{});assert.equal(r.status,502);assert.match((await r.json()).error,/ZALO_BOT_TOKEN/);assert.equal((await ok(await go(env,'status'))).zalo.pendingUntil,null);},()=>new Response('{"ok":false,"error_code":401}'));
});
test('Zalo: expired code, daily caps and API errors',async()=>{
  const s={},now=Date.now(),{code}=zaloLink(s,now,a);
  assert.match(zaloUpdate(s,event(code),now+11*60_000).text,/hết hạn/);
  const again=zaloLink(s,now,a);zaloUpdate(s,event(again.code,'n'),now);
  let n=0;while(claimZalo(s,now).length)n++;assert.equal(n,MAX_DAILY);assert.equal(claimZalo(s,now+86400000).length,1);
  const q={};let replies=0;for(let i=0;i<30;i++)if(zaloUpdate(q,event('GS-ZZZZZZ','r'+i),now))replies++;assert.equal(replies,MAX_REPLIES);
  assert.ok((MAX_DAILY+MAX_REPLIES)*31<3000);
  const send=x=>sendZalo('6ede9afa66b88fe6d6a9','hi',{ZALO_BOT_TOKEN:token},async()=>x);
  assert.equal(await send(new Response('{"ok":false,"error_code":429}')),'rate_limited');assert.equal(await send(new Response('{}',{status:401})),'bad_token');assert.equal(await send(new Response('<html>',{status:200})),'failed');
});
