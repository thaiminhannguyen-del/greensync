> GreenSync chạy trên **Netlify** (giao diện + máy chủ). Hướng dẫn: `HUONG_DAN_NETLIFY.md`.

# GreenSync GS1 · History chạy ngầm + Camera AI + Email + Web Push

**Bản hiện hành: 09/12/2026. Đọc `BAT_DAU.md` trước khi deploy.**

- Worker duy nhất: `greensync-stem`.
- History dùng Durable Object SQLite `MONITOR_STATE` hiện có; không tạo Worker hoặc D1 mới.
- Firmware chính duy nhất: `firmware/GreenSync_OhStem_Final.py` hoặc `.json`.
- Firmware gửi History HTTPS mỗi phút trực tiếp từ YOLO UNO; cần `DEVICE_TOKEN` và `history_ca.der` được cấu hình một lần.
- MQTT username cố định: `greensync`.
- 4 relay giữ nguyên; R1 hoàn toàn thủ công. Servo cửa D12 dùng V22/V23.
- Telegram đã tắt; Email/Web Push chỉ dành cho cảnh báo bất thường. Thông báo thường/thời tiết/AI chỉ ở website.
- Camera AI Teachable Machine vẫn cần Camera Station hoặc trình duyệt xử lý ảnh hoạt động; History cảm biến không phụ thuộc website.

## Tệp quan trọng

- `BAT_DAU.md`: hướng dẫn cấu hình và deploy theo đúng Worker hiện tại.
- `CAP_NHAT_HISTORY.md`: kiến trúc lưu History trực tiếp.
- `firmware/GreenSync_OhStem_Final.py`: firmware Python chính.
- `firmware/GreenSync_OhStem_Final.json`: file import OhStem.
- `tools/export_worker_ca.ps1`: xuất CA cert cho HTTPS trên YOLO UNO.
- `docs/TEST_2026-12-09.md`: báo cáo kiểm thử và giới hạn nghiệm thu.

Các phần mô tả phiên bản GS1/V3 cũ bên dưới chỉ là tài liệu lưu trữ; không nạp firmware legacy hoặc chạy Wrangler config cũ.

---

# GreenSync GS1 Weather + AI Vision (2026-11-25)

Phiên bản hiện tại dùng MQTT GS1, giữ website dự báo thời tiết V3.2. Firmware chính: `firmware/GreenSync_YOLO_UNO_GS1_AI_Vision.py`. Các file firmware HTTP, simulator, Wokwi và bài kiểm thử V3.2 cũ được giữ nguyên để tham khảo; không dùng chúng để nạp lên YOLO UNO đang chạy GS1.

Đọc `HUONG_DAN_AI_VISION.md` trước khi nạp / deploy. Worker backend không sửa. File wrangler.greensync.jsonc dùng hai KV ID đã được người dùng cung cấp trong PowerShell; đối chiếu với cấu hình đang chạy trước khi dùng. Ưu tiên chỉ thay thư mục site trên máy hiện có để giữ cấu hình và secrets.

> **Bản kiểm thử lại 19/11/2026:** xem `docs/RECHECK_2026_11_19.md` để đọc các bản vá HTTP và 175 ca kiểm thử. Triển khai web từ gói Web Ready mới; firmware và Worker không thay đổi.

# GreenSync · YOLO:UNO AGRINOVA V2 Wiring Redesign · Candidate V3.1

**Tình trạng: phần mềm đã được kiểm thử mô phỏng; phần cứng thật CHƯA xác minh.**
Bản này xây trên GreenSync Source trước đó và mã Blockly/Python `AGRINOVA V2.json` của người dùng; không đưa mật khẩu từ JSON cũ vào ZIP.

## Phần mới

- Code gốc là OhStem **YOLO:UNO ESP32-S3**, không phải ESP32 classic: A0 cho cảm biến đất; I²C DHT20/VEML6040/LCD1602/ACD1100 và relay 4 kênh.
- Ngữ nghĩa: R2=đèn, R3=quạt, R4=bơm, R1 chưa gán. Các chân/cổng vẫn là CANDIDATE, chưa đo dây.
- Core hỗ trợ **1 cảm biến đất**, `soilTwo=null`, không tạo số đo giả ở khu B.
- Hỗ trợ CO₂ (ppm), ánh sáng raw (lux), mặt web có card riêng; % ánh sáng chưa chuẩn hóa vẫn trống.
- Ngăn gửi lệnh sai từ cấu hình MQTT OhStem V2 cũ vì V5–V8 không đồng nghĩa với GreenSync.
- Cloudflare Worker giữ cổng điều khiển khóa mặc định, nhận telemetry optional CO₂/lux và ưu tiên lệnh đổi chế độ.
- Có simulator riêng mô phỏng đúng I²C (địa chỉ logic) + A0 + ánh xạ relay, 0 thao tác vật lý.

## Tài liệu bắt buộc

**Đọc `docs/YOLO_UNO_MAPPING.md` trước khi nối dây hoặc nạp firmware.**
Hướng dẫn triển khai Cloudflare vẫn ở `docs/DEPLOY.md` và giao thức cũ/tương thích ở `docs/API.md`.
Kiểm thử V3.1 mô hình YOLO:UNO: `docs/LIVE_LOG_YOLO_UNO.md`.

## Chạy mô phỏng offline

```bash
cd GreenSync
python -S -m unittest discover -s tests -v
python simulator/mock_yolouno_device.py --cycles 3 --interval 0
cd worker && npm test
```

## Firmware YOLO:UNO

`firmware/main_yolouno.py` là entrypoint **được chuẩn bị nhưng chưa nạp/thử trên bo thật**.
Sau khi xác minh đúng thiết bị và cấu hình, sao lưu `main.py` cũ rồi có thể dùng
`main_yolouno.py` làm `main.py` của OhStem MicroPython với các thư viện cần thiết.
Mặc định tất cả cảm biến thật và đầu ra vật lý đều khóa; dù kết nối Cloudflare
thành công vẫn chỉ dùng `MockYoloUnoWiring` và `MockI2CRelay`.
Các secret chỉ nằm trong `device_secrets.py` do chủ thiết bị tự tạo, không nằm trong gói.

## Bảo mật

File AGRINOVA V2.json gốc có thông tin đăng nhập Wi-Fi/MQTT dạng plain text.
**Hãy đổi các mật khẩu/khóa đã dùng đó** trước khi triển khai. Chúng không được
chuyển sang mã nguồn GreenSync mới. Đừng bật `ALLOW_REAL_OUTPUTS=true` trên Worker.

## Hạn chế

- Chưa có test điện áp, dòng, relay vật lý, chất lượng Wi-Fi/TLS trên ESP32-S3,
  Cloudflare KV thật, hay hiển thị browser thật. Không chứng nhận vận hành unattended.
- Wokwi cũ của ESP32 classic vẫn giữ làm tham chiếu legacy, **không được dùng để đấu bo YOLO:UNO**.
- Chương trình Yolo:Uno mới viết độc lập trên firmware OhStem, không giả vờ có thể
  nhập nguyên `main_yolouno.py` vào Blockly và chạy ngay.


## Cập nhật giao diện GreenSync (19/11/2026)

- Logo `site/logo.png` được thay bằng ảnh PNG mới do người dùng chọn.
- Tên hiển thị vẫn là **GreenSync**; mô tả trên giao diện đổi thành **Nhà kính xanh thông minh**.
- Biểu tượng cài ứng dụng PWA và favicon được tạo lại từ cùng logo; đổi phiên bản cache Service Worker để tránh giữ hình cũ.
- Không thay đổi cấu hình GPIO, firmware, relay, backend hoặc logic cảm biến. Chưa deploy lên Cloudflare.
- Muốn cập nhật website chỉ cần tải ZIP `GreenSync_Nha_Kinh_Xanh_Thong_Minh_Web_Ready.zip` lên Cloudflare Pages.

## Mở rộng dự báo thời tiết (20/11/2026)

Bảng dự báo thời tiết ngoài trời, cảnh báo Web Push định kỳ và dòng Tình trạng đất gộp lại được bổ sung theo yêu cầu. Tính năng không sửa firmware và không tự điều khiển tải thật.

**Xem hướng dẫn riêng:** `docs/WEATHER_DEPLOY.md` và `docs/WEATHER_TEST_REPORT.md`.

## Hoãn tưới theo dự báo mưa (29/12/2026)

`firmware/GreenSync_OhStem_Final.py` tự lấy dự báo 6 giờ tới từ Open-Meteo mỗi 30 phút (HTTP, không cần tài khoản hay website).

- Hoãn tưới tự động khi xác suất mưa từ 75% và tổng lượng mưa từ 3 mm, tối đa 6 giờ. Mốc lịch bị hoãn được tưới bù một lần.
- Vẫn tưới ngay khi đất thấp hơn ngưỡng khô 10%, khi mất dự báo hoặc dự báo cũ quá 2 giờ. Bơm thủ công không bị ảnh hưởng.
- Kênh `V25`: `0` tắt, `1` bật, `2` thử 5 phút với mưa giả lập. Trạng thái nằm trong trường `rain` của `V19`.
- Chỉnh ngưỡng ở các hằng số `RAIN_*` đầu file. Kiểm thử: `python3 -m unittest tests.test_rain_delay`.
