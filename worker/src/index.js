import {telegramProblem} from './telegram.js';
import {zaloProblem} from './zalo.js';
import {handleMonitor,handleHistory,handleTelegramWebhook,handleZaloWebhook,monitorTick,monitorWeather,GreenSyncMonitor} from './monitor.js';
export {GreenSyncMonitor};
import { handleBridge } from './bridge.js';
import {handleGrowth} from './growth.js';
import {handleAssistant} from './assistant.js';
import {getWeather,refreshWeatherScheduled} from './weather.js';
 /* GreenSync backend (Web Push, monitor, bridge, history). Runs on Netlify Functions via netlify/functions/api.mjs.
 * All secrets are Netlify environment variables, NEVER embedded into site files.
 * Dependency uses WebCrypto and works on Workers; see README_PUSH_SETUP.md.
 */
import { buildPushPayload } from '@block65/webcrypto-web-push';

const JSON_HEADERS = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
const MAX_SUBSCRIPTIONS = 200; // Deliberate safety cap for a small STEM prototype.

function responseJson(data,status=200,cors={}){
  return new Response(JSON.stringify(data),{status,headers:{...JSON_HEADERS,...cors}});
}
function allowedOrigin(request,env){
  const origin=request.headers.get('Origin');
  if(!origin)return null;
  // SITE_ORIGIN may list several origins separated by commas (e.g. workers.dev + Netlify).
  const allowed=String(env.SITE_ORIGIN||'').split(',').map((v)=>v.trim().replace(/\/$/,'')).filter(Boolean);
  return allowed.includes(origin)?origin:null;
}
function corsHeaders(request,env){
  const origin=allowedOrigin(request,env);
  return origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, X-GS-Client','Vary':'Origin'}:{};
}
function hasPermission(request,secret){
  if(!secret||secret.length<12)return false;
  const header=request.headers.get('Authorization')||'';
  if(!header.startsWith('Bearer '))return false;
  const sent=header.slice(7);
  if(sent.length!==secret.length)return false;
  let mismatch=0;
  for(let i=0;i<sent.length;i++) mismatch|=sent.charCodeAt(i)^secret.charCodeAt(i);
  return mismatch===0;
}
function equalSecret(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||!a.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function isPushProvider(hostname){
  // Prevent arbitrary HTTPS endpoints from being used as SSRF targets.
  return hostname==='fcm.googleapis.com' || hostname==='updates.push.services.mozilla.com' ||
    hostname==='web.push.apple.com' || hostname.endsWith('.push.apple.com') ||
    hostname.endsWith('.notify.windows.com');
}
function validSubscription(sub){
  if(!sub||typeof sub!=='object'||!sub.keys||typeof sub.endpoint!=='string')return false;
  if(sub.endpoint.length<18||sub.endpoint.length>2048)return false;
  try {const url=new URL(sub.endpoint);if(url.protocol!=='https:'||url.username||url.password||!isPushProvider(url.hostname))return false;} catch(_){return false;}
  return typeof sub.keys.p256dh==='string' && sub.keys.p256dh.length>30 && sub.keys.p256dh.length<200
    && typeof sub.keys.auth==='string' && sub.keys.auth.length>=14 && sub.keys.auth.length<100;
}
async function subKey(endpoint){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint));
  return 'sub:'+Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function parseJsonLimited(request){
  if(Number(request.headers.get('Content-Length')||0)>7000)throw Error('Dữ liệu quá lớn.');
  const text=await request.text();
  if(text.length>7000)throw Error('Dữ liệu quá lớn.');
  return JSON.parse(text);
}
async function listAll(env){
  const values=[];let cursor;
  do{
    const result=await env.SUBSCRIPTIONS.list({prefix:'sub:',limit:100,cursor});
    for(const key of result.keys){
      const subscription=await env.SUBSCRIPTIONS.get(key.name,'json');
      if(subscription)values.push({key:key.name,subscription});
      if(values.length>=MAX_SUBSCRIPTIONS)return values;
    }
    cursor=result.list_complete?null:result.cursor;
  }while(cursor);
  return values;
}
async function sendAll(eventData,env){
  const vapid={subject:env.VAPID_SUBJECT,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY};
  const subscriptions=await listAll(env);
  const counts={registered:subscriptions.length,sent:0,expired:0,failed:0};
  // Bound concurrency to avoid a burst of requests to push services.
  for(let i=0;i<subscriptions.length;i+=10){
    await Promise.all(subscriptions.slice(i,i+10).map(async ({key,subscription})=>{
      try{
        const options=await buildPushPayload({data:JSON.stringify(eventData),options:{ttl:60*60}},subscription,vapid);
        const resp=await fetch(subscription.endpoint,options);
        if(resp.ok){counts.sent++;return;}
        if(resp.status===404||resp.status===410){counts.expired++;await env.SUBSCRIPTIONS.delete(key);return;}
        counts.failed++;
        console.warn('Push delivery status:',resp.status);
      }catch(error){counts.failed++;console.warn('Push delivery failed:',String(error).slice(0,90));}
    }));
  }
  return counts;
}

export default {
  // 15-minute Cron Trigger, independent of the browser being open.
  async scheduled(controller,env,ctx) {
    const job=Promise.allSettled([refreshWeatherScheduled(env),monitorTick(env,sendAll)]);
    if(ctx?.waitUntil)ctx.waitUntil(job);
    return job;
  },
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname;
    const cors=corsHeaders(request,env);
    const origin=request.headers.get('Origin');
    if(request.method==='OPTIONS'){
      if(origin&&!allowedOrigin(request,env))return responseJson({error:'Origin không được phép.'},403);
      return new Response(null,{status:204,headers:cors});
    }
    if(origin&&!allowedOrigin(request,env))return responseJson({error:'Origin không được phép.'},403);
    if(path==='/api/telegram/webhook')return handleTelegramWebhook(request,env,ctx);
    if(path==='/api/zalo/webhook')return handleZaloWebhook(request,env,ctx);
    if(path==='/api/history'||path==='/api/history/export'||path==='/api/history/summary'){
      const response=await handleHistory(request,env);const headers=new Headers(response.headers);Object.entries(cors).forEach(([k,v])=>headers.set(k,v));return new Response(response.body,{status:response.status,headers});
    }
    if(path==='/api/growth'||path.startsWith('/api/growth/')) {
      const response=await handleGrowth(request,env);
      const headers=new Headers(response.headers);Object.entries(cors).forEach(([k,v])=>headers.set(k,v));
      return new Response(response.body,{status:response.status,headers});
    }
    if(path==='/api/assistant') {
      const response=await handleAssistant(request,env);
      const headers=new Headers(response.headers);Object.entries(cors).forEach(([k,v])=>headers.set(k,v));
      return new Response(response.body,{status:response.status,headers});
    }
    if(path.startsWith('/api/monitor/')) {
      const response=await handleMonitor(request,env,sendAll,ctx);
      const headers=new Headers(response.headers);Object.entries(cors).forEach(([k,v])=>headers.set(k,v));
      return new Response(response.body,{status:response.status,headers});
    }
    if(path.startsWith('/api/bridge/')) {
      const response=await handleBridge(request,env,sendAll,ctx);
      const headers=new Headers(response.headers);
      Object.entries(cors).forEach(([key,value])=>headers.set(key,value));
      return new Response(response.body,{status:response.status,headers});
    }
    if(request.method==='GET'&&path==='/api/weather') {
      try {return responseJson({ok:true,...await getWeather(env)},200,cors);}
      catch(error){console.warn('Weather unavailable:',String(error).slice(0,100));
        return responseJson({ok:false,error:'Dự báo thời tiết tạm thời chưa khả dụng.'},503,cors);}
    }
    if(request.method==='GET'&&path==='/api/health')return responseJson({ok:true,service:'GreenSync Push',ready:Boolean(env.SUBSCRIPTIONS&&env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT&&env.PUSH_PAIRING_CODE&&env.INGEST_TOKEN),missing:['VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT','PUSH_PAIRING_CODE','INGEST_TOKEN','DEVICE_TOKEN','APP_ACCESS_TOKEN'].filter(k=>!env[k]).concat(env.SUBSCRIPTIONS?[]:['SUBSCRIPTIONS(Blobs)']),telegram:telegramProblem(env)||'ok',zalo:zaloProblem(env)||'ok',email:env.MAIL_WEBAPP_URL&&typeof env.MAIL_SHARED_SECRET==='string'&&env.MAIL_SHARED_SECRET.length>=32?'ok':'not_configured'},200,cors);
    if(request.method==='GET'&&path==='/api/vapid'){
      if(!env.VAPID_PUBLIC_KEY)return responseJson({error:'VAPID chưa được cấu hình.'},503,cors);
      return responseJson({publicKey:env.VAPID_PUBLIC_KEY},200,cors);
    }
    if(!['/api/subscribe','/api/unsubscribe','/api/event'].includes(path)||request.method!=='POST'){
      return responseJson({error:'Không tìm thấy endpoint.'},404,cors);
    }
    if(!env.SUBSCRIPTIONS)return responseJson({error:'Thiếu KV binding SUBSCRIPTIONS.'},503,cors);
    if(path==='/api/event'){
      if(!hasPermission(request,env.INGEST_TOKEN))return responseJson({error:'Không có quyền gửi cảnh báo.'},401,cors);
      if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.VAPID_SUBJECT)return responseJson({error:'VAPID chưa cấu hình.'},503,cors);
    }else if(path==='/api/subscribe'&&!hasPermission(request,env.PUSH_PAIRING_CODE)){
      return responseJson({error:'Mã ghép nối chưa đúng.'},401,cors);
    }
    let body;
    try {body=await parseJsonLimited(request);}catch(_){return responseJson({error:'JSON không hợp lệ.'},400,cors);}
    if(path==='/api/subscribe'){
      const subscription=body?.subscription;
      if(!validSubscription(subscription))return responseJson({error:'PushSubscription không hợp lệ.'},400,cors);
      const key=await subKey(subscription.endpoint);
      await env.SUBSCRIPTIONS.put(key,JSON.stringify(subscription));
      return responseJson({ok:true,registered:true},201,cors);
    }
    if(path==='/api/unsubscribe'){
      if(typeof body?.endpoint!=='string'||!body.endpoint.startsWith('https://') ||
          typeof body?.auth!=='string'||body.auth.length<14)return responseJson({error:'Dữ liệu đăng ký không hợp lệ.'},400,cors);
      const key=await subKey(body.endpoint);
      const existing=await env.SUBSCRIPTIONS.get(key,'json');
      // The browser can disable using its subscription secret; no second pairing prompt.
      if(existing && !equalSecret(existing.keys?.auth,body.auth))return responseJson({error:'Không có quyền hủy đăng ký.'},403,cors);
      if(existing)await env.SUBSCRIPTIONS.delete(key);
      return responseJson({ok:true,removed:Boolean(existing)},200,cors);
    }
    if(typeof body?.title!=='string'||!body.title.trim()||typeof body?.body!=='string'||!body.body.trim())return responseJson({error:'Thiếu title hoặc body.'},400,cors);
    if(body.title.length>120||body.body.length>250)return responseJson({error:'Thông báo quá dài.'},400,cors);
    const eventData={
      id:crypto.randomUUID(),
      title:body.title.trim(),
      body:body.body.trim(),
      level:['info','warning','error','critical'].includes(body.level)?body.level:'warning',
      t:Date.now(),
    };
    const stats=await sendAll(eventData,env);
    return responseJson({ok:true,...stats},200,cors);
  }
};
