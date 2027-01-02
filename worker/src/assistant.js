// Trợ lý AI xử lý bệnh: Claude viết lời khuyên từ cẩm nang, số đo cảm biến và nhật ký sinh trưởng.
// Trên Netlify, AI Gateway tự cấp ANTHROPIC_API_KEY và ANTHROPIC_BASE_URL nên không cần khóa riêng.
// Đọc là công khai; gọi AI cần mã ghép nối. Không điều khiển relay.
import Anthropic from '@anthropic-ai/sdk';
import {auth,body,handleHistory} from './monitor.js';
import Growth from '../../site/growth-core.js';
import Guide from '../../site/assistant-core.js';
// Haiku 5.5: gói Netlify miễn phí chỉ có 300 credit/tháng và hết credit thì cả website bị tạm dừng.
export const DEFAULT_MODEL='claude-haiku-5-5',DAILY_LIMIT=30,AUTO_LIMIT=20,FRESH=12*3600000,RETRY=3600000,MAX_QUESTION=400,MAX_TURNS=6;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(error,status=400)=>json({ok:false,error},status);
const ready=()=>!!process.env.ANTHROPIC_API_KEY;
export const SYSTEM=`Bạn là trợ lý chăm cây của GreenSync, một nhà kính mô hình (60 × 50 × 60 cm) ở Cà Mau trồng cải xanh và bắp cải. Người đọc là nông dân trồng rau và học sinh. Nhà kính có quạt, đèn, bơm nước, mái đóng mở và bơm thuốc chỉ bật bằng tay.

Viết tiếng Việt, xưng "mình", gọi "bạn". Dùng câu ngắn, từ ngữ quen thuộc với nhà nông. Chỉ viết chữ thường, không dùng Markdown. Khi liệt kê việc, mỗi việc một dòng, bắt đầu bằng "- ".

Cẩm nang và số đo nằm trong thẻ <du_lieu>. Dựa vào đó để trả lời. Số nào không có thì nói là chưa có, đừng tự đặt ra số đo.

- Camera có thể nhận nhầm, nhất là giữa thối đen, sương mai và đốm lá. Hãy nhắc so dấu hiệu trên lá thật trước khi làm việc khó đảo ngược như nhổ cây.
- Ưu tiên cách thủ công, vệ sinh, thông gió, cách tưới và chế phẩm sinh học.
- Không nêu tên hoặc liều thuốc hóa học. Nếu cần thuốc, khuyên hỏi cán bộ khuyến nông và để người lớn pha, phun theo nhãn.
- Bạn không điều khiển được thiết bị. Nói "hãy bật quạt", đừng nói là đã bật.
- Chỉ trả lời về chăm cây, sâu bệnh và nhà kính GreenSync. Câu hỏi ngoài chủ đề thì từ chối trong một câu.`;
const ADVICE='Camera vừa phát hiện vấn đề nêu trong dữ liệu. Hãy viết tối đa 170 từ: một câu nhận định có dùng số đo nhà kính nếu có; rồi dòng "Phương án 1, bệnh còn nhẹ:" và 2 đến 3 việc; rồi dòng "Phương án 2, bệnh đã lan:" và 2 đến 3 việc; rồi một câu nói khi nào kiểm tra lại.';
const GROWTH_ADVICE='Người trồng muốn tư vấn theo sự phát triển của cây, theo tình trạng nêu trong dữ liệu. Hãy viết tối đa 170 từ: một câu nhận định dựa trên tốc độ lớn, tuổi cây và số đo nhà kính nếu có; rồi dòng "Phương án 1:" là cách nên thử trước với 2 đến 3 việc; rồi dòng "Phương án 2:" là cách làm nếu sau vài ngày chưa cải thiện, hoặc cách thu hoạch nếu cây đang tốt; rồi một câu nói khi nào đo lại. Nếu giai đoạn cây chưa rõ thì nói người trồng tự nhìn cây để xác định.';
// Số đo thật của nhà kính để lời khuyên không chung chung; thiếu phần nào thì bỏ phần đó.
async function facts(env,crop,key,confidence){
  const g=key?Guide.ALL[key]:null,out={cay:Growth.CROPS[crop]};
  if(g)Object.assign(out,{van_de:g.name,do_tin_cay_phan_tram:confidence,cam_nang:{nguyen_nhan:g.cause,dau_hieu:g.look,lam_ngay:g.now,phuong_an:g.plans.map(([khi,lam])=>({khi,lam})),phong_ngua:g.prevent,...(Guide.GUIDE[key]?{thuoc:Guide.CHEMICAL}:{})}});
  else out.cam_nang=Object.values(Guide.ALL).map(x=>({van_de:x.name,dau_hieu:x.look,lam_ngay:x.now,phong_ngua:x.prevent}));
  out.viec_theo_giai_doan=Object.fromEntries(Object.values(Guide.STAGES).map(s=>[s.name,s.care[crop]]));
  try{const s=await(await handleHistory(new Request('https://x/api/history/summary?username=greensync&hours=12'),env)).json(),r=v=>v===null?null:Math.round(v*10)/10;
    if(s.samples)out.trung_binh_12_gio={nhiet_do_C:r(s.averages.temperature),do_am_khong_khi_phan_tram:r(s.averages.humidity),do_am_dat_phan_tram:r(s.averages.soilOne),anh_sang_lux:r(s.averages.lightLux)};}catch{}
  try{const c=await env.GROWTH.get(crop+'/config'),rows=(await env.GROWTH.get(crop+'/records')||[]).filter(x=>x.setup===(c?.setup??0)),days=Growth.daily(rows),t=Growth.trend(days),last=days.at(-1);
    if(c?.plantedOn)out.tuoi_cay_ngay=Growth.daysBetween(c.plantedOn,Growth.dayOf(Date.now()));if(t.rgr!=null)Object.assign(out,{toc_do_lon_phan_tram_moi_ngay:t.rgr,thay_doi_dien_tich_la_phan_tram:t.change,so_ngay_so_sanh:t.days});
    if(last){out.ngay_do_gan_nhat=last.day;if(last.areaCm2!==null)out.dien_tich_la_cm2=last.areaCm2;}
    const s=rows.findLast(x=>x.stage)?.stage,k=s&&Guide.stageKey(s.label);if(s?.confidence>=70&&Guide.STAGES[k])out.giai_doan_AI_doan={ten:Guide.STAGES[k].name,luu_y:'AI đoán giai đoạn hay sai, chỉ tham khảo'};}catch{}
  return out;
}
async function ask(env,messages){
  const client=new Anthropic({timeout:22000,maxRetries:0});
  const res=await client.messages.create({model:env.ASSISTANT_MODEL||DEFAULT_MODEL,max_tokens:3000,output_config:{effort:'low'},system:SYSTEM,messages});
  const text=res.content.filter(b=>b.type==='text').map(b=>b.text).join('').trim();
  if(res.stop_reason!=='end_turn'||!text)throw Object.assign(Error('stop '+res.stop_reason),{empty:true});
  return text;
}
// Lời khuyên cho một vấn đề. Dùng lại bản đã viết trong 12 giờ để camera báo lặp không tốn lượt.
// auto: tự gọi khi phát hiện bệnh; mỗi vấn đề tối đa một lần mỗi giờ, và chừa 10 lượt mỗi ngày cho người trồng tự hỏi.
const ERRORS={limit:['Trợ lý AI đã hết lượt hôm nay. Bạn vẫn dùng được cẩm nang xử lý bên cạnh.',429],off:['Trợ lý AI chưa bật trên máy chủ. Bạn vẫn dùng được cẩm nang xử lý bên cạnh.',503]};
async function spend(st,auto){
  const day=Growth.dayOf(Date.now()),u=await st.get('usage'),now=u?.day===day?{day,n:u.n,auto:u.auto||0}:{day,n:0,auto:0};
  if(now.n>=DAILY_LIMIT||auto&&now.auto>=AUTO_LIMIT)return false;
  now.n++;if(auto)now.auto++;await st.set('usage',now);return true;// đếm trước khi gọi, lượt lỗi cũng tính
}
const prompt=async(env,crop,problem,confidence)=>`<du_lieu>\n${JSON.stringify(await facts(env,crop,problem,confidence),null,1)}\n</du_lieu>`;
async function advise(env,crop,problem,{confidence=null,fresh=false,auto=false}={}){
  const st=env.ASSISTANT,slot=`advice/${crop}/${problem}`,mark=`tried/${crop}/${problem}`;
  if(!fresh){const old=await st.get(slot);if(old&&Date.now()-old.t<FRESH)return {advice:old};}
  if(!ready())return {error:ERRORS.off};
  if(auto){const age=Date.now()-(await st.get(mark)||0);if(age<RETRY)return {advice:null,pending:age<30000};}
  if(!await spend(st,auto))return {error:ERRORS.limit};
  await st.set(mark,Date.now());
  const text=await ask(env,[{role:'user',content:await prompt(env,crop,problem,confidence)+'\n\n'+(Guide.GUIDE[problem]?ADVICE:GROWTH_ADVICE)}]);
  const advice={text,t:Date.now(),confidence};await st.set(slot,advice);return {advice};
}
// Cảnh báo bệnh gọi hàm này để gửi kèm cách xử lý. Lỗi hoặc hết lượt thì trả chuỗi rỗng, cảnh báo vẫn gửi bình thường.
export async function alertAdvice(env,crop,label,confidence,wait=2000){
  try{
    const problem=Guide.find(label);if(!env.ASSISTANT||!Guide.GUIDE[problem])return '';
    const own=typeof crop==='string'&&Object.hasOwn(Growth.CROPS,crop)?crop:'cai-xanh';
    let r=await advise(env,own,problem,{confidence:Number.isFinite(confidence)?Math.round(confidence):null,auto:true});
    // Trang web có thể vừa gọi AI cho cùng bệnh này; chờ bản đó thay vì gọi thêm lượt.
    for(let i=0;i<12&&r.pending;i++){await new Promise(f=>setTimeout(f,wait));const a=await env.ASSISTANT.get(`advice/${own}/${problem}`);if(a&&Date.now()-a.t<FRESH)r={advice:a};}
    return r.advice?r.advice.text.slice(0,1500):'';
  }catch(e){console.warn('Alert advice failed:',e?.status||'',String(e?.message||e).slice(0,160));return '';}
}
const validTurns=v=>Array.isArray(v)&&v.length<=MAX_TURNS&&v.length%2===0&&v.every((m,i)=>m&&m.role===(i%2?'assistant':'user')&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=3000);
export async function handleAssistant(req,env){
  const st=env.ASSISTANT;if(!st)return fail('Trợ lý chưa sẵn sàng.',503);
  const isCrop=c=>typeof c==='string'&&Object.hasOwn(Growth.CROPS,c),isKey=k=>typeof k==='string'&&Object.hasOwn(Guide.ALL,k);
  try{
    if(req.method==='GET'){
      const u=new URL(req.url),crop=u.searchParams.get('crop'),key=u.searchParams.get('problem');
      if(!isCrop(crop)||!isKey(key))return fail('Chưa chọn cây hoặc vấn đề hợp lệ.');
      return json({ok:true,ready:ready(),advice:await st.get(`advice/${crop}/${key}`)||null});
    }
    if(req.method!=='POST')return fail('Phương thức không hỗ trợ.',405);
    if(!auth(req,env))return fail('Mã ghép nối không hợp lệ.',401);
    let v;try{v=await body(req,30000);}catch{return fail('Dữ liệu không hợp lệ hoặc quá lớn.');}
    const {crop,problem=null,question=null,turns=[]}=v;
    if(!isCrop(crop)||!(problem===null||isKey(problem)))return fail('Chưa chọn cây hoặc vấn đề hợp lệ.');
    const confidence=typeof v.confidence==='number'&&v.confidence>=0&&v.confidence<=100?Math.round(v.confidence):null;
    if(question===null?!problem:typeof question!=='string'||!question.trim()||question.length>MAX_QUESTION)return fail(`Câu hỏi cần từ 1 đến ${MAX_QUESTION} ký tự.`);
    if(!validTurns(turns))return fail('Nội dung trò chuyện không hợp lệ.');
    try{
      if(question===null){const r=await advise(env,crop,problem,{confidence,fresh:v.fresh===true,auto:v.auto===true});return r.error?fail(...r.error):json({ok:true,...r});}
      if(!ready())return fail(...ERRORS.off);
      if(!await spend(st,false))return fail(...ERRORS.limit);
      const messages=[...turns.map(m=>({role:m.role,content:m.text})),{role:'user',content:`${await prompt(env,crop,problem,confidence)}\n\nCâu hỏi: ${question.trim()}`}];
      return json({ok:true,answer:await ask(env,messages)});
    }
    catch(e){console.warn('Assistant failed:',e?.status||'',String(e?.message||e).slice(0,160));
      const limited=e instanceof Anthropic.RateLimitError;
      return fail(limited?'Trợ lý AI đang bận. Thử lại sau một phút.':e instanceof Anthropic.AuthenticationError||e instanceof Anthropic.PermissionDeniedError?'Máy chủ chưa được phép dùng AI. Kiểm tra AI Features trên Netlify.':e?.empty?'Trợ lý chưa trả lời được câu này. Thử hỏi cách khác.':'Chưa gọi được trợ lý AI. Thử lại sau ít phút.',limited?429:502);}
  }catch(e){console.warn('Assistant unavailable:',String(e).slice(0,100));return fail('Trợ lý tạm thời chưa khả dụng.',503);}
}
