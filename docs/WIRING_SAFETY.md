# Dây nối giả định, test an toàn · ESP32 classic candidate

SƠ ĐỒ TẠM THỜI, KHÔNG PHẢI HƯỚNG DẪN ĐẤU DÂY PHẦN CỨNG THẬT.

```text
[ESP32 CLASSIC DEVKIT · GIẢ ĐỊNH]
 3V3 ---------+------ DHT22 VCC
              +------ Soil A VCC (max analog 3.3V)
              +------ Soil B VCC (max analog 3.3V)
              +------ Light potentiometer VCC
 GND ---------+------ tất cả cảm biến GND
 GPIO23 -------------- DHT22 DATA
 GPIO32 (ADC1) ------- Soil A ANALOG
 GPIO33 (ADC1) ------- Soil B ANALOG
 GPIO34 (ADC1 INPUT) - Light ANALOG
 GPIO25 -- 220Ω -- LED mô phỏng ĐÈN ---- GND
 GPIO26 -- 220Ω -- LED mô phỏng BƠM ---- GND
 GPIO27 -- 220Ω -- LED mô phỏng QUẠT --- GND

Tuyệt đối không nối motor/pump/đèn điện lưới trực tiếp vào GPIO.
Chỉ khi chọn linh kiện thật mới thiết kế driver/relay/nguồn và bảo vệ.
```

Mô phỏng theo `wokwi/diagram.json`. Tệp tương ứng với
`firmware/config/hardware.py` cho **ESP32 classic candidate**.
ESP32-C3/S3 hay module khác có chân đặc thù, phải viết lại mapping.

### Bài test đã có

- `test_wiring_diagram.py`: so sánh 7 tín hiệu GPIO trong JSON diagram với
  bảng hardware, không đấu trùng, cấp 3V3 chứ không dùng 5V cho cảm biến,
  tải chỉ là LED mô phỏng.
- `test_firmware.py`: trùng chân, chân bootstrapping, ADC2, dữ liệu cảm biến
  mất/NaN/ngoài dải, relay giả, timeout bơm, cooldown, chế độ thủ công.
- `test_simulated_cloud_loop.py`: luồng mock sensor -> controller -> lệnh
  qua API giả -> ACK -> telemetry, lỗi mạng, đứt dây và phục hồi.

**Không có đo điện thật:** Chưa biết vị trí 3V3/GND thực tế, điện áp ADC,
nguồn relay, mức active-low/active-high, mã bo và công suất bơm.
Không xác nhận Wokwi engine đã chạy mô phỏng thời gian thực; chỉ kiểm tra
tĩnh sơ đồ JSON và chạy mô hình logic bằng Python.

Trong `hardware.py` mặc định `HARDWARE_VERIFIED=False`,
`REAL_OUTPUTS_ENABLED=False`, `SENSOR_DRIVER_REAL_AND_VERIFIED=False`,
`ACTUATOR_WIRING_VERIFIED=False`, `EMERGENCY_STOP_VERIFIED=False`,
`RELAY_ACTIVE_LOW=None`.
`RealOutputDriver` từ chối tạo nếu thiếu xác nhận, còn cloud server
đặt `ALLOW_REAL_OUTPUTS="false"`. Ba khóa độc lập bảo vệ tải.
