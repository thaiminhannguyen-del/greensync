// Mọi yêu cầu /api/* của GreenSync (giám sát, lịch sử, cầu nối YOLO UNO, thời tiết, thông báo đẩy, Telegram).
import worker from '../../worker/src/index.js';
import {makeEnv} from '../lib/env.mjs';

export default async (request,context)=>worker.fetch(request,makeEnv(),{
  waitUntil:(promise)=>(context?.waitUntil?context.waitUntil(promise):promise),
});
export const config={path:'/api/*'};
