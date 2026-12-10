/* Telegram is an independent notification channel. All credentials stay in Worker secrets. */
export const BOT_USERNAME='GreenSync_HTK_STEM_CM_bot';
const LINK_TTL=10*60_000, MAX_LINKS=20, MAX_PENDING=40, MAX_DAILY=120, TEST_COOLDOWN=60_000;
const nonceOk=x=>typeof x==='string'&&/^[a-f0-9]{48}$/.test(x);
export const validChat=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const validToken=x=>typeof x==='string'&&/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(x);
const validSecret=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(x);
export const telegramReady=env=>validToken(env.TELEGRAM_BOT_TOKEN)&&validSecret(env.TELEGRAM_WEBHOOK_SECRET);
export function validWebhook(req,env){
  if(!telegramReady(env))return false;
  const a=env.TELEGRAM_WEBHOOK_SECRET,b=req.headers.get('X-Telegram-Bot-Api-Secret-Token')||'';
  if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;
}
export function telegramState(s,now){
  const t=s.telegram||(s.telegram={links:{},pending:{},seen:[],lastTest:{},day:'',daily:0});
  for(const [k,v] of Object.entries(t.pending))if(v.expiresAt<=now)delete t.pending[k];
  // Older registrations have no paused map: keep them enabled. Pause is per Telegram account.
  t.paused=t.paused||{};
  const linkedChats=new Set(Object.values(t.links));
  for(const chat of Object.keys(t.paused))if(!linkedChats.has(chat)||t.paused[chat]!==true)delete t.paused[chat];
  t.seen=t.seen.filter(x=>x.at>now-86400000).slice(-511);
  for(const [k,v] of Object.entries(t.lastTest))if(v<=now-86400000)delete t.lastTest[k];
  const day=new Date(now+7*3600000).toISOString().slice(0,10);if(t.day!==day){t.day=day;t.daily=0;}
  return t;
}
export function telegramProblem(env){
  const tk=env.TELEGRAM_BOT_TOKEN,sc=env.TELEGRAM_WEBHOOK_SECRET;
  if(!tk)return 'token_missing';if(!validToken(tk))return 'token_format';
  if(!sc)return 'secret_missing';if(!validSecret(sc))return sc.length<32?'secret_short':'secret_chars';
  return null;
}
export function telegramStatus(s,now,client,env){const t=telegramState(s,now);return {configured:telegramReady(env),problem:telegramProblem(env),username:BOT_USERNAME,linked:!!t.links[client],enabled:!!t.links[client]&&t.paused[t.links[client]]!==true,pendingUntil:t.pending[client]?.expiresAt||null};}
export function telegramLink(s,now,client){
  const t=telegramState(s,now);if(t.links[client])return {error:'Đã liên kết. Hủy liên kết trước nếu muốn đổi tài khoản.',status:409};
  if(Object.keys(t.links).length>=MAX_LINKS)return {error:'Đã đạt giới hạn 20 đăng ký Telegram.',status:409};
  if(!t.pending[client]&&Object.keys(t.pending).length>=MAX_PENDING)return {error:'Quá nhiều yêu cầu liên kết. Thử lại sau 10 phút.',status:429};
  // Reuse the still-valid capability on the same browser; never disclose another browser's link.
  const item=t.pending[client]||(t.pending[client]={nonce:Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join(''),expiresAt:now+LINK_TTL});
  return {url:`https://t.me/${BOT_USERNAME}?start=${item.nonce}`,expiresAt:item.expiresAt};
}
export function telegramUnlink(s,now,client){const t=telegramState(s,now);const chat=t.links[client];delete t.links[client];delete t.pending[client];if(chat&&!Object.values(t.links).includes(chat))delete t.paused[chat];}
export function telegramToggle(s,now,client,enabled){
  const t=telegramState(s,now),chat=t.links[client];
  if(typeof enabled!=='boolean')return {error:'Trạng thái Telegram không hợp lệ.',status:400};
  if(!chat)return {error:'Chưa liên kết Telegram.',status:409};
  if(enabled)delete t.paused[chat];else t.paused[chat]=true;
  return {};
}
export function telegramChats(s,now){const t=telegramState(s,now);return [...new Set(Object.values(t.links).filter(chat=>validChat(chat)&&t.paused[chat]!==true))];}
export function claimTelegram(s,now,only=null){const t=telegramState(s,now);const chats=(only?[only]:telegramChats(s,now)).slice(0,Math.max(0,MAX_DAILY-t.daily));t.daily+=chats.length;return chats;}
export function telegramTest(s,now,client){const t=telegramState(s,now),chat=t.links[client];if(!chat)return {error:'Chưa liên kết Telegram.',status:400};if(t.paused[chat]===true)return {error:'Thông báo Telegram đang tắt. Bật lại trước khi gửi thử.',status:409};if(now-(t.lastTest[chat]??-Infinity)<TEST_COOLDOWN)return {error:'Chờ 60 giây giữa hai tin nhắn thử.',status:429};const chats=claimTelegram(s,now,chat);if(!chats.length)return {error:'Đã đạt giới hạn Telegram hôm nay.',status:429};t.lastTest[chat]=now;return {chats};}
// Webhook accepts only fresh private messages from a Telegram user, not group/channel posts.
export function parseTelegramUpdate(v,now){
  const m=v?.message;if(!Number.isSafeInteger(v?.update_id)||v.update_id<0||!m||m.chat?.type!=='private'||m.from?.is_bot!==false||m.from.id!==m.chat.id||!Number.isSafeInteger(m.chat.id)||m.chat.id<=0||typeof m.text!=='string'||m.text.length>100||!Number.isSafeInteger(m.date)||m.date*1000<now-LINK_TTL||m.date*1000>now+60000)return null;
  const match=/^\/(start|stop|help)(?:@([A-Za-z0-9_]+))?(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(m.text.trim());if(!match||(match[2]&&match[2].toLowerCase()!==BOT_USERNAME.toLowerCase())||(match[1]!=='start'&&match[3]))return null;
  return {id:v.update_id,chat:String(m.chat.id),command:match[1],nonce:match[3]||''};
}
export function telegramUpdate(s,v,now){
  const t=telegramState(s,now),u=parseTelegramUpdate(v,now);if(!u||t.seen.some(x=>x.id===u.id))return null;
  t.seen.push({id:u.id,at:now});
  if(u.command==='stop'){
    for(const [k,chat] of Object.entries(t.links))if(chat===u.chat){delete t.links[k];delete t.pending[k];}
    delete t.paused[u.chat];
    return {chat:u.chat,text:'GreenSync: Đã dừng thông báo Telegram cho tài khoản này. Muốn đăng ký lại, mở Cài đặt GreenSync.'};
  }
  if(u.command==='start'&&nonceOk(u.nonce)){
    const entry=Object.entries(t.pending).find(([,p])=>p.nonce===u.nonce);
    if(!entry)return {chat:u.chat,text:'Liên kết đã hết hạn hoặc đã được sử dụng. Hãy tạo liên kết mới trong Cài đặt GreenSync.'};
    const [client]=entry;delete t.pending[client];
    if(t.links[client]||Object.keys(t.links).length>=MAX_LINKS)return {chat:u.chat,text:'Không thể liên kết. Kiểm tra trạng thái trong Cài đặt GreenSync.'};
    t.links[client]=u.chat;return {chat:u.chat,text:t.paused[u.chat]===true?'GreenSync: Liên kết thành công! Thông báo đang tắt; bật lại trong Cài đặt GreenSync.':'GreenSync: Liên kết thành công! Bạn sẽ nhận cảnh báo nhà kính. Gõ /stop để dừng thông báo.'};
  }
  return {chat:u.chat,text:'GreenSync: Mở Cài đặt trên website, chọn Liên kết Telegram, rồi bấm Start từ liên kết được tạo. Gõ /stop để dừng thông báo.'};
}
export async function sendTelegram(chat,text,env,fetcher=fetch){
  if(!telegramReady(env))return 'not_configured';if(!validChat(chat)||typeof text!=='string'||!text.trim()||text.length>4096)return 'invalid';
  try{const res=await fetcher('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text,link_preview_options:{is_disabled:true}}),redirect:'error',signal:AbortSignal.timeout(8000)});if(res.status===429)return 'rate_limited';if(res.status===403)return 'blocked';if(!res.ok)return 'failed';const data=await res.json();return data.ok===true?'accepted':'failed';}catch{return 'failed';}
}
