import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import Guide from '../../site/assistant-core.js';
import {handleAssistant,alertAdvice,DAILY_LIMIT,AUTO_LIMIT,DEFAULT_MODEL} from '../src/assistant.js';
import {GreenSyncMonitor,handleMonitor} from '../src/monitor.js';
const PAIR='assistant-pair-123456';let server,seen,reply;
test.before(async()=>{server=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;seen.push(JSON.parse(b));s.writeHead(reply.status||200,{'Content-Type':'application/json'});s.end(JSON.stringify(reply.body));});await new Promise(r=>server.listen(0,'127.0.0.1',r));});
test.after(()=>{server.close();delete process.env.ANTHROPIC_API_KEY;delete process.env.ANTHROPIC_BASE_URL;});
test.beforeEach(()=>{seen=[];reply=said('- Cắt lá bệnh');process.env.ANTHROPIC_API_KEY='test';process.env.ANTHROPIC_BASE_URL=`http://127.0.0.1:${server.address().port}`;});
const said=(text,stop='end_turn')=>({body:{id:'m',type:'message',role:'assistant',model:DEFAULT_MODEL,stop_reason:stop,content:text?[{type:'text',text}]:[],usage:{input_tokens:1,output_tokens:1}}});
function setup(growth={}){const m=new Map(),st={get:async k=>structuredClone(m.get(k)??null),set:async(k,v)=>{m.set(k,structuredClone(v));}},env={PUSH_PAIRING_CODE:PAIR,ASSISTANT:st,GROWTH:{get:async k=>growth[k]??null}};
  const call=async(data,token=PAIR)=>{const get=typeof data==='string',r=await handleAssistant(new Request('https://x/api/assistant'+(get?data:''),get?{}:{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(data)}),env);return {status:r.status,...await r.json()};};return {m,call};}
const one={crop:'cai-xanh',problem:'suong-mai',confidence:93.4};
test('cẩm nang: khớp đúng 7 nhãn mô hình và tên tiếng Anh',()=>{
  assert.deepEqual(['Khỏe mạnh','Thối đen','Sương mai','Đốm lá','Sâu ăn lá','Ốc sên','Nền'].map(Guide.find),[null,'thoi-den','suong-mai','dom-la','sau-an-la','oc-sen',null]);
  assert.equal(Guide.find('Đốm lá'.normalize('NFD')),'dom-la');assert.equal(Guide.find('Black_Rot'),'thoi-den');assert.equal(Guide.find('Truong_Thanh'),null);assert.equal(Guide.find(null),null);
  for(const [k,g] of Object.entries(Guide.ALL)){assert.ok(g.look&&(g.first||Guide.GROW[k])&&g.now.length>=3&&g.prevent.length>=2&&g.plans.length===2);assert.ok(g.sources.every(([n,u])=>n&&u.startsWith('https://')));}
});
test('lời khuyên: cần mã, gửi cẩm nang và tuổi cây, lưu lại để xem công khai',async()=>{
  const {call}=setup({'cai-xanh/config':{setup:0,plantedOn:'2026-12-01'},'cai-xanh/records':[]});
  assert.equal((await call(one,'wrong-code-12345678xx')).status,401);assert.equal(seen.length,0);
  const r=await call(one);assert.equal(r.advice.text,'- Cắt lá bệnh');assert.equal(r.advice.confidence,93);
  const q=seen[0];assert.equal(q.model,DEFAULT_MODEL);const text=q.messages[0].content;assert.match(text,/"van_de": "Sương mai"/);assert.match(text,/tuoi_cay_ngay/);assert.doesNotMatch(text,/trung_binh_12_gio/);
  await call(one);assert.equal(seen.length,1);await call({...one,fresh:true});assert.equal(seen.length,2);
  const g=await call('?crop=cai-xanh&problem=suong-mai');assert.equal(g.ready,true);assert.equal(g.advice.text,'- Cắt lá bệnh');
  assert.equal((await call('?crop=bap-cai&problem=suong-mai')).advice,null);
});
test('hỏi thêm: giữ lượt trước, từ chối dữ liệu sai',async()=>{
  const {call}=setup(),turns=[{role:'user',text:'a'},{role:'assistant',text:'b'}];
  const r=await call({...one,question:'Ăn được không?',turns});assert.equal(r.answer,'- Cắt lá bệnh');assert.deepEqual(seen[0].messages.map(m=>m.role),['user','assistant','user']);
  for(const bad of [{question:' '},{question:'x'.repeat(401)},{question:'a',turns:[turns[1]]},{question:'a',turns:[{role:'system',text:'x'},turns[1]]},{crop:'lua'},{problem:'toString'},{problem:null}])assert.equal((await call({...one,...bad})).status,400,JSON.stringify(bad));
  assert.equal(seen.length,1);assert.equal((await call({crop:'bap-cai',question:'Tưới mấy lần?'})).status,200);
});
test('giới hạn lượt mỗi ngày, chưa có khóa, AI lỗi hoặc bị cắt ngang',async()=>{
  const {call,m}=setup();
  reply=said('dở dang','max_tokens');assert.equal((await call(one)).status,502);assert.equal(m.has('advice/cai-xanh/suong-mai'),false);
  reply={status:429,body:{type:'error',error:{type:'rate_limit_error',message:'x'}}};assert.equal((await call(one)).status,429);
  reply={status:401,body:{type:'error',error:{type:'authentication_error',message:'x'}}};assert.match((await call(one)).error,/AI Features/);
  assert.equal(m.get('usage').n,3);m.get('usage').n=DAILY_LIMIT;const n=seen.length;assert.equal((await call(one)).status,429);assert.equal(seen.length,n);
  m.get('usage').day='2020-01-01';reply=said('ok');assert.equal((await call(one)).status,200);
  delete process.env.ANTHROPIC_API_KEY;assert.equal((await call({...one,fresh:true})).status,503);assert.equal((await call('?crop=cai-xanh&problem=suong-mai')).ready,false);
});
test('tư vấn sinh trưởng: gửi tốc độ lớn, giai đoạn đủ tin cậy, không kèm phần thuốc',async()=>{
  const day=86400000,rec=(d,a,c)=>({t:Date.now()-d*day,setup:0,coverage:a/10,areaCm2:a,spanCm:9,stage:{label:'Cay con',confidence:c},disease:null});
  for(const [conf,has] of [[88,true],[55,false]]){seen=[];const {call}=setup({'bap-cai/config':{setup:0,plantedOn:null},'bap-cai/records':[rec(4,100,90),rec(0,101,conf)]});
    assert.equal((await call({crop:'bap-cai',problem:'lon-cham'})).status,200);const q=seen[0].messages[0].content;
    assert.match(q,/toc_do_lon_phan_tram_moi_ngay": 0\.2/);assert.match(q,/"dien_tich_la_cm2": 101/);assert.match(q,/sự phát triển của cây/);assert.equal(q.includes('giai_doan_AI_doan'),has);assert.doesNotMatch(q,/"thuoc"/);assert.doesNotMatch(q,/tuoi_cay_ngay/);}
  const {call}=setup();await call({crop:'cai-xanh',problem:'thoi-den'});assert.match(seen.at(-1).messages[0].content,/Phương án 2, bệnh đã lan/);
});
test('tự động: dùng lại bản đã viết, lỗi thì nghỉ một giờ, chừa lượt cho người trồng',async()=>{
  const {call,m}=setup(),auto={...one,auto:true};
  reply={status:500,body:{type:'error',error:{type:'api_error',message:'x'}}};assert.equal((await call(auto)).status,502);
  reply=said('ok');const r=await call(auto);assert.deepEqual([r.status,r.advice,r.pending],[200,null,true]);assert.equal(seen.length,1);
  m.set('tried/cai-xanh/suong-mai',Date.now()-1800000);assert.equal((await call(auto)).pending,false);
  m.set('tried/cai-xanh/suong-mai',Date.now()-3700000);assert.equal((await call(auto)).advice.text,'ok');for(let i=0;i<5;i++)await call(auto);assert.equal(seen.length,2);
  m.get('usage').auto=AUTO_LIMIT;assert.equal((await call({...auto,problem:'dom-la'})).status,429);assert.equal((await call({...one,problem:'dom-la'})).status,200);
});
test('cảnh báo: kèm cách xử lý của AI, chờ bản đang viết, AI lỗi thì trả rỗng',async()=>{
  const m=new Map(),env={ASSISTANT:{get:async k=>structuredClone(m.get(k)??null),set:async(k,v)=>{m.set(k,structuredClone(v));}},GROWTH:{get:async()=>null}};
  assert.equal(await alertAdvice(env,'bap-cai','Thoi den',95.2),'- Cắt lá bệnh');assert.equal(m.get('advice/bap-cai/thoi-den').confidence,95);
  await alertAdvice(env,'bap-cai','Thoi den',95);assert.equal(seen.length,1);assert.equal(await alertAdvice(env,'lua','Khoe manh',95),'');assert.equal(await alertAdvice({},'bap-cai','Thoi den',95),'');
  m.set('tried/cai-xanh/dom-la',Date.now());setTimeout(()=>m.set('advice/cai-xanh/dom-la',{text:'từ trang web',t:Date.now()}),15);assert.equal(await alertAdvice(env,'lua','Dom la',95,10),'từ trang web');assert.equal(seen.length,1);
  reply={status:500,body:{type:'error',error:{type:'api_error',message:'x'}}};assert.equal(await alertAdvice(env,'cai-xanh','Oc sen',95),'');
});
test('camera báo bệnh: tin Zalo kèm cách xử lý, thông báo đẩy gửi ngay, báo lặp không gọi AI thêm',async()=>{
  const st=new Map(),as=new Map(),labels=['Khoe manh','Thoi den'],model={url:'https://teachablemachine.withgoogle.com/models/TEST/',labels,alerts:['Thoi den'],viNames:[null,null],revision:1,version:1,metadataTag:'a'.repeat(64)};
  const env={PUSH_PAIRING_CODE:PAIR,ZALO_BOT_TOKEN:'1234567890123456789:'+'A'.repeat(40),SUBSCRIPTIONS:{},VAPID_PUBLIC_KEY:'a',VAPID_PRIVATE_KEY:'b',VAPID_SUBJECT:'c',GROWTH:{get:async()=>null},ASSISTANT:{get:async k=>as.get(k)??null,set:async(k,v)=>{as.set(k,v);}}};
  const obj=new GreenSyncMonitor({storage:{get:async k=>structuredClone(st.get(k)),put:async(k,v)=>{st.set(k,structuredClone(v));}}},env);env.MONITOR_STATE={idFromName:x=>x,get:()=>obj};
  st.set('monitor',{recipients:{},vision:null,sensor:null,episodes:{},lastAttempts:{},day:'',daily:0,mailDaily:0,weatherSeen:[],candidate:null,model,zalo:{links:{['a'.repeat(32)]:'6ede9afa66b88fe6d6a9'},pending:{},paused:{},seen:[],lastTest:{},day:'',daily:0,replies:0}});
  const real=globalThis.fetch,now=Date.now,sent=[],pushed=[];let t=now();Date.now=()=>t;
  globalThis.fetch=async(u,o)=>{if(!String(u).includes('zaloplatforms'))return real(u,o);sent.push(JSON.parse(o.body));return new Response('{"ok":true,"result":{}}');};
  const see=async()=>{const jobs=[];const r=await handleMonitor(new Request('https://x/api/monitor/vision',{method:'POST',headers:{Authorization:'Bearer '+PAIR,'X-GS-Client':'a'.repeat(32)},body:JSON.stringify({source:'model',modelRevision:1,metadataTag:model.metadataTag,scores:{'Khoe manh':4,'Thoi den':96},observedAt:t,crop:'bap-cai'})}),env,async p=>{pushed.push(p);return {sent:1};},{waitUntil:p=>jobs.push(p)});assert.equal(r.status,200);await Promise.all(jobs);t+=10000;};
  try{await see();await see();assert.equal(sent.length,1,JSON.stringify(st.get('monitor').zalo));assert.match(sent[0].text,/Trợ lý AI gợi ý[^]*- Cắt lá bệnh/);assert.equal(pushed.length,1);assert.equal('advice' in pushed[0],false);assert.ok(as.has('advice/bap-cai/thoi-den'));
    for(let i=0;i<200;i++)await see();assert.ok(sent.length>=2);assert.equal(seen.length,1);
  }finally{globalThis.fetch=real;Date.now=now;}
});
