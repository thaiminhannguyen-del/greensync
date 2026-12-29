/* Zalo Bot Platform (bot-api.zaloplatforms.com): kênh cảnh báo độc lập, chạy song song Telegram và email.
   Chỉ cần một biến môi trường: ZALO_BOT_TOKEN. Mã bí mật webhook được suy ra từ token. */
const API='https://bot-api.zaloplatforms.com/bot';
const CODE_TTL=10*60_000, MAX_LINKS=20, MAX_PENDING=40, TEST_COOLDOWN=60_000;
// Gói miễn phí: 3.000 tin/tháng, mỗi sendMessage đều tính. 85 cảnh báo + 10 trả lời mỗi ngày < 3.000 tin trong 31 ngày.
export const MAX_DAILY=85, MAX_REPLIES=10;
const ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 ký tự, bỏ 0/O và 1/I để dễ gõ
const CODE=/\bGS-?([2-9A-HJ-NP-Z]{6})\b/;
export const validZaloChat=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{4,64}$/.test(x);
const validToken=x=>typeof x==='string'&&/^\d{5,25}:[A-Za-z0-9_-]{8,200}$/.test(x);
export const zaloReady=env=>validToken(env.ZALO_BOT_TOKEN);
export function zaloProblem(env){return !env.ZALO_BOT_TOKEN?'token_missing':validToken(env.ZALO_BOT_TOKEN)?null:'token_format';}
export async function zaloSecret(env){
  const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.ZALO_BOT_TOKEN),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('greensync-zalo-webhook'))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function validZaloWebhook(req,env){
  if(!zaloReady(env))return false;
  const a=await zaloSecret(env),b=req.headers.get('X-Bot-Api-Secret-Token')||'';
  if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;
}
function zaloState(s,now){
  const z=s.zalo||(s.zalo={links:{},pending:{},paused:{},seen:[],lastTest:{},day:'',daily:0,replies:0});
  for(const [k,v] of Object.entries(z.pending))if(v.expiresAt<=now)delete z.pending[k];
  for(const [k,v] of Object.entries(z.lastTest))if(v<=now-86400000)delete z.lastTest[k];
  const day=new Date(now+7*3600000).toISOString().slice(0,10);if(z.day!==day){z.day=day;z.daily=0;z.replies=0;}
  return z;
}
const dropPause=(z,chat)=>{if(!Object.values(z.links).includes(chat))delete z.paused[chat];};
export function zaloStatus(s,now,client,env){const z=zaloState(s,now),chat=z.links[client];return {configured:zaloReady(env),problem:zaloProblem(env),linked:!!chat,enabled:!!chat&&z.paused[chat]!==true,pendingUntil:z.pending[client]?.expiresAt||null};}
export function zaloLink(s,now,client){
  const z=zaloState(s,now);if(z.links[client])return {error:'Đã liên kết. Hủy liên kết trước nếu muốn đổi tài khoản.',status:409};
  if(Object.keys(z.links).length>=MAX_LINKS)return {error:'Đã đạt giới hạn 20 đăng ký Zalo.',status:409};
  if(!z.pending[client]&&Object.keys(z.pending).length>=MAX_PENDING)return {error:'Quá nhiều yêu cầu liên kết. Thử lại sau 10 phút.',status:429};
  const item=z.pending[client]||(z.pending[client]={code:Array.from(crypto.getRandomValues(new Uint8Array(6)),x=>ALPHABET[x&31]).join(''),expiresAt:now+CODE_TTL});
  return {code:'GS-'+item.code,expiresAt:item.expiresAt};
}
export function zaloUnlink(s,now,client){const z=zaloState(s,now),chat=z.links[client];delete z.links[client];delete z.pending[client];if(chat)dropPause(z,chat);}
export function zaloToggle(s,now,client,enabled){
  const z=zaloState(s,now),chat=z.links[client];
  if(typeof enabled!=='boolean')return {error:'Trạng thái Zalo không hợp lệ.',status:400};
  if(!chat)return {error:'Chưa liên kết Zalo.',status:409};
  if(enabled)delete z.paused[chat];else z.paused[chat]=true;return {};
}
export function zaloChats(s,now){const z=zaloState(s,now);return [...new Set(Object.values(z.links).filter(c=>validZaloChat(c)&&z.paused[c]!==true))];}
export function claimZalo(s,now,only=null){const z=zaloState(s,now),chats=(only?[only]:zaloChats(s,now)).slice(0,Math.max(0,MAX_DAILY-z.daily));z.daily+=chats.length;return chats;}
export function zaloTest(s,now,client){
  const z=zaloState(s,now),chat=z.links[client];if(!chat)return {error:'Chưa liên kết Zalo.',status:400};
  if(z.paused[chat]===true)return {error:'Thông báo Zalo đang tắt. Bật lại trước khi gửi thử.',status:409};
  if(now-(z.lastTest[chat]??-Infinity)<TEST_COOLDOWN)return {error:'Chờ 60 giây giữa hai tin nhắn thử.',status:429};
  const chats=claimZalo(s,now,chat);if(!chats.length)return {error:'Đã đạt giới hạn Zalo hôm nay.',status:429};
  z.lastTest[chat]=now;return {chats};
}
// Tài liệu Zalo mô tả sự kiện nằm trong "result"; vài SDK nhận thẳng {event_name,message}. Nhận cả hai.
export function parseZaloUpdate(v){
  const u=v?.result&&typeof v.result==='object'?v.result:v,m=u?.message;
  if(u?.event_name!=='message.text.received'||!m||m.chat?.chat_type!=='PRIVATE'||m.from?.is_bot===true||!validZaloChat(m.chat.id)||typeof m.text!=='string'||m.text.length>200||typeof m.message_id!=='string'||!m.message_id||m.message_id.length>128)return null;
  const text=m.text.trim().toUpperCase();
  return {id:m.message_id,chat:m.chat.id,stop:/^\/?(STOP|DỪNG|DUNG)$/.test(text.normalize('NFC')),code:CODE.exec(text)?.[1]||null};
}
export function zaloUpdate(s,v,now){
  const u=parseZaloUpdate(v);if(!u||(!u.stop&&!u.code))return null; // tin khác: im lặng để không tốn hạn mức
  const z=zaloState(s,now);if(z.seen.includes(u.id))return null;z.seen=[...z.seen,u.id].slice(-200);
  const reply=text=>z.replies>=MAX_REPLIES?null:(z.replies++,{chat:u.chat,text});
  if(u.stop){
    let had=false;for(const [k,chat] of Object.entries(z.links))if(chat===u.chat){delete z.links[k];had=true;}
    delete z.paused[u.chat];return had?reply('GreenSync: Đã dừng cảnh báo Zalo cho tài khoản này. Muốn nhận lại, mở Cài đặt trên website GreenSync.'):null;
  }
  const entry=Object.entries(z.pending).find(([,p])=>p.code===u.code);
  if(!entry)return reply('GreenSync: Mã đã hết hạn hoặc không đúng. Hãy lấy mã mới trong Cài đặt trên website GreenSync.');
  const [client]=entry;delete z.pending[client];
  if(Object.keys(z.links).length>=MAX_LINKS)return reply('GreenSync: Đã đủ 20 đăng ký Zalo, chưa thể liên kết thêm.');
  z.links[client]=u.chat;delete z.paused[u.chat];
  return reply('GreenSync: Liên kết thành công! Bạn sẽ nhận cảnh báo nhà kính tại đây. Nhắn STOP để dừng.');
}
async function api(env,method,data,fetcher){
  const res=await fetcher(API+env.ZALO_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(8000)});
  let v=null;try{v=await res.json();}catch{}
  return {ok:res.ok&&v?.ok===true,code:Number(v?.error_code)||res.status,result:v?.result};
}
export async function sendZalo(chat,text,env,fetcher=fetch){
  if(!zaloReady(env))return 'not_configured';if(!validZaloChat(chat)||typeof text!=='string'||!text.trim())return 'invalid';
  try{const r=await api(env,'sendMessage',{chat_id:chat,text:text.slice(0,2000)},fetcher);return r.ok?'accepted':r.code===429?'rate_limited':r.code===401?'bad_token':'failed';}catch{return 'failed';}
}
// Đăng ký webhook tự động khi người dùng bấm "Liên kết Zalo", nên không phải chạy lệnh nào bằng tay.
export async function connectZalo(origin,env,fetcher=fetch){
  try{
    const me=await api(env,'getMe',{},fetcher);
    if(!me.ok)return {error:me.code===401||me.code===404?'Zalo không nhận ZALO_BOT_TOKEN. Kiểm tra lại mã token trên Netlify.':'Zalo chưa phản hồi. Thử lại sau ít phút.'};
    const hook=await api(env,'setWebhook',{url:origin+'/api/zalo/webhook',secret_token:await zaloSecret(env)},fetcher);
    if(!hook.ok)return {error:'Zalo chưa nhận địa chỉ website. Thử lại sau ít phút.'};
    return {bot:String(me.result?.display_name||me.result?.account_name||'').slice(0,80)};
  }catch{return {error:'Không kết nối được máy chủ Zalo. Thử lại sau ít phút.'};}
}
