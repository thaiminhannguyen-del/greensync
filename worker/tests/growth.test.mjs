import {readFileSync} from 'node:fs';
import test from 'node:test';import assert from 'node:assert/strict';
import G from '../../site/growth-core.js';
import {handleGrowth,MAX_IMAGE} from '../src/growth.js';
const PAIR='growth-pair-code-123456',DAY=86400000;
// Ảnh giả: nền đất nâu, hình vuông màu lá cạnh `side` điểm ảnh.
function plant(side,{w=200,h=150,leaf=[90,140,60],soil=[95,70,50],specks=0}={}){
  const data=new Uint8ClampedArray(w*h*4);for(let i=0;i<w*h;i++)data.set([...soil,255],i*4);
  const x0=(w-side)>>1,y0=(h-side)>>1;for(let y=0;y<side;y++)for(let x=0;x<side;x++)data.set([...leaf,255],((y0+y)*w+x0+x)*4);
  for(let k=0;k<specks;k++)data.set([...leaf,255],(k*7*w%(w*20)+k*5%w)*4);return {data,width:w,height:h};
}
const cfg=o=>({...G.DEFAULT_CONFIG,...o});
test('đo đúng diện tích, bề rộng và % phủ; bỏ đốm nhỏ',()=>{
  const m=G.measure(plant(50,{specks:3}),cfg({cmWidth:40}));// 0,2 cm mỗi điểm ảnh
  assert.equal(m.areaCm2,100);assert.equal(m.spanCm,10);assert.equal(m.coverage,8.33);assert.equal(G.problem(m),null);
  assert.equal(G.measure(plant(50),cfg()).areaCm2,null);
  const half=G.measure(plant(50),cfg({roi:[0,0,.5,1],cmWidth:40}));assert.equal(half.areaCm2,50);
});
test('nhận lá xanh xám, bỏ đất, sỏi, khay đen, bồn xanh dương; báo ảnh tối',()=>{
  assert.ok(G.measure(plant(50,{leaf:[110,150,135]}),cfg()).coverage>8);
  for(const leaf of [[120,85,60],[190,185,175],[20,20,20],[20,110,220],[210,180,90]])assert.equal(G.measure(plant(50,{leaf}),cfg()).coverage,0,String(leaf));
  assert.match(G.problem(G.measure(plant(50,{leaf:[4,9,3],soil:[3,2,2]}),cfg())),/quá tối/);
});
test('gộp theo ngày Việt Nam và tính tốc độ lớn',()=>{
  const t=Date.UTC(2026,11,20,17,30),r=(d,a)=>({t:t+d*DAY,coverage:a/10,areaCm2:a,spanCm:10});// 00:30 ngày 21 giờ VN
  const days=G.daily([r(0,100),r(0,300),r(0,110),r(1,120),r(4,164)]);
  assert.equal(days[0].day,'2026-12-21');assert.equal(days[0].areaCm2,110);assert.equal(days[0].n,3);
  const g=G.trend(days);assert.equal(g.state,'growing');assert.equal(g.from,'2026-12-22');assert.equal(g.days,3);assert.equal(g.change,36.7);assert.equal(g.rgr,10.4);
  assert.equal(G.trend(days.slice(0,2)).state,'wait');assert.equal(G.trend([]).state,'none');
  assert.equal(G.trend(G.daily([r(0,100),r(3,90)])).state,'shrinking');assert.equal(G.trend(G.daily([r(0,100),r(3,101)])).state,'stalled');
});
test('lịch tự chụp: đúng khung giờ, không chụp trùng',()=>{
  const at=h=>Date.UTC(2026,11,21)-7*3600000+h*3600000;
  assert.equal(G.dueSlot(1,[],at(7.9)),null);assert.equal(G.dueSlot(1,[],at(8.5)),8);assert.equal(G.dueSlot(1,[],at(10)),null);assert.equal(G.dueSlot(0,[],at(8.5)),null);
  assert.equal(G.dueSlot(2,[{t:at(8.1),source:'camera'}],at(8.5)),null);assert.equal(G.dueSlot(2,[{t:at(8.1),source:'camera'}],at(15.2)),15);assert.equal(G.dueSlot(1,[{t:at(8.1),source:'upload'}],at(8.5)),8);
});
function setup(){const m=new Map(),env={PUSH_PAIRING_CODE:PAIR,GROWTH:{get:async k=>structuredClone(m.get(k)??null),set:async(k,v)=>{m.set(k,structuredClone(v));},del:async k=>{m.delete(k);}}};
  const call=async(path,data,token=PAIR)=>{const r=await handleGrowth(new Request('https://x.netlify.app/api/growth'+path,data===undefined?{}:{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(data)}),env);return {status:r.status,type:r.headers.get('Content-Type'),body:r.headers.get('Content-Type').startsWith('image')?Buffer.from(await r.arrayBuffer()):await r.json()};};return {m,call};}
const conf={crop:'cai-xanh',plantedOn:'2026-12-01',roi:[0,0,1,1],cmWidth:40,sens:'normal',stageModel:null};
const rec=(setup=0,o={})=>({crop:'cai-xanh',t:Date.now(),setup,coverage:8.3,areaCm2:100,spanCm:10,source:'camera',stage:null,image:'/9j/4AAQ',...o});
test('máy chủ: xem công khai, ghi cần mã, lưu ảnh, xóa',async()=>{
  const {m,call}=setup();let r=await call('?crop=cai-xanh');assert.equal(r.status,200);assert.deepEqual(r.body.records,[]);assert.equal(r.body.config.stageModel,'/models/sinh-truong/');
  assert.equal((await call('/config',conf,'wrong-code-1234567890')).status,401);assert.equal((await call('/record',rec(),'wrong-code-1234567890')).status,401);
  r=await call('/config',conf);assert.equal(r.status,200);assert.equal(r.body.config.setup,0);
  r=await call('/record',rec());assert.equal(r.status,201);const id=r.body.record.id;
  const im=await call('/image?id='+id);assert.equal(im.type,'image/jpeg');assert.equal(im.body[0],255);
  assert.equal((await call('/image?id=../config')).status,400);assert.equal((await call('/delete',{crop:'cai-xanh',id:'nope'})).status,404);
  assert.equal((await call('/delete',{crop:'cai-xanh',id})).status,200);assert.equal((await call('/image?id='+id)).status,404);assert.deepEqual([...m.keys()].sort(),['cai-xanh/config','cai-xanh/records']);
});
test('máy chủ: đổi khung đo mở đợt mới, từ chối số đo của đợt cũ và dữ liệu sai',async()=>{
  const {call}=setup();await call('/config',conf);await call('/record',rec());
  assert.equal((await call('/config',{...conf,plantedOn:'2026-12-02'})).body.config.setup,0);
  assert.equal((await call('/config',{...conf,roi:[.1,.1,.5,.5]})).body.config.setup,1);
  assert.equal((await call('/record',rec(0))).status,409);assert.equal((await call('/record',rec(1))).status,201);
  assert.equal((await call('/config',{...conf,roi:[.1,.1,.5,.5],newSeries:true})).body.config.setup,2);
  for(const bad of [{roi:[.8,0,.5,1]},{cmWidth:-1},{sens:'__proto__'},{plantedOn:'2026-02-31'},{stageModel:'https://evil.example/'}])assert.equal((await call('/config',{...conf,...bad})).status,400,JSON.stringify(bad));
  for(const bad of [{t:Date.now()+DAY},{coverage:0},{image:'<svg>'},{image:'/9j/'+'A'.repeat(MAX_IMAGE)},{source:'fake'},{stage:{label:'x',confidence:200}}])assert.equal((await call('/record',rec(2,bad))).status,400,JSON.stringify(Object.keys(bad)));
});
test('máy chủ: cải xanh và bắp cải có cài đặt và nhật ký riêng',async()=>{
  const {call}=setup();await call('/config',conf);await call('/record',rec());await call('/config',{...conf,crop:'bap-cai',cmWidth:55});
  const a=(await call('?crop=cai-xanh')).body,b=(await call('?crop=bap-cai')).body;
  assert.equal(a.records.length,1);assert.equal(a.config.cmWidth,40);assert.equal(b.records.length,0);assert.equal(b.config.cmWidth,55);
  assert.equal((await call('/delete',{crop:'bap-cai',id:a.records[0].id})).status,404);
  for(const crop of [undefined,'xa-lach','__proto__'])assert.equal((await call('/record',rec(0,{crop}))).status,400);
  assert.equal((await call('')).status,400);
});
test('máy chủ: lưu kết quả nhận bệnh kèm số đo, từ chối kết quả sai',async()=>{
  const {call}=setup();const r=await call('/record',rec(0,{disease:{label:'Đốm lá',confidence:88.44}}));
  assert.deepEqual(r.body.record.disease,{label:'Đốm lá',confidence:88.4});assert.equal((await call('/record',rec())).body.record.disease,null);
  assert.equal((await call('/record',rec(0,{disease:{label:'',confidence:50}}))).status,400);
});
test('mô hình đặt trên website: link hợp lệ, đọc nhãn, chọn sẵn nhãn cảnh báo, thay mô hình giai đoạn cũ',async()=>{
  const {modelURL,readMetadata,nextConfig,defaultModel,DEFAULT_MODEL}=await import('../src/model-schema.js');const {readFileSync}=await import('node:fs');
  const core=(await import('../../site/monitor-core.js')).default;
  for(const f of [modelURL,core.modelURL]){assert.equal(f('/models/benh-la'),'/models/benh-la/');for(const bad of ['/models/../x/','//evil.com/models/a/','/models/Benh/','/models/a b/'])assert.equal(f(bad),null);}
  const body=readFileSync(new URL('../../site/models/benh-la/metadata.json',import.meta.url)),seen=[];
  const fetcher=async u=>{seen.push(new URL(u).origin);return u.startsWith('https://preview')?new Response('<html>',{headers:{'Content-Type':'text/html'}}):new Response(body,{headers:{'Content-Type':'application/json'}});};
  const meta=await readMetadata('/models/benh-la/',fetcher,'https://site.netlify.app,https://preview.netlify.app');assert.deepEqual(seen,['https://preview.netlify.app','https://site.netlify.app']);
  assert.deepEqual(nextConfig({...defaultModel(),revision:3,version:3},meta).alerts,['Thối đen','Sương mai','Đốm lá','Sâu ăn lá','Ốc sên']);
  await assert.rejects(readMetadata('/models/benh-la/',fetcher,''));
  const {m,call}=setup();m.set('cai-xanh/config',{...conf,stageModel:DEFAULT_MODEL,setup:0});assert.equal((await call('?crop=cai-xanh')).body.config.stageModel,'/models/sinh-truong/');
});
test('mô hình bệnh trên Teachable Machine: nhãn không dấu vẫn hiện có dấu và bật sẵn cảnh báo',async()=>{
  const {nextConfig,defaultModel,DISEASE_MODEL,modelURL}=await import('../src/model-schema.js');assert.equal(modelURL(DISEASE_MODEL),DISEASE_MODEL);
  const meta={url:DISEASE_MODEL,labels:['Khoe manh','Thoi den','Suong mai','Dom la','Sau an la','Oc sen','Nen'],metadataTag:'0'.repeat(64)},c=nextConfig({...defaultModel(),revision:3,version:3},meta);
  assert.deepEqual(c.alerts,['Thoi den','Suong mai','Dom la','Sau an la','Oc sen']);assert.deepEqual(c.viNames.map(x=>x.name),['Khỏe mạnh','Thối đen','Sương mai','Đốm lá','Sâu ăn lá','Ốc sên','Nền']);
  assert.equal(nextConfig(defaultModel(),{...meta,labels:['khoe','nen']}).viNames[0].name,'Khỏe mạnh');
});
test('nhãn khỏe và nền, có dấu hay không dấu, không bị tính là bệnh',()=>{
  const src=readFileSync(new URL('../../site/growth.js',import.meta.url),'utf8'),line=n=>src.match(new RegExp('^const '+n+'=.*$','m'))[0];
  const isSick=new Function(line('stageKey')+'\n'+line('isSick')+'\nreturn isSick;')();
  for(const l of ['khoe','Khoe manh','Khỏe mạnh','khỏe','nen','Nền'])assert.equal(isSick({label:l,confidence:95}),false,l);
  for(const l of ['thoi den','Đốm lá','sau an la'])assert.equal(isSick({label:l,confidence:95}),true,l);
});
