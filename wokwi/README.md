# Wokwi wiring draft · GreenSync

**CHỈ LÀ SƠ ĐỒ GIẢ ĐỊNH cho ESP32 classic DevKit.** Bo mạch, cảm biến, relay và dây thật chưa xác minh.

- GPIO23: DHT22 SDA (nguồn 3.3 V, GND, điện trở kéo lên nếu module cần).
- GPIO32: biến trở mô phỏng analog độ ẩm đất A (ADC1).
- GPIO33: biến trở mô phỏng analog độ ẩm đất B (ADC1).
- GPIO34: biến trở mô phỏng analog ánh sáng (ADC1, chân chỉ-input).
- GPIO25/26/27: LED chỉ thị logic đèn/bơm/quạt qua điện trở 220Ω, **không nối motor hoặc relay thật**.

Tệp `diagram.json` có thể đưa vào Wokwi để xem dây. Trong bản firmware kèm theo,
`hardware.HARDWARE_VERIFIED=False`, `REAL_OUTPUTS_ENABLED=False`, `RELAY_ACTIVE_LOW=None`:
**GPIO output sẽ không được khởi tạo**, nên LED indicator không đổi trạng thái khi chạy firmware mock.

Bộ test trong `tests/test_wiring_diagram.py` kiểm tra kết nối GPIO theo sơ đồ JSON và
thử mô phỏng lỗi đứt dây trong `tests/test_firmware.py`. **Không tuyên bố Wokwi đã thực thi mô phỏng điện.**

Khi nhận ảnh bo mạch thật, thay `firmware/config/hardware.py` và thay cảm biến/relay
thật trước khi chuyển driver khỏi MockDriver. Cần đối chiếu 3.3 V ADC và mạch cách ly.
