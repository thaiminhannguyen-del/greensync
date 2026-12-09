# GreenSync × AGRINOVA V2 · YOLO:UNO / I²C / A0 (candidate)

## Phạm vi và nguồn bằng chứng

- `AGRINOVA V2.json` do người dùng gửi (gồm Blockly và Python): `"device":"yolouno"`, `from yolo_uno import *`, thư viện `relay_4chs`, `DHT20`, `VEML6040`, `ACD1100`, `LCD1602`, `Pins(A0_PIN)`.
- Ảnh mô hình đã cung cấp hỗ trợ nhận diện bo Wi-Fi, relay 4 kênh, LCD, đầu dò đất, quạt, bơm và cảm biến; **không chứng minh được chân cắm từng dây**.
- OhStem Green House: https://docs.ohstem.vn/en/latest/yolo_uno/green_house/tong_ket.html (sơ đồ mẫu, KHÔNG phải sơ đồ được xác minh của mô hình đang chụp).
- Relay I²C API (mã nguồn OhStem): https://raw.githubusercontent.com/AITT-VN/yolouno_extension_relay4ch/main/relay_4chs.py
- ACD1100 I²C trong thư viện được sử dụng: https://raw.githubusercontent.com/AITT-VN/yolouno_extension_smartcity/main/smartcity_acd1100.py
- Hướng dẫn độ ẩm đất OhStem: https://docs.ohstem.vn/en/latest/yolo_uno/green_house/bai_6.html

**Tình trạng tổng:** `UNKNOWN` về điện/bo thật/driver thật. Không có lần nào cấp nguồn hay nạp code lên bo thực tế.

## Đường tín hiệu được suy ra từ CODE, chưa đo dây

| Thiết bị logic | Bằng chứng trong JSON | Cổng / địa chỉ giả định | Vai trò GreenSync |
|---|---|---|---|
| Độ ẩm đất | `Pins(A0_PIN).read_analog_percent()` | A0 | `soilOne`, gửi wetness % |
| Đất khu B | Không có | không có | `soilTwo=null` (không bịa giá trị) |
| DHT20 | `await dht20.atemperature()` / `ahumidity()` | I²C `0x38` | `temperature`, `humidity` |
| VEML6040 | `veml6040_sensor.get_lux()` | I²C `0x10` | `lightLux` (lux thực), `light=null` nếu chưa chuẩn hóa |
| ACD1100 | `ACD1100(i2c_bus=...)` | I²C `0x2A`, vị trí cổng chưa biết | `co2Ppm` (optional) |
| LCD1602 | `.clear()`, `.show(...)` | I²C thường `0x21` | màn hiển thị, đang tắt |
| Module relay 4ch | `relay.set_relay(n,0/1)` | I²C thường `0x11` | 3 đầu ra + 1 dự phòng |
| Đèn | `relay.set_relay(2,...)` | Relay số 2 | `light` |
| Quạt | `relay.set_relay(3,...)` | Relay số 3 | `fan` |
| Bơm | `relay.set_relay(4,...)` | Relay số 4 | `pump` |
| Relay 1 | code cũ có 2 nhánh CO₂ đều OFF | Relay số 1 | **không gán tải/không điều khiển** |

**Chú ý:** Vị trí 4 cổng I²C1..4 trong tài liệu mẫu không chứng minh vị trí cắm thật. Truyền thông I²C dùng chung SCL/SDA của OhStem `pins`, không gán các GPIO ESP32 classic cũ.

## Chuyển đổi kênh MQTT bắt buộc

| Dữ liệu/tác động | AGRINOVA V2 | GreenSync HTTPS canonical |
|---|---|---|
| Độ ẩm đất A0 | V1 | `soilOne` / V3 |
| Nhiệt độ | V2 | V1 |
| Ẩm không khí | V3 | V2 |
| Độ sáng lux | V4 | `lightLux` bổ sung; V5 chỉ dành cho phần trăm đã hiệu chuẩn |
| Đèn | V5 | V6 |
| Bơm | V6 | V7 |
| Quạt | V7 | V8 |
| Chế độ | V8 `1=auto,0=manual` | V9 `0=auto,1=manual` |
| CO₂ | chỉ hiển thị LCD, không publish | `co2Ppm` bổ sung |

**Không đưa topic AGRINOVA V2 trực tiếp vào nút GreenSync.** Chế độ `ohstem` mặc định trên web đã tạm khóa kết nối/lệnh điều khiển vì kênh khác nhau. Khuyến nghị dùng `greensync` (Cloudflare HTTPS). Chế độ `custom` chỉ sử dụng với ánh xạ chủ động được thẩm định.

## Chuẩn hóa dữ liệu (có test giả lập)

- Sensor đất điện dung trong tài liệu OhStem Green House của **bài 6**: `%` thô cao = khô, thấp = ướt. `GreenSync wetness = 100 - raw` nên 0 = khô và 100 = ướt. **Cần đo thực tế với đất khô và đất ướt** trước khi tự động hóa thật.
- VEML6040 trả về lux. Web cũ hiển thị độ sáng dạng `%`. Không được hiển thị lux như phần trăm. Trước khi có `LUX_FULL_SCALE_CALIBRATED`, `light=null` và `lightLux` lưu giá trị lux thực (nếu đọc được). Đèn tự động dựa trên % chưa bật khi thiếu chuẩn hóa.
- CO₂ của ACD1100 cần đủ thời gian khởi động (mã thư viện có kiểm tra khoảng 120 giây). Không xem các mã lỗi 16..18 là ppm hợp lệ. Chỉ hiển thị CO₂, **không điều khiển relay 1**.
- Ngưỡng AUTO bản JSON gốc: raw đất >=45 bật bơm, raw <=40 tắt; sau đổi nghĩa sang wetness % thành <=55 bật, >=60 tắt. Bản GreenSync mock hiện dùng ngưỡng mặc định **50%** và chu kỳ bơm tối đa 5 giây, có cooldown an toàn; đây là **thay đổi có chủ đích**, cần đặt lại ngưỡng theo đất thật trước khi dùng tải.
- Chỉ thấy 1 đầu dò đất => cho phép quy tắc bơm dùng `soilOne`; `soilTwo=null`, bị ngắt thì bơm mock dừng. Bản cũ đòi cả 2 đầu dò khiến bơm tự động không chạy.
- Khởi động ở chế độ thủ công, các trạng thái đầu ra OFF. Thiết lập V9=0 mới chạy luật tự động; trong firmware thử nghiệm mọi đầu ra chỉ ở mock. Bơm có giới hạn thời gian và cooldown.

## Những gì cần xác minh với người dùng

1. **Cận cảnh chữ trên bo và vị trí từng cổng đang cắm**: xác nhận thật là YOLO:UNO ESP32-S3 và các dây I²C/A0 có tương ứng không.
2. **Mặt trước + sau module relay và dây nguồn/tải**: xác nhận R2 đèn, R3 quạt, R4 bơm và relay 1 dùng cho gì; đọc chuẩn tải, các ký hiệu IN/OUT và điện áp/dòng của từng thiết bị.
3. **Cảm biến CO₂ ACD1100 cắm cổng nào**, mã model ba cảm biến và LCD; tìm các nhãn SDA/SCL/VCC/GND ở đầu giắc.
4. **Đo analog A0 thực tế** ở đất rất khô và đất ẩm, và vài giá trị lux tại tối/sáng để hiệu chuẩn. Đây là phần cần cho bật bơm/đèn thật.
5. **Nguồn điện, dây bảo vệ và công tắc dừng**: không bật đầu ra trước khi tải và cách cấp nguồn được kiểm chứng. Nếu có điện lưới, phải có người đủ chuyên môn kiểm tra.

## Các file chương trình

- `firmware/config/yolouno.py`: tất cả cấu hình cổng/module, I²C, relay, xác minh điện, khóa thật.
- `firmware/ohstem_legacy.py`: chuyển ý nghĩa kênh cũ sang mới (tuyệt đối không tự phát lệnh).
- `firmware/ohstem_sensors.py`: đọc cảm biến chỉ đọc, mock đứt dây I²C/A0; tùy chọn driver đọc thực nhưng OFF mặc định.
- `firmware/ohstem_relay.py`: simulated relay + driver I²C thật bị khóa nhiều lớp.
- `firmware/main_yolouno.py`: entrypoint dành riêng YOLO:UNO, chưa chạy trên bo thật.
- `simulator/mock_yolouno_device.py`: chạy 3 chu kỳ không mạng theo mặc định hoặc test HTTPS bằng `--cloud`.
- `wokwi/yolouno_logical_wires.json`: sơ đồ logic kiểm thử, KHÔNG phải netlist điện được đo hay một mạch Wokwi đã chứng nhận.

## Vận hành thử mock

```bash
python -S -m unittest discover -s tests -v
python simulator/mock_yolouno_device.py --cycles 3 --interval 0
```

Chỉ dùng `--cloud` nếu đã triển khai Worker và đặt biến môi trường `GREENSYNC_WORKER_URL`, `GREENSYNC_DEVICE_TOKEN` trên máy cục bộ. **Không ghi token trong HTML hoặc chia sẻ lên chat.**

## Chặn thao tác nguy hiểm

Mặc định: `REAL_SENSOR_READS_ENABLED=False`, `HARDWARE_VERIFIED=False`, `REAL_OUTPUTS_ENABLED=False`, `ALLOW_PHYSICAL_OUTPUTS=False`, `ALLOW_REAL_OUTPUTS=false` trong Cloudflare Worker. Driver thật cần tất cả điều kiện an toàn xác minh và `server_allowed=True`. Chế độ mô phỏng không tạo bất kỳ thao tác ghi GPIO/I²C thật nào. Không sửa tay các cờ thành true dựa trên giả định.
