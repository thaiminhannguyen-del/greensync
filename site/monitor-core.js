/* Shared, pure model validation. No relay code and no simulated predictions. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GSMonitorCore=api;})(globalThis,()=>{
  'use strict';
  const MODEL='https://teachablemachine.withgoogle.com/models/QaF13FUWm/';
  const modelURL=raw=>{if(typeof raw!=='string'||raw.length>250)return null;const own=/^\/models\/([a-z0-9-]{3,40})(?:\/(?:model\.json|metadata\.json)?)?$/.exec(raw.trim());if(own)return `/models/${own[1]}/`;const m=/^https:\/\/teachablemachine\.withgoogle\.com\/models\/([A-Za-z0-9_-]{3,100})(?:\/(?:model\.json|metadata\.json)?)?$/.exec(raw.trim());return m?`https://teachablemachine.withgoogle.com/models/${m[1]}/`:null;};
  const validLabels=labels=>Array.isArray(labels)&&labels.length>=2&&labels.length<=100&&new Set(labels).size===labels.length&&new TextEncoder().encode(JSON.stringify(labels)).length<=12000&&labels.every(s=>typeof s==='string'&&s.length<=120&&s.trim().length>0&&!/[\x00-\x1f\x7f]/.test(s));
  const sameLabels=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((s,i)=>s===b[i]);
  const defaultModel=()=>({url:MODEL,labels:[],alerts:[],revision:0,version:0,metadataTag:null});
  const validName=s=>typeof s==='string'&&s.length<=120&&s.trim().length>0&&!/[\x00-\x1f\x7f]/.test(s);
  const validNames=c=>c.viNames===undefined||Array.isArray(c.viNames)&&c.viNames.length===c.labels.length&&c.viNames.every(x=>x===null||x&&validName(x.name)&&['auto','manual','fallback'].includes(x.kind));
  const displayName=(c,label)=>c.viNames?.[c.labels.indexOf(label)]?.name||label;
  const validConfig=c=>c&&modelURL(c.url)===c.url&&Number.isSafeInteger(c.version)&&c.version>=0&&Number.isSafeInteger(c.revision)&&c.revision>=0&&c.version>=c.revision&&Array.isArray(c.labels)&&Array.isArray(c.alerts)&&validNames(c)&&(c.revision===0?c.labels.length===0&&c.alerts.length===0:validLabels(c.labels)&&typeof c.metadataTag==='string'&&/^[a-f0-9]{64}$/.test(c.metadataTag)&&new Set(c.alerts).size===c.alerts.length&&c.alerts.every(s=>c.labels.includes(s)));
  function scores(raw,labels){
    if(!validLabels(labels)||!Array.isArray(raw)||raw.length!==labels.length)throw Error('Số nhãn trả về không khớp mô hình.');
    const out=new Map();for(const row of raw){const k=row?.className,v=row?.probability;if(!labels.includes(k)||out.has(k)||typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)throw Error('Nhãn hoặc điểm AI không khớp mô hình.');out.set(k,v*100);}
    if(Math.abs([...out.values()].reduce((a,b)=>a+b,0)-100)>1)throw Error('Tổng điểm AI không hợp lệ.');return Object.fromEntries(labels.map(k=>[k,out.get(k)]));
  }
  function highest(s,labels){return labels.reduce((a,b)=>s[b]>s[a]?b:a,labels[0]);}
  function resultMatches(result,config){return !!result&&result.source==='model'&&config.revision>0&&result.modelRevision===config.revision&&result.metadataTag===config.metadataTag&&result.scores&&Object.keys(result.scores).length===config.labels.length&&config.labels.every(k=>Object.hasOwn(result.scores,k)&&typeof result.scores[k]==='number'&&Number.isFinite(result.scores[k])&&result.scores[k]>=0&&result.scores[k]<=100)&&config.labels.includes(result.label);}
  function cameraUrl(raw){return globalThis.GreenSyncVision?.streamUrl(raw)||null;}
  const sensorLimits={temperature:[-20,80],humidity:[0,100],soilOne:[0,100],light:[0,100]};
  function sensorFrame(raw){
    if(raw?.protocol!=='GS1'||!(/^[a-f0-9]{16}$/).test(raw.boot||'')||!raw.sensors||!raw.thresholds)return null;
    const sensors={},thresholds={};for(const [k,[lo,hi]] of Object.entries(sensorLimits)){const v=raw.sensors[k];if(v!==null&&(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi))return null;sensors[k]=v;}
    for(const [k,lo,hi] of [['fanOn',15,80],['soilDry',0,100],['lightOn',0,100]]){const v=raw.thresholds[k];if(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi)return null;thresholds[k]=v;}
    for(const [k,hi] of [['lightLux',1000000],['co2Ppm',100000]]){const v=raw.sensors[k];sensors[k]=typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=hi?v:null;}
    return {boot:raw.boot,sensors,thresholds};
  }
  return Object.freeze({MODEL,modelURL,validLabels,sameLabels,defaultModel,validConfig,validName,displayName,scores,highest,resultMatches,cameraUrl,sensorFrame});
});
