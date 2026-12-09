> **Chú ý với mã nguồn YOLO:UNO AGRINOVA V2:** Đọc `YOLO_UNO_MAPPING.md`.
> Đừng chọn cấu hình MQTT OhStem cũ để điều khiển trực tiếp GreenSync:
> V6 ở AGRINOVA V2 là **BƠM**, ở GreenSync là **ĐÈN**. Dùng HTTPS Worker.
> `ALLOW_REAL_OUTPUTS=false` và các cờ đầu ra vật lý giữ nguyên FALSE.

# Triển khai GreenSync trước khi có phần cứng

## 1. Cloudflare Worker (backend HTTP + Web Push)

Cần Node.js 22+, tài khoản Cloudflare, HTTPS.

1. `cd worker && npm install`
2. Nếu trước đây có KV Push SUBSCRIPTIONS, dùng lại ID cũ.
   Nếu chưa có: `npx wrangler kv namespace create SUBSCRIPTIONS`.
3. Tạo KV riêng cho bridge: `npx wrangler kv namespace create DEVICE_STATE`.
4. Điền hai namespace ID thực vào `worker/wrangler.jsonc`.
5. Điền `SITE_ORIGIN` **chính xác** URL Cloudflare Pages của GreenSync.
   `DEVICE_ID` mặc định `farm-01`; giữ `ALLOW_REAL_OUTPUTS="false"`.
6. Đặt secrets bằng `npx wrangler secret put DEVICE_TOKEN` và
   `npx wrangler secret put APP_ACCESS_TOKEN` (hai mã khác nhau, >=16 ký tự).
7. Để giữ Web Push đang có, cũng cần `PUSH_PAIRING_CODE`, `INGEST_TOKEN`,
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; tạo bằng hướng dẫn
   `worker/README_PUSH_SETUP.md` nếu chưa có.
8. `npx wrangler deploy`.
9. `https://<WORKER_URL>/api/bridge/health` phải trả `ready:true`.
   `hardwareAllowed` **phải là false**.

Worker của bản YOLO:UNO này tên **`greensync-api`** trong `worker/wrangler.jsonc` để không ghi đè Worker AGRINOVA cũ. URL public Worker mới phải được cập nhật ở bước tiếp.

## 2. Cloudflare Pages (website)

Sửa `site/push-config.js`: chỉ điền URL public Worker vừa deploy, không
điền token. Deploy toàn bộ nội dung `site/` lên Pages, `index.html` ở gốc.

Trên trình duyệt, mở **Cài đặt -> Kết nối -> Loại kết nối**:
- `GreenSync · Internet HTTP`
- URL Worker HTTPS, deviceId = `farm-01`
- mã `APP_ACCESS_TOKEN` (chỉ giữ trong bộ nhớ phiên, nhập lại khi tải lại)
- Lưu cấu hình

**Không dùng kết nối MQTT OhStem mặc định** ở website bản này: code AGRINOVA V2 sử dụng V5-V8 khác GreenSync; UI đã chặn provider OhStem cũ để ngừa điều khiển sai tải. Sử dụng `GreenSync · Internet HTTP`; chế độ custom chỉ dùng sau khi xác minh ánh xạ. Không nhập mật khẩu Wi-Fi vào website.

## 3. ESP32 giả lập chạy trên PC (chưa cần board)

Trên máy có Python 3.9+ (simulator gốc vẫn có sẵn; bản YOLO:UNO chuyên biệt mô phỏng thêm A0/I²C):

```sh
export GREENSYNC_WORKER_URL="https://<WORKER_URL>"
export GREENSYNC_DEVICE_TOKEN="<DEVICE_TOKEN>"
python simulator/mock_yolouno_device.py --cloud --device farm-01
```

PowerShell:

```powershell
$env:GREENSYNC_WORKER_URL="https://<WORKER_URL>"
$env:GREENSYNC_DEVICE_TOKEN="<DEVICE_TOKEN>"
python simulator/mock_yolouno_device.py --cloud --device farm-01
```

Mở GreenSync trên máy tính/điện thoại khác. Dữ liệu giả sẽ đi qua Internet thật
đến Worker; các lệnh V9/V6–V8 chỉ đổi trạng thái **MockDriver**.
Để thử đứt dây cảm biến đất của bản YOLO:UNO, dùng `python simulator/mock_yolouno_device.py --cut-wire A0 --cycles 3 --interval 0` (offline). Các địa chỉ mô phỏng I²C: `I2C:0x38`, `I2C:0x10`, `I2C:0x2A`.
Để thử mất mạng: ngừng simulator rồi chạy lại; backend từ chối lệnh mới khi không
có telemetry gần đây, và không trả lệnh cũ quá 12 giây. Đây là mô phỏng, không chứng minh Cloudflare KV đã được thử thật.

## 4. YOLO:UNO sau khi kiểm tra dây thật

- Chụp rõ chữ YOLO:UNO, 4 cổng I²C, A0, nguồn/tải, mã module và hướng đấu dây.
- Đối chiếu `docs/YOLO_UNO_MAPPING.md`; tách biệt nó với `wokwi/` của ESP32 classic.
- Chỉnh **duy nhất cấu hình phần cứng của profile mới** `firmware/config/yolouno.py`
  (mã relay 2=đèn, 3=quạt, 4=bơm là ứng viên dựa trên JSON, chưa đo thực).
- Chỉnh `firmware/config/network.py` với URL Worker thực.
- Tạo `device_secrets.py` từ `firmware/device_secrets.example.py` chỉ trên thiết bị với Wi-Fi và `DEVICE_TOKEN`; không đưa file này lên Pages hoặc GitHub.
- Không dùng `firmware/main.py` cũ (ESP32 classic) cho YOLO:UNO. Bản riêng YOLO:UNO có entrypoint `firmware/main_yolouno.py`; gói `GreenSync_YOLO_UNO_V3_1_Firmware_Mock.zip` đã đặt sẵn entrypoint thành `main.py`.
- **Chỉ dùng firmware bản mock khi chưa xác minh nguồn/mạch**. Chạy simulator PC và kiểm tra HTTPS trước; bản firmware chưa được thử thực tế trên YOLO:UNO, chưa xác minh thư viện TLS.
- Driver đọc thật và relay thật đều khóa mặc định, chưa được phép mở cho đến khi xác minh điện áp, pinout, cảm biến, nguồn, dừng khẩn cấp và kiểm thử tại chỗ.

**Giới hạn bảo mật:** Khả năng xác minh chứng chỉ TLS của từng bản MicroPython
ESP32 chưa được thử. Phải xác minh hoặc cấu hình CA pinning trước khi bật tải thật.
