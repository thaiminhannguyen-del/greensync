# Bật Web Push API cho GreenSync

Hướng dẫn này dành cho chủ dự án. Khi hoàn tất, **Cài đặt trên điện thoại chỉ có 1 công tắc Bật/Tắt**. Lần đầu bật, GreenSync sẽ xin quyền thông báo và yêu cầu nhập mã ghép nối (chỉ một lần cho mỗi lần đăng ký, mã không lưu trong website).

## Bước 1 — Deploy GreenSync Pages

Upload `GreenSync_YOLO_UNO_Web_Ready.zip` lên **Cloudflare Pages** tại link thử nghiệm, ví dụ `https://greensync-app.pages.dev`. Đảm bảo link HTTPS mở bình thường.

## Bước 2 — Tạo Cloudflare KV + Worker

Cài **Node.js 22 trở lên** trên máy tính. Giải nén **GreenSync_YOLO_UNO_Full_Source.zip**, mở PowerShell tại thư mục `worker`, chạy:

```powershell
npm install
npx wrangler login
npx wrangler kv namespace create SUBSCRIPTIONS
```

Cloudflare sẽ trả mã `id` của KV. Mở `wrangler.jsonc`:

- Thay `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` bằng `id` mới nhận.
- Thay `SITE_ORIGIN` bằng **đúng URL HTTPS của GreenSync** đang deploy, không có dấu `/` cuối.

Tạo khóa VAPID bằng:

```powershell
node generate-vapid.mjs
```

Lệnh in ra 2 giá trị `VAPID_PUBLIC_KEY` và `VAPID_PRIVATE_KEY`. **Không gửi khóa private cho người khác, không bỏ vào ZIP Pages.**

## Bước 3 — Lưu 5 bí mật

Chạy từng lệnh trong `worker`:

```powershell
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put VAPID_SUBJECT
npx wrangler secret put PUSH_PAIRING_CODE
npx wrangler secret put INGEST_TOKEN
npx wrangler deploy
```

Khi lệnh hỏi giá trị:

- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: dùng 2 giá trị vừa tạo.
- `VAPID_SUBJECT`: địa chỉ liên hệ ở dạng `mailto:email@example.com` (thay email thật của cậu).
- `PUSH_PAIRING_CODE`: **mã riêng ít nhất 12 ký tự**, dùng để ghép điện thoại nhận Push. Không dùng chung với token gửi cảnh báo.
- `INGEST_TOKEN`: một **mã riêng khác** ít nhất 12 ký tự, dùng để cho phép ESP32/gateway hoặc lệnh thử gửi cảnh báo.

Sau khi chạy thành công, Cloudflare cấp URL Worker, ví dụ `https://greensync-api.<tên-tài-khoản>.workers.dev`. Mở `<URL Worker>/api/health`: nếu trả `"ready": true` là đủ cấu hình backend. Nếu chưa sẵn sàng, kiểm tra KV và secrets.

## Bước 4 — Kết nối website với Worker (1 lần)

Trong thư mục `site/` của **Full Source**, mở `push-config.js` và điền **chỉ URL Worker công khai**:

```js
window.GreenSync_PUSH = Object.freeze({
  apiBase: 'https://greensync-api.TEN-TAI-KHOAN.workers.dev'
});
```

Không điền mã ghép nối hoặc token vào file này. Sau đó ZIP lại **toàn bộ file nằm trong thư mục `site`**, sao cho `index.html` ở gốc ZIP và deploy lên **Cloudflare Pages**. Đây là bản site đã nối với Worker.

## Bước 5 — Bật thông báo trên điện thoại

- **Android:** Mở website HTTPS bằng Chrome hoặc ứng dụng PWA GreenSync.
- **iPhone iOS 16.4+:** Mở website bằng Safari, thêm vào Màn hình chính rồi mở GreenSync từ biểu tượng.
- Vào **Cài đặt → Nhận thông báo**, gạt công tắc sang **Bật**.
- Chấp nhận quyền thông báo của hệ điều hành, sau đó nhập `PUSH_PAIRING_CODE` khi được hỏi.
- Để tắt chỉ cần gạt lại, không cần nhập mã.

Nếu cấu hình Worker chưa xong, công tắc sẽ vô hiệu hóa và hiển thị lý do. Máy tính không hiện công tắc; vẫn dùng thông báo trong web và dấu `!` trên tab.

## Bước 6 — Thử gửi thông báo (chưa cần ESP32)

Trên Windows PowerShell, sau khi có Worker URL và INGEST_TOKEN, chạy:

```powershell
$worker = Read-Host "Nhap Worker URL (https://...workers.dev)"
$token = Read-Host "Nhap INGEST_TOKEN"
$headers = @{ Authorization = "Bearer $token" }
$body = @{ title = "GreenSync"; body = "Thong bao thu thanh cong"; level = "info" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$worker/api/event" -Headers $headers -ContentType "application/json" -Body $body
```

Khóa điện thoại rồi gửi lệnh. Worker trả JSON có `sent` (số request được dịch vụ push chấp nhận), `failed`, `registered`; **`sent: 1` chưa chứng minh điện thoại đã hiển thị**, cần nhìn trên thiết bị.

## Bước 7 — Tự gửi cảnh báo từ nông trại

Để thông báo được gửi ngay cả khi GreenSync đã đóng, **ESP32 hoặc một gateway đang chạy** phải gửi request HTTP bảo mật khi cảm biến phát hiện sự kiện. API:

```
POST https://<WORKER_URL>/api/event
Authorization: Bearer <INGEST_TOKEN>
Content-Type: application/json

{"title":"GreenSync","body":"Do am dat khu A thap hon nguong","level":"warning"}
```

Backend hỗ trợ `level: info | warning | error | critical`, tiêu đề tối đa 120 ký tự và nội dung tối đa 250 ký tự. Đừng gửi liên tục mỗi lần đọc cảm biến; nên phát hiện **chuyển trạng thái** và có cooldown.

**Quan trọng:** Đây là điểm nối vào phần cứng còn lại cần cấu hình riêng. Tệp Python ESP32 gốc *chưa* được sửa và không có tự động gửi HTTP. Không dùng bí mật của ESP32 trong code công khai.

## API và bảo mật

| Endpoint | Chức năng | Quyền |
|---|---|---|
| `GET /api/health` | Kiểm tra Worker đã sẵn sàng chưa | Công khai |
| `GET /api/vapid` | Lấy VAPID public key | Công khai |
| `POST /api/subscribe` | Ghi đăng ký thiết bị | `PUSH_PAIRING_CODE` |
| `POST /api/unsubscribe` | Hủy đăng ký | Cặp endpoint + auth thuộc thiết bị |
| `POST /api/event` | Gửi cảnh báo tới thiết bị đã đăng ký | `INGEST_TOKEN` |

Worker chỉ cho trình duyệt từ `SITE_ORIGIN` cấu hình gọi cross-origin. Mã ghép nối vẫn bắt buộc vì kiểm tra Origin **không** thay thế xác thực. Bí mật lưu bằng Cloudflare Worker Secrets, đăng ký thiết bị lưu trong Workers KV. Bản thử nghiệm gửi mỗi sự kiện cho tất cả thiết bị đã ghép nối, tối đa xử lý 200 subscription; chưa có tài khoản người dùng hoặc chia nhóm.

### Nếu gặp lỗi

- `Chưa cấu hình`: kiểm tra địa chỉ trong `site/push-config.js`, deploy lại Pages và làm mới PWA.
- `Mã ghép nối chưa đúng`: kiểm tra `PUSH_PAIRING_CODE` trong Worker Secrets.
- `Origin không được phép`: kiểm tra `SITE_ORIGIN` trong `wrangler.jsonc` có đúng host Pages.
- `VAPID chưa được cấu hình`: nhập lại các secrets.
- `Push không hiển thị`: kiểm tra quyền thông báo, iPhone có cài PWA chưa, mạng và cấu hình thông báo của thiết bị.
- Khi đổi khóa VAPID, cần **tắt đăng ký cũ, bật lại** trên điện thoại.
