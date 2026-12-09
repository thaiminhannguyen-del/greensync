import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {validateTelemetry} from '../src/bridge.js';
const base=path.join(path.dirname(fileURLToPath(import.meta.url)),'../../site');
const source=fs.readFileSync(path.join(base,'greensync-http.js'),'utf8');
const require=createRequire(import.meta.url);
const Config=require(path.join(base,'farm-config.js'));
test('GreenSync config normalizes HTTPS, session-only secret and topic map',()=>{
  const c=Config.normalize({provider:'greensync',configured:true,url:'https://example.workers.dev',
    username:'farm-01',password:'DO_NOT_PERSIST',features:{heartbeat:true,sync:true,irrigation:true}});
  assert.equal(c.password,'');
  assert.equal(c.provider,'ohstem');assert.equal(c.username,'greensync');assert.equal(Config.baseTopic(c),'greensync/feeds');
  assert.deepEqual(Config.validate(c),{});
  assert.ok(source.includes('sessionToken'));
});
test('HTTP facade translates telemetry to original V1-V9 topics',async()=>{
  const received=[],posts=[],statusEvents=[];
  const win={dispatchEvent(ev){statusEvents.push(ev.detail);}};
  const state={ok:true,online:true,receivedAt:Date.now(),hardwareAllowed:false,
    state:{deviceId:'farm-01',bootId:'boot_1',seq:1,
      sensors:{temperature:30,humidity:60,soilOne:31,soilTwo:32,light:40},
      outputs:{light:false,pump:false,fan:false},manualMode:false,
      hardwareVerified:false,irrigationStatus:{config:{mode:'moisture',days:[0],slots:[]},manual_mode:false,clock_ready:false}}};
  const context={window:win,console,URL,AbortController,
    setTimeout,clearTimeout,Promise,Map,Set,Math,Date,
    crypto:globalThis.crypto,CustomEvent:class {constructor(type,options){this.type=type;this.detail=options.detail;}},
    async fetch(url,opts) {
      assert.equal(opts.headers.Authorization,'Bearer long_test_token_123456789');
      if(url.endsWith('/api/bridge/app/command')){
        posts.push(JSON.parse(opts.body));return {ok:true,json:async()=>({ok:true,queued:true})};
      }
      return {ok:true,json:async()=>state};
    }};
  context.globalThis=context;
  vm.runInNewContext(source,context,{filename:'greensync-http.js'});
  assert.equal(win.GreenSyncHTTP.hasSessionToken(),false);
  win.GreenSyncHTTP.setSessionToken('long_test_token_123456789');
  const client=win.GreenSyncHTTP.connect('https://example.workers.dev',{deviceId:'farm-01'});
  client.on('connect',()=>{
    client.subscribe(['V1','V2','V3','V4','V5','V6','V7','V8','V9','V10','V19'].map(x=>'greensync/farm-01/feeds/'+x),{},()=>{});
  });
  client.on('message',(topic,payload)=>received.push([topic.split('/').pop(),payload]));
  await new Promise(r=>setTimeout(r,40));
  assert.equal(client.connected,true);
  assert.equal(received.find(x=>x[0]==='V1')[1],'30');
  assert.equal(received.find(x=>x[0]==='V3')[1],'31');
  assert.equal(received.find(x=>x[0]==='V9')[1],'0');
  assert.ok(statusEvents.some(x=>x.simulated===true));
  await new Promise((resolve,reject)=>{
    client.publish('greensync/farm-01/feeds/V9','1',{},err=>err?reject(err):resolve());
  });
  assert.equal(posts.length,1);assert.equal(posts[0].payload,'1');
  client.end(true);
});
test('HTTP adapter never queues heartbeat as control command',async()=>{
  const sent=[];
  const win={dispatchEvent(){}};
  const context={window:win,console,URL,AbortController,setTimeout,clearTimeout,Promise,Map,Set,Math,Date,
    crypto:globalThis.crypto,CustomEvent:class {},
    async fetch(url,opts){if(url.endsWith('/command'))sent.push(opts);return {ok:true,json:async()=>({ok:true,online:false})};}};
  context.globalThis=context;
  vm.runInNewContext(source,context);
  win.GreenSyncHTTP.setSessionToken('very_long_credential_test');
  const c=win.GreenSyncHTTP.connect('https://example.workers.dev',{deviceId:'farm-01'});
  await new Promise((resolve,reject)=>c.publish('greensync/farm-01/feeds/V10','ARE U HERE',{},err=>err?reject(err):resolve()));
  assert.equal(sent.length,0);c.end(true);
});
test('device telemetry produced by firmware matches backend schema',()=>{
  const fixture=JSON.parse(fs.readFileSync(path.join(base,'../tests/protocol_fixture.json'),'utf8'));
  assert.equal(validateTelemetry(fixture),null);
  assert.equal(fixture.hardwareVerified,false);
});
