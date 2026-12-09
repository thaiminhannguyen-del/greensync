import test from 'node:test';
import assert from 'node:assert/strict';
import {
 WEATHER_KV_KEY,buildOpenMeteoUrl,normalizeForecast,deriveAlerts,getWeather,refreshWeatherScheduled,localDateKey,localHour
} from '../src/weather.js';
class KV {
 constructor(){this.map=new Map();this.writes=[];}
 async get(key,fmt){const value=this.map.get(key);return value===undefined?null:(fmt==='json'?JSON.parse(value):value);}
 async put(key,value,opts){this.map.set(key,String(value));this.writes.push({key,opts});}
}
const fixed=Date.parse('2026-11-20T01:30:00Z'); // 08:30 VN
const makeRaw=(start=fixed,changes={})=>{
 const n=24, hours=Array.from({length:n},(_,i)=>Math.floor((start+i*3600000)/1000));
 return {current:{temperature_2m:29.5,relative_humidity_2m:81,weather_code:2},
  hourly:{time:hours,temperature_2m:Array(n).fill(30),precipitation_probability:Array(n).fill(15),precipitation:Array(n).fill(0),wind_gusts_10m:Array(n).fill(14),weather_code:Array(n).fill(2)},
  daily:{temperature_2m_max:[33,34,32],temperature_2m_min:[25,25,24],precipitation_probability_max:[55,80,70],weather_code:[2,61,3]}, ...changes};
};
function env(){return {DEVICE_STATE:new KV(),SUBSCRIPTIONS:{},VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'private',VAPID_SUBJECT:'mailto:test@example.com',WEATHER_LOCATION:'Cà Mau'};}
function fixtureFetch(raw=makeRaw()){
 const calls=[];
 const fetcher=async (url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>structuredClone(raw)};};
 return {fetcher,calls};
}
test('builds Open-Meteo URL with stable Cà Mau coordinates and Vietnamese time',()=>{
 const url=new URL(buildOpenMeteoUrl(env()));
 assert.equal(url.host,'api.open-meteo.com');
 assert.equal(url.searchParams.get('timezone'),'Asia/Ho_Chi_Minh');
 assert.match(url.searchParams.get('hourly'),/precipitation_probability/);
 assert.equal(url.searchParams.get('timeformat'),'unixtime');
 assert.equal(url.searchParams.get('forecast_hours'),'24');
});
test('valid forecast returns real numeric values, never soil sensor data',()=>{
 const f=normalizeForecast(makeRaw(),env(),fixed);
 assert.equal(f.current.temperature,29.5);
 assert.equal(f.next6h.maxRainProbability,15);
 assert.equal(f.today.maxTemperature,33);
 assert.equal(f.hourly.length,12);
 assert.equal(f.hourly[0].time,fixed);
 assert.ok(!('soilOne' in f)&&!('controls' in f));
 assert.deepEqual(f.alerts,[]);
});
test('detects rain, storm, heat, and strong wind without mutating input',()=>{
 const raw=makeRaw();
 raw.hourly.precipitation_probability[1]=91;
 raw.hourly.precipitation[1]=9;
 raw.hourly.weather_code[1]=96;
 raw.hourly.wind_gusts_10m[2]=60;
 raw.daily.temperature_2m_max[0]=36;
 const before=structuredClone(raw);
 const data=normalizeForecast(raw,env(),fixed);
 const types=data.alerts.map(x=>x.id.split(':').at(-1));
 assert.deepEqual(types,['thunder','rain','heat','wind']);
 assert.deepEqual(raw,before);
 for(const a of data.alerts) assert.equal(a.level,'warning');
});
test('invalid hourly lengths, dates and coordinates rejected',()=>{
 const raw=makeRaw();raw.hourly.precipitation=[];
 assert.throws(()=>normalizeForecast(raw,env(),fixed),/khong dong bo/);
 const bad=makeRaw();bad.hourly.time=['invalid'];
 assert.throws(()=>normalizeForecast(bad,env(),fixed),/khong dong bo/);
 assert.throws(()=>buildOpenMeteoUrl({WEATHER_LAT:'999'}),/khong hop le/);
});
test('out-of-range weather observations cannot be silently shown as valid',()=>{
 const raw=makeRaw();raw.current.temperature_2m=999;raw.hourly.precipitation_probability[0]=999;
 const data=normalizeForecast(raw,env(),fixed);
 assert.equal(data.current.temperature,null);
 assert.equal(data.hourly[0].rainProbability,null);
});
test('GET caches fresh forecast; avoids hitting Open-Meteo on each browser poll',async()=>{
 const e=env();const {fetcher,calls}=fixtureFetch();
 const first=await getWeather(e,{now:fixed,fetcher});
 const second=await getWeather(e,{now:fixed+1000,fetcher});
 assert.equal(calls.length,1);
 assert.equal(first.stale,false);
 assert.equal(second.current.temperature,29.5);
 assert.equal(await e.DEVICE_STATE.get(WEATHER_KV_KEY,'json')!==null,true);
});
test('Open-Meteo outage allows recent marked stale fallback, not fabricated fresh data',async()=>{
 const e=env();const {fetcher}=fixtureFetch();
 await getWeather(e,{now:fixed,fetcher});
 const error=async()=>{throw Error('simulated outage');};
 const stale=await getWeather(e,{now:fixed+31*60000,fetcher:error});
 assert.equal(stale.stale,true);
 assert.match(stale.notice,/dữ liệu cũ/);
 await assert.rejects(getWeather(e,{now:fixed+2*3600000,fetcher:error}));
});
test('Cron refreshes forecast for website only and never sends routine weather by email or push',async()=>{
 const e=env(),raw=makeRaw();raw.hourly.precipitation_probability[0]=82;raw.hourly.precipitation[0]=5;
 const {fetcher}=fixtureFetch(raw);let pushCalls=0,emailCalls=0;
 const first=await refreshWeatherScheduled(e,{now:fixed,fetcher,push:async()=>{pushCalls++;return {sent:1};},email:async()=>{emailCalls++;}});
 const second=await refreshWeatherScheduled(e,{now:fixed+5*60000,fetcher,push:async()=>{pushCalls++;return {sent:1};},email:async()=>{emailCalls++;}});
 assert.equal(first.updated,true);assert.equal(first.webOnly,true);assert.equal(second.cached,true);assert.equal(pushCalls,0);assert.equal(emailCalls,0);
});
test('Cron weather cache refreshes only after its cache interval',async()=>{
 const e=env(),{fetcher}=fixtureFetch();const first=await refreshWeatherScheduled(e,{now:fixed,fetcher});const second=await refreshWeatherScheduled(e,{now:fixed+16*60000,fetcher});
 assert.equal(first.updated,true);assert.equal(second.updated,true);assert.equal(second.webOnly,true);
});
test('Cron never sends daily digest outside morning hours',async()=>{
 const e=env(),{fetcher}=fixtureFetch();const seen=[];
 const now=Date.parse('2026-11-20T13:00:00Z'); // 20:00 ICT
 // Mock forecast starts at request time, not the initial fixed timestamp.
 const src=fixtureFetch(makeRaw(now));
 await refreshWeatherScheduled(e,{now,fetcher:src.fetcher,push:async n=>{seen.push(n);return {registered:1,sent:1};}});
 assert.equal(seen.length,0);
});
test('weather cron does not attempt Web Push even if subscriptions exist',async()=>{
 const e=env();e.VAPID_PRIVATE_KEY='';const {fetcher}=fixtureFetch();let attempted=0;
 const result=await refreshWeatherScheduled(e,{now:fixed,fetcher,push:async()=>{attempted++;return {registered:1,sent:1};}});
 assert.equal(result.webOnly,true);assert.equal(attempted,0);
});
test('fixed UTC+7 local-date boundary is deterministic',()=>{
 const before=Date.parse('2026-11-19T16:59:59Z'),after=before+1000;
 assert.equal(localDateKey(before),'2026-11-19');
 assert.equal(localDateKey(after),'2026-11-20');
 assert.equal(localHour(after),0);
});
