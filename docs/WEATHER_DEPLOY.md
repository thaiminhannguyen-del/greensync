# GreenSync · Dự báo thời tiết + Web Push (20/11/2026)

## Những gì được thay đổi

- **Tổng quan:** mục **Dự báo thời tiết** ở trên **Thông số môi trường**, gồm dự báo ngoài trời, nhiệt độ, mưa 6 giờ, gió giật, diễn biến theo giờ và thông báo thời tiết.
- **Giám sát:** chỉ một dòng **Tình trạng đất** (lấy giá trị hợp lệ từ cảm biến A0, nếu sau này có B mới tính trung bình), giữ nguyên dữ liệu thô và luồng điều khiển.
- **Cloudflare Worker:** `GET /api/weather`, `scheduled()` (Cron `*/15 * * * *`), phân tích mưa/dông/nóng/gió, Web Push sử dụng **đúng KV SUBSCRIPTIONS và VAPID hiện có**. Không tự điều khiển thiết bị.
- **PWA:** cache thêm `weather-panel.js` và `weather-panel.css`.
- **Không sửa:** `firmware/`, ánh xạ GPIO, relay, MQTT, API bridge, ngưỡng điều khiển, cơ cấu bơm/quạt/đèn.

## 1. Hãy kiểm tra site thật đang chạy loại nào

Địa chỉ cậu đưa: `https://greensync.tranthanhliem-cmpp.workers.dev/`.

**Quan trọng:** Tớ chưa đăng nhập tài khoản Cloudflare của cậu và chưa chứng minh được Worker trên mạng có cùng mã nguồn với ZIP. Trước khi ghi đè Worker đang chạy, hãy sao lưu code/cấu hình hoặc lưu lại Deployment cũ để rollback. Nếu bên ngoài đã sửa Worker sau khi tạo ZIP cũ, phải đối chiếu trước khi deploy để không mất thay đổi đó.

Dưới đây có **hai cách**. Chọn cách A nếu *trang GreenSync thực sự mở ngay tại địa chỉ `...workers.dev` trên*. Chọn cách B nếu web được host trên Cloudflare Pages còn Worker chỉ xử lý API.

## A. Deploy cả web và backend vào Worker hiện tại `greensync` (phù hợp URL cậu gửi)

Tớ đã tạo file **`worker/wrangler.greensync.jsonc`** với:

- `name: "greensync"` (để sử dụng URL `greensync.tranthanhliem-cmpp.workers.dev`);
- `assets.directory: "../site"` (tải toàn bộ website kèm Worker, không cần deploy Pages lần nữa);
- `triggers.crons: ["*/15 * * * *"]`;
- `SITE_ORIGIN`: đã điền URL mà cậu gửi;
- `WEATHER_LOCATION: "Cà Mau"`, `WEATHER_LAT: "9.1764"`, `WEATHER_LON: "105.1524"` (tọa độ tham chiếu khu vực trung tâm thành phố, không phải định vị chính xác của nhà kính);
- `ALLOW_REAL_OUTPUTS: "false"` **giữ nguyên khóa thiết bị thật**.

**Trước khi deploy:** mở `worker/wrangler.greensync.jsonc` và thay **đúng 2 ID KV có sẵn** vào `kv_namespaces`:

1. `SUBSCRIPTIONS` = KV đang lưu đăng ký Web Push.
2. `DEVICE_STATE` = KV đang lưu trạng thái ESP32.

Không tạo KV mới nếu đã có KV cũ, vì có thể mất lịch sử và đăng ký Push hiện tại. Các biến môi trường bảo mật (`DEVICE_TOKEN`, `APP_ACCESS_TOKEN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_PAIRING_CODE`, `INGEST_TOKEN`) phải tiếp tục nằm trong **Worker Secrets**, không đưa vào mã nguồn hay ZIP.

Giải nén `GreenSync_Weather_Full_Source.zip`, mở **PowerShell** trong `GreenSync/worker`, chạy:

```powershell
npm install
npx wrangler login
npx wrangler deploy --config wrangler.greensync.jsonc
```

Lệnh trên tải cả **trang web** và **backend**, đồng thời đăng ký Cron. Không cần tải thêm ZIP lên Pages trong cách A.

Nếu cần kiểm tra trước khi deploy thật, chạy `npx wrangler deploy --config wrangler.greensync.jsonc --dry-run`. Thao tác này không thay thế việc kiểm tra KV/Secrets trên Cloudflare.

## B. Nếu web thực sự nằm trên Cloudflare Pages

- Ở `worker/wrangler.jsonc`, **giữ Worker name hiện tại đúng theo Cloudflare**, nhập ID KV hiện có và `SITE_ORIGIN` là URL Pages thực tế. Tớ đã thêm Cron vào cấu hình này.
- Trong `site/push-config.js`, chỉ để **URL backend Worker thực**. Bản bàn giao đã điền URL mà cậu gửi; sửa nếu đó không phải backend.
- Trong PowerShell, ở `GreenSync/worker`, chạy `npm install`, `npx wrangler login`, `npx wrangler deploy`.
- Deploy riêng `GreenSync_Weather_Web_Ready.zip` qua Cloudflare Pages → **Create deployment**.

## 2. Kiểm tra sau khi deploy

1. Mở `https://greensync.tranthanhliem-cmpp.workers.dev/` → ở Tổng quan thấy **Dự báo thời tiết** nằm phía trên **Thông số môi trường**.
2. Mở `https://greensync.tranthanhliem-cmpp.workers.dev/api/weather` → kỳ vọng HTTP 200, JSON `{ "ok": true, "source": "Open-Meteo", ... }`; nếu HTTP 503, kiểm tra `DEVICE_STATE`, quyền gọi `api.open-meteo.com`, cấu hình Worker và log.
3. Vào Giám sát → nhìn **Tình trạng đất** (không còn hai dòng khu A/B). Không có dữ liệu thật thì vẫn báo **Chưa có dữ liệu**, không bịa giá trị.
4. Trong Cloudflare → Workers & Pages → `greensync` → **Settings / Triggers / Cron Triggers**, kiểm tra `*/15 * * * *`. Việc triển khai Cron có thể mất ít phút để phát tán, không phải mỗi 15 phút là bảo đảm push đến ngay.
5. Điện thoại → GreenSync → Cài đặt → bật **Nhận thông báo** và cấp quyền. Nếu iPhone, dùng Safari thêm GreenSync ra Màn hình chính, sau đó bật Push trong web app.
6. Kiểm tra `SUBSCRIPTIONS`, các secret VAPID cũ, `SITE_ORIGIN`. **Đừng tạo khóa VAPID mới** nếu đã có đăng ký hoạt động, vì các đăng ký cũ sẽ không còn hợp lệ nếu đổi khóa.

## 3. Cách cảnh báo hoạt động

- Dữ liệu Open-Meteo được Worker lấy lại định kỳ **15 phút**; trang đang mở hỏi kết quả mỗi **5 phút** và có nút **Cập nhật**.
- Dự báo ngoài trời chỉ là **dữ liệu tham khảo**, không phải đo bằng cảm biến ESP32.
- Cảnh báo theo quy tắc tham khảo: xác suất mưa >=75% **và** lượng mưa dự kiến >=3 mm trong 6 giờ; WMO dông; nhiệt độ cao nhất ngày >=35°C; gió giật 6 giờ >=55 km/h. Cảnh báo không phải bản tin thiên tai chính thức.
- Web hiển thị các cảnh báo và tóm tắt ngày. **Web Push gửi khi lần đầu xuất hiện mỗi loại cảnh báo trong ngày**, và gửi **một bản tin tổng hợp mỗi ngày trong khoảng 07:00–10:00 theo giờ Việt Nam**. Tránh lặp mỗi chu kỳ 15 phút. Các thay đổi nhỏ của dự báo vẫn được cập nhật ở web, nhưng không làm điện thoại reo liên tục.
- Chỉ đăng ký điện thoại và VAPID đúng mới nhận Web Push; Cloudflare có thể chấp nhận gửi nhưng thiết bị vẫn có thể chậm hoặc không hiển thị do mạng/quyền thông báo/tiết kiệm pin. Khi chưa có người đăng ký, không có người nhận push.
- Khi mất dữ liệu mới, web báo lỗi hoặc **dữ liệu cũ**; không hiển thị giá trị dự báo cũ như vừa đo được. Không thay đổi điều khiển phần cứng.

## 4. Nếu muốn đổi khu vực

Trong `worker/wrangler.greensync.jsonc`, sửa `WEATHER_LOCATION`, `WEATHER_LAT`, `WEATHER_LON` (dữ liệu dự báo dựa trên tọa độ đó), rồi deploy lại Worker. Không cần sửa firmware.

## 5. Bằng chứng thử nghiệm và giới hạn

Xem `docs/WEATHER_TEST_REPORT.md`. Đã kiểm thử bằng mock Open-Meteo, mock Worker KV/Push và Chromium desktop/mobile. **Chưa truy cập được bản Worker Cloudflare thực tế hoặc cảm biến thật**. Chưa xác minh Push hiển thị trên điện thoại thực. Trạng thái toàn hệ thống vẫn `NEEDS VERIFICATION` cho các hạng mục đó.
