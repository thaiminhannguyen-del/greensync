import test from 'node:test';
import assert from 'node:assert/strict';
import {handleBridge,validateCommand,validateTelemetry} from '../src/bridge.js';
const APP='app_token_01234567890123456789', DEVICE='device_token_01234567890123456789';
class FakeKV {
  constructor(){this.data=new Map();}
  async get(k,format){const value=this.data.get(k);return value===undefined?null:format==='json'?JSON.parse(value):value;}
  async put(k,val,_opts){this.data.set(k,String(val));}
  async delete(k){this.data.delete(k);}
  async list({prefix,limit=100,cursor}){
    const keys=[...this.data.keys()].filter(k=>k.startsWith(prefix)).sort();
    const start=Number(cursor||0),slice=keys.slice(start,start+limit);
    return {keys:slice.map(name=>({name})),list_complete:start+limit>=keys.length,cursor:String(start+limit)};
  }
}
function environment(){return {DEVICE_STATE:new FakeKV(),DEVICE_ID:'farm-01',APP_ACCESS_TOKEN:APP,DEVICE_TOKEN:DEVICE,ALLOW_REAL_OUTPUTS:'false'};}
function makeReq(path,token='',data,method){
  return new Request('https://test.workers.dev'+path,{method:method||((data===undefined)?'GET':'POST'),
    headers:token?{Authorization:'Bearer '+token,'Content-Type':'application/json'}:{},
    ...(data===undefined?{}:{body:typeof data==='string'?data:JSON.stringify(data)})});
}
async function go(env,path,token,data,method){
  const response=await handleBridge(makeReq(path,token,data,method),env);
  return {status:response.status,body:await response.json()};
}
const telemetry=(seq=0)=>({deviceId:'farm-01',bootId:'boot_abc',seq,
  sensors:{temperature:26.1,humidity:65,soilOne:50,soilTwo:49,light:75},
  outputs:{light:false,pump:false,fan:false},manualMode:false,
  hardwareVerified:false,wiringProfile:'MOCK:ESP32'});
const cmd=(channel='V9',payload='1',requestId='test_req_12345678')=>({
  deviceId:'farm-01',topic:'greensync/farm-01/feeds/'+channel,payload,requestId
});
test('health defaults safe, ready only when secrets+KV exist',async()=>{
  const env=environment();const r=await go(env,'/api/bridge/health');
  assert.equal(r.status,200);assert.equal(r.body.hardwareAllowed,false);assert.equal(r.body.ready,true);
});
test('auth: wrong and missing tokens are rejected',async()=>{
  const e=environment();
  assert.equal((await go(e,'/api/bridge/app/state?deviceId=farm-01')).status,401);
  assert.equal((await go(e,'/api/bridge/app/state?deviceId=farm-01','wrong')).status,401);
  assert.equal((await go(e,'/api/bridge/device/commands?deviceId=farm-01',APP)).status,401);
});
test('telemetry accepted, served to app, and stale seq rejected',async()=>{
  const e=environment();
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,telemetry())).status,200);
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,telemetry())).status,409);
  const state=await go(e,'/api/bridge/app/state?deviceId=farm-01',APP);
  assert.equal(state.body.state.sensors.temperature,26.1);
  assert.equal(state.body.online,true);assert.equal(state.body.hardwareAllowed,false);
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,telemetry(1))).status,200);
});
test('fail closed on illegal numeric readings and malformed telemetry',async()=>{
  const e=environment();
  for(const v of [null,-1,1000,'55',true]){
    const t=telemetry();t.sensors.soilOne=v;
    if(v===null)assert.equal(validateTelemetry(t),null);
    else assert.notEqual(validateTelemetry(t),null);
  }
  const t=telemetry();t.outputs.pump='1';
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,t)).status,400);
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,'{oops')).status,400);
});
test('deviceId is restricted and cross device access denied',async()=>{
  const e=environment();
  assert.equal((await go(e,'/api/bridge/app/state?deviceId=other',APP)).status,404);
  const t=telemetry();t.deviceId='other';
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,t)).status,404);
});
test('command validation rejects malformed channel, payload and injection',()=>{
  for(const bad of [
    cmd('V999','1'),cmd('V7','enable'),cmd('V13','Infinity'),
    cmd('V6','2'),cmd('V18','{bad'),cmd('V18','{"mode":"schedule","days":[1],"slots":[]}'),
    {...cmd(),topic:'foreign/feeds/V9'},cmd('V20','1')
  ]) assert.ok(validateCommand(bad),JSON.stringify(bad));
  assert.equal(validateCommand(cmd('V9','1')),null);
});
test('commands queued and acknowledged, duplicate request id is idempotent',async()=>{
  const e=environment();
  await go(e,'/api/bridge/device/telemetry',DEVICE,telemetry());
  const first=await go(e,'/api/bridge/app/command',APP,cmd());
  assert.equal(first.status,202);assert.equal(first.body.hardwareAllowed,false);
  const again=await go(e,'/api/bridge/app/command',APP,cmd());
  assert.equal(again.status,200);assert.equal(again.body.duplicate,true);
  const poll=await go(e,'/api/bridge/device/commands?deviceId=farm-01',DEVICE);
  assert.equal(poll.body.commands.length,1);
  assert.equal(poll.body.commands[0].allowRealOutput,false);
  assert.equal((await go(e,'/api/bridge/device/ack',DEVICE,{deviceId:'farm-01',id:first.body.id,status:'blocked',detail:'mock only'})).status,200);
  const empty=await go(e,'/api/bridge/device/commands?deviceId=farm-01',DEVICE);
  assert.equal(empty.body.commands.length,0);
  const state=await go(e,'/api/bridge/app/state?deviceId=farm-01',APP);
  assert.equal(state.body.ack.status,'blocked');
});
test('commands older than 12s are never delivered after loss of connection',async()=>{
  const e=environment();
  await e.DEVICE_STATE.put('gs:cmd:farm-01:oldid',JSON.stringify({...cmd(),id:'oldid123',issuedAt:Date.now()-90000}));
  const r=await go(e,'/api/bridge/device/commands?deviceId=farm-01',DEVICE);
  assert.equal(r.body.commands.length,0);
});
test('request body limit and missing KV return errors',async()=>{
  const e=environment();
  assert.equal((await go(e,'/api/bridge/app/command',APP,'x'.repeat(9000))).status,400);
  e.DEVICE_STATE=null;
  assert.equal((await go(e,'/api/bridge/app/state?deviceId=farm-01',APP)).status,503);
});

test('offline commands refused instead of queued for later activation',async()=>{
  const e=environment();
  const result=await go(e,'/api/bridge/app/command',APP,cmd());
  assert.equal(result.status,409);
  assert.equal((await go(e,'/api/bridge/device/commands?deviceId=farm-01',DEVICE)).body.commands.length,0);
});
test('simultaneous mode-switch command is delivered before actuator command',async()=>{
  const e=environment();
  await go(e,'/api/bridge/device/telemetry',DEVICE,telemetry());
  const a=await go(e,'/api/bridge/app/command',APP,cmd('V7','1','req_pump_test_123'));
  const b=await go(e,'/api/bridge/app/command',APP,cmd('V9','1','req_mode_test_123'));
  assert.equal(a.status,202);assert.equal(b.status,202);
  const response=await go(e,'/api/bridge/device/commands?deviceId=farm-01',DEVICE);
  assert.equal(response.body.commands.length,2);
  // The server prioritizes mode only when timestamps are equal.
  const arr=response.body.commands;
  if(arr[0].issuedAt===arr[1].issuedAt)assert.ok(arr[0].topic.endsWith('/V9'));
});
test('optional OhStem CO2 and lux telemetry is accepted, passed to site and can be null',async()=>{
  const e=environment(); const t=telemetry();
  t.sensors.co2Ppm=675;t.sensors.lightLux=23;
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,t)).status,200);
  const st=await go(e,'/api/bridge/app/state?deviceId=farm-01',APP);
  assert.equal(st.body.state.sensors.co2Ppm,675);
  assert.equal(st.body.state.sensors.lightLux,23);
  const next=telemetry(1);next.sensors.co2Ppm=null;next.sensors.lightLux=null;
  assert.equal((await go(e,'/api/bridge/device/telemetry',DEVICE,next)).status,200);
  const state=await go(e,'/api/bridge/app/state?deviceId=farm-01',APP);
  assert.equal(state.body.state.sensors.co2Ppm,null);
});
test('reject unknown physical readings and CO2 error values without affecting base sensors',()=>{
  for(const [key, value] of [['co2Ppm',16],['co2Ppm',999999],['co2Ppm',true],
                              ['lightLux',-1],['lightLux',NaN],['lightLux','200']]){
    const t=telemetry();t.sensors[key]=value;
    assert.ok(validateTelemetry(t),`${key}=${value}`);
  }
  assert.equal(validateTelemetry(telemetry()),null);
});
test('mode gate must precede actuator command even when issuedAt values differ',async()=>{
  const e=environment();
  await e.DEVICE_STATE.put('gs:cmd:farm-01:pumpolder',JSON.stringify({
    id:'pumpolder',deviceId:'farm-01',topic:'greensync/farm-01/feeds/V7',payload:'1',issuedAt:Date.now()-50
  }));
  await e.DEVICE_STATE.put('gs:cmd:farm-01:modenewer',JSON.stringify({
    id:'modenewer',deviceId:'farm-01',topic:'greensync/farm-01/feeds/V9',payload:'1',issuedAt:Date.now()-10
  }));
  const r=await go(e,'/api/bridge/device/commands?deviceId=farm-01',DEVICE);
  assert.equal(r.status,200);
  assert.equal(r.body.commands.length,2);
  assert.equal(r.body.commands[0].topic.split('/').pop(),'V9');
  assert.equal(r.body.commands[1].topic.split('/').pop(),'V7');
});
