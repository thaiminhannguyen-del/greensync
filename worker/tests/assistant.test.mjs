import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import Guide from '../../site/assistant-core.js';
import {handleAssistant,DAILY_LIMIT,DEFAULT_MODEL} from '../src/assistant.js';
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
