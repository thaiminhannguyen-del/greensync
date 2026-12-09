const assert=require('node:assert/strict'); const V=require('../site/ai-vision.js');
let count=0; const check=(a,b)=>{assert.deepEqual(a,b);count++;};
check(V.streamUrl('192.168.1.50'),'http://192.168.1.50/stream');
check(V.streamUrl('http://10.0.0.12:8080/stream'),'http://10.0.0.12:8080/stream');
check(V.streamUrl(''),'');
for(const bad of ['https://example.com','javascript:alert(1)','http://user:pw@192.168.1.1/','http://192.168.1.1?x=1','http://192.168.1.1/other'])check(V.streamUrl(bad),null);
const boot='0123456789abcdef';
for (const label of Object.keys(V.labels)) for (const conf of [89,90,91,100]) {
 const d=V.normalize({status:'confirmed',label,confidence:conf,event:'1'});
 check(d.status,conf>90?'confirmed':'uncertain');check(Boolean(V.alertKey('test',boot,d)),conf>90&&label!=='healthy');
}
for(const x of [null,{status:'no_data'},{status:'confirmed',label:'evil',confidence:100,event:'1'},{status:'confirmed',label:'leaf_spot',confidence:'100',event:'1'},{status:'confirmed',label:'leaf_spot',confidence:101,event:'1'}])check(V.alertKey('test',boot,V.normalize(x)),null);
console.log(`Web vision helpers: ${count}/${count} passed`);
