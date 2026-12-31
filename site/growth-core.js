/* GreenSync · đo sinh trưởng từ ảnh. Chỉ tính toán, không đụng mạng, không điều khiển relay.
   Cách đo: tách điểm ảnh màu lá bằng không gian màu CIE Lab, đếm diện tích lá nhìn từ trên xuống. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.GSGrowth=api;})(typeof self!=='undefined'?self:globalThis,()=>{'use strict';
const SENS={low:12,normal:8,high:5};// ngưỡng "độ xanh": càng nhỏ càng dễ nhận là lá
const DAY=86400000,TZ=7*3600000;// giờ Việt Nam
// Mỗi loại cây có cài đặt, khung đo và nhật ký riêng.
const CROPS=Object.freeze({'cai-xanh':'Cải xanh','bap-cai':'Bắp cải'});
const DEFAULT_CONFIG=Object.freeze({plantedOn:null,roi:[0,0,1,1],cmWidth:null,sens:'normal',setup:0});
const lin=new Float32Array(256);for(let i=0;i<256;i++){const c=i/255;lin[i]=c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}
const f=t=>t>.008856?Math.cbrt(t):7.787*t+16/116;
function lab(r,g,b){
  const R=lin[r],G=lin[g],B=lin[b];
  const x=f((.4124*R+.3576*G+.1805*B)/.95047),y=f(.2126*R+.7152*G+.0722*B),z=f((.0193*R+.1192*G+.9505*B)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}
const round=(v,n)=>Math.round(v*10**n)/10**n;
const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function validRoi(r){return Array.isArray(r)&&r.length===4&&r.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)&&r[2]>=.05&&r[3]>=.05&&r[0]+r[2]<=1.0001&&r[1]+r[3]<=1.0001;}
/* image: {data:RGBA, width, height}. Trả về số đo và mặt nạ lá (1 = lá) theo kích thước ảnh. */
function measure(image,config=DEFAULT_CONFIG){
  const {data,width:w,height:h}=image,roi=validRoi(config.roi)?config.roi:[0,0,1,1],limit=-(SENS[config.sens]||SENS.normal);
  const x0=Math.floor(roi[0]*w),y0=Math.floor(roi[1]*h),x1=Math.min(w,Math.max(x0+1,Math.round((roi[0]+roi[2])*w))),y1=Math.min(h,Math.max(y0+1,Math.round((roi[1]+roi[3])*h)));
  const mask=new Uint8Array(w*h),total=(x1-x0)*(y1-y0);let light=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=y*w+x,[L,a,b]=lab(data[i*4],data[i*4+1],data[i*4+2]);light+=L;
    if(L>12&&a<limit&&b>-14)mask[i]=1;
  }
  // Bỏ các đốm nhỏ (nhiễu, rêu, vụn lá).
  const minSize=Math.max(20,total*.0005),stack=new Int32Array(total),seen=new Uint8Array(w*h);
  let area=0,minX=w,maxX=-1,minY=h,maxY=-1;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const start=y*w+x;if(!mask[start]||seen[start])continue;
    let head=0,tail=0,bx0=w,bx1=0,by0=h,by1=0;stack[tail++]=start;seen[start]=1;
    while(head<tail){const p=stack[head++],px=p%w,py=(p-px)/w;
      if(px<bx0)bx0=px;if(px>bx1)bx1=px;if(py<by0)by0=py;if(py>by1)by1=py;
      if(px>x0&&mask[p-1]&&!seen[p-1]){seen[p-1]=1;stack[tail++]=p-1;}
      if(px<x1-1&&mask[p+1]&&!seen[p+1]){seen[p+1]=1;stack[tail++]=p+1;}
      if(py>y0&&mask[p-w]&&!seen[p-w]){seen[p-w]=1;stack[tail++]=p-w;}
      if(py<y1-1&&mask[p+w]&&!seen[p+w]){seen[p+w]=1;stack[tail++]=p+w;}
    }
    if(tail<minSize){for(let k=0;k<tail;k++)mask[stack[k]]=0;continue;}
    area+=tail;minX=Math.min(minX,bx0);maxX=Math.max(maxX,bx1);minY=Math.min(minY,by0);maxY=Math.max(maxY,by1);
  }
  const cm=config.cmWidth>0?config.cmWidth/w:null;
  return {mask,coverage:round(area/total*100,2),brightness:round(light/total,1),
    areaCm2:cm?round(area*cm*cm,1):null,spanCm:cm&&area?round(Math.max(maxX-minX+1,maxY-minY+1)*cm,1):null};
}
// Ảnh quá tối hoặc cháy sáng cho số đo sai nên không lưu.
function problem(m){return m.brightness<18?'Ảnh quá tối, chưa đo được. Hãy chụp ban ngày hoặc bật đèn trắng.':m.brightness>93?'Ảnh bị cháy sáng, chưa đo được.':m.coverage<=0?'Không thấy lá xanh trong khung đo. Kiểm tra lại vị trí khung và camera.':null;}
const median=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):null;};
const dayOf=t=>new Date(t+TZ).toISOString().slice(0,10);
// Gộp nhiều ảnh trong một ngày thành một điểm (trung vị) để bớt nhiễu do nắng và lá cụp/xòe.
function daily(records){
  const g=new Map();for(const r of records){const d=dayOf(r.t);if(!g.has(d))g.set(d,[]);g.get(d).push(r);}
  const med=(rs,k)=>{const v=rs.map(r=>r[k]).filter(x=>typeof x==='number');return v.length?round(median(v),2):null;};
  return [...g].sort((a,b)=>a[0]<b[0]?-1:1).map(([day,rs])=>({day,n:rs.length,coverage:med(rs,'coverage'),areaCm2:med(rs,'areaCm2'),spanCm:med(rs,'spanCm')}));
}
const daysBetween=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
/* So ngày mới nhất với ngày gần nhất cách ít nhất 3 ngày. Diện tích dùng cm² nếu cả hai ngày đều có. */
function trend(days){
  const last=days.at(-1);if(!last)return {state:'none'};
  const base=[...days].reverse().find(d=>daysBetween(d.day,last.day)>=3);if(!base||!base.coverage)return {state:'wait'};
  const key=base.areaCm2&&last.areaCm2!=null?'areaCm2':'coverage',days_=daysBetween(base.day,last.day),change=(last[key]/base[key]-1)*100;
  const rgr=last[key]>0?Math.log(last[key]/base[key])/days_*100:null;// tốc độ tăng tương đối, %/ngày
  return {state:change>=3?'growing':change<=-5?'shrinking':'stalled',change:round(change,1),days:days_,rgr:rgr===null?null:round(rgr,1),from:base.day};
}
// Giờ tự chụp mỗi ngày. Trả về mốc giờ đang đến lượt mà chưa có ảnh camera, hoặc null.
const SLOTS={0:[],1:[8],2:[8,15],4:[7,10,13,16]};
function dueSlot(times,records,now){
  const midnight=Math.floor((now+TZ)/DAY)*DAY-TZ;
  for(const h of SLOTS[times]||[]){const from=midnight+h*3600000;if(now>=from&&now<from+2*3600000&&!records.some(r=>r.source==='camera'&&r.t>=from&&r.t<=now))return h;}
  return null;
}
return {CROPS,SLOTS,dueSlot,SENS,DEFAULT_CONFIG,lab,measure,problem,median,dayOf,daily,daysBetween,trend,validRoi,isDate};
});
