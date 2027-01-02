/* GreenSync · trang Camera AI chung (nhận bệnh do monitor.js chạy). Phần theo dõi sinh trưởng: lấy ảnh, đo lá, lưu nhật ký, vẽ biểu đồ. Không điều khiển relay. */
(()=>{'use strict';
const G=window.GSGrowth,V=window.GreenSyncVision,$=id=>document.getElementById(id);
const station=location.hostname==='127.0.0.1'&&location.port==='8765',KEY='greensync.monitor.session.v1';
const STAGES={nay_mam:'Nảy mầm',cay_con:'Cây con',truong_thanh:'Trưởng thành',thu_hoach:'Thu hoạch',nen:'Không thấy cây'};
const store={get(k){try{return localStorage.getItem(k);}catch{return null;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
const CROPS=Object.keys(G.CROPS),AUTO='greensync.growth.auto.',logs={};// logs[loại cây]={config,records}
let crop=CROPS[0],config={...G.DEFAULT_CONFIG},draft=null,records=[],series=0,shot=null,busy=false,mode=null,drag=null,marks=[],playing=null;const retryAt={};
let toastTimer;
const text=(id,v)=>{const el=$(id);el.textContent=v;if(id==='status'){el.classList.toggle('on',!!v);clearTimeout(toastTimer);if(v)toastTimer=setTimeout(()=>el.classList.remove('on'),9000);}};
/* ---------- Thẻ chuyển phần ---------- */
const TABS=['ket-qua','chup','cai-dat'];
function openTab(name,focus){
  for(const k of TABS){const on=k===name,t=$('tab-'+k);$(k).hidden=!on;t.setAttribute('aria-selected',on);t.tabIndex=on?0:-1;}
  history.replaceState(null,'','#'+name);if(name==='ket-qua'&&logs[crop])render();
  if(focus)$(focus).focus({preventScroll:true});
  // Đưa phần vừa mở lên đầu màn hình, khỏi phải cuộn qua khung ảnh lớn.
  if(name!=='ket-qua')$('main').scrollIntoView();
  if(focus)$(focus).scrollIntoView({block:'nearest'});
}

const vn=(v,d=1)=>v.toLocaleString('vi-VN',{maximumFractionDigits:d});
const stageKey=l=>l.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[\s-]+/g,'_');
const sureStage=s=>s.confidence>=70;// dưới mức này AI hay gọi nhầm khay trống là cây
const stageName=s=>s?STAGES[stageKey(s.label)]||s.label:null;
const diseaseText=d=>!d?'–':d.confidence>70?`${d.label} (${vn(d.confidence,0)}%)`:'Chưa rõ';
// Mô hình mặc định chỉ đoán giai đoạn cây, không phải mô hình nhận bệnh.
const DEFAULT_MODEL=window.GSMonitorCore.MODEL,stageOnly=()=>(window.GreenSyncMonitor?.modelUrl()||DEFAULT_MODEL)===DEFAULT_MODEL;
const dateVN=d=>d.split('-').reverse().slice(0,2).join('/');
const timeVN=t=>new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const imageUrl=r=>'/api/growth/image?id='+r.id;
function needKey(){if($('key').value.trim().length<12){openTab('cai-dat','key');throw Error('Nhập mã ghép nối (ít nhất 12 ký tự) rồi thử lại.');}}
async function api(path,data){
  const key=$('key').value.trim();if(data!==undefined)needKey();
  const res=await fetch('/api/growth'+(path[0]==='?'?path:'/'+path),{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store',signal:AbortSignal.timeout(30000)});
  let out;try{out=await res.json();}catch{throw Error('Máy chủ chưa có chức năng này. Cần cập nhật website.');}
  if(!res.ok||!out.ok)throw Error(out.error||'HTTP '+res.status);
  if(data!==undefined)try{sessionStorage.setItem(KEY,key);}catch{}
  return out;
}
/* ---------- Ảnh và khung đo ---------- */
const canvas=$('view'),ctx=canvas.getContext('2d',{willReadFrequently:true});
function pixels(bitmap){const s=Math.min(1,640/Math.max(bitmap.width,bitmap.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(bitmap.width*s));c.height=Math.max(1,Math.round(bitmap.height*s));const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bitmap,0,0,c.width,c.height);return {canvas:c,data:x.getImageData(0,0,c.width,c.height)};}
function changed(){return draft&&JSON.stringify([draft.roi,draft.cmWidth,draft.sens])!==JSON.stringify([config.roi,config.cmWidth,config.sens]);}
function draw(){
  if(!shot)return;const {canvas:src}=shot,w=canvas.width=src.width,h=canvas.height=src.height,m=shot.m=G.measure(shot.data,draft);
  ctx.drawImage(src,0,0);const im=ctx.getImageData(0,0,w,h),d=im.data;
  for(let i=0;i<m.mask.length;i++)if(m.mask[i]){const k=i*4;d[k]=d[k]*.45+140;d[k+1]*=.45;d[k+2]=d[k+2]*.45+110;}
  ctx.putImageData(im,0,0);const r=draft.roi;ctx.lineWidth=2;ctx.strokeStyle='#f4b400';ctx.strokeRect(r[0]*w+1,r[1]*h+1,r[2]*w-2,r[3]*h-2);
  ctx.fillStyle='#f4b400';for(const p of marks){ctx.beginPath();ctx.arc(p[0]*w,p[1]*h,6,0,7);ctx.fill();}
  if(marks.length===2){ctx.beginPath();ctx.moveTo(marks[0][0]*w,marks[0][1]*h);ctx.lineTo(marks[1][0]*w,marks[1][1]*h);ctx.stroke();}
  $('empty').hidden=true;const bad=G.problem(m);
  text('measured',bad||`Lá phủ ${vn(m.coverage)}% khung đo`+(m.areaCm2!==null?`, khoảng ${vn(m.areaCm2,0)} cm², rộng ${vn(m.spanCm)} cm`:'')+'. Phần tô hồng là lá máy nhận ra.');
  $('save').disabled=!!bad||busy||shot.saved===crop;
}
function show(bitmap,info){shot={...pixels(bitmap),...info};bitmap.close?.();draw();}
function point(e){const b=canvas.getBoundingClientRect(),c=v=>Math.min(1,Math.max(0,v));return [c((e.clientX-b.left)/b.width),c((e.clientY-b.top)/b.height)];}
function setMode(next){mode=mode===next?null:next;if(mode&&!shot){mode=null;text('status','Cần có ảnh trước. Chụp từ camera hoặc chọn ảnh.');}canvas.classList.toggle('draw',!!mode);$('drawRoi').setAttribute('aria-pressed',mode==='roi');$('drawScale').setAttribute('aria-pressed',mode==='scale');if(mode==='scale')marks=[];if(mode&&innerWidth<=860)canvas.scrollIntoView({block:'center',behavior:'smooth'});draw();}
canvas.addEventListener('pointerdown',e=>{if(!mode)return;e.preventDefault();const p=point(e);if(mode==='roi'){drag=p;canvas.setPointerCapture(e.pointerId);return;}
  marks.push(p);if(marks.length===2){applyScale();setMode('scale');}else draw();});
canvas.addEventListener('pointermove',e=>{if(!drag||!shot)return;const p=point(e),r=[Math.min(drag[0],p[0]),Math.min(drag[1],p[1]),Math.abs(p[0]-drag[0]),Math.abs(p[1]-drag[1])];draw();ctx.setLineDash([6,4]);ctx.strokeRect(r[0]*canvas.width,r[1]*canvas.height,r[2]*canvas.width,r[3]*canvas.height);ctx.setLineDash([]);});
canvas.addEventListener('pointerup',e=>{if(!drag)return;const p=point(e),r=[Math.min(drag[0],p[0]),Math.min(drag[1],p[1]),Math.abs(p[0]-drag[0]),Math.abs(p[1]-drag[1])];drag=null;
  if(G.validRoi(r)){draft.roi=r;setMode('roi');text('status','Đã khoanh khung đo. Bấm Lưu cài đặt để dùng.');}else{draw();text('status','Khung quá nhỏ, kéo rộng hơn.');}});
canvas.addEventListener('pointercancel',()=>{drag=null;draw();});
function applyScale(){const cm=Number($('scaleCm').value),w=canvas.width,h=canvas.height,px=Math.hypot((marks[1][0]-marks[0][0])*w,(marks[1][1]-marks[0][1])*h),width=cm*w/px;
  if(!(cm>0)||px<10||!(width>=1&&width<=1000)){text('status','Hai điểm quá gần hoặc độ dài chưa đúng. Bấm lại.');marks=[];return;}
  draft.cmWidth=Math.round(width*100)/100;scaleText();text('status','Đã tính tỉ lệ. Bấm Lưu cài đặt để dùng.');}
function scaleText(){text('scaleStatus',draft.cmWidth?`Cả chiều ngang ảnh tương ứng ${vn(draft.cmWidth)} cm.`:'Chưa đặt tỉ lệ, tạm tính theo % khung đo.');}
/* ---------- Mô hình giai đoạn (tùy chọn, chỉ tham khảo) ---------- */
const stages=new Map();
function script(src){return new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>no(Error('Không tải được thư viện AI.'));document.head.append(s);});}
function loadStage(url){
  if(!url)return Promise.resolve(null);
  if(!stages.has(url)){const ready=(async()=>{if(!window.tf)await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    // Teachable Machine chuyển hướng tệp mô hình sang Google Cloud Storage; đọc thẳng ở đó.
    const base=url[0]==='/'?url:'https://storage.googleapis.com/tm-model/'+url.split('/models/')[1];
    const meta=await (await fetch(base+'metadata.json')).json(),model=await tf.loadLayersModel(base+'model.json');return {labels:meta.labels,model};})();
    stages.set(url,ready);ready.catch(()=>stages.delete(url));}
  return stages.get(url);
}
// Phần ảnh vuông ở giữa khung đo của cây, dùng cho cả hai mô hình AI.
function roiSquare(source,cfg){
  const r=cfg.roi,w=r[2]*source.width,h=r[3]*source.height,s=Math.min(w,h),c=document.createElement('canvas');c.width=c.height=224;
  c.getContext('2d').drawImage(source,r[0]*source.width+(w-s)/2,r[1]*source.height+(h-s)/2,s,s,0,0,224,224);return c;
}
async function predictStage(c,cfg){
  const ai=await loadStage(cfg.stageModel);if(!ai)return null;
  const p=tf.tidy(()=>ai.model.predict(tf.browser.fromPixels(c).toFloat().div(127.5).sub(1).expandDims()).dataSync()),i=p.indexOf(Math.max(...p));
  return {label:ai.labels[i],confidence:p[i]*100};
}
/* ---------- Lưu ---------- */
function jpeg(src){const c=document.createElement('canvas'),s=Math.min(1,480/Math.max(src.width,src.height));c.width=Math.round(src.width*s);c.height=Math.round(src.height*s);c.getContext('2d').drawImage(src,0,0,c.width,c.height);for(const q of [.8,.6,.4,.2]){const b=c.toDataURL('image/jpeg',q).split(',')[1];if(b.length<=80000)return b;}throw Error('Ảnh quá lớn.');}
// Đo và lưu một ảnh vào nhật ký của loại cây `name`; trả về câu ghi chú nếu bỏ qua phần giai đoạn.
async function storeShot(name,s,t){
  needKey();const log=logs[name],cfg=log.config;let guess=null,note='';try{guess=await predictStage(roiSquare(s.canvas,cfg),cfg);}catch{note=' Chưa tải được mô hình giai đoạn nên bỏ qua phần đó.';}
  let disease=null;if(!stageOnly())try{disease=await window.GreenSyncMonitor.classify(roiSquare(s.canvas,cfg));}catch{}
  const m=G.measure(s.data,cfg);
  const r=await api('record',{crop:name,t,setup:cfg.setup,coverage:m.coverage,areaCm2:m.areaCm2,spanCm:m.spanCm,source:s.source,stage:guess,disease,image:jpeg(s.canvas)});
  log.records.push(r.record);log.records.sort((a,b)=>a.t-b.t);return note;
}
async function saveShot(){
  if(!shot||busy)return;if(changed()){text('status','Bạn vừa đổi khung đo, tỉ lệ hoặc độ nhạy. Bấm Lưu cài đặt trước.');return;}
  const s=shot;
  const t=s.source==='upload'?Date.parse($('when').value+':00+07:00'):s.t;if(!Number.isFinite(t)||t>Date.now()+60000){text('status','Ngày giờ chụp chưa đúng.');return;}
  busy=true;$('save').disabled=true;text('status','Đang lưu…');
  try{
    const name=crop,note=await storeShot(name,s,t);s.saved=name;if(crop===name)series=config.setup;render();
    text('status',`Đã lưu ảnh ${timeVN(t)} vào nhật ký ${G.CROPS[name]}.`+note);
  }catch(e){text('status','Chưa lưu được: '+e.message);}finally{busy=false;if(shot)$('save').disabled=shot.saved===crop||!!G.problem(shot.m);}
}
/* ---------- Camera (chỉ khi mở từ Trạm Camera) ---------- */
async function frame(ip){const res=await fetch('/camera/frame?ip='+encodeURIComponent(ip),{cache:'no-store',signal:AbortSignal.timeout(14000)});if(!res.ok)throw Error('Không đọc được camera. Kiểm tra IP, nguồn và Wi‑Fi.');return createImageBitmap(await res.blob());}
// Chụp 3 khung liên tiếp, lấy khung có số đo ở giữa để bớt nhiễu.
async function shoot(cfg){
  const ip=V.streamUrl($('stationCameraIp').value);if(!ip)throw Error('IP camera chưa đúng, ví dụ 192.168.1.50.');store.set('greensync.station.ip',$('stationCameraIp').value.trim());
  const got=[];for(let i=0;i<3;i++){const b=await frame(ip);const p=pixels(b);got.push({b,p,c:G.measure(p.data,cfg).coverage});}
  got.sort((a,b)=>a.c-b.c);for(const g of got)g.b.close();return {...got[1].p,source:'camera',t:Date.now()};
}
async function autoTick(){
  if(!station)return;const on=CROPS.filter(k=>Number(store.get(AUTO+k)));if(!on.length){text('autoStatus','');return;}
  if($('key').value.trim().length<12){text('autoStatus','Nhập mã ghép nối trong phần Cài đặt để tự chụp và lưu được.');return;}
  const names=on.map(k=>G.CROPS[k].toLowerCase()).join(' và ');text('autoStatus',`Đang bật tự chụp ${names}. Giữ cửa sổ này mở và không để máy tính ngủ.`);
  if(busy||mode)return;
  for(const k of on){
    const {config:cfg,records:rows}=logs[k];
    if(Date.now()<(retryAt[k]||0)||G.dueSlot(Number(store.get(AUTO+k)),rows.filter(r=>r.setup===cfg.setup),Date.now())===null)continue;
    retryAt[k]=Date.now()+10*60000;busy=true;// lỗi thì thử lại sau 10 phút
    try{const s=await shoot(cfg),bad=G.problem(G.measure(s.data,cfg));if(bad)throw Error(bad);await storeShot(k,s,s.t);render();text('status',`Đã tự chụp và lưu ảnh ${timeVN(s.t)} vào nhật ký ${G.CROPS[k]}.`);}
    catch(e){text('autoStatus',`Lần tự chụp ${G.CROPS[k].toLowerCase()} vừa rồi chưa được: ${e.message} Sẽ thử lại sau 10 phút.`);}finally{busy=false;}
  }
}
/* ---------- Hiển thị ---------- */
function render(){
  const list=records.filter(r=>r.setup===series),days=G.daily(list),last=days.at(-1),cm=last&&last.areaCm2!==null,t=G.trend(days);
  const name=G.CROPS[crop],low=name.toLowerCase();
  text('title',{none:'Chưa đo '+low,wait:'Đang theo dõi '+low,growing:name+' đang lớn',stalled:name+' lớn chậm',shrinking:'Lá '+low+' đang giảm'}[t.state]);
  $('chartBox').hidden=$('logBox').hidden=!records.length;
  const done={stepShot:!!records.length,stepPlanted:!!config.plantedOn,modelNotice:!stageOnly()};for(const k in done)$(k).classList.toggle('done',done[k]);$('setup').classList.toggle('short',!!records.length);$('setup').hidden=Object.values(done).every(Boolean);
  renderEye(list.at(-1)||records.at(-1));
  text('verdict',({none:records.length?'Đợt này chưa có ảnh nào.':'Chụp ảnh đầu tiên để bắt đầu theo dõi diện tích lá.',wait:'Cần ảnh của hai ngày cách nhau ít nhất 3 ngày để biết cây lớn nhanh hay chậm.',growing:'Diện tích lá tăng đều. Tiếp tục chụp mỗi ngày để theo dõi.',stalled:'Nên kiểm tra nước, ánh sáng và dinh dưỡng.'+(crop==='bap-cai'?' Nếu bắp cải đang cuốn bắp thì đây là bình thường.':''),shrinking:'Kiểm tra lá héo, rụng, sâu ăn hoặc camera bị lệch.'})[t.state]);
  text('tArea',last?(cm?vn(last.areaCm2,0)+' cm²':vn(last.coverage)+'%'):'–');text('tAreaNote',last?(cm?`Bề rộng ${vn(last.spanCm)} cm, ngày ${dateVN(last.day)}`:`của khung đo, ngày ${dateVN(last.day)}`):'');
  text('tRate',t.rgr!=null?`${t.rgr>0?'+':''}${vn(t.rgr)}%/ngày`:'–');text('tRateNote',t.change!=null?`${t.change>0?'+':''}${vn(t.change)}% so với ngày ${dateVN(t.from)}`:'');
  const today=G.dayOf(Date.now()),age=config.plantedOn?G.daysBetween(config.plantedOn,today):null;text('tAge',age!==null&&age>=0?age+' ngày':'–');text('tAgeNote',config.plantedOn?'trồng ngày '+dateVN(config.plantedOn):'chưa nhập ngày trồng');
  const s=[...list].reverse().find(r=>r.stage)?.stage;text('tStage',s?sureStage(s)?stageName(s):'Chưa chắc':'–');text('tStageNote',s?sureStage(s)?`độ tin cậy ${vn(s.confidence,0)}%`:`AI đoán ${stageName(s)}, chỉ tin ${vn(s.confidence,0)}%`:'');
  text('chartTitle',cm?'Diện tích lá theo ngày (cm²)':'Lá phủ khung đo theo ngày (%)');chart(days,cm?'areaCm2':'coverage',cm?' cm²':'%');
  const all=[...new Set([...records.map(r=>r.setup),config.setup])].sort((a,b)=>a-b);$('seriesBox').hidden=all.length<2;
  $('series').replaceChildren(...all.map((n,i)=>new Option(String(i+1)+(n===config.setup?' (đang theo dõi)':''),n,false,n===series)));
  const own=crop,log=logs[own],body=$('log');body.replaceChildren();
  for(const r of [...list].reverse()){const tr=body.insertRow(),im=new Image();im.loading='lazy';im.alt='Ảnh '+timeVN(r.t);im.src=imageUrl(r);tr.insertCell().append(im);
    for(const v of [timeVN(r.t),r.areaCm2!==null?vn(r.areaCm2,0)+' cm²':'–',vn(r.coverage)+'%',r.spanCm!==null?vn(r.spanCm)+' cm':'–',r.stage?`${sureStage(r.stage)?'':'Chưa chắc: '}${stageName(r.stage)} (${vn(r.stage.confidence,0)}%)`:'–',diseaseText(r.disease)])tr.insertCell().textContent=v;
    ['','','Diện tích lá','Phủ khung đo','Bề rộng','Giai đoạn','Bệnh'].forEach((v,i)=>{if(v)tr.cells[i].dataset.label=v;if(i>1&&i<5)tr.cells[i].className='n';});if(isSick(r.disease))tr.cells[6].className='warn';
    const del=document.createElement('button');del.type='button';del.textContent='Xóa';del.setAttribute('aria-label','Xóa ảnh '+timeVN(r.t));let sure=false;
    del.addEventListener('click',async()=>{if(!sure){sure=true;del.textContent='Bấm lần nữa để xóa';setTimeout(()=>{sure=false;del.textContent='Xóa';},4000);return;}del.disabled=true;try{await api('delete',{crop:own,id:r.id});log.records.splice(log.records.indexOf(r),1);render();}catch(e){del.disabled=false;text('status','Chưa xóa được: '+e.message);}});tr.insertCell().append(del);}
  if(!list.length){const c=body.insertRow().insertCell();c.colSpan=8;c.textContent='Chưa có ảnh.';}
  const seen=list.at(-1)||records.at(-1);
  window.dispatchEvent(new CustomEvent('greensync:record',{detail:{crop,record:!stageOnly()&&seen?.disease?seen:null,trend:series===config.setup?t:{state:'wait'},stage:s&&sureStage(s)?stageKey(s.label):null}}));
  $('play').disabled=list.length<2;$('csv').disabled=!list.length;
}
const isSick=d=>!!d&&d.confidence>70&&!/^(cay_|la_)?(khoe(_manh)?|nen|healthy)$/.test(stageKey(d.label));// nhận cả nhãn không dấu như "khoe"
// Khung nhìn lớn: ảnh trực tiếp nếu trạm đang chạy, không thì ảnh mới nhất trong nhật ký.
function renderEye(r){
  const im=$('lastShot');im.hidden=!r;if(r){const u=imageUrl(r);if(im.getAttribute('src')!==u)im.src=u;im.alt='Ảnh '+timeVN(r.t);}
  $('aiVisionPanel').classList.toggle('stage-only',stageOnly());const d=!stageOnly()&&r?.disease;
  text('sickText',stageOnly()?'Chưa có mô hình':d?diseaseText(d):'Chưa có kết quả');$('sickText').className=isSick(d)?'warn':'';text('sickNote',d?'từ ảnh '+timeVN(r.t):'');caption();
}
function caption(){const im=$('lastShot');text('eyeCaption',!$('cameraPreview').hidden?'Ảnh trực tiếp từ camera':!im.hidden?im.alt+' trong nhật ký':'Ảnh mới nhất sẽ hiện ở đây.');}
const svg=(n,a,txt)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',n);for(const k in a)e.setAttribute(k,a[k]);if(txt!==undefined)e.textContent=txt;return e;};
function chart(days,key,unit){
  const box=$('chart');box.replaceChildren();if(!days.length){const p=document.createElement('p');p.className='none';p.textContent='Biểu đồ sẽ hiện khi có ảnh đầu tiên.';box.append(p);return;}
  const W=Math.max(300,box.clientWidth),H=box.clientHeight||300,L=52,R=74,T=24,B=30,max=Math.max(...days.map(d=>d[key]),.1),p10=10**Math.floor(Math.log10(max/4)),step=[1,2,2.5,5,10].map(k=>k*p10).find(s=>s*4>=max),top=step*4;
  const n=G.daysBetween(days[0].day,days.at(-1).day),x=d=>n?L+(W-L-R)*G.daysBetween(days[0].day,d.day)/n:L+(W-L-R)/2,y=v=>H-B-(H-T-B)*v/top;
  const s=svg('svg',{viewBox:`0 0 ${W} ${H}`,'aria-hidden':'true'});
  for(let i=0;i<=4;i++){const v=step*i;s.append(svg('line',{x1:L,x2:W-R,y1:y(v),y2:y(v),stroke:'var(--line)'}),svg('text',{x:L-8,y:y(v)+4,'text-anchor':'end'},vn(v,2)));}
  let lastX=-99;for(const d of days)if(x(d)-lastX>=58&&(d===days.at(-1)||x(days.at(-1))-x(d)>=58)){lastX=x(d);s.append(svg('text',{x:lastX,y:H-8,'text-anchor':'middle'},dateVN(d.day)));}
  const pts=days.map(d=>`${x(d)},${y(d[key])}`).join(' ');
  if(days.length>1)s.append(svg('polygon',{points:`${x(days[0])},${y(0)} ${pts} ${x(days.at(-1))},${y(0)}`,fill:'var(--g)','fill-opacity':.1}),svg('polyline',{points:pts,fill:'none',stroke:'var(--g)','stroke-width':2,'stroke-linejoin':'round','stroke-linecap':'round'}));
  const cross=svg('line',{y1:T,y2:H-B,stroke:'var(--mute)',visibility:'hidden'});s.append(cross);
  for(const d of days)s.append(svg('circle',{cx:x(d),cy:y(d[key]),r:4.5,fill:'var(--g)',stroke:'var(--card)','stroke-width':2}));
  const e=days.at(-1);s.append(svg('text',{x:x(e)+10,y:y(e[key])+5,class:'val'},vn(e[key],e[key]<100?1:0)+unit));
  const tip=document.createElement('div');tip.className='tip';tip.hidden=true;box.append(s,tip);let at=days.length-1;
  const focus=i=>{at=i;const d=days[i],b=document.createElement('b');b.textContent=vn(d[key])+unit;tip.replaceChildren(b,`${dateVN(d.day)} · ${d.n} ảnh`);tip.hidden=false;const px=x(d)/W*box.clientWidth;tip.style.left=Math.min(box.clientWidth-tip.offsetWidth,Math.max(0,px-tip.offsetWidth/2))+'px';for(const k of ['x1','x2'])cross.setAttribute(k,x(d));cross.setAttribute('visibility','visible');};
  const hide=()=>{tip.hidden=true;cross.setAttribute('visibility','hidden');};
  box.onpointermove=ev=>{const r=box.getBoundingClientRect(),px=(ev.clientX-r.left)/r.width*W;let i=0;days.forEach((d,k)=>{if(Math.abs(x(d)-px)<Math.abs(x(days[i])-px))i=k;});focus(i);};box.onpointerleave=hide;box.onblur=hide;box.onfocus=()=>focus(at);
  box.onkeydown=ev=>{const k={ArrowLeft:-1,ArrowRight:1}[ev.key];if(k){ev.preventDefault();focus(Math.min(days.length-1,Math.max(0,at+k)));}};
}
function play(){
  if(playing){clearTimeout(playing.timer);playing=null;$('player').hidden=true;text('play','Xem tua nhanh');return;}
  const list=records.filter(r=>r.setup===series),run=playing={timer:0};let i=0;$('player').hidden=false;text('play','Dừng');
  const next=()=>{if(playing!==run)return;const r=list[i++%list.length],im=$('playerImg');const after=()=>{if(playing===run)run.timer=setTimeout(next,700);};im.onload=after;im.onerror=after;im.src=imageUrl(r);im.alt='Ảnh '+timeVN(r.t);text('playerText',`${timeVN(r.t)} · ${r.areaCm2!==null?vn(r.areaCm2,0)+' cm²':vn(r.coverage)+'%'}`);};next();
}
function csv(){
  const q=v=>`"${String(v).replace(/^([=+\-@])/,"'$1").replace(/"/g,'""')}"`,list=records.filter(r=>r.setup===series);
  const rows=['thoi_diem,dien_tich_la_cm2,phu_khung_do_phan_tram,be_rong_cm,giai_doan_AI,do_tin_cay_AI,benh_AI,do_tin_cay_benh_AI,nguon',...list.map(r=>[q(timeVN(r.t)),r.areaCm2??'',r.coverage,r.spanCm??'',r.stage?q(stageName(r.stage)):'',r.stage?.confidence??'',r.disease?q(r.disease.label):'',r.disease?.confidence??'',r.source].join(','))];
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv'}));a.download=`greensync-sinh-truong-${crop}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function fill(){draft={...config,roi:[...config.roi]};marks=[];$('planted').value=config.plantedOn||'';$('sens').value=config.sens;$('stageModel').value=config.stageModel||'';scaleText();draw();}
async function saveConfig(newSeries){
  text('status','Đang lưu cài đặt…');const name=crop;
  try{const r=await api('config',{crop:name,plantedOn:$('planted').value||null,roi:draft.roi,cmWidth:draft.cmWidth,sens:$('sens').value,stageModel:$('stageModel').value.trim()||null,newSeries});const fresh=r.config.setup!==logs[name].config.setup;logs[name].config=r.config;if(crop===name)choose(name);text('status',fresh?'Đã lưu cài đặt và mở đợt theo dõi mới.':'Đã lưu cài đặt.');}
  catch(e){text('status','Chưa lưu được cài đặt: '+e.message);}
}
function choose(name){
  if(playing)play();if(mode)setMode(mode);crop=name;({config,records}=logs[name]);series=config.setup;store.set('greensync.growth.crop',name);
  $('crops').replaceChildren(...CROPS.map(k=>{const b=document.createElement('button');b.type='button';b.textContent=G.CROPS[k];b.setAttribute('aria-pressed',k===name);b.addEventListener('click',()=>{if(busy||k===crop)return;choose(k);text('status','');document.querySelector('#crops [aria-pressed=true]').focus();});return b;}));
  text('autoLabel',`Tự chụp ${G.CROPS[name].toLowerCase()} mỗi ngày`);text('configTitle','Cách đo '+G.CROPS[name].toLowerCase());$('auto').value=store.get(AUTO+name)||'0';fill();render();
}
async function load(){for(const [i,r] of (await Promise.all(CROPS.map(k=>api('?crop='+k)))).entries())logs[CROPS[i]]={config:r.config,records:r.records};const last=store.get('greensync.growth.crop');choose(CROPS.includes(last)?last:CROPS[0]);}
/* ---------- Khởi động ---------- */
try{$('key').value=sessionStorage.getItem(KEY)||'';}catch{}
// monitor.js nhận ra Trạm Camera qua ô IP, nên bỏ ô này khi mở trên website.
if(!station){$('ipBox').remove();$('diseaseButtons').remove();$('cameraAnalysisStatus').remove();}
const AI_AUTO='greensync.disease.auto';
function syncKey(){const k=$('key').value.trim();window.GreenSyncMonitor?.setKey(k.length>=12?k:'');return k.length>=12;}
function resumeAi(){if(station&&syncKey()&&store.get(AI_AUTO)==='1'&&!$('cameraStart').disabled&&$('stationCameraIp').value)$('cameraStart').click();}
// Chạy trước các nút của monitor.js: thiếu mã thì nhắc nhập ngay trên trang.
for(const [id,out] of [['cameraStart','cameraAnalysisStatus'],['modelSave','modelStatus'],['modelSaveAlerts','modelStatus']])$(id)?.addEventListener('click',e=>{if(syncKey()){if(id==='cameraStart')store.set(AI_AUTO,'1');return;}e.stopImmediatePropagation();openTab('cai-dat','key');const ask='Nhập mã ghép nối (ít nhất 12 ký tự) rồi thử lại.';text(out,ask);text('status',ask);});
$('cameraStop')?.addEventListener('click',()=>store.set(AI_AUTO,'0'));
window.addEventListener('greensync:model',()=>{if(logs[crop])render();});
new MutationObserver(caption).observe($('cameraPreview'),{attributes:true,attributeFilter:['hidden']});
for(const k of TABS)$('tab-'+k).addEventListener('click',()=>openTab(k));
document.querySelector('[role=tablist]').addEventListener('keydown',e=>{const step={ArrowLeft:-1,ArrowRight:1}[e.key];if(!step)return;const i=(TABS.indexOf(document.activeElement.getAttribute('aria-controls'))+step+TABS.length)%TABS.length;openTab(TABS[i],'tab-'+TABS[i]);});
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{openTab(b.dataset.tab,b.dataset.focus||'tab-'+b.dataset.tab);});
for(const b of document.querySelectorAll('.useModel'))b.addEventListener('click',()=>{const u=$('modelUrl');u.value='https://teachablemachine.withgoogle.com/models/wBj9nmjLM/';u.dispatchEvent(new Event('input'));openTab('cai-dat','modelUrl');$('modelSave').click();});
if(TABS.includes(location.hash.slice(1)))openTab(location.hash.slice(1));
$('theme').addEventListener('click',()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;store.set('gs-theme',t);});
draft={...config,roi:[...config.roi]};
$('stationBox').hidden=$('shoot').hidden=!station;document.body.classList.toggle('station',station);$('webNote').hidden=station;if(station){$('backLink').href='/camera-station.html';text('backLink','Về Trạm Camera');}
$('shoot').addEventListener('click',async()=>{$('shoot').disabled=true;text('status','Đang chụp…');try{const s=await shoot(draft);$('whenBox').hidden=true;shot=s;draw();text('status','');}catch(e){text('status',e.message);}finally{$('shoot').disabled=false;}});
$('file').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{const b=await createImageBitmap(f);$('when').value=new Date((f.lastModified||Date.now())+7*3600000).toISOString().slice(0,16);$('whenBox').hidden=false;show(b,{source:'upload'});text('status','');}catch{text('status','Không mở được ảnh này. Hãy dùng ảnh JPG hoặc PNG.');}e.target.value='';});
$('save').addEventListener('click',saveShot);
$('drawRoi').addEventListener('click',()=>setMode('roi'));$('fullRoi').addEventListener('click',()=>{draft.roi=[0,0,1,1];draw();});$('drawScale').addEventListener('click',()=>setMode('scale'));
$('sens').addEventListener('change',e=>{draft.sens=e.target.value;draw();});
$('saveConfig').addEventListener('click',()=>saveConfig(false));$('newSeries').addEventListener('click',()=>saveConfig(true));
$('series').addEventListener('change',e=>{series=Number(e.target.value);if(playing)play();render();});
$('play').addEventListener('click',play);$('csv').addEventListener('click',csv);
$('auto').addEventListener('change',e=>{store.set(AUTO+crop,e.target.value);delete retryAt[crop];autoTick();});$('key').addEventListener('change',()=>{for(const k of CROPS)delete retryAt[k];resumeAi();autoTick();});
let resizeTimer;addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(render,200);});
load().then(()=>{resumeAi();autoTick();setInterval(autoTick,60000);}).catch(e=>{text('title','Chưa tải được nhật ký');text('verdict',e.message);$('chartBox').hidden=$('logBox').hidden=true;if(station)setTimeout(()=>location.reload(),60000);});
})();
