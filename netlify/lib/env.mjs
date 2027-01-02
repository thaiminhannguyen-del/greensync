// GreenSync trên Netlify: thay các "binding" của Cloudflare bằng Netlify Blobs.
//  - SUBSCRIPTIONS, DEVICE_STATE (Cloudflare KV)  -> kho Blobs "gs-subscriptions", "gs-device"
//  - MONITOR_STATE (Durable Object)                -> kho Blobs "gs-monitor"
//  - Nhật ký sinh trưởng (số đo + ảnh nhỏ)      -> kho Blobs "gs-growth"
//  - Lời khuyên của trợ lý AI và số lượt dùng trong ngày -> kho Blobs "gs-assistant"
//  - Lịch sử cảm biến (SQLite trong Durable Object) -> kho Blobs "gs-history"
import {getStore} from '@netlify/blobs';
import {GreenSyncMonitor} from '../../worker/src/monitor.js';

const store=(name)=>getStore({name,consistency:'strong'});

// API giống Cloudflare KV: get(key,'json'), put(key,value,{expirationTtl}), delete(key), list({prefix}).
export function kvOn(st){
  return {
    async get(key,type){
      const row=await st.get(key,{type:'json'});
      if(!row)return null;
      if(row.exp&&Date.now()>row.exp){await st.delete(key);return null;}
      if(type==='json'){try{return JSON.parse(row.v);}catch{return null;}}
      return row.v;
    },
    async put(key,value,options={}){
      const ttl=Number(options.expirationTtl)||0;
      await st.setJSON(key,{v:String(value),exp:ttl?Date.now()+ttl*1000:0});
    },
    async delete(key){await st.delete(key);},
    async list({prefix=''}={}){
      const {blobs}=await st.list({prefix});
      return {keys:blobs.map((b)=>({name:b.key})),list_complete:true,cursor:null};
    },
  };
}
// Kho lịch sử: get/set/del/list theo đúng giao diện HistoryStore cần.
export function blobOn(st){
  return {
    get:(key)=>st.get(key,{type:'json'}),
    set:(key,obj)=>st.setJSON(key,obj),
    del:(key)=>st.delete(key),
    async list(prefix){const {blobs}=await st.list({prefix});return blobs.map((b)=>b.key);},
  };
}
// Thay Durable Object: mỗi lần gọi tạo đối tượng GreenSyncMonitor đọc/ghi trạng thái trong Blobs.
export function monitorNamespace(env,monitorStore,historyBlob){
  return {
    idFromName:(name)=>String(name),
    get:(id)=>({
      fetch:(request)=>{
        const storage={
          get:async(k)=>(await monitorStore.get(`${id}:${k}`,{type:'json'}))??undefined,
          put:(k,v)=>monitorStore.setJSON(`${id}:${k}`,v),
          blob:historyBlob,
        };
        return new GreenSyncMonitor({storage},env).fetch(request);
      },
    }),
  };
}

function readVars(){
  const g=globalThis.Netlify?.env;
  const raw=g?.toObject?g.toObject():{...process.env};
  // Bỏ dấu cách/xuống dòng thừa khi dán mã vào giao diện Netlify.
  for(const k of Object.keys(raw))if(typeof raw[k]==='string')raw[k]=raw[k].trim();
  return raw;
}
export function makeEnv(overrides={},open=store){
  const vars=readVars();
  // Các địa chỉ của chính site Netlify luôn được phép gọi API (không cần cấu hình CORS).
  const origins=[vars.SITE_ORIGIN,vars.URL,vars.DEPLOY_PRIME_URL,vars.DEPLOY_URL].filter(Boolean).join(',');
  const env={
    DEVICE_ID:'farm-01',ALLOW_REAL_OUTPUTS:'false',WEATHER_LOCATION:'Cà Mau',WEATHER_LAT:'9.1764',WEATHER_LON:'105.1524',
    ...vars,SITE_ORIGIN:origins,
    SUBSCRIPTIONS:kvOn(open('gs-subscriptions')),
    DEVICE_STATE:kvOn(open('gs-device')),
    GROWTH:blobOn(open('gs-growth')),
    ASSISTANT:blobOn(open('gs-assistant')),
    ...overrides,
  };
  if(!env.MONITOR_STATE)env.MONITOR_STATE=monitorNamespace(env,open('gs-monitor'),blobOn(open('gs-history')));
  return env;
}
