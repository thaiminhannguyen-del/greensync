/* GreenSync · trợ lý chữa bệnh và chăm cây trên trang Camera AI. Cẩm nang luôn hiện; phần AI cần mạng và mã ghép nối. Không điều khiển relay. */
(()=>{'use strict';
const {GUIDE,GROW,ALL,STAGES,LEAF,CHEMICAL,find}=window.GSAssistant,$=id=>document.getElementById(id);
const CROP={'cai-xanh':'cải xanh','bap-cai':'bắp cải'};
let crop='cai-xanh',record=null,trend={state:'none'},stage=null,live=null,found=null,picked=null,state={ready:null,advice:null},turns=[],busy=false,loadId=0,timer=0,waiting=false;
const GROWN=Object.fromEntries(Object.entries(GROW).map(([k,g])=>[g.state,k]));
const asked=new Set();// mỗi vấn đề chỉ tự hỏi AI một lần mỗi lần mở trang
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const key=()=>$('key').value.trim(),when=t=>new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const current=()=>picked||found?.key||null;
async function api(data){
  const get=typeof data==='string',res=await fetch('/api/assistant'+(get?data:''),{method:get?'GET':'POST',headers:get?{}:{'Content-Type':'application/json',Authorization:'Bearer '+key()},body:get?undefined:JSON.stringify(data),cache:'no-store',signal:AbortSignal.timeout(30000)});
  let out;try{out=await res.json();}catch{throw Error('Máy chủ chưa có trợ lý AI. Cần cập nhật website.');}
  if(!res.ok||!out.ok)throw Error(out.error||'HTTP '+res.status);return out;
}
// Chữ do AI viết chỉ đưa vào trang dạng văn bản; dòng bắt đầu bằng "- " thành danh sách.
function prose(text){
  const box=document.createDocumentFragment();let list=null;
  for(const raw of text.split('\n')){const line=raw.trim();if(!line){list=null;continue;}
    const item=/^[-•*]\s+(.*)/.exec(line);if(item){if(!list){list=el('ul');box.append(list);}list.append(el('li',item[1].replaceAll('**','')));}else{list=null;box.append(el('p',line.replaceAll('**','')));}}
  return box;
}
const status=text=>{$('asStatus').textContent=text;};
function render(){
  const k=current(),g=ALL[k],grow=!!GROW[k];
  $('asTitle').textContent=g?grow?g.name+': nên làm gì':'Cách xử lý '+g.name.toLowerCase():'Tư vấn chăm cây';
  const d=found;$('asLead').textContent=d?.grow?`Diện tích lá ${CROP[crop]} ${trend.change>0?'tăng':'giảm'} ${Math.abs(trend.change).toLocaleString('vi-VN')}% sau ${trend.days} ngày.`:d?`Camera phát hiện ${GUIDE[d.key].name.toLowerCase()} trên ${CROP[crop]}, độ tin cậy ${Math.round(d.confidence)}%${d.t?', ảnh '+when(d.t):''}.`:'Chưa phát hiện sâu bệnh và chưa đủ ảnh để biết cây lớn nhanh hay chậm. Bạn có thể chọn một mục để xem trước.';
  $('asLead').classList.toggle('warn',!!d&&d.key!=='lon-deu');
  for(const b of document.querySelectorAll('#assistant .pick button')){b.setAttribute('aria-pressed',b.value===k);b.classList.toggle('hit',b.value===d?.key);}
  $('asBody').hidden=!g;if(!g)return;
  $('asCause').textContent=g.cause;$('asLook').textContent=g.look;$('asMix').hidden=!LEAF.includes(k);
  const fill=(id,rows)=>$(id).replaceChildren(...rows.map(t=>el('li',t)));fill('asNow',g.now);fill('asPrevent',g.prevent);
  $('asPlans').replaceChildren(...g.plans.flatMap(([when,what])=>[el('dt',when),el('dd',what)]));
  $('asStages').hidden=!grow;if(grow)$('asStageList').replaceChildren(...Object.entries(STAGES).flatMap(([id,s])=>[el('dt',s.name+(id===stage?' (camera đoán)':'')),el('dd',s.care[crop])]));
  $('asChem').textContent=grow?'':CHEMICAL;
  $('asSources').replaceChildren('Nguồn: ',...g.sources.flatMap(([name,url],i)=>{const a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener';return i?['; ',a]:[a];}));
  renderAi();
}
function renderAi(){
  const a=state.advice;$('asAdvice').replaceChildren(...(a?[prose(a.text),el('p','AI viết lúc '+when(a.t)+'. Hãy so với cây thật trước khi làm.','hint')]:[]));
  $('asAsk').textContent=a?'Nhờ AI viết lại':'Nhờ AI tư vấn';$('asAsk').className=a?'':'primary';
  const off=state.ready===false;$('asAsk').hidden=$('asForm').hidden=off;$('asAsk').disabled=$('asSend').disabled=busy;
  $('asOff').hidden=!off;
  $('asChat').replaceChildren(...turns.map(m=>{const b=el('div',undefined,m.role);b.append(m.role==='user'?el('p',m.text):prose(m.text));return b;}));
}
async function load(){
  const k=current(),id=++loadId;clearTimeout(timer);state={ready:state.ready,advice:null};turns=[];status('');render();if(!k)return;
  try{const r=await api(`?crop=${crop}&problem=${k}`);if(id!==loadId)return;state={ready:r.ready,advice:r.advice};renderAi();}
  catch{if(id===loadId){state={ready:false,advice:null};renderAi();}return;}
  auto();
}
const fresh=a=>!!a&&Date.now()-a.t<12*3600000;
// Phát hiện bệnh thì AI tự viết cách xử lý, không cần bấm nút. Chờ 4 giây để bỏ qua nhận nhầm thoáng qua.
// Máy không có mã ghép nối thì chờ bản do máy chủ viết lúc gửi cảnh báo.
function auto(){clearTimeout(timer);if(found&&found.key===current()&&state.ready&&!fresh(state.advice))timer=setTimeout(write,live?4000:0);}
async function write(){const k=current(),tag=crop+'/'+k;
  if(!found||found.key!==k||!state.ready||fresh(state.advice))return;
  if(busy){timer=setTimeout(write,2000);return;}
  if(key().length>=12&&!asked.has(tag)){asked.add(tag);waiting=false;await advise(false,true);if(k!==current()||fresh(state.advice)||!waiting)return;}
  if(live)wait(loadId,24);}
// Bản AI viết xong hiện cho mọi người đang mở trang.
function wait(id,left){
  if(id!==loadId)return;if(!left){status('');return;}
  status('Đang chờ cách xử lý từ trợ lý AI…');
  timer=setTimeout(async()=>{try{const r=await api(`?crop=${crop}&problem=${current()}`);if(id!==loadId)return;if(fresh(r.advice)){state.advice=r.advice;status('');renderAi();return;}}catch{}wait(id,left-1);},5000);
}
async function run(note,job){
  if(key().length<12){status('Nhập mã ghép nối trong phần Cài đặt để dùng trợ lý AI.');document.getElementById('tab-cai-dat').click();$('key').focus();return;}
  const id=loadId;busy=true;status(note);renderAi();
  try{const done=await job();if(id===loadId){done();status('');}}catch(e){if(id===loadId)status(e.name==='TimeoutError'?'Trợ lý trả lời quá lâu. Thử lại sau ít phút.':e.message);}
  finally{busy=false;renderAi();}
}
const advise=(again,auto=false)=>run('AI đang xem số đo nhà kính và viết cách xử lý…',async()=>{const k=current(),r=await api({crop,problem:k,confidence:found?.key===k?found.confidence??null:null,fresh:again,auto});return()=>{waiting=!!r.pending;if(r.advice)state.advice=r.advice;};});
const ask=question=>run('AI đang trả lời…',async()=>{const r=await api({crop,problem:current(),question,turns:turns.slice(-6)});return()=>{turns.push({role:'user',text:question},{role:'assistant',text:r.answer});$('asQuestion').value='';};});
// Kết quả trực tiếp được ưu tiên; không có thì dùng ảnh mới nhất trong nhật ký.
function update(newCrop=crop){
  const r=record?.disease,k=r&&r.confidence>70?find(r.label):null,next=live||(k?{key:k,confidence:r.confidence,t:record.t}:GROWN[trend.state]?{key:GROWN[trend.state],grow:true}:null);
  const same=newCrop===crop&&next?.key===found?.key;if(newCrop!==crop||next&&!same)picked=null;
  crop=newCrop;found=next;if(same&&loadId)render();else load();
}
for(const [box,set] of [['asPick',GUIDE],['asPickGrow',GROW]])$(box).append(...Object.entries(set).map(([k,g])=>{const b=el('button',g.name);b.type='button';b.value=k;b.addEventListener('click',()=>{picked=k;load();});return b;}));
$('asAsk').addEventListener('click',()=>advise(!!state.advice));
$('asForm').addEventListener('submit',e=>{e.preventDefault();const q=$('asQuestion').value.trim();if(q&&!busy)ask(q);});
$('key').addEventListener('change',auto);
window.addEventListener('greensync:record',e=>{record=e.detail.record;trend=e.detail.trend;stage=e.detail.stage;update(e.detail.crop);});
const panel=$('aiVisionPanel'),readLive=()=>{
  const on=['disease','identified'].includes(panel.dataset.status),k=on?find($('aiVisionState').textContent):null,c=Number.parseFloat($('aiVisionConfidence').textContent.replace(',','.'));
  const next=k?{key:k,confidence:Number.isFinite(c)?c:0}:null;if(next?.key===live?.key&&Math.round(next?.confidence)===Math.round(live?.confidence))return;live=next;update();};
new MutationObserver(readLive).observe(panel,{attributes:true,attributeFilter:['data-status']});
new MutationObserver(readLive).observe($('aiVisionConfidence'),{childList:true});
render();
})();
