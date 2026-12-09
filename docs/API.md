# GreenSync HTTPS Bridge · Protocol v1

CORS chỉ cho Origin ở `SITE_ORIGIN`, xác thực Bearer riêng theo thiết bị/website.
Không lưu token trong site công khai. Các URL `/api/bridge/*` thuộc Worker,
không phải endpoint được cache bởi PWA.

| Endpoint | Quyền | Tác dụng |
| --- | --- | --- |
| GET `/api/bridge/health` | public | trạng thái cấu hình và khóa đầu ra |
| POST `/api/bridge/device/telemetry` | DEVICE_TOKEN | snapshot cảm biến + mock outputs |
| GET `/api/bridge/device/commands?deviceId=farm-01` | DEVICE_TOKEN | lấy lệnh mới, tối đa 12s |
| POST `/api/bridge/device/ack` | DEVICE_TOKEN | xác nhận `applied/blocked/rejected` |
| GET `/api/bridge/app/state?deviceId=farm-01` | APP_ACCESS_TOKEN | online, snapshot, ACK mới |
| POST `/api/bridge/app/command` | APP_ACCESS_TOKEN | gửi lệnh khi telemetry mới <=15s |

Payload telemetry:

```json
{"deviceId":"farm-01","bootId":"boot_abcd","seq":0,
 "sensors":{"temperature":27,"humidity":63,"soilOne":68,"soilTwo":66,"light":72},
 "outputs":{"light":false,"pump":false,"fan":false},
 "manualMode":false,"hardwareVerified":false,"wiringProfile":"MOCK",
 "irrigationStatus":{"config":{"mode":"moisture","days":[0,1,2,3,4,5,6],"slots":[]},"manual_mode":false,"clock_ready":false}}
```

Lệnh:

```json
{"deviceId":"farm-01","topic":"greensync/farm-01/feeds/V9",
 "payload":"1","requestId":"req_unique_12345678"}
```

ACK:

```json
{"deviceId":"farm-01","id":"req_unique_12345678","status":"applied","detail":"mock only"}
```

Thiết bị đọc `hardwareAllowed:false` mặc định. Firmware không ghi GPIO khi
`hardware_verified=False` hoặc `REAL_OUTPUTS_ENABLED=False` hoặc server từ chối.
Worker KV là store prototype (eventual consistency), không phù hợp mặc định
cho hệ thống nông nghiệp an toàn cao/đòi hỏi thời gian thực.
Lệnh từ web không phải xác nhận phần cứng đã tác động.

### Topic tương thích ứng dụng cũ

`V1 temperature, V2 humidity, V3 soilOne, V4 soilTwo, V5 light,
V6 lightRelay, V7 pumpRelay, V8 fanRelay, V9 mode(0 ESP auto/1 manual),
V10 presence, V12 lightOn, V13 lightOff, V14 soilDry, V15 pumpDuration,
V16 fanOn, V17 fanOff, V18 irrigation config(JSON), V19 irrigationStatus(JSON),
V20 UTC epoch`.

Worker chỉ nhận lệnh hướng ESP32 ở `V6–V10`, `V12–V18`, `V20`.
Hệ thống cảm biến push lên qua telemetry, không ghi `V1–V5` từ browser.

Bảo vệ: kiểm tra kiểu dữ liệu, giới hạn kích thước request, seq tránh replay,
deviceId allowlist, auth tách, TTL queue, idempotency requestId, từ chối offline.
**Vấn đề cần xác minh sau:** Cloudflare KV eventual consistency, tải thực,
TLS MicroPython, push browser OS, các ngưỡng an toàn linh kiện và nguồn điện.


## Bổ sung schema YOLO:UNO (tương thích ngược)

`telemetry.sensors` vẫn luôn có `temperature`, `humidity`, `soilOne`, `soilTwo`, `light`.
Cho phép thêm 2 khóa optional: `lightLux` (0..200000, unit lux), `co2Ppm` (200..100000, unit ppm).
Các trường này có thể là `null` khi chưa hiệu chuẩn / mất dây / sensor đang khởi động.
Một cảm biến đất => `soilTwo:null`, **không gửi bản sao giả của soilOne**.
Web hiển thị CO₂ và lux riêng, còn `light` cũ là phần trăm chuẩn hóa và chưa được cấp khi chưa hiệu chuẩn.
Xem `YOLO_UNO_MAPPING.md` về ý nghĩa kênh AGRINOVA V2; KHÔNG gửi trực tiếp V5/V6/V7 từ chương trình cũ đến GreenSync canonical.
