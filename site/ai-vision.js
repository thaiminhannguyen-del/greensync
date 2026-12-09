/* GreenSync AI Vision helpers. No relay commands, no simulated predictions. */
(function(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GreenSyncVision = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const labels = Object.freeze({healthy:'Khỏe mạnh',leaf_spot:'Đốm lá',black_rot:'Thối đen',downy_mildew:'Sương mai'});
  function streamUrl(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text);
      const host = url.hostname;
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
      if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.split('.').some(x => Number(x)>255)) return null;
      const [a,b] = host.split('.').map(Number);
      if (!(a===10 || (a===172 && b>=16 && b<=31) || (a===192 && b===168) || (a===169 && b===254))) return null;
      if (!['/', '/stream', '/stream/'].includes(url.pathname)) return null;
      return url.origin + '/stream';
    } catch (_) { return null; }
  }
  function normalize(raw) {
    const blank = status => ({status,label:null,confidence:null,event:null});
    if (!raw || typeof raw !== 'object') return blank('unavailable');
    if (raw.status==='unavailable' || raw.status==='no_data') return blank(raw.status);
    if (!['confirmed','uncertain'].includes(raw.status)) return blank('no_data');
    const label = Object.prototype.hasOwnProperty.call(labels,raw.label) ? raw.label : null;
    const conf = typeof raw.confidence==='number' && Number.isFinite(raw.confidence) && raw.confidence>=0 && raw.confidence<=100 ? raw.confidence : null;
    const accepted = raw.status==='confirmed' && label && conf!==null && conf>90;
    return {status:accepted?'confirmed':'uncertain',label,confidence:label?conf:null,event:accepted&&label!=='healthy'&&typeof raw.event==='string'&&/^\d{1,12}$/.test(raw.event)?raw.event:null};
  }
  function alertKey(username,boot,result) {
    if (result.status!=='confirmed' || result.label==='healthy' || !result.event || !/^[0-9a-f]{16}$/.test(boot)) return null;
    return JSON.stringify([String(username),boot,result.event,result.label]);
  }
  return Object.freeze({labels,streamUrl,normalize,alertKey});
});
