/* Mạch YOLO UNO thứ hai: cảm biến đất 4 trong 1 và mực nước bồn (kênh V26, chỉ nhận).
   Khung này ẩn cho tới khi trình duyệt nhận được gói dữ liệu đầu tiên. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else{root.GreenSyncBoard2=api;if(typeof document!=='undefined')api.mount(document)}
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const STALE_MS=20000,SEEN='gs-board2-seen';
 const LIMITS={ph:[3,9],ec:[0,20000],moisture:[0,100],temperature:[-40,80]};
 function parse(text){
  let d;try{d=JSON.parse(text)}catch(_){return null}
  if(!d||d.protocol!=='GS2'||typeof d.boot!=='string'||!d.soil||typeof d.soil!=='object')return null;
  const soil={};
  for(const [k,[lo,hi]] of Object.entries(LIMITS)){const v=d.soil[k];soil[k]=typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi?v:null}
  return {soil,water:typeof d.water==='boolean'?d.water:null};
 }
 const num=(v,digits)=>v===null?'--':v.toLocaleString('vi-VN',{maximumFractionDigits:digits,minimumFractionDigits:digits});
 function view(data,age){
  const live=!!data&&age<=STALE_MS,d=live?data:{soil:{ph:null,ec:null,moisture:null,temperature:null},water:null};
  const none=live?'Chưa đọc được cảm biến':'Mất tín hiệu mạch 2';
  const cell=(v,digits,ok)=>({value:num(v,digits),status:v===null?none:ok});
  return {
   ph:cell(d.soil.ph,1,'SEN0604 · dữ liệu đo'),ec:cell(d.soil.ec,0,'SEN0604 · dữ liệu đo'),
   moisture:cell(d.soil.moisture,1,'SEN0604 · dữ liệu đo'),temperature:cell(d.soil.temperature,1,'SEN0604 · dữ liệu đo'),
   water:{value:d.water===null?'--':d.water?'Còn nước':'Sắp hết',status:d.water===null?none:d.water?'Nước trên vạch cảm biến':'Nước dưới vạch, cần châm thêm'}
  };
 }
 let doc=null,last=null,at=0;
 function render(){
  if(!doc)return;
  const box=doc.getElementById('board2Panel');if(!box)return;
  let seen=!!last;try{seen=seen||localStorage.getItem(SEEN)==='1'}catch(_){}
  box.hidden=!seen;if(!seen)return;
  const v=view(last,Date.now()-at);
  for(const [k,c] of Object.entries(v)){
   const a=doc.getElementById('board2-'+k),b=doc.getElementById('board2-'+k+'-status');
   if(a&&a.textContent!==c.value)a.textContent=c.value;
   if(b&&b.textContent!==c.status)b.textContent=c.status;
  }
 }
 function receive(text){
  const data=parse(text);if(!data)return null;
  last=data;at=Date.now();try{localStorage.setItem(SEEN,'1')}catch(_){}
  render();return data;
 }
 function mount(d){doc=d;const go=()=>{render();setInterval(render,2000)};d.readyState==='loading'?d.addEventListener('DOMContentLoaded',go):go()}
 return {parse,view,receive,mount,STALE_MS};
});
