import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
class MockKV{
 constructor(){this.map=new Map();}
 async get(k,format){const v=this.map.get(k);return v===undefined?null:format==='json'?JSON.parse(v):v;}
 async put(k,v){this.map.set(k,String(v));}
 async delete(k){this.map.delete(k);}
 async list({prefix}){const keys=[...this.map.keys()].filter(x=>x.startsWith(prefix));return {keys:keys.map(name=>({name})),list_complete:true,cursor:''};}
}
const now=Date.now();
function raw(){const t=Math.floor(now/3600000)*3600;
 return {current:{temperature_2m:30,relative_humidity_2m:75,weather_code:2},
 hourly:{time:Array.from({length:24},(_,i)=>t+3600*i),temperature_2m:Array(24).fill(30),precipitation_probability:Array(24).fill(80),precipitation:Array(24).fill(4),wind_gusts_10m:Array(24).fill(12),weather_code:Array(24).fill(2)},
 daily:{temperature_2m_max:[34,35,32],temperature_2m_min:[25,26,23]}};
}
function env(){return {SITE_ORIGIN:'https://greensync.tranthanhliem-cmpp.workers.dev',DEVICE_STATE:new MockKV(),SUBSCRIPTIONS:new MockKV(),
 VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'secret',VAPID_SUBJECT:'mailto:hello@example.com'};}
const makeReq=(path,origin)=>new Request(`https://greensync.tranthanhliem-cmpp.workers.dev${path}`,{headers:origin?{Origin:origin}:undefined});
async function withFetch(mock,fn){const prior=globalThis.fetch;globalThis.fetch=mock;try{return await fn();}finally{globalThis.fetch=prior;}}
test('GET /api/weather returns forecast without any login or actuator command',async()=>{
 const e=env();const calls=[];
 await withFetch(async(url)=>{calls.push(String(url));return new Response(JSON.stringify(raw()),{status:200});},async()=>{
  const response=await worker.fetch(makeReq('/api/weather'),e);
  assert.equal(response.status,200);const data=await response.json();
  assert.equal(data.ok,true);assert.equal(data.source,'Open-Meteo');
  assert.equal(data.location,'Cà Mau');assert.equal(data.next6h.maxRainProbability,80);
  assert.equal(calls.length,1);
  const second=await worker.fetch(makeReq('/api/weather'),e);
  assert.equal(second.status,200);assert.equal(calls.length,1);
 });
 assert.equal([...e.DEVICE_STATE.map.keys()].some(x=>x.startsWith('gs:cmd:')),false);
});
test('weather API retains CORS allowed-origin protection',async()=>{
 const e=env();
 const denied=await worker.fetch(makeReq('/api/weather','https://evil.invalid'),e);
 assert.equal(denied.status,403);
 await withFetch(async()=>new Response(JSON.stringify(raw())),async()=>{
  const allowed=await worker.fetch(makeReq('/api/weather',e.SITE_ORIGIN),e);
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'),e.SITE_ORIGIN);
 });
});
test('GET /api/weather degrades with 503 when no KV or upstream available',async()=>{
 const e=env();e.DEVICE_STATE=null;
 assert.equal((await worker.fetch(makeReq('/api/weather'),e)).status,503);
 const f=env();
 await withFetch(async()=>{throw Error('upstream failure')},async()=>{
  const r=await worker.fetch(makeReq('/api/weather'),f);assert.equal(r.status,503);
  assert.match((await r.json()).error,/tạm thời/);
 });
});
test('scheduled() persists forecast without sending routine weather Web Push or device outputs',async()=>{
 const e=env();
 e.SUBSCRIPTIONS.map.set('sub:test',JSON.stringify({endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{p256dh:'abc',auth:'abc'}}));
 let pushCount=0;
 await withFetch(async(url)=>{
  const addr=String(url);if(addr.includes('open-meteo'))return new Response(JSON.stringify(raw()),{status:200});
  if(addr.startsWith('https://fcm.googleapis.com')){pushCount++;return new Response('',{status:201});}
  throw Error('unexpected outbound request '+addr);
 },async()=>{
   const ctx={waitUntil:(job)=>job.catch(()=>{})};
   await worker.scheduled({cron:'*/1 * * * *'},e,ctx);
   assert.ok(await e.DEVICE_STATE.get('gs:weather:forecast:v1','json'));
   await worker.scheduled({cron:'*/1 * * * *'},e,ctx);
 });
 assert.equal(pushCount,0,'routine weather stays in the website inbox only');
 assert.equal([...e.DEVICE_STATE.map.keys()].some(x=>x.startsWith('gs:cmd:')),false);
});
