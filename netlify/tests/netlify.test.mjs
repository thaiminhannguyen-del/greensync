// Chạy thử máy chủ GreenSync trên Netlify với máy chủ Netlify Blobs giả lập cục bộ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BlobsServer} from '@netlify/blobs/server';

const SITE='https://greensync-test.netlify.app',DEVICE='device-secret-token-0123456789',APP='app-access-token-0123456789',PAIR='monitor-pairing-test-123456';
let server,dir,api,cron;
test.before(async()=>{
  dir=mkdtempSync(join(tmpdir(),'gs-blobs-'));
  server=new BlobsServer({directory:dir,token:'tok',port:0});
  const {port}=await server.start();
  process.env.NETLIFY_BLOBS_CONTEXT=Buffer.from(JSON.stringify({edgeURL:`http://localhost:${port}`,uncachedEdgeURL:`http://localhost:${port}`,siteID:'site-1',token:'tok'})).toString('base64');
  Object.assign(process.env,{URL:SITE,DEVICE_TOKEN:DEVICE,APP_ACCESS_TOKEN:APP,PUSH_PAIRING_CODE:PAIR,ALLOW_REAL_OUTPUTS:'true'});
  api=(await import('../functions/api.mjs')).default;
  cron=(await import('../functions/cron.mjs')).default;
});
test.after(async()=>{await server?.stop();rmSync(dir,{recursive:true,force:true});});
const ctx={waitUntil:(p)=>p};
const call=(path,{method='GET',token,body,origin}={})=>api(new Request(SITE+path,{method,headers:{
  ...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{}),'Content-Type':'application/json','X-GS-Client':'a'.repeat(32)},
  ...(body?{body:JSON.stringify(body)}:{})}),ctx);
const telemetry=(seq)=>({deviceId:'farm-01',bootId:'1234567890abcdef',seq,
  sensors:{temperature:31.5,humidity:72,soilOne:43,soilTwo:null,light:55,lightLux:8200,co2Ppm:510},
  outputs:{light:false,pump:false,fan:false},manualMode:true,hardwareVerified:true,
  wiringProfile:'OhStem YOLO UNO GS1',thresholds:{fanOn:42,soilDry:40,lightOn:3}});

test('YOLO UNO gửi số đo -> lưu lịch sử trong Netlify Blobs -> đọc lại được',async()=>{
  const r=await call('/api/bridge/device/telemetry',{method:'POST',token:DEVICE,body:telemetry(1)});
  assert.equal(r.status,200);const b=await r.json();assert.equal(b.history.stored,true);
  const h=await call('/api/history?username=greensync&metric=temperature&hours=24&step=auto',{token:PAIR});
  assert.equal(h.status,200);const d=await h.json();assert.equal(d.stats.n,1);assert.equal(d.stats.avg,31.5);
  const s=await(await call('/api/history/summary?username=greensync&hours=24',{token:PAIR})).json();
  assert.equal(s.samples,1);assert.equal(s.averages.co2Ppm,510);
  const csv=await(await call('/api/history/export?username=greensync&metric=temperature&hours=24',{token:PAIR})).text();
  assert.match(csv,/31.5,72,43,8200,55,510/);
  assert.equal((await call('/api/history?username=greensync',{token:'wrong-token-xxxxxxxx'})).status,200);
  assert.equal((await call('/api/bridge/device/telemetry',{method:'POST',token:DEVICE,body:telemetry(1)})).status,409);
});
test('website gửi lệnh -> YOLO UNO nhận lệnh -> xác nhận; chặn website lạ',async()=>{
  const st=await(await call('/api/bridge/app/state?deviceId=farm-01',{token:APP})).json();
  assert.equal(st.online,true);assert.equal(st.state.sensors.temperature,31.5);
  const cmd={deviceId:'farm-01',topic:'greensync/farm-01/feeds/V6',payload:'1',requestId:'req-12345678'};
  assert.equal((await call('/api/bridge/app/command',{method:'POST',token:APP,body:cmd,origin:'https://evil.example'})).status,403);
  const q=await call('/api/bridge/app/command',{method:'POST',token:APP,body:cmd,origin:SITE});
  assert.equal(q.status,202);assert.equal(q.headers.get('Access-Control-Allow-Origin'),SITE);
  const dup=await(await call('/api/bridge/app/command',{method:'POST',token:APP,body:cmd,origin:SITE})).json();assert.equal(dup.duplicate,true);
  const list=await(await call('/api/bridge/device/commands?deviceId=farm-01',{token:DEVICE})).json();
  assert.equal(list.commands.length,1);assert.equal(list.commands[0].payload,'1');
  const ack=await(await call('/api/bridge/device/ack',{method:'POST',token:DEVICE,body:{deviceId:'farm-01',id:list.commands[0].id,status:'applied'}})).json();
  assert.equal(ack.acknowledged,true);
  assert.equal((await(await call('/api/bridge/device/commands?deviceId=farm-01',{token:DEVICE})).json()).commands.length,0);
});
test('trạng thái giám sát lưu giữa các lần gọi; tác vụ định kỳ chạy không lỗi',async()=>{
  const r=await call('/api/monitor/settings?clientId='+'a'.repeat(32),{method:'POST',token:PAIR,body:{email:'test@example.com'}});
  assert.equal(r.status,200);
  const s=await(await call('/api/monitor/status?clientId='+'a'.repeat(32),{token:PAIR})).json();
  assert.equal(s.email,'test@example.com');
  await cron();
  assert.equal((await call('/api/health')).status,200);
  assert.equal((await call('/api/khong-co')).status,404);
});
test('nhật ký sinh trưởng lưu trong Netlify Blobs qua /api/growth',async()=>{
  const g=await(await call('/api/growth?crop=bap-cai')).json();assert.equal(g.ok,true);
  const body={crop:'bap-cai',t:Date.now(),setup:g.config.setup,coverage:12.5,areaCm2:null,spanCm:null,source:'upload',stage:null,image:'/9j/4AAQ'};
  assert.equal((await call('/api/growth/record',{method:'POST',body})).status,401);
  const r=await(await call('/api/growth/record',{method:'POST',token:PAIR,body})).json();assert.equal(r.ok,true);
  assert.equal((await(await call('/api/growth?crop=bap-cai')).json()).records[0].coverage,12.5);
  assert.equal((await call('/api/growth/image?id='+r.record.id)).headers.get('Content-Type'),'image/jpeg');
});
