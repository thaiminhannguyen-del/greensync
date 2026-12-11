/* GreenSync history: overview bars + detailed sensor line, fixed 3-minute refresh. */
(()=>{'use strict';
const $=id=>document.getElementById('gsHistory'+id[0].toUpperCase()+id.slice(1));
const metrics={temperature:['Nhiệt độ','°C'],humidity:['Độ ẩm không khí','%'],soilOne:['Độ ẩm đất','%'],lightLux:['Ánh sáng đo trực tiếp','lux'],light:['Ánh sáng tương đối','%'],co2Ppm:['CO₂','ppm']};
const summaryMetrics=[
 {key:'temperature',label:'Nhiệt độ',unit:'°C',max:50},
 {key:'humidity',label:'Độ ẩm không khí',unit:'%',max:100},
 {key:'soilOne',label:'Độ ẩm đất',unit:'%',max:100},
 {key:'lightLux',label:'Ánh sáng',unit:'lux',max:20000},
 {key:'light',label:'Ánh sáng tương đối',unit:'%',max:100},
 {key:'co2Ppm',label:'CO₂',unit:'ppm',max:2000},
];
const fmt=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const num=v=>Number.isFinite(v)?v.toLocaleString('vi-VN',{maximumFractionDigits:2}):'—';
let session=null,controller=null,timer=null,generation=0,active=false,disconnected=false;
function key(){try{return sessionStorage.getItem('greensync.monitor.session.v1')||'';}catch{return '';}}
function mqttUser(){return 'greensync';}
const validUser=s=>s==='greensync';
function cancel(){generation++;controller?.abort();controller=null;}
function clear(){cancel();for(const k of ['avg','min','max','count'])$(k).textContent='—';$('chart').textContent='Chưa có dữ liệu.';$('summary').textContent='Chưa có dữ liệu.';$('latest').textContent='Chưa có dữ liệu';$('overviewLatest').textContent='Chưa có dữ liệu';$('resolution').textContent='Giãn cách điểm nhỏ nhất: 1 phút (mỗi mẫu đo là một điểm) · tự làm mới mỗi 3 phút.';$('summaryStatus').textContent='Chưa có mẫu lịch sử.';}
function schedule(){clearInterval(timer);timer=null;if(active&&session)timer=setInterval(load,180000);}
function buttons(){for(const k of ['reload','export'])$(k).disabled=!session;}
function makeSvg(w,h){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','Biểu đồ lịch sử GreenSync');return {svg,add:(tag,attrs,text)=>{const el=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))el.setAttribute(k,v);if(text!==undefined)el.textContent=text;svg.append(el);return el;}};}
function drawSummary(data){
 const host=$('summary');if(!host)return;
 const values=data?.averages||{};const present=summaryMetrics.some(m=>Number.isFinite(values[m.key]));
 if(!present||!data.samples){host.textContent='Không có dữ liệu trong khoảng thời gian này.';$('summaryStatus').textContent='Chưa có mẫu hợp lệ.';return;}
 const w=960,h=350,left=52,right=20,top=24,bottom=112,plotH=h-top-bottom,plotW=w-left-right,slot=plotW/summaryMetrics.length,barW=Math.min(72,slot*.54);
 const {svg,add}=makeSvg(w,h);
 for(let tick=0;tick<=100;tick+=25){const y=top+plotH-(tick/100)*plotH;add('line',{x1:left,x2:w-right,y1:y,y2:y,stroke:'#dce9df','stroke-width':1});add('text',{x:left-10,y:y+4,'text-anchor':'end',fill:'#52695a','font-size':13},String(tick));}
 summaryMetrics.forEach((m,i)=>{
   const value=values[m.key],x=left+slot*i+slot/2;
   if(Number.isFinite(value)){
     const level=Math.max(0,Math.min(100,value/m.max*100));const bh=plotH*level/100;
     add('rect',{x:x-barW/2,y:top+plotH-bh,width:barW,height:bh,rx:7,fill:'#23834a'});
     add('text',{x,y:Math.max(15,top+plotH-bh-9),'text-anchor':'middle',fill:'#1c6238','font-size':13,'font-weight':700},`${Math.round(level)}%`);
     add('text',{x,y:h-61,'text-anchor':'middle',fill:'#243a2b','font-size':12,'font-weight':600},m.label);
     add('text',{x,y:h-37,'text-anchor':'middle',fill:'#52695a','font-size':13},`${num(value)} ${m.unit}`);
   }else{
     add('text',{x,y:top+plotH-8,'text-anchor':'middle',fill:'#87948b','font-size':13},'—');
     add('text',{x,y:h-61,'text-anchor':'middle',fill:'#243a2b','font-size':12,'font-weight':600},m.label);
     add('text',{x,y:h-37,'text-anchor':'middle',fill:'#87948b','font-size':13},`— ${m.unit}`);
   }
 });
 add('text',{x:14,y:top+8,fill:'#52695a','font-size':12},'Mức độ');
 host.replaceChildren(svg);
 $('summaryStatus').textContent=`Trung bình trong ${data.hours} giờ · ${num(data.samples)} mẫu · thang quy đổi riêng cho từng thông số.`;
 $('overviewLatest').textContent=data.latest?'Mẫu mới nhất: '+fmt.format(data.latest*1000):'Chưa có dữ liệu';
}
function draw(data){const [name,unit]=metrics[data.metric];for(const k of ['avg','min','max'])$(k).textContent=num(data.stats[k])+(Number.isFinite(data.stats[k])?' '+unit:'');$('count').textContent=num(data.stats.n);$('latest').textContent=data.latest?'Mẫu mới nhất: '+fmt.format(data.latest*1000):'Chưa có dữ liệu';
 const p=data.points.filter(v=>Number.isFinite(v.avg));$('resolution').textContent=`Giãn cách điểm nhỏ nhất: ${data.step} phút · hiện đủ ${num(p.length)} mẫu · rê chuột/chạm vào biểu đồ để xem từng mẫu · tự làm mới mỗi 3 phút.`;
 if(!p.length){$('chart').textContent='Không có mẫu hợp lệ trong khoảng thời gian này.';return;}const {svg,add}=makeSvg(800,320);let lo=data.stats.min,hi=data.stats.max;const pad=Math.max((hi-lo)*.08,Math.abs(hi)*.01,.1);lo-=pad;hi+=pad;const x=t=>65+(Math.max(data.start,Math.min(data.end,t))-data.start)/(data.end-data.start)*715,y=v=>260-(v-lo)/(hi-lo)*235;for(let i=0;i<=5;i++){const v=lo+(hi-lo)*i/5;add('line',{x1:65,x2:780,y1:y(v),y2:y(v),stroke:'#dce9df'});add('text',{x:58,y:y(v)+4,'text-anchor':'end',fill:'#52695a','font-size':12},num(v));}for(let i=0;i<=4;i++){const t=data.start+(data.end-data.start)*i/4;add('text',{x:x(t),y:285,'text-anchor':i===0?'start':i===4?'end':'middle',fill:'#52695a','font-size':12},fmt.format(t*1000));}
 // Every stored sample is one vertex. Join samples up to 5 minutes apart so a missed minute does not break the line.
 const gap=Math.max(data.step*60*5,300),dots=p.length<=1500,r=p.length<=300?2.5:1.4;let path='',prev=null;
 for(let i=0;i<p.length;i++){const v=p[i],same=prev!==null&&v.t-prev<=gap,next=p[i+1],alone=!same&&!(next&&next.t-v.t<=gap);path+=(same?' L':' M')+x(v.t).toFixed(2)+' '+y(v.avg).toFixed(2);prev=v.t;if(dots||alone)add('circle',{cx:x(v.t),cy:y(v.avg),r:alone?2.2:r,fill:'#176f39'});}
 add('path',{d:path,fill:'none',stroke:'#176f39','stroke-width':p.length>2000?1.4:2,'stroke-linejoin':'round'});
 // Hover/touch: show the nearest single sample.
 const guide=add('line',{x1:0,x2:0,y1:25,y2:260,stroke:'#87948b','stroke-dasharray':'3 3',visibility:'hidden'}),mark=add('circle',{r:4.5,fill:'#fff',stroke:'#176f39','stroke-width':2.5,visibility:'hidden'}),box=add('rect',{rx:6,height:24,fill:'#243a2b',opacity:.92,visibility:'hidden'}),label=add('text',{fill:'#fff','font-size':12,visibility:'hidden'});
 const hit=add('rect',{x:65,y:20,width:715,height:245,fill:'transparent',style:'cursor:crosshair'});
 const hide=()=>{for(const el of [guide,mark,box,label])el.setAttribute('visibility','hidden');};
 const show=ev=>{const pt=ev.touches?ev.touches[0]:ev,rc=svg.getBoundingClientRect();if(!rc.width)return;const sx=(pt.clientX-rc.left)/rc.width*800,t=data.start+(sx-65)/715*(data.end-data.start);let a=0,b=p.length-1;while(b-a>1){const m=(a+b)>>1;if(p[m].t<t)a=m;else b=m;}const v=Math.abs(p[a].t-t)<=Math.abs(p[b].t-t)?p[a]:p[b],cx=x(v.t),cy=y(v.avg);
  guide.setAttribute('x1',cx);guide.setAttribute('x2',cx);mark.setAttribute('cx',cx);mark.setAttribute('cy',cy);label.textContent=fmt.format(v.t*1000)+' · '+num(v.avg)+' '+unit;const w=label.textContent.length*6.6+16,bx=Math.min(780-w,Math.max(65,cx-w/2)),by=cy-40<22?cy+14:cy-40;box.setAttribute('x',bx);box.setAttribute('y',by);box.setAttribute('width',w);label.setAttribute('x',bx+8);label.setAttribute('y',by+16);for(const el of [guide,mark,box,label])el.setAttribute('visibility','visible');};
 hit.addEventListener('mousemove',show);hit.addEventListener('mouseleave',hide);hit.addEventListener('touchstart',show,{passive:true});hit.addEventListener('touchmove',show,{passive:true});
 $('chart').replaceChildren(svg);}
function baseParams(){return new URLSearchParams({username:session.user,hours:$('hours').value});}
function detailParams(){const p=baseParams();p.set('metric',$('metric').value);p.set('step','1');return p;}
async function load(){if(!active||!session)return;const token=key();const id=++generation;controller?.abort();const c=new AbortController();controller=c;const t=setTimeout(()=>c.abort(),15000);try{const headers=token?{Authorization:'Bearer '+token}:{},[detailRes,summaryRes]=await Promise.all([fetch('/api/history?'+detailParams(),{headers,cache:'no-store',signal:c.signal}),fetch('/api/history/summary?'+baseParams(),{headers,cache:'no-store',signal:c.signal})]);const [detail,summary]=await Promise.all([detailRes.json(),summaryRes.json()]);if(id!==generation||!active)return;if(!detailRes.ok||!detail.ok)throw Error(detail.error||'Lỗi tải biểu đồ chi tiết.');if(!summaryRes.ok||!summary.ok)throw Error(summary.error||'Lỗi tải biểu đồ tổng quan.');draw(detail);drawSummary(summary);$('status').textContent='Đã kết nối · '+session.user;}catch(e){if(id!==generation)return;clear();$('status').textContent='Không tải được lịch sử: '+e.message;}finally{clearTimeout(t);if(controller===c)controller=null;}}
function connect(user){clear();session={user};disconnected=false;buttons();load();schedule();}
function view(page){active=page==='history';if(!active){cancel();schedule();return;}if(!session){if(!$('user').value)$('user').value=mqttUser();const user=$('user').value.trim();if(!disconnected&&validUser(user)){connect(user);return;}clear();buttons();$('status').textContent='Chọn nhà kính và bấm Kết nối để xem lịch sử.';}else load();schedule();}
function init(){if(!$('auth'))return;
 $('user').value='greensync';$('user').readOnly=true;
 $('auth').addEventListener('submit',async e=>{e.preventDefault();const user=$('user').value.trim();if(!validUser(user)){$('status').textContent='Username MQTT không hợp lệ.';return;}if(!await window.GreenSyncMonitor?.ensureSession()){ $('status').textContent='Chưa kết nối quyền giám sát.';return;}connect(user);});
 $('logout').onclick=()=>{session=null;disconnected=true;clear();buttons();schedule();$('status').textContent='Đã ngắt xem lịch sử (giữ nguyên quyền giám sát và ghi mẫu).';};
 $('user').addEventListener('input',()=>{session=null;clear();buttons();schedule();$('status').textContent='Username được cố định là greensync.';});
 $('hours').onchange=load;$('metric').onchange=load;$('reload').onclick=load;
 $('export').onclick=async()=>{if(!session||!active)return;const s=session,token=key();try{const r=await fetch('/api/history/export?'+detailParams(),{headers:token?{Authorization:'Bearer '+token}:{},cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);const b=await r.blob();if(session!==s||!active)return;const u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='greensync-history.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}catch(e){$('status').textContent='Xuất CSV thất bại: '+e.message;}};
 window.addEventListener('greensync:view-changed',e=>view(e.detail?.page));window.addEventListener('pagehide',()=>{active=false;cancel();schedule();});buttons();view(location.hash==='#history'?'history':'overview');
}
document.addEventListener('DOMContentLoaded',init);
})();
