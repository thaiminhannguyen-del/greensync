// Keep model identities (raw labels) separate from user-facing Vietnamese names.
export const BATCH_SIZE=8;
export const validName=s=>typeof s==='string'&&s.length<=120&&s.trim().length>0&&!/[\x00-\x1f\x7f]/.test(s);
const known=new Map(Object.entries({'healthy':'Khỏe mạnh','khỏe mạnh':'Khỏe mạnh','leaf spot':'Đốm lá','đốm lá':'Đốm lá','black rot':'Thối đen','thối đen':'Thối đen','downy mildew':'Sương mai','sương mai':'Sương mai','leaf wilt':'Héo lá','wilt':'Héo lá','héo lá':'Héo lá','powdery mildew':'Bệnh phấn trắng','bệnh phấn trắng':'Bệnh phấn trắng',
  // Camera OhStem cần tên lớp không dấu, trang web vẫn hiện tiếng Việt có dấu.
  'khoe':'Khỏe mạnh','khoe manh':'Khỏe mạnh','dom la':'Đốm lá','thoi den':'Thối đen','suong mai':'Sương mai','sau an la':'Sâu ăn lá','oc sen':'Ốc sên','nen':'Nền'}));
export const knownName=s=>known.get(s.trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' '));
export function validNames(c){return c.viNames===undefined||Array.isArray(c.viNames)&&c.viNames.length===c.labels.length&&c.viNames.every(x=>x===null||x&&validName(x.name)&&['auto','manual','fallback'].includes(x.kind));}
export const displayName=(c,label)=>{const i=c.labels.indexOf(label);return i>=0&&validName(c.viNames?.[i]?.name)?c.viNames[i].name:label;};
export function carryNames(old,metadata){const saved=new Map(old.url===metadata.url?old.labels.map((k,i)=>[k,old.viNames?.[i]]):[]);return metadata.labels.map(k=>{const item=saved.get(k);if(item&&['auto','manual'].includes(item.kind))return item;const name=knownName(k);return name?{name,kind:'auto'}:null;});}
// Same strict origin/redirect handling as the mail channel. Never forward the secret on redirects.
export async function translateNames(labels,env,fetcher=fetch){
  const result=labels.map(k=>{const name=knownName(k);return name?{name,kind:'auto'}:null;});
  const indices=labels.map((_,i)=>i).filter(i=>!result[i]);if(!indices.length)return result;
  const fallback=()=>result.map((r,i)=>r||{name:labels[i],kind:'fallback'});
  if(!env.MAIL_WEBAPP_URL||typeof env.MAIL_SHARED_SECRET!=='string'||env.MAIL_SHARED_SECRET.length<32)return fallback();
  try{const url=new URL(env.MAIL_WEBAPP_URL);if(url.protocol!=='https:'||url.hostname!=='script.google.com'||url.username||url.password||url.port||url.search||url.hash||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname))return fallback();
    const signal=AbortSignal.timeout(15000);let res=await fetcher(url.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.MAIL_SHARED_SECRET,action:'translate_labels',labels:indices.map(i=>labels[i])}),signal,redirect:'manual'});
    if([301,302,303].includes(res.status)){const target=new URL(res.headers.get('Location')||'');if(target.protocol!=='https:'||target.hostname!=='script.googleusercontent.com'||target.username||target.password||target.port)return fallback();res=await fetcher(target.href,{signal,redirect:'error'});}
    if(!res.ok)return fallback();const v=await res.json();if(v.ok!==true||!Array.isArray(v.names)||v.names.length!==indices.length)return fallback();indices.forEach((i,j)=>{if(validName(v.names[j]))result[i]={name:v.names[j].trim(),kind:'auto'};});
  }catch{}return fallback();
}
