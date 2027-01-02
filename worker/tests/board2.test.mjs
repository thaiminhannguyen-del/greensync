import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const B=require('../../site/board2.js'),Config=require('../../site/farm-config.js');
const pack=(o={})=>JSON.stringify({protocol:'GS2',boot:'0011223344556677',seq:1,soil:{ph:6.4,ec:850,moisture:41.5,temperature:28.3},water:true,...o});

test('board 2 uses its own receive-only channel',()=>{
  const c=Config.defaults();
  assert.deepEqual(Config.validate(c),{});
  assert.equal(Config.routes(c,true).get('greensync/feeds/V26'),'board2');
});
test('board 2 values are shown and expire',()=>{
  const d=B.parse(pack()),v=B.view(d,1000);
  assert.equal(v.ph.value,'6,4');assert.equal(v.ec.value,'850');assert.equal(v.water.value,'Còn nước');
  const old=B.view(d,B.STALE_MS+1);
  for(const k of ['ph','ec','moisture','temperature','water']){assert.equal(old[k].value,'--');assert.equal(old[k].status,'Mất tín hiệu mạch 2')}
});
test('board 2 rejects foreign packets and impossible readings',()=>{
  for(const bad of ['x','null','{}',pack({protocol:'GS1'}),pack({soil:null})])assert.equal(B.parse(bad),null);
  const d=B.parse(pack({soil:{ph:0,ec:'850',moisture:120,temperature:null},water:null}));
  assert.deepEqual(d.soil,{ph:null,ec:null,moisture:null,temperature:null});
  assert.equal(B.view(d,0).ph.status,'Chưa đọc được cảm biến');
  assert.equal(B.view(B.parse(pack({water:false})),0).water.value,'Sắp hết');
});
