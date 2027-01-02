// Nhật ký sinh trưởng cây trồng: cấu hình khung đo, số đo từng ảnh và ảnh thu nhỏ (Netlify Blobs).
// Đọc là công khai để xem biểu đồ; mọi thay đổi cần mã ghép nối. Không điều khiển relay.
import {auth,body} from './monitor.js';
import {modelURL,DEFAULT_MODEL as OLD_STAGE_MODEL} from './model-schema.js';
import Growth from '../../site/growth-core.js';
export const MAX_RECORDS=1000,MAX_IMAGE=80000;
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
const fail=(error,status=400)=>json({ok:false,error},status);
const num=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const STAGE_MODEL='/models/sinh-truong/';// thay mô hình SINH_TRUONG_PROTO cũ, vốn nhận nhầm nền thành cây
const defaults=()=>({...Growth.DEFAULT_CONFIG,stageModel:STAGE_MODEL});
const current=c=>!c?defaults():c.stageModel===OLD_STAGE_MODEL?{...c,stageModel:STAGE_MODEL}:c;
export function validConfig(v){
  if(!v||!(v.plantedOn===null||Growth.isDate(v.plantedOn))||!Growth.validRoi(v.roi)||!(v.cmWidth===null||num(v.cmWidth,1,1000))||!Object.hasOwn(Growth.SENS,v.sens))return null;
  const stageModel=v.stageModel===null?null:modelURL(v.stageModel);if(v.stageModel!==null&&!stageModel)return null;
  return {plantedOn:v.plantedOn,roi:v.roi.map(x=>Math.round(x*10000)/10000),cmWidth:v.cmWidth,sens:v.sens,stageModel};
}
export function validRecord(v,now){
  if(!v||!num(v.t,Date.UTC(2020,0,1),now+600000)||!num(v.coverage,0.01,100)||!(v.areaCm2===null||num(v.areaCm2,0,1e6))||!(v.spanCm===null||num(v.spanCm,0,1000))||!['camera','upload'].includes(v.source))return null;
  const guess=g=>g===null||g===undefined?null:text(g.label,120)&&num(g.confidence,0,100)?{label:g.label,confidence:Math.round(g.confidence*10)/10}:false;
  const stage=guess(v.stage),disease=guess(v.disease);if(stage===false||disease===false)return null;
  return {t:Math.round(v.t),coverage:v.coverage,areaCm2:v.areaCm2,spanCm:v.spanCm,source:v.source,stage,disease};
}
export async function handleGrowth(req,env){
  const st=env.GROWTH;if(!st)return fail('Kho sinh trưởng chưa sẵn sàng.',503);
  const isCrop=c=>typeof c==='string'&&Object.hasOwn(Growth.CROPS,c);
  const u=new URL(req.url),path=u.pathname.replace(/^\/api\/growth\/?/,'');
  try{
    if(req.method==='GET'){
      if(path===''){
        const crop=u.searchParams.get('crop');if(!isCrop(crop))return fail('Chưa chọn loại cây hợp lệ.');
        return json({ok:true,crop,config:current(await st.get(crop+'/config')),records:await st.get(crop+'/records')||[]});
      }
      if(path==='image'){
        const id=u.searchParams.get('id')||'';if(!/^[0-9a-f-]{36}$/.test(id))return fail('Mã ảnh không hợp lệ.');
        const row=await st.get('image/'+id);if(!row)return fail('Không tìm thấy ảnh.',404);
        return new Response(Buffer.from(row.jpeg,'base64'),{headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
      }
      return fail('Không tìm thấy endpoint.',404);
    }
    if(req.method!=='POST')return fail('Phương thức không hỗ trợ.',405);
    if(!auth(req,env))return fail('Mã ghép nối không hợp lệ.',401);
    let v;try{v=await body(req);}catch{return fail('Dữ liệu không hợp lệ hoặc quá lớn.');}
    if(!isCrop(v.crop))return fail('Chưa chọn loại cây hợp lệ.');
    const configKey=v.crop+'/config',recordsKey=v.crop+'/records';
    if(path==='config'){
      const next=validConfig(v);if(!next)return fail('Cài đặt theo dõi không hợp lệ.');
      const old=await st.get(configKey)||defaults();
      // Đổi khung đo, tỉ lệ hoặc độ nhạy thì số đo cũ không so sánh được nữa: mở đợt theo dõi mới.
      const same=JSON.stringify([old.roi,old.cmWidth,old.sens])===JSON.stringify([next.roi,next.cmWidth,next.sens]);
      const used=(await st.get(recordsKey)||[]).some(r=>r.setup===old.setup);
      const config={...next,setup:old.setup+((v.newSeries===true||!same)&&used?1:0)};
      await st.set(configKey,config);return json({ok:true,config});
    }
    if(path==='record'){
      const row=validRecord(v,Date.now());if(!row)return fail('Số đo không hợp lệ.');
      if(typeof v.image!=='string'||v.image.length>MAX_IMAGE||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v.image))return fail('Ảnh phải là JPEG nhỏ hơn 80 KB.');
      const config=await st.get(configKey)||defaults();
      if(v.setup!==config.setup)return fail('Cài đặt theo dõi đã thay đổi. Tải lại trang rồi chụp lại.',409);
      const records=await st.get(recordsKey)||[];
      if(records.length>=MAX_RECORDS)return fail(`Nhật ký đã đủ ${MAX_RECORDS} ảnh. Tải CSV về rồi xóa bớt.`,409);
      const record={id:crypto.randomUUID(),setup:config.setup,...row};
      await st.set('image/'+record.id,{jpeg:v.image});
      records.push(record);records.sort((a,b)=>a.t-b.t);await st.set(recordsKey,records);
      return json({ok:true,record},201);
    }
    if(path==='delete'){
      const records=await st.get(recordsKey)||[],left=records.filter(r=>r.id!==v.id);
      if(left.length===records.length)return fail('Không tìm thấy ảnh.',404);
      await st.set(recordsKey,left);await st.del('image/'+v.id);return json({ok:true});
    }
    return fail('Không tìm thấy endpoint.',404);
  }catch(e){console.warn('Growth store unavailable:',String(e).slice(0,100));return fail('Kho sinh trưởng tạm thời chưa khả dụng.',503);}
}
