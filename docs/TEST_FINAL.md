> Báo cáo lịch sử bản 07/12/2026. Kết quả kiểm thử bản nhãn động 08/12/2026 nằm ở `TEST_DYNAMIC.md`.

# AKTT Engineering Report — GreenSync Final
Ngày build: 07/12/2026. Nền: GreenSync_UI_Relay1.zip + GreenSync_Patch_R1_MayBomThuoc.zip + firmware Relay1 mới hơn. Hardware lock: R1/V21, R2/V5, R3/V6, R4/V7. Không deploy production.

## Evidence gate: UNKNOWN / NEEDS VERIFICATION

- Node `node --test worker/tests/monitor.test.mjs`: 9/9 nhóm mới đạt. Bao gồm 10.000 phân phối AI ngẫu nhiên seed 20261207 (đảo thứ tự nhãn; kiểm tra phân phối và giá trị sai), 1.000 yêu cầu đồng thời vào một đối tượng Durable Object với storage mô phỏng; giới hạn email, xác thực, replay, điểm 90%, ưu tiên model so với UART, offline/recovery, redirect Google không chuyển secret sang host lạ. Không chạy Durable Objects thật.
- `node --test worker/tests/bridge.test.mjs worker/tests/weather.test.mjs`: 26/26 nhóm đạt; không sửa logic bridge actuator cũ.
- `node qa/test_ai_vision_web.cjs`: 45/45 kiểm tra helper đạt.
- `python qa/test_monitor_integration.py`: 6/6 đạt: IP LAN, JPEG/MJPEG/truncated, 4 relay, mã JSON/Python nhất quán, URL Worker, không gọi relay từ AI.
- `node qa/test_mail.cjs`: dùng VM và giả lập MailApp/PropertiesService/LockService; test xác thực, injection, 1.000 lần replay, giới hạn 60 lượt/ngày đạt. Không gửi mail thật bằng mã mới.
- AST so với firmware Relay1: chỉ thay `apply_command` (chuỗi báo lỗi, không thay logic), `snapshot` (thêm camera), `main` (tùy chọn camera và thông báo khởi động). Tất cả hàm cũ còn lại giữ nguyên AST, bao gồm `set_output`, pump timers, tự động tưới và MQTT.
- Python compile firmware + camera station, Node syntax JS và Code.gs: đạt.

## Breaker: lỗi/giới hạn chưa thể xác minh

- Toàn bộ Node suite cũ + mới: 39/44 đạt, 5 lỗi. Baseline trước sửa 30/35 đạt, 5 lỗi tương ứng. Bốn lỗi do các test frontend cũ giả định HTTPS bridge, mapping V1–V9 và giao diện mô phỏng, không phù hợp GS1 hiện tại. Lỗi weather-endpoints do thiếu `@block65/webcrypto-web-push`; không có Internet npm trong môi trường này để cài phụ thuộc. Không xóa, không làm yếu test cũ.
- Python suite cũ: 92 tests, 89 PASS, 1 FAIL, 1 ERROR, 1 SKIPPED; baseline giống hệt (test site cũ đòi tải greensync-http.js và banner mô phỏng). Không đổi GS1 thành bridge chỉ để đạt các test cũ.
- `qa/browser_monitor.py`: đã thử Chromium headless, bị `net::ERR_BLOCKED_BY_ADMINISTRATOR` tại localhost. Chưa xác minh UI end-to-end, không dùng kết quả mock chưa chạy làm bằng chứng.
- Mô hình QaF13FUWm metadata: truy xuất thất bại qua web và DNS trong container. Code ánh xạ theo tên nhãn chính xác đã dự kiến, nếu tên khác sẽ báo lỗi thay vì tự đoán. Chưa có camera IP, stream thật, firmware trên mạch, browser permissions, Worker production, Apps Script endpoint hoặc Web Push điện thoại thật.
- Mail delivery best effort với chống trùng theo claim trước khi gửi. Cloudflare có giới hạn subrequests/thời gian, không đảm bảo 100% giao hàng. Đăng ký email chỉ dành cho những người thực sự đồng ý nhận; dùng mã ghép nối, có giới hạn 20 đăng ký, chống spam và quota. Mất localStorage cần quản trị xóa đăng ký cũ nếu cần. Không có Telegram.
- Cảnh báo realtime cần ít nhất một trạm đang thu thập. Trạm dự phòng Python xử lý LAN; không public camera IP và không proxy arbitrary URL. TLS/Gmail thực tế cần nghiệm thu. Chỉ gửi khung JPEG thu nhỏ và kết quả mới nhất (không lưu video lịch sử).

## FINAL
Không chạy Optimizer vì chưa đủ bằng chứng nghiệm thu end-to-end. Giữ bản đã kiểm thử offline; chưa tuyên bố hoàn thiện trên phần cứng/production. Các thiết lập/biện pháp bổ sung: ngưỡng độ ẩm 30–90%, hai báo cáo AI >90%, chờ 15 phút cùng loại, 60 email/ngày, IP nhập sau, không chứa mật khẩu Wi-Fi hay API key trong firmware bàn giao. Xem BAT_DAU.md.
