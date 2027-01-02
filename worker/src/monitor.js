import {HistoryStore,validHistoryUser,METRICS} from './history.js';
import Guide from '../../site/assistant-core.js';
import {alertAdvice} from './assistant.js';
import {BATCH_SIZE,validName,displayName,translateNames} from './label-names.js';
/* One durable, serialized monitoring state per farm. Read/write routes require the existing pairing code. */
import {defaultModel,validConfig,modelURL,readMetadata,nextConfig,validateScores} from './model-schema.js';
import {telegramReady,validWebhook,telegramStatus,telegramLink,telegramUnlink,telegramToggle,telegramChats,claimTelegram,telegramTest,telegramUpdate,sendTelegram} from './telegram.js';
import {zaloReady,validZaloWebhook,zaloStatus,zaloLink,zaloUnlink,zaloToggle,zaloChats,claimZalo,zaloTest,zaloUpdate,sendZalo,connectZalo} from './zalo.js';
// Telegram is deliberately retired; keep stored links and secrets for rollback only.
const TELEGRAM_ENABLED=true; // Active only when TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET are set (telegramReady).
const COOLDOWN=15*60_000, STALE=30_000, OFFLINE=120_000;const TEST_COOLDOWN=60000;
const validClient=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const recipientEmails=s=>[...new Map(Object.values(s.recipients||{}).filter(emailOk).map(e=>[e.toLowerCase(),e])).values()];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const fail=(error,status=400)=>json({ok:false,error},status);
const isNum=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const emailOk=v=>typeof v==='string'&&v.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(v)&&!v.includes('..');
export function auth(req,env){const s=env.MONITOR_TOKEN||env.PUSH_PAIRING_CODE, v=req.headers.get('Authorization')||'';if(typeof s!=='string'||s.length<12||v.length!==s.length+7||!v.startsWith('Bearer '))return false;let d=0;for(let i=0;i<s.length;i++)d|=s.charCodeAt(i)^v.charCodeAt(i+7);return d===0;}
export async function body(req,max=100000){if(Number(req.headers.get('Content-Length')||0)>max)throw Error('Dữ liệu quá lớn.');const reader=req.body?.getReader();if(!reader)throw Error('Thiếu dữ liệu.');let n=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw Error('Dữ liệu quá lớn.');}chunks.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(n);let i=0;for(const x of chunks){bytes.set(x,i);i+=x.byteLength;}const v=JSON.parse(new TextDecoder().decode(bytes));if(!v||Array.isArray(v)||typeof v!=='object')throw Error('JSON phải là object.');return v;}
export function validateVision(v,config){
  if(!v||v.source!=='model'||!validConfig(config)||!config.revision||v.modelRevision!==config.revision||v.metadataTag!==config.metadataTag)return null;
  const scores=validateScores(v.scores,config.labels);if(!scores)return null;
  const label=config.labels.reduce((a,b)=>scores[b]>scores[a]?b:a,config.labels[0]);
  let preview=null;if(v.preview!==undefined&&v.preview!==null){if(typeof v.preview!=='string'||v.preview.length>44000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v.preview))return null;preview=v.preview;}
  return {source:'model',modelRevision:config.revision,metadataTag:config.metadataTag,scores,label,confidence:scores[label],preview};
}
export function validateSensors(v){
  if(!v||typeof v.boot!=='string'||!/^[a-f0-9]{16}$/.test(v.boot)||!v.sensors||!v.thresholds)return null;
  const sensors={},thresholds={};for(const [k,lo,hi] of [['temperature',-20,80],['humidity',0,100],['soilOne',0,100],['light',0,100]]){const x=v.sensors[k];if(x!==null&&!isNum(x,lo,hi))return null;sensors[k]=x;}
  for(const [k,lo,hi] of [['fanOn',15,80],['soilDry',0,100],['lightOn',0,100]]){const x=v.thresholds[k];if(!isNum(x,lo,hi))return null;thresholds[k]=x;}
  return {boot:v.boot,sensors,thresholds};
}
function initial(){return {recipients:{},vision:null,sensor:null,episodes:{},lastAttempts:{},delivery:null,offlineArmed:false,day:'',daily:0,mailDaily:0,weatherSeen:[],candidate:null,model:defaultModel()};}
function evt(kind,title,body,now,options={}){return {kind,id:crypto.randomUUID(),title,body,level:options.level||'warning',webOnly:options.webOnly===true,action:options.action||null,t:now};}
export function collectEvents(s,now,kind){
  const out=[];const condition=(key,bad,known,title,message,options={})=>{
    if(!known)return;const was=s.episodes[key]===true;s.episodes[key]=bad;
    if(bad&&(!was||now-(s.lastAttempts[key]??-Infinity)>=COOLDOWN))out.push(evt(key,title,message,now,options));
    if(was&&!bad)out.push(evt(key+':normal','GreenSync · Trở lại bình thường',title+' đã trở về mức bình thường.',now,{level:'info',webOnly:true}));
  };
  if(kind==='vision'){
    const v=s.vision;if(!v||v.confidence<=90)return out;
    for(const k of s.model.alerts){const name=displayName(s.model,k),guide=Guide.GUIDE[Guide.find(k)];condition('ai:'+JSON.stringify(k),v.label===k,true,'Phát hiện '+name,`Camera AI nhận diện ${name} (${v.confidence.toFixed(1)}%). ${guide?`Nếu kiểm tra thấy đúng: ${guide.first}. Xem thêm cách xử lý ở trang Camera AI.`:'Hãy kiểm tra cây và mở điều khiển máy bơm thuốc nếu cần.'}`,{level:'warning',action:'relay1'});}
  }
  if(kind==='sensor'){
    const {sensors:a,thresholds:b}=s.sensor;
    if(!s.sensorMissing)s.sensorMissing={};
    for(const [key,label] of [['temperature','nhiệt độ'],['humidity','độ ẩm không khí'],['soilOne','độ ẩm đất'],['light','cảm biến ánh sáng']]){
      s.sensorMissing[key]=a[key]===null?(s.sensorMissing[key]||0)+1:0;
      condition('sensor:'+key,s.sensorMissing[key]>=2,true,'Mất kết nối cảm biến',`Không đọc được cảm biến ${label} trong ít nhất hai lần lấy mẫu. Kiểm tra dây nối và cảm biến.`);
    }
    const temp=a.temperature;
    condition('temp:notice',temp!==null&&temp>=b.fanOn&&temp<50,temp!==null,'Nhiệt độ cao',`Nhiệt độ hiện tại ${temp}°C; quạt tự động sẽ xử lý theo ngưỡng đã cài.`,{level:'info',webOnly:true});
    condition('temp:critical',temp!==null&&temp>=50,temp!==null,'Nhiệt độ bất thường',`Nhiệt độ ${temp}°C đã vượt ngưỡng cảnh báo nghiêm trọng 50°C.`);
    const humidity=a.humidity;
    condition('humidity:notice',humidity!==null&&((humidity>=80&&humidity<=90)||(humidity>=20&&humidity<30)),humidity!==null,'Độ ẩm cần theo dõi',`Độ ẩm không khí hiện tại ${humidity}%; đây là thông tin theo dõi, chưa phải mức cảnh báo bất thường.`,{level:'info',webOnly:true});
    condition('humidity:critical',humidity!==null&&(humidity<20||humidity>90),humidity!==null,'Độ ẩm không khí bất thường',`Độ ẩm không khí ${humidity}% đã ra ngoài khoảng an toàn 20–90%.`);
    condition('soil',a.soilOne!==null&&a.soilOne<=b.soilDry,a.soilOne!==null,'Đất khô',`Độ ẩm đất ${a.soilOne}%, thấp hơn ngưỡng ${b.soilDry}%. Kiểm tra hệ thống tưới.`);
    condition('light:notice',a.light!==null&&a.light<=b.lightOn,a.light!==null,'Ánh sáng thấp',`Ánh sáng tương đối ${a.light}%; đèn tự động sẽ xử lý theo ngưỡng đã cài.`,{level:'info',webOnly:true});
    if(s.episodes.offline){s.episodes.offline=false;out.push(evt('offline:normal','Kết nối phục hồi','Đã nhận dữ liệu mới từ YOLO UNO.',now,{level:'info',webOnly:true}));}s.offlineArmed=true;
  }
  if(kind==='tick'&&s.offlineArmed&&s.sensor&&now-s.sensor.at>OFFLINE&&!s.episodes.offline){s.episodes.offline=true;out.push(evt('offline','YOLO UNO mất kết nối','Không nhận được dữ liệu từ YOLO UNO trong hơn 2 phút. Kiểm tra nguồn, Wi-Fi và MQTT. ',now));}
  return out;
}
function claim(s,events,now,onlyEmail=null,telegramEnabled=false,zaloEnabled=false){
  const day=new Date(now+7*3600000).toISOString().slice(0,10);
  if(s.day!==day){s.day=day;s.daily=0;s.mailDaily=0;}
  s.mailDaily=s.mailDaily||0;
  for(const [k,t] of Object.entries(s.lastAttempts))if(now-t>7*86400000)delete s.lastAttempts[k];
  const out=[];
  for(const e of events){
    if(now-(s.lastAttempts[e.kind]??-Infinity)<(e.kind==='email:test'?TEST_COOLDOWN:COOLDOWN)||s.daily>=60)continue;
    const emails=e.webOnly?[]:(onlyEmail?[onlyEmail]:recipientEmails(s)).slice(0,Math.max(0,60-s.mailDaily));
    if((e.emailOnly||e.kind==='email:test')&&!emails.length)continue;
    const telegram=telegramEnabled&&!e.webOnly&&!e.emailOnly&&e.kind!=='email:test'?claimTelegram(s,now):[];
    const zalo=zaloEnabled&&!e.webOnly&&!e.emailOnly&&e.kind!=='email:test'?claimZalo(s,now):[];
    s.lastAttempts[e.kind]=now;s.daily++;s.mailDaily+=emails.length;
    out.push({...e,emails,telegram,zalo});
  }
  return out;
}

function publicState(s,now,client,env){const vision=s.vision&&s.model.revision>0&&s.vision.modelRevision===s.model.revision&&s.vision.metadataTag===s.model.metadataTag&&now-s.vision.at<=STALE?s.vision:null;return {ok:true,model:s.model,email:s.recipients?.[client]||'',vision,sensorAt:s.sensor?.at||null,delivery:s.delivery,offline:!!s.episodes.offline,webEvents:(s.webNotifications||[]).slice(-100),telegram:telegramStatus(s,now,client,env),zalo:zaloStatus(s,now,client,env)};}
export class GreenSyncMonitor {
  constructor(state,env){this.state=state;this.env=env;this.queue=Promise.resolve();this.history=new HistoryStore(state.storage);}
  fetch(req){const run=()=>this.handle(req);const p=this.queue.then(run,run);this.queue=p.catch(()=>{});return p;}
  async handle(req){
    const u=new URL(req.url),p=u.pathname,client=u.searchParams.get('clientId'),now=Date.now();if((p==='/history'||p==='/history-export'||p==='/history-summary')&&req.method==='GET')return this.history.handle(req,now);if(!TELEGRAM_ENABLED&&p.startsWith('/telegram-'))return fail('Telegram đã ngừng cung cấp.',410);const s=(await this.state.storage.get('monitor'))||initial();s.recipients=s.recipients||{};s.webNotifications=s.webNotifications||[];if(!validConfig(s.model)){s.model=defaultModel();s.vision=null;s.candidate=null;for(const k of Object.keys(s.episodes))if(k.startsWith("ai:"))delete s.episodes[k];}let jobs=[],extra={};const telegramEnabled=TELEGRAM_ENABLED&&telegramReady(this.env),zaloEnabled=zaloReady(this.env);
    if(p==='/status'&&req.method==='GET')return json(publicState(s,now,client,this.env));
    let v={};if(req.method==='POST'){try{v=await body(req);}catch{return fail('JSON không hợp lệ.');}}else return fail('Phương thức không hỗ trợ.',405);
    if(p==='/telegram-link'){if(!validClient(client))return fail('Thiếu mã thiết bị.');if(!telegramEnabled)return fail('Telegram chưa được cấu hình trên Worker.',503);const r=telegramLink(s,now,client);if(r.error)return fail(r.error,r.status);extra=r;}
    else if(p==='/telegram-toggle'){if(!validClient(client))return fail('Thiếu mã thiết bị.');if(!telegramEnabled)return fail('Telegram chưa được cấu hình trên Worker.',503);const r=telegramToggle(s,now,client,v.enabled);if(r.error)return fail(r.error,r.status);extra.telegram=telegramStatus(s,now,client,this.env);}
    else if(p==='/telegram-unlink'){if(!validClient(client))return fail('Thiếu mã thiết bị.');telegramUnlink(s,now,client);}
    else if(p==='/telegram-test'){if(!validClient(client))return fail('Thiếu mã thiết bị.');if(!telegramEnabled)return fail('Telegram chưa được cấu hình trên Worker.',503);const r=telegramTest(s,now,client);if(r.error)return fail(r.error,r.status);jobs=[{...evt('telegram:test','GreenSync · Thử Telegram','Thông báo kiểm tra từ GreenSync.',now),emails:[],telegram:r.chats}];}
    else if(p==='/telegram-update'){if(!telegramEnabled)return fail('Telegram chưa được cấu hình.',503);extra.reply=telegramUpdate(s,v,now);}
    else if(p==='/telegram-targets'){extra.chats=telegramChats(s,now);}
    else if(p==='/zalo-update'){extra.reply=zaloUpdate(s,v,now);}
    else if(p==='/zalo-targets'){extra.chats=zaloChats(s,now);}
    else if(p.startsWith('/zalo-')){
      if(!validClient(client))return fail('Thiếu mã thiết bị.');
      if(p==='/zalo-unlink')zaloUnlink(s,now,client);
      else{
        if(!zaloEnabled)return fail('Zalo chưa được cấu hình trên máy chủ (thiếu ZALO_BOT_TOKEN).',503);
        const r=p==='/zalo-link'?zaloLink(s,now,client):p==='/zalo-toggle'?zaloToggle(s,now,client,v.enabled):p==='/zalo-test'?zaloTest(s,now,client):{error:'Không tìm thấy endpoint.',status:404};
        if(r.error)return fail(r.error,r.status);
        if(p==='/zalo-link')extra=r;
        if(p==='/zalo-toggle')extra.zalo=zaloStatus(s,now,client,this.env);
        if(p==='/zalo-test')jobs=[{...evt('zalo:test','GreenSync · Thử Zalo','Thông báo kiểm tra từ GreenSync.',now),emails:[],telegram:[],zalo:r.chats}];
      }
    }
    else if(p==='/settings'){if(!validClient(client)||typeof v.email!=='string'||(v.email!==''&&!emailOk(v.email)))return fail('Email hoặc thiết bị không hợp lệ.');if(v.email&&!Object.hasOwn(s.recipients,client)&&Object.keys(s.recipients).length>=20)return fail('Đã đạt giới hạn 20 thiết bị nhận email.',409);if(v.email)s.recipients[client]=v.email;else delete s.recipients[client];}
    else if(p==='/model'){
      if(v.expectedVersion!==s.model.version)return fail('Cấu hình đã thay đổi. Đồng bộ rồi thử lại.',409);
      if(!modelURL(v.url))return fail('Link mô hình Teachable Machine không hợp lệ.');
      let metadata;try{metadata=await readMetadata(v.url,fetch,this.env?.SITE_ORIGIN);}catch(e){return fail('Không cập nhật được mô hình: '+String(e.message).slice(0,180),422);}
      s.model=nextConfig(s.model,metadata);s.vision=null;s.candidate=null;
      for(const k of Object.keys(s.episodes))if(k.startsWith('ai:'))delete s.episodes[k];
    }
    else if(p==='/model-names'||p==='/model-names-auto'){
      if(v.expectedVersion!==s.model.version)return fail('Cấu hình đã thay đổi. Đồng bộ rồi thử lại.',409);
      const auto=p==='/model-names-auto',entries=v.entries;
      if(!s.model.revision||!Array.isArray(entries)||!entries.length||entries.length>(auto?BATCH_SIZE:s.model.labels.length)||new Set(entries.map(x=>x?.label)).size!==entries.length||!entries.every(x=>x&&s.model.labels.includes(x.label)&&validName(x.name)&&(!auto||['auto','fallback'].includes(x.kind))))return fail('Tên hiển thị không hợp lệ.');
      const names=s.model.labels.map((_,i)=>s.model.viNames?.[i]||null);
      for(const x of entries){const i=s.model.labels.indexOf(x.label);if(auto&&names[i]&&names[i].kind!=='fallback')return fail('Nhãn đã được lưu. Đồng bộ lại.',409);names[i]={name:x.name.trim(),kind:auto?x.kind:'manual'};}
      s.model={...s.model,viNames:names,version:s.model.version+1};
    }
    else if(p==='/model-alerts'){
      if(v.expectedVersion!==s.model.version)return fail('Cấu hình đã thay đổi. Đồng bộ rồi thử lại.',409);
      if(!s.model.revision||!Array.isArray(v.alerts)||v.alerts.length>s.model.labels.length||new Set(v.alerts).size!==v.alerts.length||!v.alerts.every(k=>s.model.labels.includes(k)))return fail('Danh sách nhãn cảnh báo không hợp lệ.');
      const alerts=s.model.labels.filter(k=>v.alerts.includes(k));s.model={...s.model,alerts,version:s.model.version+1};s.candidate=null;
      for(const k of Object.keys(s.episodes))if(k.startsWith('ai:'))delete s.episodes[k];
    }
    else if(p==='/vision'){
      const data=validateVision(v,s.model);if(!data||!isNum(v.observedAt,now-30000,now+10000))return fail('Kết quả AI không hợp lệ, thuộc mô hình cũ hoặc quá cũ.',409);
      if(s.vision&&v.observedAt<=s.vision.observedAt&&data.source===s.vision.source)return json({ok:true,ignored:true,jobs:[]});
      s.vision={...data,at:now,observedAt:v.observedAt};
      if(data.confidence<=90)s.candidate=null;
      else if(!s.candidate||s.candidate.label!==data.label||now-s.candidate.last>STALE||s.candidate.source!==data.source)s.candidate={label:data.label,source:data.source,first:now,last:now};
      else {s.candidate.last=now;if(now-s.candidate.first>=4000)jobs=claim(s,collectEvents(s,now,'vision'),now,null,telegramEnabled,zaloEnabled);}
    }else if(p==='/sensor'){
      const data=validateSensors(v);if(!data||!isNum(v.observedAt,now-30000,now+10000))return fail('Telemetry không hợp lệ hoặc quá cũ.');
      if(s.sensor&&v.observedAt<=s.sensor.observedAt)return json({ok:true,ignored:true,jobs:[],history:{stored:false}});
      if(validHistoryUser(v.historyUsername)){
        // Browser and device samples merge into the same minute bucket; SQLite keeps one row/minute.
        const sample={...data.sensors};for(const k of ['lightLux','co2Ppm']){const x=v.sensors[k];sample[k]=isNum(x,...METRICS[k])?x:null;}
        try{extra.history={stored:await this.history.record(v.historyUsername,sample,v.observedAt,now)};}catch(e){extra.history={error:'Không lưu được lịch sử.'};console.warn('GreenSync history write unavailable');}
      }
      s.sensor={...data,at:now,observedAt:v.observedAt};jobs=claim(s,collectEvents(s,now,'sensor'),now,null,telegramEnabled,zaloEnabled);
    }
    else if(p==='/tick'){try{if(this.state.storage.blob)await this.history.cleanup(Math.floor(now/1000));}catch{console.warn('GreenSync history cleanup unavailable');}jobs=claim(s,collectEvents(s,now,'tick'),now,null,telegramEnabled,zaloEnabled);}
    else if(p==='/test'){const email=s.recipients[client];if(!email)return fail('Chưa lưu email người nhận.');jobs=claim(s,[evt('email:test','GreenSync · Thử email','Đây là thông báo kiểm tra do người quản trị yêu cầu.',now)],now,email);if(!jobs.length)return fail('Vừa gửi thử, chờ 1 phút rồi bấm lại (hoặc đã hết giới hạn 60 thư hôm nay).',429);}
    else if(p==='/delivery'){s.delivery={at:now,email:typeof v.email==='string'?v.email.slice(0,40):'unknown',push:isNum(v.push,0,200)?v.push:0,telegram:isNum(v.telegram,0,20)?v.telegram:0,telegramFailed:isNum(v.telegramFailed,0,20)?v.telegramFailed:0,zalo:isNum(v.zalo,0,20)?v.zalo:0,zaloFailed:isNum(v.zaloFailed,0,20)?v.zaloFailed:0};}
    else if(p==='/weather'){if(typeof v.id!=='string'||v.id.length>100||typeof v.title!=='string'||typeof v.body!=='string')return fail('Dữ liệu thời tiết không hợp lệ.');if(!(s.weatherSeen||[]).includes(v.id)){jobs=claim(s,[{...evt('weather:'+v.id,v.title.slice(0,120),v.body.slice(0,250),now,{level:'info',webOnly:true})}],now);if(jobs.length)s.weatherSeen=[...(s.weatherSeen||[]),v.id].slice(-100);}}
    else return fail('Không tìm thấy endpoint.',404);
    if(jobs.length){for(const j of jobs){if(!s.webNotifications.some(x=>x.id===j.id))s.webNotifications.push({id:j.id,kind:j.kind,title:j.title,body:j.body,level:j.level||'info',t:j.t,action:j.action||null});}s.webNotifications=s.webNotifications.slice(-100);}
    await this.state.storage.put('monitor',s);return json({ok:true,jobs,...extra,...(p==='/settings'?{email:s.recipients[client]||''}:{}),...(['/model','/model-alerts','/model-names','/model-names-auto'].includes(p)?{model:s.model}:{})});
  }
}
function stub(env){return env.MONITOR_STATE?.get(env.MONITOR_STATE.idFromName(env.DEVICE_ID||'farm-01'));}
async function call(env,path,data,clientId){const o=stub(env);if(!o)return fail('Chưa có binding MONITOR_STATE.',503);return o.fetch(new Request('https://monitor.internal/'+path+(clientId?'?clientId='+clientId:''),data===undefined?{method:'GET'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}));}
export async function sendMail(job,env,fetcher=fetch){
  if(!job.email)return 'disabled';if(!env.MAIL_WEBAPP_URL||typeof env.MAIL_SHARED_SECRET!=='string'||env.MAIL_SHARED_SECRET.length<32)return 'not_configured';
  let url;try{url=new URL(env.MAIL_WEBAPP_URL);if(url.protocol!=='https:'||url.hostname!=='script.google.com'||url.username||url.password||url.port||url.search||url.hash||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname))throw Error();}catch{return 'invalid_url';}
  try{const res=await fetcher(url.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.MAIL_SHARED_SECRET,id:job.id,to:job.email,subject:job.title,body:job.body}),signal:AbortSignal.timeout(12000),redirect:'manual'});
    let final=res;if([301,302,303].includes(res.status)){const target=new URL(res.headers.get('Location')||'');if(target.protocol!=='https:'||target.hostname!=='script.googleusercontent.com'||target.username||target.password||target.port)return 'invalid_redirect';final=await fetcher(target.href,{signal:AbortSignal.timeout(12000),redirect:'error'});}
    if(!final.ok)return 'failed';const v=await final.json();return v.ok===true?'accepted':'failed';
  }catch{return 'failed';}
}
async function deliver(env,jobs,push){const results=[];for(const job of jobs){let p=0;let email='disabled';
  // Thông báo đẩy gửi ngay; Telegram, Zalo và email chờ trợ lý AI viết cách xử lý (job.advice) rồi gửi một tin đầy đủ.
  const full=async()=>{const text=await job.advice;return job.body+(text?'\n\nTrợ lý AI gợi ý (hãy so với lá thật trước khi làm):\n'+text:'');};
  // Run Telegram independently of slow email/push delivery; do not include recipient IDs in push payloads.
  const tgTask=(async()=>{const tg=[];if(TELEGRAM_ENABLED&&job.telegram?.length){try{const body=await full();const current=await call(env,'telegram-targets',{});if(!current.ok)return job.telegram.map(()=> 'failed');const active=(await current.json()).chats;const targets=job.telegram.filter(chat=>active.includes(chat));for(let i=0;i<targets.length;i+=5)tg.push(...await Promise.all(targets.slice(i,i+5).map(chat=>sendTelegram(chat,`${job.title}\n${body}`,env))));}catch{tg.push('failed');}}return tg;})();
  const zaloTask=(async()=>{if(!job.zalo?.length)return [];try{const body=await full();const current=await call(env,'zalo-targets',{});if(!current.ok)return job.zalo.map(()=>'failed');const active=(await current.json()).chats,targets=job.zalo.filter(chat=>active.includes(chat)),out=[];for(let i=0;i<targets.length;i+=5)out.push(...await Promise.all(targets.slice(i,i+5).map(chat=>sendZalo(chat,`${job.title}\n${body}`,env))));return out;}catch{return ['failed'];}})();
  const pushTask=(async()=>{if(!['email:test','telegram:test','zalo:test'].includes(job.kind)&&!job.emailOnly&&env.SUBSCRIPTIONS&&env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT){try{const {emails:_,telegram:__,zalo:____,kind:___,advice:_____,...payload}=job;return (await push(payload,env)).sent||0;}catch{}}return 0;})();
  const mailTask=(async()=>{const states=[];if(!job.emails?.length)return states;const body=await full();for(const recipient of job.emails||[])states.push(await sendMail({...job,body,email:recipient,id:crypto.randomUUID()},env));return states;})();
  const [tg,states,sentPush,zl]=await Promise.all([tgTask,mailTask,pushTask,zaloTask]);const zalo=zl.filter(x=>x==='accepted').length,zaloFailed=zl.length-zalo;p=sentPush;email=states.length?(states.every(x=>x==='accepted')?'accepted':states.find(x=>x!=='accepted')):'disabled';
  const telegram=tg.filter(x=>x==='accepted').length,telegramFailed=tg.length-telegram;results.push({kind:job.kind,email,push:p,emailsAccepted:states.filter(x=>x==='accepted').length,telegram,telegramFailed,telegramStatus:tg.length?(telegram===tg.length?'accepted':tg.find(x=>x!=='accepted')):'disabled',zalo,zaloFailed,zaloStatus:zl.length?(zl.find(x=>x!=='accepted')||'accepted'):'disabled'});await call(env,'delivery',{email,push:p,telegram,telegramFailed,zalo,zaloFailed});}return results;}
// This is the sole public route that accepts a Telegram webhook; internal state routes remain private.
export async function handleTelegramWebhook(req,env,ctx){
  if(req.method!=='POST')return fail('Phương thức không hỗ trợ.',405);
  if(!TELEGRAM_ENABLED)return json({ok:true,disabled:true});
  if(!telegramReady(env))return fail('Telegram chưa cấu hình.',503);
  if(!validWebhook(req,env))return fail('Webhook không được xác thực.',401);
  let data;try{data=await body(req,32768);}catch{return fail('JSON không hợp lệ.');}
  const res=await call(env,'telegram-update',data);if(!res.ok)return res;const value=await res.json();
  if(value.reply){const job=sendTelegram(value.reply.chat,value.reply.text,env);if(ctx?.waitUntil)ctx.waitUntil(job);else await job;}
  return json({ok:true});
}
// Webhook công khai của Zalo Bot; xác thực bằng header X-Bot-Api-Secret-Token.
export async function handleZaloWebhook(req,env,ctx){
  if(req.method!=='POST')return fail('Phương thức không hỗ trợ.',405);
  if(!zaloReady(env))return fail('Zalo chưa cấu hình.',503);
  if(!await validZaloWebhook(req,env))return fail('Webhook không được xác thực.',403);
  // Zalo gửi một yêu cầu thử khi đăng ký webhook; nội dung lạ vẫn trả 200 để việc xác minh thành công.
  let data;try{data=await body(req,65536);}catch{return json({ok:true,ignored:true});}
  const res=await call(env,'zalo-update',data);if(!res.ok)return res;const {reply}=await res.json();
  if(reply){const job=sendZalo(reply.chat,reply.text,env);if(ctx?.waitUntil)ctx.waitUntil(job);else await job;}
  return json({ok:true});
}
// Luôn đăng ký địa chỉ chính của site (URL do Netlify cấp), không dùng địa chỉ bản xem thử.
function publicOrigin(req,env){try{const u=new URL(env.URL);if(u.protocol==='https:')return u.origin;}catch{}return new URL(req.url).origin;}
export async function handleMonitor(req,env,push,ctx){
  const p=new URL(req.url).pathname.replace('/api/monitor/','');
  // Read-only status is public so the dashboard opens without a code; every change still needs the code.
  if(!(p==='status'&&req.method==='GET')&&!auth(req,env))return fail('Mã ghép nối không hợp lệ.',401);
  if(p==='push-test'){if(req.method!=='POST')return fail('Phương thức không hỗ trợ.',405);if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.VAPID_SUBJECT)return fail('Máy chủ chưa đủ VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.',503);try{const r=await push({kind:'push:test',id:crypto.randomUUID(),title:'GreenSync · Thử thông báo',body:'Thông báo đẩy trên điện thoại đang hoạt động.',level:'info',t:Date.now(),action:null},env);return json({ok:true,push:r});}catch(e){return fail('Gửi thông báo đẩy thất bại.',502);}}if(!TELEGRAM_ENABLED&&p.startsWith('telegram-'))return fail('Telegram đã ngừng cung cấp.',410);
  if(!['status','settings','vision','sensor','test','model','model-alerts','model-names','model-translate','telegram-link','telegram-unlink','telegram-test','telegram-toggle','zalo-link','zalo-unlink','zalo-test','zalo-toggle'].includes(p))return fail('Không tìm thấy endpoint.',404);
  if((p==='status'?req.method!=='GET':req.method!=='POST'))return fail('Phương thức không hỗ trợ.',405);
  let data;if(req.method==='POST'){try{data=await body(req);}catch{return fail('JSON không hợp lệ.');}}
  const clientId=req.headers.get('X-GS-Client');if(!validClient(clientId))return fail('Thiếu mã thiết bị giám sát. Tải lại GreenSync.');
  if(p==='model-translate'){
    const status=await call(env,'status',undefined,clientId);if(!status.ok)return status;const c=(await status.json()).model;
    if(data.expectedVersion!==c.version)return fail('Cấu hình đã thay đổi. Đồng bộ rồi thử lại.',409);
    const labels=data.labels;
    if(!c.revision||!Array.isArray(labels)||!labels.length||labels.length>BATCH_SIZE||new Set(labels).size!==labels.length||!labels.every(k=>{const i=c.labels.indexOf(k);return i>=0&&(!c.viNames?.[i]||c.viNames[i].kind==='fallback');}))return fail('Danh sách nhãn cần dịch không hợp lệ.');
    const names=await translateNames(labels,env);return call(env,'model-names-auto',{expectedVersion:c.version,entries:labels.map((label,i)=>({label,...names[i]}))},clientId);
  }
  let zaloBot='';if(p==='zalo-link'&&zaloReady(env)){const c=await connectZalo(publicOrigin(req,env),env);if(c.error)return fail(c.error,502);zaloBot=c.bot;}
  const res=await call(env,p,data,clientId);if(!res.ok)return res;const value=await res.json();if(zaloBot)value.bot=zaloBot;const jobs=value.jobs||[];delete value.jobs;
  value.webEvents=[...(Array.isArray(value.webEvents)?value.webEvents:[]),...jobs.map(j=>({id:j.id,kind:j.kind,title:j.title,body:j.body,level:j.level||'info',t:j.t,action:j.action||null}))].slice(-100);
  if(p==='test'||p==='telegram-test'||p==='zalo-test'){value.delivery=await deliver(env,jobs.filter(j=>!j.webOnly),push);return json(value);}
  const outbound=jobs.filter(j=>!j.webOnly);
  for(const j of outbound)if(j.kind.startsWith('ai:')){const label=JSON.parse(j.kind.slice(3));j.advice=alertAdvice(env,data.crop,label,data.scores?.[label]);}
  if(outbound.length){const job=Promise.all([deliver(env,outbound,push),...outbound.map(j=>j.advice)]);if(ctx?.waitUntil)ctx.waitUntil(job);else await job;}
  return json(value);
}
export async function monitorTick(env,push){if(!stub(env))return;const res=await call(env,'tick',{});if(res.ok)await deliver(env,((await res.json()).jobs||[]).filter(j=>!j.webOnly),push);}
export async function monitorWeather(_env,_notice,_push){
  // Routine weather notices stay in the website only.
  return;
}

// Authenticated device telemetry is recorded by the same existing Durable Object.
// The device reuses DEVICE_TOKEN already used by the bridge; no extra Worker or D1 is created.
export async function recordBridgeTelemetry(v,env,push,ctx){
  if(!stub(env))return {stored:false,error:'monitor_state_unavailable'};
  const sensors={temperature:v.sensors?.temperature??null,humidity:v.sensors?.humidity??null,soilOne:v.sensors?.soilOne??null,light:v.sensors?.light??null,
    lightLux:v.sensors?.lightLux??null,co2Ppm:v.sensors?.co2Ppm??null};
  const th=v.thresholds||{};
  const payload={boot:v.bootId,sensors,thresholds:{fanOn:isNum(th.fanOn,15,80)?th.fanOn:42,soilDry:isNum(th.soilDry,0,100)?th.soilDry:40,lightOn:isNum(th.lightOn,0,100)?th.lightOn:3},
    observedAt:Date.now(),historyUsername:'greensync'};
  const res=await call(env,'sensor',payload);if(!res.ok)throw Error('Monitor telemetry rejected');
  const data=await res.json();const jobs=data.jobs||[];const outbound=jobs.filter(j=>!j.webOnly);
  if(outbound.length){const task=deliver(env,outbound,push);if(ctx?.waitUntil)ctx.waitUntil(task);else await task;}
  return {stored:data.history?.stored===true,events:outbound.length};
}

// Read-only history endpoint, same per-device DO.
export async function handleHistory(req,env){
  // History is read-only sensor data: public, so judges can open charts without a pairing code.
  if(req.method!=='GET')return fail('Phương thức không hỗ trợ.',405);
  const u=new URL(req.url),o=stub(env);if(!o)return fail('Chưa có binding MONITOR_STATE.',503);
  return o.fetch(new Request('https://monitor.internal/'+(u.pathname==='/api/history/export'?'history-export':u.pathname==='/api/history/summary'?'history-summary':'history')+u.search));
}
