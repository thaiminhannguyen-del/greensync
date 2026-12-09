/* GreenSync forecast service (weather only). No hardware output or commands.
 * Open-Meteo -> Workers KV -> /api/weather -> GreenSync UI. Routine forecast notices are web-only.
 */
export const WEATHER_KV_KEY = 'gs:weather:forecast:v1';
export const WEATHER_INTERVAL_MS = 15 * 60 * 1000;
export const WEATHER_STALE_MS = 90 * 60 * 1000;
const UTC_PLUS_7_MS = 7 * 60 * 60 * 1000;
const TIMEZONE = 'Asia/Ho_Chi_Minh';
const SOURCE = 'Open-Meteo';

const num = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const bounded = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const rounded = (value, digits = 0) => num(value) === null ? null : Number(value.toFixed(digits));
export function localDateKey(now = Date.now()) { return new Date(now + UTC_PLUS_7_MS).toISOString().slice(0, 10); }
export function localHour(now = Date.now()) { return new Date(now + UTC_PLUS_7_MS).getUTCHours(); }

function locationFromEnv(env) {
  const lat = Number(env.WEATHER_LAT ?? 9.1764);
  const lon = Number(env.WEATHER_LON ?? 105.1524);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error('Toa do thoi tiet khong hop le.');
  }
  return {name: String(env.WEATHER_LOCATION || 'Cà Mau').slice(0, 65), latitude:lat, longitude:lon};
}
export function buildOpenMeteoUrl(env) {
  const loc = locationFromEnv(env);
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  for (const [k, v] of Object.entries({
    latitude:String(loc.latitude), longitude:String(loc.longitude), timezone:TIMEZONE,
    timeformat:'unixtime', forecast_days:'3', forecast_hours:'24',
    current:'temperature_2m,relative_humidity_2m,weather_code',
    hourly:'temperature_2m,precipitation_probability,precipitation,wind_gusts_10m,weather_code',
    daily:'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code'
  })) url.searchParams.set(k,v);
  return url.toString();
}
function valAt(obj, field, index, min, max) {
  return bounded(obj?.[field]?.[index], min, max);
}
function formatCondition(code) {
  if (code === null) return 'Chưa có mô tả';
  if ([0].includes(code)) return 'Trời quang';
  if ([1,2,3].includes(code)) return 'Có mây';
  if ([45,48].includes(code)) return 'Sương mù';
  if (code >= 95) return 'Dông';
  if (code >= 80) return 'Mưa rào';
  if (code >= 61) return 'Mưa';
  if (code >= 51) return 'Mưa phùn';
  return 'Có biến động thời tiết';
}
export function normalizeForecast(raw, env = {}, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.hourly?.time)) throw new Error('Thieu du lieu theo gio.');
  const times = raw.hourly.time;
  const fields = ['temperature_2m', 'precipitation_probability', 'precipitation', 'wind_gusts_10m', 'weather_code'];
  if (fields.some((field) => !Array.isArray(raw.hourly[field]) || raw.hourly[field].length !== times.length)) {
    throw new Error('Du lieu du bao theo gio khong dong bo.');
  }
  const hourly = times.map((timestamp, i) => ({
    time: Number.isInteger(timestamp) && timestamp > 1000000000 ? timestamp * 1000 : NaN,
    temperature: valAt(raw.hourly,'temperature_2m',i,-75,65),
    rainProbability: valAt(raw.hourly,'precipitation_probability',i,0,100),
    rainfallMm: valAt(raw.hourly,'precipitation',i,0,500),
    windGustKmh: valAt(raw.hourly,'wind_gusts_10m',i,0,400),
    weatherCode: valAt(raw.hourly,'weather_code',i,0,99)
  })).filter(row => Number.isFinite(row.time) && row.time >= now - 3600000 && row.time < now + 25 * 3600000).slice(0,24);
  if (hourly.length < 1) throw new Error('Khong co du bao cho cac gio sap toi.');
  const today = raw.daily || {};
  if (!Array.isArray(today.temperature_2m_max) || !Array.isArray(today.temperature_2m_min)) {
    throw new Error('Thieu du lieu du bao theo ngay.');
  }
  const next6h = hourly.slice(0,6);
  const probability = next6h.reduce((m, h) => Math.max(m, h.rainProbability ?? 0), 0);
  const totalRain = next6h.reduce((m, h) => m + (h.rainfallMm ?? 0), 0);
  const maxWind = next6h.reduce((m, h) => Math.max(m, h.windGustKmh ?? 0), 0);
  const current = raw.current || {};
  const code = bounded(current.weather_code,0,99) ?? hourly[0].weatherCode;
  const forecast = {
    source:SOURCE, location:locationFromEnv(env).name, timezone:TIMEZONE, fetchedAt:now,
    current:{ temperature: bounded(current.temperature_2m,-75,65), humidity:bounded(current.relative_humidity_2m,0,100),
      weatherCode:code, description:formatCondition(code) },
    next6h:{ maxRainProbability:rounded(probability), expectedRainMm:rounded(totalRain,1), maxWindGustKmh:rounded(maxWind) },
    today:{ maxTemperature: valAt(today,'temperature_2m_max',0,-75,65),
      minTemperature: valAt(today,'temperature_2m_min',0,-75,65),
      maxRainProbability: valAt(today,'precipitation_probability_max',0,0,100) },
    hourly:hourly.slice(0,12).map(({time, temperature, rainProbability, rainfallMm, windGustKmh, weatherCode})=>({
      time, temperature:rounded(temperature,1), rainProbability, rainfallMm,
      windGustKmh, weatherCode, description:formatCondition(weatherCode) })),
  };
  return {...forecast, alerts:deriveAlerts(forecast, now), brief:dailySummary(forecast,now)};
}
export function deriveAlerts(forecast, now = Date.now()) {
  const day=localDateKey(now);
  const alerts=[];
  const add=(type,title,body,level='warning')=>alerts.push({
    id:`weather:${day}:${type}`, title, body, level, t:now
  });
  const h=forecast.hourly||[];
  const storm=h.slice(0,6).some(row=>row.weatherCode!==null && row.weatherCode>=95);
  if (storm) add('thunder','Có khả năng dông','Dự báo xuất hiện dông trong 6 giờ tới. Hãy kiểm tra mái che và hệ thống điện.');
  const prob=forecast.next6h?.maxRainProbability;
  const amount=forecast.next6h?.expectedRainMm;
  if (prob!==null && amount!==null && prob>=75 && amount>=3) {
    add('rain','Dự báo mưa trong 6 giờ',`Xác suất mưa tối đa ${prob}%, tổng lượng mưa dự kiến khoảng ${amount} mm. Xem xét lịch tưới.`, 'warning');
  }
  const high=forecast.today?.maxTemperature;
  if (high!==null && high>=35) add('heat','Dự báo nắng nóng',`Nhiệt độ ngoài trời cao nhất dự kiến ${Math.round(high)}°C. Theo dõi thông gió nhà kính.`);
  const wind=forecast.next6h?.maxWindGustKmh;
  if (wind!==null && wind>=55) add('wind','Dự báo gió giật mạnh',`Gió giật dự báo có thể đạt ${wind} km/h trong 6 giờ tới. Kiểm tra kết cấu nhà kính.`);
  return alerts.slice(0,4);
}
function dailySummary(data,now) {
  const hi=data.today.maxTemperature, lo=data.today.minTemperature, rain=data.today.maxRainProbability;
  const one = hi!==null && lo!==null ? `${Math.round(lo)}–${Math.round(hi)}°C` : 'chưa đủ số liệu nhiệt độ';
  const two = rain!==null ? `, xác suất mưa cao nhất ${Math.round(rain)}%` : '';
  return {id:`weather:${localDateKey(now)}:daily`,title:'Dự báo thời tiết hôm nay',body:`${data.location}: ${one}${two}. Dữ liệu tham khảo từ Open-Meteo.`,level:'info',t:now};
}
async function requestForecast(env, now, fetcher) {
  const controller = new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try {
    const response=await fetcher(buildOpenMeteoUrl(env), {signal:controller.signal, headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error(`Open-Meteo HTTP ${response.status}`);
    return normalizeForecast(await response.json(),env,now);
  } finally {clearTimeout(timer);}
}
function weatherStored(data,now,stale=false) {
  return {...data,stale,updatedAt:data.fetchedAt, nextUpdateMinutes:15,
    informational:true, disclaimer:'Dự báo tham khảo ngoài trời, không thay thế số đo cảm biến trong nhà kính.'};
}
export async function getWeather(env,{now=Date.now(),fetcher=fetch}={}) {
  if(!env.DEVICE_STATE) throw new Error('Thieu KV DEVICE_STATE.');
  const cached=await env.DEVICE_STATE.get(WEATHER_KV_KEY,'json');
  if(cached && Number.isFinite(cached.fetchedAt) && cached.fetchedAt <= now && now - cached.fetchedAt < WEATHER_INTERVAL_MS){
    return weatherStored(cached,now);
  }
  try {
    const data=await requestForecast(env,now,fetcher);
    await env.DEVICE_STATE.put(WEATHER_KV_KEY,JSON.stringify(data));
    return weatherStored(data,now);
  } catch(error) {
    if(cached && Number.isFinite(cached.fetchedAt) && cached.fetchedAt <= now && now-cached.fetchedAt < WEATHER_STALE_MS){
      return {...weatherStored(cached,now,true),notice:'Không cập nhật được dự báo mới. Đang hiển thị dữ liệu cũ.'};
    }
    throw error;
  }
}
export async function refreshWeatherScheduled(env,{now=Date.now(),fetcher=fetch}={}){
  if(!env.DEVICE_STATE)throw new Error('Thiếu KV DEVICE_STATE.');
  const cached=await env.DEVICE_STATE.get(WEATHER_KV_KEY,'json');
  if(cached&&Number.isFinite(cached.fetchedAt)&&cached.fetchedAt<=now&&now-cached.fetchedAt<WEATHER_INTERVAL_MS)
    return {updated:false,cached:true,alerts:cached.alerts?.length||0,webOnly:true};
  const current=await requestForecast(env,now,fetcher);
  await env.DEVICE_STATE.put(WEATHER_KV_KEY,JSON.stringify(current));
  // Forecasts and routine weather notices stay inside the website inbox only.
  // Email/Web Push are reserved for abnormal greenhouse/device alerts.
  return {updated:true,alerts:current.alerts.length,webOnly:true};
}
