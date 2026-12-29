# GreenSync 3.0 trên Netlify

Toàn bộ GreenSync (giao diện + máy chủ) chạy trên **Netlify**, không còn cần Cloudflare.

| Phần | Trước (Cloudflare) | Bây giờ (Netlify) |
|---|---|---|
| Giao diện web | Worker Assets | Netlify phục vụ thư mục `site/` |
| API `/api/*` | Worker | Netlify Function `netlify/functions/api.mjs` |
| Cron mỗi phút | Cron Trigger | Scheduled Function `netlify/functions/cron.mjs` |
| KV (thiết bị, đăng ký thông báo) | Cloudflare KV | Netlify Blobs (`gs-device`, `gs-subscriptions`) |
| Trạng thái giám sát + lịch sử 8 ngày | Durable Object + SQLite | Netlify Blobs (`gs-monitor`, `gs-history`) |

Mã xử lý (`worker/src/*.js`) được giữ nguyên logic; chỉ phần lưu lịch sử chuyển từ SQLite sang Blobs.
MQTT OhStem không đổi.

## 1. Đưa lên Netlify

> Không dùng kiểu kéo-thả thư mục (Netlify Drop): cách đó **không chạy được máy chủ**.

**Cách A – Netlify CLI (máy tính có Node.js 20 trở lên):**
```
cd GreenSync
npm install
npx netlify-cli login
npx netlify-cli init          # tạo site mới, ví dụ tên greensync-stem
npx netlify-cli deploy --prod
```

**Cách B – GitHub:** đưa thư mục `GreenSync` lên một repo GitHub → Netlify → *Add new project* → *Import an existing project* → chọn repo. Netlify tự đọc `netlify.toml`.

## 2. Biến môi trường (Netlify → Project configuration → Environment variables)

Bắt buộc (nên **dùng lại đúng giá trị cũ** trên Cloudflare để firmware và trình duyệt không phải ghép nối lại):

| Tên | Ghi chú |
|---|---|
| `DEVICE_TOKEN` | ≥ 16 ký tự, giống trong firmware |
| `APP_ACCESS_TOKEN` | ≥ 16 ký tự |
| `PUSH_PAIRING_CODE` | ≥ 12 ký tự, mã ghép nối quyền giám sát / lịch sử |

Tuỳ chọn: `ALLOW_REAL_OUTPUTS` (mặc định `false`), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `INGEST_TOKEN` (thông báo đẩy; tạo khoá bằng `node worker/generate-vapid.mjs`), `MAIL_WEBAPP_URL`, `MAIL_SHARED_SECRET` (email), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ZALO_BOT_TOKEN` (cảnh báo qua Zalo, xem `HUONG_DAN_ZALO.md`), `WEATHER_LOCATION`, `WEATHER_LAT`, `WEATHER_LON`, `DEVICE_ID` (mặc định `farm-01`).

Không cần đặt `SITE_ORIGIN`: địa chỉ của chính site Netlify được tự cho phép.
Sau khi thêm biến, bấm **Deploy** lại một lần.

## 3. Firmware YOLO UNO (ghi lịch sử trực tiếp)

1. Trong `firmware/GreenSync_OhStem_Final.py` (hoặc `.json` mở bằng OhStem): đổi
   `HISTORY_HOST = 'THAY-TEN-SITE.netlify.app'` thành tên site thật.
2. Tạo lại chứng chỉ: trên Windows chạy
   `powershell -File tools/export_worker_ca.ps1 -hostName TEN-SITE.netlify.app`
   rồi chép `firmware/history_ca.der` mới vào YOLO UNO.
3. Nạp lại firmware.

## 4. Các phần khác

- Telegram: chạy lại `telegram/setup_telegram.py` với địa chỉ Netlify mới.
- Camera Station: `python camera/camera_monitor.py --worker https://TEN-SITE.netlify.app`.
- Dữ liệu cũ trên Cloudflare **không tự chuyển sang**. Muốn giữ thì vào trang cũ → Lịch sử → Xuất CSV trước khi tắt.

## 5. Kiểm tra sau khi deploy

- `https://TEN-SITE.netlify.app/api/health` → `{"ok":true,...}`
- Trang chủ `/` là trang giới thiệu; bấm **Bảng điều khiển** để vào `/bang-dieu-khien`.
- Sau 2–3 phút YOLO UNO chạy: tab **Lịch sử** → Kết nối → thấy điểm dữ liệu.
- Bấm thử đèn / bơm / quạt.

## 6. Chi phí (gói Free, 300 credit/tháng)

Hàm chạy tính theo thời gian (10 credit / GB-giờ), mỗi lần deploy production tốn 15 credit.
Ước tính: cron mỗi phút + YOLO UNO gửi mỗi phút ≈ 100–150 credit/tháng, còn lại đủ cho người xem và khoảng 8–10 lần deploy.
Nếu gần hết credit, sửa `schedule:'* * * * *'` trong `netlify/functions/cron.mjs` thành `'*/5 * * * *'` (cảnh báo mất kết nối sẽ chậm hơn vài phút).

## 7. Chạy kiểm tra trên máy

```
npm install
npm test
```
(71 bài kiểm tra, gồm 3 bài chạy thử máy chủ Netlify với Netlify Blobs giả lập.)
