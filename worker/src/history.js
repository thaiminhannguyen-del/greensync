// History analytics for GreenSync (Netlify Blobs).
// Direct device telemetry and browser telemetry share this same store.
export const METRICS=Object.freeze({temperature:[-20,80],humidity:[0,100],soilOne:[0,100],lightLux:[0,1000000],light:[0,100],co2Ppm:[0,100000]});
const fields=Object.keys(METRICS),HOUR=3600,RETENTION=8*86400,MAX_FARMS=20;
export const validHistoryUser=v=>typeof v==='string'&&v.length>=1&&v.length<=100&&!/[\s/+#\x00-\x1f\x7f]/.test(v);
const err=(status,message)=>Object.assign(Error(message),{status});
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
export function validateHistorySensors(s){
  if(!s||typeof s!=='object'||Array.isArray(s))throw err(400,'Dữ liệu cảm biến không hợp lệ.');
  const values=fields.map(k=>{const v=s[k];if(v===null||v===undefined)return null;const [lo,hi]=METRICS[k];if(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi)throw err(400,'Dữ liệu '+k+' không hợp lệ.');return v;});
  return values.every(v=>v===null)?null:values;
}
export function rangeParams(params,now){
  const hours=Number(params.get('hours')||24);if(!Number.isInteger(hours)||hours<12||hours>168)throw err(400,'Khoảng thời gian phải từ 12–168 giờ.');
  const metric=params.get('metric')||'temperature';if(!Object.hasOwn(METRICS,metric))throw err(400,'Cảm biến không hợp lệ.');
  const auto=hours<=12?5:hours<=24?10:hours<=48?15:hours<=120?30:60;
  const step=params.get('step')==='auto'||!params.has('step')?auto:Number(params.get('step'));
  if(![1,5,10,15,30,60].includes(step)||hours*60/step>10080)throw err(400,'Giãn cách không hợp lệ.');
  return {hours,metric,step,start:now-hours*HOUR,end:now};
}
// Netlify version: samples are kept in Netlify Blobs, one JSON object per user per UTC day:
//   key "h/<username>/<dayIndex>" -> {"<ts>":[temperature,humidity,soilOne,lightLux,light,co2Ppm]}
// storage.blob must provide async get(key)->object|null, set(key,object), del(key), list(prefix)->[keys].
const DAY=86400;
const dayKey=(user,day)=>`h/${user}/${day}`;
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const statsOf=vals=>{const v=vals.filter(x=>x!==null&&x!==undefined);return {avg:avg(v),min:v.length?Math.min(...v):null,max:v.length?Math.max(...v):null,n:v.length};};
export class HistoryStore {
  constructor(storage){this.storage=storage;this.lastCleanup=-Infinity;}
  blob(){const b=this.storage?.blob;if(!b)throw err(503,'Kho lịch sử chưa sẵn sàng.');return b;}
  async users(){const b=this.blob();const keys=await b.list('h/');return [...new Set(keys.map(k=>k.split('/')[1]))];}
  async cleanup(now,force=false){
    if(!force&&now-this.lastCleanup<900)return;const b=this.blob(),limit=now-RETENTION,minDay=Math.floor(limit/DAY);
    for(const k of await b.list('h/')){const day=Number(k.split('/').pop());
      if(day<minDay){await b.del(k);continue;}
      if(day===minDay){const obj=await b.get(k)||{};let changed=false;for(const t of Object.keys(obj))if(Number(t)<limit){delete obj[t];changed=true;}
        if(changed){if(Object.keys(obj).length)await b.set(k,obj);else await b.del(k);}}
    }
    this.lastCleanup=now;
  }
  async record(username,sensors,observedAt,nowMs){
    if(!validHistoryUser(username))throw err(400,'Username MQTT không hợp lệ.');
    if(!Number.isFinite(observedAt)||observedAt<nowMs-30000||observedAt>nowMs+10000)throw err(400,'Dữ liệu quá cũ.');
    const values=validateHistorySensors(sensors);if(!values)return false;
    const now=Math.floor(nowMs/1000),ts=Math.floor(Math.min(observedAt,nowMs)/60000)*60;await this.cleanup(now);const b=this.blob();
    const users=await this.users();
    if(!users.includes(username)&&users.length>=MAX_FARMS)throw err(429,'Đã đạt giới hạn 20 nhà kính có lịch sử.');
    const key=dayKey(username,Math.floor(ts/DAY)),obj=await b.get(key)||{},old=obj[ts];
    // Same minute from device and browser: keep one row, fill only non-null fields (like SQL COALESCE upsert).
    obj[ts]=values.map((v,i)=>v!==null?v:(old?.[i]??null));
    await b.set(key,obj);return true;
  }
  async rows(user,start,end){
    const b=this.blob(),out=[];
    for(let d=Math.floor(start/DAY);d<=Math.floor(end/DAY);d++){const obj=await b.get(dayKey(user,d));if(!obj)continue;
      for(const [t,v] of Object.entries(obj)){const ts=Number(t);if(ts>=start&&ts<=end)out.push({ts,v});}}
    return out.sort((a,b)=>a.ts-b.ts);
  }
  async readSummary(params,now){
    const user=params.get('username');if(!validHistoryUser(user))throw err(400,'Username MQTT không hợp lệ.');
    const {hours,start,end}=rangeParams(new URLSearchParams({username:user,hours:params.get('hours')||'24',metric:'temperature',step:'auto'}),now);
    await this.cleanup(now);const rows=await this.rows(user,start,end);
    const averages=Object.fromEntries(fields.map((k,i)=>[k,statsOf(rows.map(r=>r.v[i])).avg]));
    return reply({ok:true,username:user,hours,start,end,averages,samples:rows.length,latest:rows.length?rows[rows.length-1].ts:null});
  }
  async read(params,now,asCsv=false){
    const user=params.get('username');if(!validHistoryUser(user))throw err(400,'Username MQTT không hợp lệ.');
    const {hours,metric,step,start,end}=rangeParams(params,now);await this.cleanup(now);const rows=await this.rows(user,start,end);
    if(asCsv){const csv=['timestamp_utc,'+fields.join(','),...rows.slice(0,10081).map(r=>[new Date(r.ts*1000).toISOString(),...r.v.map(x=>x??'')].join(','))].join('\r\n');
      return new Response(csv,{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="greensync-history.csv"'}});
    }
    const i=fields.indexOf(metric),seconds=step*60,groups=new Map();
    for(const r of rows){const t=Math.floor(r.ts/seconds)*seconds;if(!groups.has(t))groups.set(t,[]);groups.get(t).push(r.v[i]);}
    const points=[...groups].map(([t,vals])=>({t,...statsOf(vals)}));
    const stats=statsOf(rows.map(r=>r.v[i]));
    return reply({ok:true,username:user,hours,metric,step,start,end,points,stats,latest:rows.length?rows[rows.length-1].ts:null});
  }
  async handle(req,now){try{const u=new URL(req.url);if(u.pathname==='/history-summary')return await this.readSummary(u.searchParams,Math.floor(now/1000));return await this.read(u.searchParams,Math.floor(now/1000),u.pathname==='/history-export');}catch(e){return reply({ok:false,error:e.status?e.message:'Lịch sử tạm thời chưa khả dụng.'},e.status||503);}}
}
