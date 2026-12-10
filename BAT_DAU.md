> **Cập nhật 09/12/2026:** GreenSync đã chuyển sang Netlify. Xem `HUONG_DAN_NETLIFY.md`. Hướng dẫn Cloudflare bên dưới chỉ để tham khảo.

# GreenSync GS1 · History chạy ngầm + Camera AI + cảnh báo
**Bản 09/12/2026 — cần nghiệm thu trên Cloudflare và phần cứng thật.**

**Gói FULL đã ghép sẵn:** không cần chép thêm bản vá. File `worker/wrangler.greensync.jsonc` lấy từ bản FULL STEM trước, giữ hai KV ID và binding SQLite, đã đổi Cron thành mỗi phút. Đối chiếu với Dashboard thật trước khi deploy. Không dùng `worker/wrangler.jsonc` (cấu hình legacy). Chưa kiểm chứng KV ID/tài khoản trên Cloudflare thực tế. Cần tạo `history_ca.der` trên máy cậu và điền khóa `DEVICE_TOKEN` như hướng dẫn bên dưới.

## Bản này làm gì?

- Giữ nguyên Worker `greensync-stem`, KV hiện có và Durable Object SQLite `MONITOR_STATE`.
- Không tạo Worker mới, không tạo D1 mới. History dùng chung SQLite của Durable Object đang có.
- YOLO UNO gửi dữ liệu cảm biến trực tiếp qua HTTPS mỗi 60 giây. Đóng website/máy tính/điện thoại thì History vẫn tiếp tục nếu YOLO UNO có điện, Wi-Fi, đồng hồ đã đồng bộ và kết nối được Worker.
- MQTT username được cố định là `greensync` trên firmware, website, Camera Station và History.
- Giữ 4 relay: R1 máy bơm thuốc (thủ công), R2 đèn, R3 bơm tưới, R4 quạt.
- Servo cửa D12: 0° đóng, 90° mở. Công tắc đồng bộ cửa với quạt mặc định tắt; có nút mở/đóng thủ công. Bấm điều khiển thủ công sẽ tắt đồng bộ để không bị quạt ghi đè.
- R1 hoàn toàn thủ công. AI không tự bật relay. Thông báo bệnh trên web có nút dẫn đến điều khiển R1.
- Thông báo thông thường (dự báo thời tiết, nhiệt độ/độ ẩm cần theo dõi, AI nhận diện) chỉ nằm trong hộp thư website. Cảnh báo bất thường/lỗi cảm biến/thiết bị ngoại tuyến gửi Email + Web Push.
- Telegram đã tắt khỏi giao diện và backend không gửi Telegram. Secret Telegram cũ nếu còn trên Cloudflare không được dùng.

## 1. Cấu hình Google Apps Script / Email

Nếu đã triển khai Apps Script bản Email mới và có URL `/exec` hoạt động thì giữ nguyên. Nếu chưa:

1. Mở dự án `GreenSync Mail` bằng `clbroboticshtk@gmail.com`.
2. Thay toàn bộ nội dung bằng `mail/Code.gs` trong gói này, lưu lại.
3. Giữ Script Property `MAIL_SHARED_SECRET` hiện có. Nếu chưa có, tạo chuỗi ngẫu nhiên 32 byte và lưu vào Script Properties với đúng tên `MAIL_SHARED_SECRET`.
4. Deploy → Manage deployments → Edit → chọn New version, giữ nguyên URL `/exec`, chạy dưới tư cách **Tôi**, quyền truy cập **Anyone** nếu chính sách Google Workspace cho phép.
5. Cloudflare Worker `greensync-stem` phải có Secret `MAIL_WEBAPP_URL` (URL `/exec`) và `MAIL_SHARED_SECRET` (cùng giá trị Script Property). Giữ nguyên VAPID/Web Push secrets.

Email chỉ gửi cảnh báo bất thường. Thông báo thường và thời tiết chỉ xuất hiện trong website.

## 2. Deploy Worker hiện tại (không tạo Worker mới)

Giải nén bản vá vào thư mục mã nguồn GreenSync hiện đang dùng, giữ nguyên file cấu hình Wrangler hiện có. Mở PowerShell trong `GreenSync/worker`.

**Quan trọng:** Gói cập nhật không thay thế `wrangler.greensync.jsonc`, vì file đó phải giữ chính xác KV namespace IDs và bindings của tài khoản Cloudflare đang chạy. Không dùng file Wrangler rỗng hoặc tự tạo KV mới. Nếu không còn file cấu hình cũ, gửi tớ file `wrangler.greensync.jsonc` đang dùng để ghép đúng ID trước khi deploy.

Kiểm tra file Wrangler hiện có:
- `name`: `greensync-stem`
- `SITE_ORIGIN`: `https://greensync-stem.tranthanhliem-cmpp.workers.dev`
- KV namespace IDs phải trùng Dashboard của Worker cũ.
- Binding `MONITOR_STATE` dùng Durable Object SQLite hiện có; giữ nguyên class/migration đã deploy. Không tạo D1.
- `triggers.crons` cần có `"*/1 * * * *"` để kiểm tra ngoại tuyến mỗi phút. Nếu đang là `*/15 * * * *`, đổi thành mỗi phút trong file hiện có rồi deploy.

Chạy từng lệnh:

```powershell
npm.cmd install
npx.cmd wrangler whoami
npx.cmd wrangler deploy --config wrangler.greensync.jsonc --keep-vars --dry-run
```

Chỉ khi `whoami`, Worker name, KV IDs, binding `MONITOR_STATE` và dry-run đều đúng mới deploy:

```powershell
npx.cmd wrangler deploy --config wrangler.greensync.jsonc --keep-vars
```

Cron đã đổi thành mỗi phút để phát hiện YOLO UNO mất kết nối trong khoảng 2–3 phút. Dự báo thời tiết được cache riêng 15 phút và không gửi Email/Push.

## 3. Cấu hình một lần cho History trực tiếp từ YOLO UNO

### 3.1. Dùng DEVICE_TOKEN hiện có

Worker API `/api/bridge/device/telemetry` xác thực bằng Secret `DEVICE_TOKEN`.
- Nếu Worker `greensync-stem` đã có `DEVICE_TOKEN`, **giữ nguyên và dùng đúng giá trị đó trong firmware**.
- Nếu chưa có, tạo một chuỗi ngẫu nhiên dài ít nhất 32 ký tự, rồi chạy trong `GreenSync/worker`:

```powershell
npx.cmd wrangler secret put DEVICE_TOKEN --config wrangler.greensync.jsonc
```

Dán chuỗi mới khi Wrangler hỏi. Không gửi token trong chat hoặc ảnh chụp. Không thay token nếu hệ thống đã có token hoạt động.

### 3.2. Xuất CA certificate để YOLO UNO xác thực HTTPS

Từ thư mục gốc `GreenSync`, chạy:

```powershell
powershell -ExecutionPolicy Bypass -File tools\export_worker_ca.ps1
```

Script kiểm tra chứng chỉ HTTPS của `greensync-stem.tranthanhliem-cmpp.workers.dev` bằng Windows Certificate Store rồi tạo:

`firmware/history_ca.der`

Dùng File Manager/Upload Files trong OhStem để tải `history_ca.der` vào thư mục gốc của filesystem YOLO UNO. Không đổi tên file.

### 3.3. Nạp firmware mới

File firmware chính duy nhất:
- `firmware/GreenSync_OhStem_Final.json` — import vào OhStem.
- `firmware/GreenSync_OhStem_Final.py` — mã Python tương ứng.

Trong code cục bộ, điền:
- `WIFI_SSID`
- `WIFI_PASSWORD`
- `DEVICE_TOKEN` = đúng giá trị Secret `DEVICE_TOKEN` của Worker.

Giữ nguyên:
- `MQTT_USERNAME = 'greensync'`
- `HISTORY_HOST = 'greensync-stem.tranthanhliem-cmpp.workers.dev'`
- `DEVICE_ID = 'farm-01'`
- `HISTORY_CA_FILE = 'history_ca.der'`

Nạp chương trình lên YOLO UNO. Firmware giữ logic 4 relay GS1; không dùng các firmware legacy trong thư mục lưu trữ.

### 3.4. Cách xác nhận History chạy độc lập

Sau khi cấp nguồn, YOLO UNO sẽ:
1. Kết nối Wi-Fi và MQTT.
2. Đồng bộ giờ NTP để xác thực TLS.
3. Đọc cảm biến tại mạch.
4. Gửi HTTPS trực tiếp tới Worker mỗi 60 giây.
5. Worker lưu vào SQLite `MONITOR_STATE` theo username `greensync`, một mẫu/phút, giữ 8 ngày.

Khi thành công, console OhStem in `History sync OK`. Khi chưa cấu hình token/CA, LCD hiện `SERVER SETUP`; khi TLS/API lỗi, LCD hiện `SERVER ERROR`; khi chưa có giờ NTP, LCD hiện `TIME WAIT`.

Firmware tạm hoãn gửi History trong lúc R1 hoặc R3 đang chạy để tránh ảnh hưởng thời hạn an toàn của bơm; mẫu có thể có khoảng trống ngắn trong thời gian bơm hoạt động. Các cảm biến và điều khiển tại mạch vẫn chạy.

## 4. Cửa D12 và quạt

- Servo D12: 0° đóng, 110° mở (chỉnh DOOR_OPEN_ANGLE).
- Vào Điều khiển → Cửa nhà kính, bật **Đồng bộ cửa với quạt** để cửa mở khi quạt bật và đóng khi quạt tắt.
- Khi quạt chạy theo nhiệt độ, cửa theo trạng thái quạt. Nếu YOLO UNO ở chế độ thủ công, cửa chỉ theo quạt khi người dùng bật/tắt quạt thủ công.
- Nút Mở cửa/Đóng cửa là lệnh thủ công; lệnh thủ công tự tắt đồng bộ cửa với quạt.
- Công tắc đồng bộ mặc định tắt. Không tự bật khi chưa thử servo/cơ cấu cửa.
- Nếu cảm biến nhiệt độ lỗi hoặc dữ liệu cảm biến quá cũ, servo không tự đổi trạng thái. Quạt giữ logic tự động cũ.

## 5. History và biểu đồ

- Tab Lịch sử có Biểu đồ tổng quan (cột, thang quy đổi 0–100) phía trên và Biểu đồ chi tiết (đường) phía dưới.
- Cả hai dùng chung mốc 12 giờ, 24 giờ, 48 giờ, 3 ngày, 5 ngày, 7 ngày.
- Giãn cách điểm tự động; tự làm mới mỗi 3 phút; không còn hai tùy chọn cấu hình này.
- Sáu thông số: nhiệt độ, độ ẩm không khí, độ ẩm đất, ánh sáng lux, ánh sáng tương đối, CO₂.
- Dữ liệu thiếu để trống, không nội suy hoặc tạo số giả. Xuất CSV. Giữ 8 ngày.
- Website không cần mở để YOLO UNO ghi lịch sử. Khi mở website, đăng nhập quyền giám sát cũ và xem dữ liệu.

## 6. Camera AI và cảnh báo

- Link Teachable Machine mặc định: `https://teachablemachine.withgoogle.com/models/QaF13FUWm/`.
- Có thể đổi link Image Model; nhãn lấy theo metadata của model và tên hiển thị được dịch/lưu tiếng Việt.
- Chỉ hiện Top 1 khi confidence **trên 70%**; từ 70% trở xuống hiện “Chưa nhận diện rõ”; chưa có dữ liệu/hết hạn thì để trống.
- Nhãn bệnh được bật cảnh báo và trên 90% tạo thông báo trong website, kèm nút dẫn tới R1. R1 vẫn phải được người dùng bấm thủ công.
- Camera AI OhStem không tự chạy Teachable Machine headless trên YOLO UNO. Để nhận diện khi đóng website, vẫn cần máy tính/Camera Station hoặc trình duyệt xử lý hình ảnh hoạt động. History cảm biến không phụ thuộc Camera Station.

## 7. Phân loại thông báo

**Chỉ trong website:** dự báo thời tiết, nhiệt độ/độ ẩm cần theo dõi nhưng chưa bất thường, ánh sáng thấp, phát hiện sâu bệnh, cửa/quạt đổi trạng thái.

**Email + Web Push + website:** nhiệt độ nghiêm trọng (mặc định ≥50°C), độ ẩm không khí <20% hoặc >90%, đất khô dưới ngưỡng, cảm biến mất dữ liệu trong 2 mẫu liên tiếp, YOLO UNO mất kết nối hơn 2 phút và các lỗi bất thường tương ứng. Có chống gửi lặp và thông báo phục hồi.

Ngưỡng 50°C và 20–90% là ngưỡng cảnh báo mặc định mới, không phải ngưỡng an toàn cho mọi loại cây. Cậu có thể yêu cầu chỉnh theo loại cây/nhà kính.

## 8. LCD và trạng thái lỗi

LCD luân phiên hiển thị lỗi đang tồn tại:
- `WIFI ERROR`
- `MQTT ERROR`
- `SERVER SETUP` / `SERVER ERROR`
- `TIME WAIT`
- `SENSOR ERROR`
- `SERVO ERROR`
- `DEVICE ERROR`

Khi lỗi được khắc phục, LCD quay lại trang thông số cảm biến. Nếu mất Internet hoàn toàn, thiết bị không thể tự gửi email ngay; Worker phát hiện mất dữ liệu và gửi cảnh báo khi backend vẫn hoạt động.

## 9. Giới hạn nghiệm thu

- Cần kiểm tra TLS/CA, `DEVICE_TOKEN`, MQTT và SQLite trên YOLO UNO/Cloudflare thật.
- Nếu LCD báo `SERVER SETUP`, kiểm tra `DEVICE_TOKEN` và file `history_ca.der` trên board.
- Nếu LCD báo `SERVER ERROR`, kiểm tra Wi-Fi, URL Worker, Secret `DEVICE_TOKEN`, giờ NTP và CA.
- Nếu website không tự kết nối MQTT, kiểm tra Worker/website và broker; username cố định là `greensync`.
- Camera AI cần Camera Station hoặc trình duyệt chạy liên tục; không được hiểu nhầm rằng bật YOLO UNO sẽ tự chạy mô hình Teachable Machine.
- Telegram đã tắt. Các secret Telegram cũ không được sử dụng.
