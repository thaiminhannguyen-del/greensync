/* Weather-only UI: no changes to controls, MQTT, sensor calibration or firmware. */
(() => {
  'use strict';
  const EVERY_MS = 5 * 60 * 1000;
  const REQUEST_TIMEOUT_MS=10000;
  const get=(id)=>document.getElementById(id);
  let pending=false, lastPoll=0, lastSeenIds=new Set();
  const number=(value,digits=0)=>typeof value==='number'&&Number.isFinite(value) ? value.toFixed(digits) : '--';
  const write=(id,text)=>{const el=get(id);if(el)el.textContent=text;};
  const apiBase=()=>String(window.GREENSYNC_PUSH?.apiBase || window.AGRINOVA_PUSH?.apiBase || location.origin).replace(/\/+$/,'');
  function updateAlerts(alerts){
    const el=get('gsWeatherAlerts');if(!el)return;
    el.replaceChildren();
    const warnings=alerts.filter(v=>v.level!=='info').length;
    write('gsWeatherAlertCount',warnings?`${warnings} cảnh báo · ${alerts.length} tin`:`${alerts.length} tin dự báo`);
    if(!alerts.length){const row=document.createElement('p');row.className='gs-weather__empty';row.textContent='Chưa ghi nhận nguy cơ thời tiết đáng chú ý trong dự báo mới nhất.';el.append(row);return;}
    const list=document.createElement('div');list.className='gs-weather__alerts-list';
    for(const entry of alerts){
      const row=document.createElement('article');row.className=`gs-weather__alert${entry.level==='info'?' gs-weather__alert--info':''}`;
      const title=document.createElement('strong');title.textContent=entry.title || 'Cảnh báo thời tiết';
      const body=document.createElement('p');body.textContent=entry.body||'';
      row.append(title,body);list.append(row);
      if(entry.id && !lastSeenIds.has(entry.id)){
        lastSeenIds.add(entry.id);
        window.dispatchEvent(new CustomEvent('agrinova:alert',{detail:{id:entry.id,title:entry.title,
          message:entry.body,level:entry.level||'warning',t:entry.t||Date.now()}}));
      }
    }
    el.append(list);
  }
  function render(data){
    const stale=!!data.stale;
    write('gsWeatherLocation',`${data.location||'Cà Mau'} · Dự báo ngoài trời`);
    const date=Number.isFinite(data.updatedAt)?new Date(data.updatedAt):null;
    write('gsWeatherUpdated',date&&Number.isFinite(date.getTime())?
      `${stale?'Dữ liệu cũ · ':'Cập nhật '}${new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}).format(date)}`:'Chưa có dữ liệu');
    write('gsWeatherSummary',stale?'⚠️ Dự báo chưa được cập nhật':`${data.current?.description || 'Dự báo thời tiết'} · ${data.location||'Cà Mau'}`);
    write('gsWeatherDescription',data.notice||'Theo dõi thời tiết ngoài trời để chủ động chăm sóc nhà kính.');
    write('gsWeatherTemperature',`${number(data.current?.temperature,1)}°C`);
    write('gsWeatherRange',`Hôm nay: ${number(data.today?.minTemperature)}–${number(data.today?.maxTemperature)}°C`);
    write('gsWeatherRain',`${number(data.next6h?.maxRainProbability)}%`);
    write('gsWeatherRainAmount',`Lượng mưa dự báo ${number(data.next6h?.expectedRainMm,1)} mm`);
    write('gsWeatherWind',`${number(data.next6h?.maxWindGustKmh)} km/h`);
    const container=get('gsWeatherHourly');if(container){
      container.replaceChildren();
      for(const item of (Array.isArray(data.hourly)?data.hourly:[]).slice(0,12)){
        const card=document.createElement('div');card.className='gs-weather__hour';
        const time=document.createElement('time');
        time.textContent=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}).format(new Date(item.time));
        const temp=document.createElement('strong');temp.textContent=`${number(item.temperature)}°C`;
        const rain=document.createElement('span');rain.textContent=`🌧 ${number(item.rainProbability)}%`;
        card.append(time,temp,rain);container.append(card);
      }
      if(!container.childElementCount){const blank=document.createElement('p');blank.className='gs-weather__empty';blank.textContent='Chưa có dự báo theo giờ.';container.append(blank);}
    }
    updateAlerts([...(Array.isArray(data.alerts)?data.alerts:[]),...(data.brief?[data.brief]:[])]);
  }
  async function loadWeather(){
    if(pending)return;
    pending=true;
    const button=get('gsWeatherRefresh');if(button)button.disabled=true;
    const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),REQUEST_TIMEOUT_MS);
    try{
      const response=await fetch(`${apiBase()}/api/weather`,{cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});
      const data=await response.json();
      if(!response.ok||!data.ok)throw new Error(data.error||`HTTP ${response.status}`);
      render(data);
    } catch(error){
      // Never display stale numeric forecasts as if the latest request succeeded.
      ['gsWeatherTemperature','gsWeatherRain','gsWeatherWind'].forEach((id)=>write(id,'--'));
      write('gsWeatherRange','Chưa có dữ liệu mới');
      write('gsWeatherRainAmount','Chưa có dữ liệu mới');
      const hours=get('gsWeatherHourly');if(hours){hours.replaceChildren();
        const empty=document.createElement('p');empty.className='gs-weather__empty';
        empty.textContent='Chưa thể tải dự báo theo giờ.';hours.append(empty);}
      write('gsWeatherSummary','Chưa lấy được dự báo thời tiết');
      write('gsWeatherDescription','Kiểm tra kết nối Internet hoặc triển khai Worker có API /api/weather. Không ảnh hưởng dữ liệu cảm biến.');
      write('gsWeatherUpdated','Không kết nối được nguồn dự báo');
      write('gsWeatherAlertCount','Chưa kiểm tra được');
      const el=get('gsWeatherAlerts');if(el){el.replaceChildren();const row=document.createElement('p');row.className='gs-weather__empty';row.textContent='Dịch vụ thời tiết đang không khả dụng.';el.append(row);}
      console.warn('GreenSync weather:',String(error).slice(0,130));
    }finally {clearTimeout(timeout);pending=false;lastPoll=Date.now();if(button)button.disabled=false;}
  }
  function init(){
    if(!get('gsWeather'))return;
    get('gsWeatherRefresh')?.addEventListener('click',loadWeather);
    loadWeather();
    window.setInterval(()=>{if(!document.hidden)loadWeather();},EVERY_MS);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastPoll>EVERY_MS)loadWeather();});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
