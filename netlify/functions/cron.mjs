// Chạy mỗi phút (thay Cron Trigger của Cloudflare): kiểm tra thiết bị ngoại tuyến,
// dọn lịch sử quá 8 ngày, cập nhật thời tiết và gửi cảnh báo.
import worker from '../../worker/src/index.js';
import {makeEnv} from '../lib/env.mjs';

export default async ()=>{
  const results=await worker.scheduled({},makeEnv(),null);
  for(const r of results||[])if(r.status==='rejected')console.warn('GreenSync cron:',String(r.reason).slice(0,160));
};
export const config={schedule:'* * * * *'};
