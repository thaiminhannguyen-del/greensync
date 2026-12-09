# AKTT AUTONOMOUS ENGINEER V3.1 · LIVE EXECUTION LOG

TASK-ID: GS-AGRINOVA-V2-YOLO-UNO-MIGRATION
BUILD-ID: GS-YOLO-UNO-CANDIDATE-2026-11-17
GATE: **SIGNAL = UNKNOWN / NEEDS VERIFICATION (toàn hệ thống phần cứng/Cloudflare thật)**

## Stage 0 · Architect · PASS cho đặc tả đã xác định

- Nguồn: JSON Blockly + Python `AGRINOVA V2.json`, web+worker từ `GreenSync_Full_Source.zip`, 2 ảnh phần cứng và nguồn tham khảo OhStem.
- Khóa chức năng: giữ Pages/Workers/Web Push, HTTP API V1–V20, PWA; không đổi lệnh gốc trực tiếp sang mã relay sai.
- Source mapping: sensor A0, DHT20, VEML6040, ACD1100, LCD1602; relay I²C 2/3/4 = đèn/quạt/bơm. Relay1 unknown.
- Sơ đồ ảnh/nguồn chưa xác nhận, vì thế REAL_OUTPUTS và firmware GPIO/I²C outputs OFF.
- Test thực chạy tại Stage 0: 0 (phân tích cấu trúc, chưa thực thi).

## Stage 1 · Builder · PASS cho mã hoàn thành và kiểm tra tĩnh

- Tách cấu hình YOLO:UNO khỏi `ESP32_CLASSIC_CANDIDATE_UNVERIFIED`, không áp dụng GPIO 23/25/26/27 vào thiết bị thật.
- Viết `firmware/config/yolouno.py`, `ohstem_legacy.py`, `ohstem_sensors.py`, `ohstem_relay.py`, `ohstem_lcd.py`, `main_yolouno.py`.
- Chỉnh Controller dùng 1 probe, optional CO₂+lux, không tạo soilTwo; Worker thêm trường optional, ưu tiên xử lý V9; website thêm 2 card, chặn MQTT mặc định OhStem mismatch, xóa sensor stale.
- Mô phỏng riêng A0 + I²C + relay 4ch, `python simulator/mock_yolouno_device.py`.

## Stage 2 · Breaker C1 / C2 · RETURN TO BUILDER

**BUG-ID GS-UI-001 · FAIL xác nhận (vòng sửa 1)**
- Phản ví dụ: unit test Node HTTP facade chạy dưới VM không có `document`, lớp CO₂/lux mới truy cập `document` gây lỗi, khiến test hỏng và timer còn chạy.
- Root cause: code giả định luôn có DOM ngay trong hàm adapter.
- Sửa: kiểm tra `typeof document === 'undefined'` trước khi lấy element.
- Regression: kiểm thử frontend+backend chạy lại PASS.

**BUG-ID GS-ORDER-002 · FAIL xác nhận (vòng sửa 2)**
- Phản ví dụ: `V7` bơm xếp hàng trước `V9` chuyển thủ công 40ms, Worker trả lệnh bơm trước. File test đã có `mode gate must precede actuator command even when issuedAt values differ` từng FAIL `V7 !== V9`.
- Root cause: comparator cũ chỉ ưu tiên V9 nếu issuedAt bằng nhau.
- Sửa: mọi lệnh đổi chế độ V9 luôn đứng đầu batch, giữ thứ tự thời gian trong cùng nhóm.
- Regression: toàn bộ test Worker PASS.

**RISK GS-LEGACY-003 · kiểm tra đối kháng và khắc phục**
- AGRINOVA V2: V6=bơm; GreenSync: V6=đèn. Giữ nguyên MQTT legacy bên cạnh web canonical có thể kích sai đầu ra.
- Sửa: chặn kết nối/ghi output ở provider `ohstem` mặc định, khuyến nghị GreenSync HTTPS (provider `custom` chỉ khi đã tự xác minh mapping).
- Không tuyên bố đã dùng mạch thật để tái hiện rủi ro.

**RISK GS-STALE-004 · kiểm tra hồi quy và khắc phục**
- Với một probe A0 `soilTwo=null`, giao diện MQTT adapter cũ chỉ phát số và giữ giá trị soilTwo trước đó trên trang.
- Sửa: event xóa các cảm biến null/offline và cập nhật card/đồ thị, không hiển thị số đo giả.

**ISSUE GS-ORIG-005 · phát hiện từ code gốc**
- `MODE=msg` dạng chuỗi nhưng so với `MODE==1` dạng số => logic AUTO gốc có thể không chạy.
- Cả hai nhánh CO₂ liên quan relay1 đều gọi `relay.set_relay(1,0)`; không suy đoán relay1 có tải gì.
- Thư viện độ ẩm đất giả định raw % cao=khô; bản mới đảo thành wetness %, vẫn yêu cầu đo thực để xác nhận.

## Stage 3 · Unit + simulated integration · PASS trong phạm vi mô phỏng

Các lệnh đã chạy trong môi trường CPython 3.13.5 / Node.js 22.16.0:

```sh
python -S -m unittest discover -s tests -q
cd worker && npm test
cd .. && python simulator/mock_yolouno_device.py --cycles 3 --interval 0
```

- Python tests thực chạy: **85**, PASS 85, FAIL 0, SKIP 0.
- Node tests thực chạy: **22**, PASS 22, FAIL 0, SKIP 0.
- Tổng bài kiểm thử độc lập đã chạy cuối: **107 PASS / 107**, không tính vòng FAIL trung gian.
- Demo simulator: **3 chu kỳ** liên tiếp, không tính vào 107 tests; cả ba cho `soilOne=45%`, `soilTwo=null`, `DHT20=29°C/64%`, `lightLux=25`, `co2Ppm=650`; tất cả output `false`, không viết GPIO/I²C thật.
- Tĩnh: **24/24 file Python**, **14/14 file JS/MJS** kiểm tra cú pháp, **4/4 file JSON** parse được.
- Các nhóm thử: ánh xạ old/new V1–V9, sai chế độ, giới hạn số đọc, dây A0 và I²C bị cắt, lúc online/offline, lệnh cũ, relay trùng kênh, bộ 4 relay giả, ưu tiên V9, optional CO₂/lux, không giả soilTwo, bảo vệ token/telemetry trong Worker KV giả.

**RISK GS-MEMORY-006 · sửa trước bàn giao**
- Bộ nhớ lịch sử các thao tác relay mock trước đây tăng ba mục mỗi chu kỳ polling, có thể ngốn RAM theo thời gian.
- Sửa: giới hạn nhật ký relay ở tối đa 60 mục, có test 1.000 chu kỳ.

**RISK GS-TICK-007 · phòng ngừa tràn bộ đếm thời gian**
- `time.ticks_ms()` trên MicroPython có thể quay vòng; trừ trực tiếp có thể làm thời gian bơm kéo dài sai sau rollover.
- Sửa: thêm `RolloverSafeClock` dùng `time.ticks_diff`; kiểm thử tick rollover khi hẹn giờ bơm và cú nhảy tick bất thường.
- Kết quả không thay thế watchdog phần cứng; chưa cho phép sử dụng tải thật.

## Stage 4 · Optimizer · NOT ACTIVATED

- Lý do: SIGNAL tổng vẫn **UNKNOWN**, chưa xác minh Cloudflare thật, MicroPython OhStem firmware hay điện/tải thực.
- Không claim đã đo hiệu năng trên board hoặc đo thời gian mạng thực.

## Chưa được kiểm chứng · UNKNOWN

- Chưa cấp nguồn/nạp firmware/test I²C sensor/relay vật lý; chưa đo chân và nguồn, relay1 load, ADC A0, điện áp bơm, quạt, đèn.
- Chưa kiểm chứng liệu `main_yolouno.py` chạy hoàn chỉnh trên bản MicroPython OhStem cụ thể của người dùng, chưa test TLS `urequests` với Worker Cloudflare thật.
- Chưa test UI thật trên Chrome/Safari, Web Push OS, Cloudflare KV eventual consistency, mạng ngoài Internet hoặc nguồn mất đột ngột với tải thật.
- `SENSOR_DRIVER_REAL_AND_VERIFIED=False`, `REAL_OUTPUTS_ENABLED=False`, `ALLOW_PHYSICAL_OUTPUTS=False` trong firmware. Worker mặc định `ALLOW_REAL_OUTPUTS=false`.

FINAL STATUS: **NEEDS VERIFICATION**. Logic mô phỏng PASS; không tự động bật tải thực hoặc tuyên bố không còn lỗi.
