import {validNames,carryNames} from './label-names.js';
export const DEFAULT_MODEL='https://teachablemachine.withgoogle.com/models/QaF13FUWm/';
// Mô hình nhận bệnh 7 lớp do nhóm GreenSync huấn luyện.
export const DISEASE_MODEL='https://teachablemachine.withgoogle.com/models/wBj9nmjLM/';
export const MAX_LABELS=100;
// Nhận link Teachable Machine, hoặc mô hình đặt ngay trên website: /models/<tên>/.
export function modelURL(raw){if(typeof raw!=='string'||raw.length>250)return null;const own=/^\/models\/([a-z0-9-]{3,40})(?:\/(?:model\.json|metadata\.json)?)?$/.exec(raw.trim());if(own)return `/models/${own[1]}/`;const m=/^https:\/\/teachablemachine\.withgoogle\.com\/models\/([A-Za-z0-9_-]{3,100})(?:\/(?:model\.json|metadata\.json)?)?$/.exec(raw.trim());return m?`https://teachablemachine.withgoogle.com/models/${m[1]}/`:null;}
export function validLabels(labels){return Array.isArray(labels)&&labels.length>=2&&labels.length<=MAX_LABELS&&new Set(labels).size===labels.length&&new TextEncoder().encode(JSON.stringify(labels)).length<=12000&&labels.every(s=>typeof s==='string'&&s.length<=120&&s.trim().length>0&&!/[\x00-\x1f\x7f]/.test(s));}
export const sameLabels=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((s,i)=>s===b[i]);
export const defaultModel=()=>({url:DEFAULT_MODEL,labels:[],alerts:[],revision:0,version:0,metadataTag:null});
export const validConfig=c=>c&&modelURL(c.url)===c.url&&Number.isSafeInteger(c.version)&&c.version>=0&&Number.isSafeInteger(c.revision)&&c.revision>=0&&c.version>=c.revision&&Array.isArray(c.labels)&&Array.isArray(c.alerts)&&validNames(c)&&(c.revision===0?c.labels.length===0&&c.alerts.length===0:validLabels(c.labels)&&typeof c.metadataTag==='string'&&/^[a-f0-9]{64}$/.test(c.metadataTag)&&new Set(c.alerts).size===c.alerts.length&&c.alerts.every(s=>c.labels.includes(s)));
export async function readMetadata(url,fetcher=fetch,origins=''){
  const base=modelURL(url);if(!base)throw Error('Chỉ hỗ trợ link Teachable Machine đã xuất bản hoặc mô hình /models/<tên>/ trên website.');
  // Teachable Machine redirects model files to Google Cloud Storage; read the fixed storage host directly.
  const id=base.split('/models/')[1].replace(/\/$/,''),opts=()=>({cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});
  let res;
  if(base.startsWith('/')){
    // Bản xem trước của Netlify có địa chỉ riêng, nên thử từ địa chỉ cụ thể nhất.
    for(const origin of String(origins).split(',').map(s=>s.trim().replace(/\/$/,'')).filter(s=>/^https?:\/\/[a-z0-9.:-]+$/.test(s)).reverse()){try{const r=await fetcher(origin+base+'metadata.json?gs='+crypto.randomUUID(),opts());if(r.ok&&/json/.test(r.headers.get('Content-Type')||'')){res=r;break;}}catch{}}
    if(!res)throw Error('Không tải được metadata mô hình trên website.');
  }else try{res=await fetcher(`https://storage.googleapis.com/tm-model/${id}/metadata.json?gs=${crypto.randomUUID()}`,opts());if(!res.ok)throw Error('storage '+res.status);}
  catch{res=await fetcher(base+'metadata.json?gs='+crypto.randomUUID(),{...opts(),redirect:'follow'});const host=res.url?new URL(res.url).hostname:'teachablemachine.withgoogle.com';if(!['teachablemachine.withgoogle.com','storage.googleapis.com'].includes(host))throw Error('Link mô hình chuyển hướng tới máy chủ lạ.');}
  if(!res.ok||!res.body||Number(res.headers.get('Content-Length')||0)>65536)throw Error('Không tải được metadata mô hình.');
  const reader=res.body.getReader(),chunks=[];let n=0;try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>65536){await reader.cancel();throw Error('Metadata quá lớn.');}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(n);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  const data=JSON.parse(new TextDecoder().decode(bytes));if(data.packageName!=='@teachablemachine/image'||!validLabels(data.labels))throw Error('Cần Image Model có 2–100 nhãn khác nhau (tối đa 120 ký tự/nhãn).');
  const metadataTag=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  return {url:base,labels:data.labels,metadataTag};
}
export function validateScores(scores,labels){if(!validLabels(labels)||!scores||typeof scores!=='object'||Array.isArray(scores)||Object.keys(scores).length!==labels.length||!labels.every(k=>Object.hasOwn(scores,k)&&typeof scores[k]==='number'&&Number.isFinite(scores[k])&&scores[k]>=0&&scores[k]<=100))return null;const out=Object.fromEntries(labels.map(k=>[k,scores[k]]));if(Math.abs(Object.values(out).reduce((a,b)=>a+b,0)-100)>1)return null;return out;}
// Initial policy preserves known disease defaults only; arbitrary new labels require opt-in.
const normalized=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[_-]/g,' ').trim().replace(/\s+/g,' ');
const knownDisease=new Set(['leaf spot','dom la','benh dom la','black rot','thoi den','benh thoi den','downy mildew','suong mai','benh suong mai','sau an la','oc sen']);
export function nextConfig(old,metadata){return {...metadata,viNames:carryNames(old,metadata),revision:old.revision+1,version:old.version+1,alerts:metadata.labels.filter(s=>metadata.url!==old.url&&(metadata.url.startsWith('/models/')||metadata.url===DISEASE_MODEL)||old.revision===0&&metadata.url===DEFAULT_MODEL?knownDisease.has(normalized(s)):old.alerts.includes(s))};}
