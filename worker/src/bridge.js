import {recordBridgeTelemetry} from './monitor.js';
/* GreenSync Internet bridge: Cloudflare Workers + KV, no device GPIO access. */
const JSON_HEADERS = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
const CHANNELS = new Set([6,7,8,9,10,12,13,14,15,16,17,18,20,22,23]);
const NUM_LIMITS = {12:[0,100],13:[0,100],14:[0,100],15:[1,60],16:[15,45],17:[10,40]};
const SENSOR_LIMITS = {temperature:[-40,85],humidity:[0,100],soilOne:[0,100],soilTwo:[0,100],light:[0,100]};
const OPTIONAL_SENSOR_LIMITS = {lightLux:[0,200000],co2Ppm:[200,100000]};
const OUTPUTS = ['light','pump','fan'];
const text = (v)=>typeof v==='string'?v:'';
function result(value,status=200){ return new Response(JSON.stringify(value),{status,headers:JSON_HEADERS}); }
function fail(message,status=400){ return result({ok:false,error:message},status); }
function validId(id){return typeof id==='string' && /^[A-Za-z0-9_-]{1,40}$/.test(id);}
function deviceIdAllowed(id,env){return validId(id) && id === (env.DEVICE_ID || 'farm-01');}
function authorized(request,env,name){
  const secret=env[name];
  const header=request.headers.get('Authorization')||'';
  if(typeof secret!=='string'||secret.length<16 || !header.startsWith('Bearer '))return false;
  const value=header.slice(7);
  if(value.length!==secret.length)return false;
  let diff=0;
  for(let i=0;i<value.length;i++)diff|=value.charCodeAt(i)^secret.charCodeAt(i);
  return diff===0;
}
async function body(request,limit=5000){
  const specified=Number(request.headers.get('Content-Length')||0);
  if(specified>limit)throw new Error('Dữ liệu vượt giới hạn.');
  const txt=await request.text();
  if(txt.length>limit)throw new Error('Dữ liệu vượt giới hạn.');
  let obj;
  try{obj=JSON.parse(txt);}catch{throw new Error('JSON không hợp lệ.');}
  if(!obj||Array.isArray(obj)||typeof obj!=='object')throw new Error('JSON phải là object.');
  return obj;
}
function validNum(value,low,high){return typeof value==='number'&&Number.isFinite(value)&&value>=low&&value<=high;}
export function validateTelemetry(v){
  if(!v||typeof v!=='object'||!validId(v.deviceId))return 'Thiếu deviceId.';
  if(typeof v.bootId!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(v.bootId))return 'bootId không hợp lệ.';
  if(!Number.isSafeInteger(v.seq)||v.seq<0)return 'seq không hợp lệ.';
  if(!v.sensors||typeof v.sensors!=='object')return 'Thiếu sensors.';
  for(const [key,[lo,hi]] of Object.entries(SENSOR_LIMITS)){
    if(!(key in v.sensors))return `Thiếu cảm biến ${key}.`;
    const n=v.sensors[key];
    if(n!==null&&!validNum(n,lo,hi))return `Giá trị ${key} không hợp lệ.`;
  }
  for(const [key,[lo,hi]] of Object.entries(OPTIONAL_SENSOR_LIMITS)){
    if(key in v.sensors && v.sensors[key]!==null&&!validNum(v.sensors[key],lo,hi))
      return `Giá trị ${key} không hợp lệ.`;
  }
  if(!v.outputs||typeof v.outputs!=='object')return 'Thiếu outputs.';
  for(const key of OUTPUTS)if(typeof v.outputs[key]!=='boolean')return `Trạng thái ${key} phải boolean.`;
  if(typeof v.manualMode!=='boolean')return 'Thiếu manualMode.';
  if(typeof v.hardwareVerified!=='boolean')return 'Thiếu hardwareVerified.';
  if(typeof v.wiringProfile!=='string'||v.wiringProfile.length>80)return 'wiringProfile không hợp lệ.';
  if(v.thresholds!==undefined){if(!v.thresholds||typeof v.thresholds!=='object'||!validNum(v.thresholds.fanOn,15,45)||!validNum(v.thresholds.soilDry,0,100)||!validNum(v.thresholds.lightOn,0,100))return 'Ngưỡng cảm biến không hợp lệ.';}
  if(v.irrigationStatus!==undefined && (typeof v.irrigationStatus!=='object'||JSON.stringify(v.irrigationStatus).length>2500))return 'irrigationStatus không hợp lệ.';
  return null;
}
function validIrrigation(cfg){
  return cfg&&typeof cfg==='object'&&['moisture','schedule'].includes(cfg.mode)&&Array.isArray(cfg.days)&&cfg.days.length>0&&cfg.days.length<=7
    &&cfg.days.every(x=>Number.isInteger(x)&&x>=0&&x<=6)&&new Set(cfg.days).size===cfg.days.length
    &&Array.isArray(cfg.slots)&&cfg.slots.length<=32&&(cfg.mode!=='schedule'||cfg.slots.length>0)
    &&cfg.slots.every(s=>s&&typeof s.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)
      &&Number.isInteger(s.seconds)&&s.seconds>=1&&s.seconds<=3600)
    &&new Set(cfg.slots.map(s=>s.time)).size===cfg.slots.length;
}
export function validateCommand(v){
  if(!v||typeof v!=='object'||!validId(v.deviceId))return 'Thiếu deviceId.';
  if(typeof v.topic!=='string'||v.topic.length>150)return 'Topic không hợp lệ.';
  const prefix=`greensync/${v.deviceId}/feeds/`;
  if(!v.topic.startsWith(prefix))return 'Topic không thuộc thiết bị.';
  const match=/^V(\d{1,2})$/.exec(v.topic.slice(prefix.length));
  if(!match||!CHANNELS.has(Number(match[1])))return 'Channel không cho phép điều khiển.';
  const channel=Number(match[1]);
  if(typeof v.payload!=='string'||v.payload.length>2500)return 'Payload không hợp lệ.';
  const payload=v.payload.trim();
  if([6,7,8,9].includes(channel)&&!['0','1'].includes(payload))return 'Lệnh bật/tắt phải là 0 hoặc 1.';
  if(NUM_LIMITS[channel]){
    const [lo,hi]=NUM_LIMITS[channel];const n=Number(payload);
    if(!payload||!validNum(n,lo,hi))return 'Ngưỡng vượt giới hạn.';
  }
  if(channel===18){
    try{if(!validIrrigation(JSON.parse(payload)))return 'Cấu hình tưới không hợp lệ.';}
    catch{return 'JSON lịch tưới không hợp lệ.';}
  }
  if(channel===20 && (!/^\d{10}$/.test(payload)||Number(payload)<1600000000))return 'Giờ UTC không hợp lệ.';
  if(channel===10&&!['ARE U HERE','SYNC_REQUEST','HERE'].includes(payload.toUpperCase()))return 'Lệnh presence không hợp lệ.';
  if(channel===22&&!['0','1'].includes(payload))return 'Đồng bộ cửa phải là 0 hoặc 1.';
  if(channel===23&&!['0','90'].includes(payload))return 'Góc cửa phải là 0 hoặc 90.';
  if(v.requestId!==undefined && (typeof v.requestId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(v.requestId)))return 'requestId không hợp lệ.';
  return null;
}
function stateKey(id){return `gs:state:${id}`;}
function ackKey(id){return `gs:ack:${id}`;}
function cmdPrefix(id){return `gs:cmd:${id}:`;}
async function getJson(kv,key){return kv.get(key,'json');}
async function listCommands(kv,id){
  const collected=[];let cursor;
  do{
    const res=await kv.list({prefix:cmdPrefix(id),limit:100,cursor});
    for(const entry of res.keys){
      const command=await getJson(kv,entry.name);
      if(command)collected.push(command);
    }
    cursor=res.list_complete?null:res.cursor;
  }while(cursor && collected.length<500);
  const now=Date.now();
  return collected.filter(c=>now-c.issuedAt<=12000)
    // Mode changes must be processed before any actuator command in the same poll.
    // Sorting only on equal timestamps left a race if commands arrived milliseconds apart.
    .sort((a,b)=>{
      const am=a.topic.endsWith('/V9'),bm=b.topic.endsWith('/V9');
      if(am!==bm)return am?-1:1;
      return a.issuedAt-b.issuedAt;
    }).slice(0,40);
}
export async function handleBridge(request,env,push=async()=>({sent:0}),ctx=null){
  const url=new URL(request.url);
  const p=url.pathname;
  const kv=env.DEVICE_STATE;
  if(request.method==='GET'&&p==='/api/bridge/health'){
    return result({ok:true,service:'GreenSync Bridge',ready:!!(kv&&env.DEVICE_TOKEN?.length>=16&&env.APP_ACCESS_TOKEN?.length>=16),
      hardwareAllowed:env.ALLOW_REAL_OUTPUTS==='true',mode:'polling',deviceId:env.DEVICE_ID||'farm-01'});
  }
  if(!kv)return fail('Chưa cấu hình DEVICE_STATE KV.',503);
  const deviceRoute=p.startsWith('/api/bridge/device/');
  const appRoute=p.startsWith('/api/bridge/app/');
  if(!deviceRoute&&!appRoute)return fail('Không tìm thấy endpoint.',404);
  if(!authorized(request,env,deviceRoute?'DEVICE_TOKEN':'APP_ACCESS_TOKEN'))return fail('Không có quyền truy cập.',401);
  const deviceId = request.method==='GET'?url.searchParams.get('deviceId'):null;
  if(request.method==='GET'){
    if(!deviceIdAllowed(deviceId,env))return fail('Thiết bị không hợp lệ.',404);
    if(p==='/api/bridge/app/state'){
      const state=await getJson(kv,stateKey(deviceId));
      const ack=await getJson(kv,ackKey(deviceId));
      const receivedAt=Number(state?.receivedAt)||0;
      return result({ok:true,deviceId,online:Boolean(receivedAt&&Date.now()-receivedAt<=60000),
        receivedAt,state,ack,hardwareAllowed:env.ALLOW_REAL_OUTPUTS==='true'});
    }
    if(p==='/api/bridge/device/commands'){
      const commands=await listCommands(kv,deviceId);
      // Expire stale actuator commands. Never execute delayed "ON" after reconnect.
      const now=Date.now();
      return result({ok:true,hardwareAllowed:env.ALLOW_REAL_OUTPUTS==='true',
        commands:commands.filter(x=>now-x.issuedAt<=12000)});
    }
    return fail('Không tìm thấy endpoint.',404);
  }
  if(request.method!=='POST')return fail('Phương thức không hỗ trợ.',405);
  let v;try{v=await body(request,p.endsWith('/telemetry')?5000:6000);}
  catch(e){return fail(e.message);}
  if(!deviceIdAllowed(v.deviceId,env))return fail('Thiết bị không hợp lệ.',404);
  if(p==='/api/bridge/device/telemetry'){
    const error=validateTelemetry(v);if(error)return fail(error);
    const before=await getJson(kv,stateKey(v.deviceId));
    if(before&&before.bootId===v.bootId&&v.seq<=before.seq)return fail('Telemetry trùng hoặc cũ.',409);
    const snapshot={deviceId:v.deviceId,bootId:v.bootId,seq:v.seq,receivedAt:Date.now(),
      sensors:{...Object.fromEntries(Object.keys(SENSOR_LIMITS).map(k=>[k,v.sensors[k]])),
        ...Object.fromEntries(Object.keys(OPTIONAL_SENSOR_LIMITS).filter(k=>k in v.sensors).map(k=>[k,v.sensors[k]]))},
      outputs:Object.fromEntries(OUTPUTS.map(k=>[k,v.outputs[k]])),
      manualMode:v.manualMode,hardwareVerified:v.hardwareVerified,
      wiringProfile:v.wiringProfile,irrigationStatus:v.irrigationStatus||null};
    await kv.put(stateKey(v.deviceId),JSON.stringify(snapshot),{expirationTtl:86400});
    let history={stored:false};
    try{history=await recordBridgeTelemetry(v,env,push,ctx);}catch(error){console.warn('Direct history ingest failed:',String(error).slice(0,100));history={stored:false,error:'history_unavailable'};}
    return result({ok:true,seq:v.seq,hardwareAllowed:env.ALLOW_REAL_OUTPUTS==='true',history});
  }
  if(p==='/api/bridge/app/command'){
    const error=validateCommand(v);if(error)return fail(error);
    const lastState=await getJson(kv,stateKey(v.deviceId));
    if(!lastState?.receivedAt || Date.now()-lastState.receivedAt>15000) {
      return fail('Thiết bị offline hoặc telemetry đã cũ. Không xếp hàng lệnh điều khiển.',409);
    }
    // Client retry idempotency key, kept for five minutes.
    const id=v.requestId||crypto.randomUUID();
    const unique=`gs:idem:${v.deviceId}:${id}`;
    const prior=await getJson(kv,unique);
    if(prior)return result({ok:true,queued:true,duplicate:true,id:prior.id},200);
    const issuedAt=Date.now();
    const command={id,deviceId:v.deviceId,topic:v.topic,payload:v.payload,issuedAt,
      allowRealOutput:env.ALLOW_REAL_OUTPUTS==='true'};
    await kv.put(cmdPrefix(v.deviceId)+id,JSON.stringify(command),{expirationTtl:300});
    await kv.put(unique,JSON.stringify({id}),{expirationTtl:300});
    return result({ok:true,queued:true,id,hardwareAllowed:command.allowRealOutput},202);
  }
  if(p==='/api/bridge/device/ack'){
    if(typeof v.id!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(v.id)
      ||!['applied','blocked','rejected'].includes(v.status))return fail('ACK không hợp lệ.');
    const key=cmdPrefix(v.deviceId)+v.id;
    const existing=await getJson(kv,key);
    if(!existing)return result({ok:true,duplicate:true});
    await kv.put(ackKey(v.deviceId),JSON.stringify({id:v.id,status:v.status,topic:existing.topic,
      at:Date.now(),detail:text(v.detail).slice(0,180)}),{expirationTtl:86400});
    await kv.delete(key);
    return result({ok:true,acknowledged:true});
  }
  return fail('Không tìm thấy endpoint.',404);
}
