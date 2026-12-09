// GreenSync Mail. Deploy as web app, Execute as me, Anyone.
// Script property MAIL_SHARED_SECRET must equal the Cloudflare secret (32+ random characters).
function response_(v){return ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);}
function same_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||a.length<32)return false;var n=0;for(var i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
function doPost(e){
  var props=PropertiesService.getScriptProperties(),v;
  try{var raw=e&&e.postData&&e.postData.contents;if(!raw||raw.length>5000)return response_({ok:false,error:'invalid_request'});v=JSON.parse(raw);}catch(_){return response_({ok:false,error:'invalid_json'});}
  if(!v||!same_(props.getProperty('MAIL_SHARED_SECRET'),v.secret))return response_({ok:false,error:'unauthorized'});
  if(v.action==='translate_labels')return translateLabels_(v.labels,props);
  if(typeof v.id!=='string'||!/^[a-zA-Z0-9_-]{8,80}$/.test(v.id)||typeof v.to!=='string'||v.to.length>254||!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(v.to)||v.to.indexOf('..')!==-1||typeof v.subject!=='string'||!v.subject.trim()||v.subject.length>120||/[\r\n]/.test(v.subject)||typeof v.body!=='string'||!v.body.trim()||v.body.length>250)return response_({ok:false,error:'invalid_fields'});
  var lock=LockService.getScriptLock();if(!lock.tryLock(5000))return response_({ok:false,error:'busy'});
  try{
    var day=Utilities.formatDate(new Date(),'Asia/Ho_Chi_Minh','yyyy-MM-dd'),st;
    try{st=JSON.parse(props.getProperty('GREEN_SYNC_MAIL_STATE')||'{}');}catch(_){st={};}
    if(st.day!==day)st={day:day,ids:[],count:0};
    if(st.ids.indexOf(v.id)!==-1)return response_({ok:false,error:'already_attempted'});
    if(st.count>=60||MailApp.getRemainingDailyQuota()<1)return response_({ok:false,error:'daily_limit'});
    // Claim before sending: no duplicate sends on uncertain retry.
    st.ids.push(v.id);st.count++;props.setProperty('GREEN_SYNC_MAIL_STATE',JSON.stringify(st));
    try{MailApp.sendEmail({to:v.to,subject:v.subject,body:v.body+'\n\nGreenSync | CLB Robotics HTK\nThông tin AI chỉ để tham khảo; hãy kiểm tra cây thực tế.',name:'GreenSync - CLB Robotics HTK'});return response_({ok:true});}catch(_){return response_({ok:false,error:'send_failed'});}
  }finally{lock.releaseLock();}
}
function testEmail(){MailApp.sendEmail({to:'clbroboticshtk@gmail.com',subject:'GreenSync - Test',body:'GreenSync Mail da san sang.',name:'GreenSync'});}

// Separate quota/state from email. Input is authenticated by the existing mail secret.
function translateLabels_(labels,props){
  function valid(s){return typeof s==='string'&&s.length<=120&&s.trim().length>0&&!/[\x00-\x1f\x7f]/.test(s);}
  if(!Array.isArray(labels)||labels.length<1||labels.length>8||!labels.every(valid)||new Set(labels).size!==labels.length)return response_({ok:false,error:'invalid_labels'});
  var lock=LockService.getScriptLock();if(!lock.tryLock(5000))return response_({ok:false,error:'busy'});
  try{var day=Utilities.formatDate(new Date(),'Asia/Ho_Chi_Minh','yyyy-MM-dd'),st;
    try{st=JSON.parse(props.getProperty('GREEN_SYNC_TRANSLATE_STATE')||'{}');}catch(_){st={};}
    if(st.day!==day||!Number.isInteger(st.count)||st.count<0)st={day:day,count:0};
    if(st.count+labels.length>500)return response_({ok:false,error:'translation_daily_limit'});
    st.count+=labels.length;props.setProperty('GREEN_SYNC_TRANSLATE_STATE',JSON.stringify(st));
  }finally{lock.releaseLock();}
  var names=labels.map(function(label){try{var name=LanguageApp.translate(label,'','vi');return valid(name)?name.trim():null;}catch(_){return null;}});
  return response_({ok:true,names:names});
}
