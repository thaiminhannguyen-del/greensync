# AKTT V3.1 · GreenSync Weather + Soil Summary · Verification Report

**Ngày:** 2026-11-20  
**Nguồn nền:** `GreenSync_V3_1_Http_Audit_Full_Source.zip`  
**Bản mới:** GreenSync V3.2 Weather  
**Phạm vi:** Chỉ thêm panel dự báo, cảnh báo Web Push trên Cron, đổi hiển thị Giám sát sang một Tình trạng đất.

## Specification Lock

- Ở Tổng quan đặt card Dự báo thời tiết phía trên Thông số môi trường.
- Nguồn Open-Meteo bên ngoài, tách biệt hoàn toàn dữ liệu cảm biến nhà kính.
- Dự báo mới được Worker cập nhật bằng Cron 15 phút, giao diện đọc lại mỗi 5 phút.
- Khi có điều kiện nguy cơ mới trong ngày: tạo cảnh báo trong web, gửi Web Push qua hệ thống đăng ký cũ; không spam cùng cảnh báo mỗi 15 phút. Một bản tóm tắt thời tiết mỗi sáng 07:00–10:00 ICT.
- Ở Giám sát gộp hai dòng Đất khu A/B thành một **Tình trạng đất**. Giá trị lấy từ đầu dò có dữ liệu hợp lệ; không bịa khu B.
- **Không chỉnh:** firmware, thiết bị thật, cảm biến đo, ngưỡng, lịch tưới, MQTT, giao thức bridge, lệnh bơm/quạt/đèn, chức năng ngoài phạm vi.

## LIVE EXECUTION LOG

| Giai đoạn | Trạng thái | Bằng chứng | Quyết định |
|---|---|---|---|
| ARCHITECT | PASS (spec) | Khóa 3 yêu cầu và phân biệt thời tiết ngoài trời với cảm biến | BUILD |
| BUILDER | PASS (mã nguồn) | Tạo `worker/src/weather.js`, API route/scheduled; `site/weather-panel.js`, CSS, HTML; đổi một dòng đất | BREAKER C1 |
| BREAKER C1 | PASS (mock) | Kiểm tra URL Open-Meteo, dữ liệu thời gian, ngưỡng cảnh báo, không có lệnh điều khiển | BREAKER C2 |
| BREAKER C2 | PASS (mock) | Test mất upstream, dữ liệu cũ, trùng thông báo, đăng ký Push vắng mặt, CORS, responsive và mã nguồn firmware giữ nguyên | Final regression |
| DEFECT GS-WEATHER-001 | FIXED | Phát hiện qua đọc nhánh lỗi frontend: lỗi mạng có thể để các chỉ số dự báo cũ trên màn hình; đã xóa chúng khi lỗi, test Chromium kiểm tra nhánh này PASS | Kiểm thử lại |
| DEFECT GS-WEATHER-002 | FIXED | Bản cấu hình mặc định target `greensync-api` khác với URL user `greensync...workers.dev`; tách cấu hình `wrangler.greensync.jsonc` và thêm static assets cùng API | Kiểm thử config |
| Final regression | PASS (mock) | 244/244 test qua Python, Node và Chromium | Bàn giao; chờ deploy thật |

## TEST RESULTS

| Nhóm test chạy thật | PASS | FAIL |
|---|---:|---:|
| Python unit/integration (gồm 7 kiểm tra mới) | 92 | 0 |
| Node.js backend/frontend mock (gồm 16 kiểm tra mới) | 38 | 0 |
| Chromium Weather desktop/mobile/small-mobile | 46 | 0 |
| Chromium regression static | 15 | 0 |
| Chromium sensor/HTTP integration | 23 | 0 |
| Chromium transport | 19 | 0 |
| Chromium safety | 11 | 0 |
| **Tổng** | **244** | **0** |

### Các trường hợp quan trọng

- Khi đất khu B không có dữ liệu, hệ thống không tự tạo giá trị từ cảm biến A; dòng Tình trạng đất có thể dùng A nếu A hợp lệ.
- Thời tiết bên ngoài không thay thế số nhiệt độ, đất hay lux của cảm biến nhà kính.
- Cùng một thông báo thời tiết trong cùng một ngày không bị gửi lại mỗi vòng Cron khi push service đã chấp nhận lần đầu.
- Đẩy thất bại hoàn toàn không được giả là đã gửi thành công; được thử lại ở Cron sau.
- Cảnh báo trên web không nhân bản khi trang tải lại hoặc làm mới cùng bản dự báo.
- Khi API thời tiết trả lỗi, UI không giả mạo số mới và không làm mất dữ liệu cảm biến của thiết bị.
- API Weather kiểm tra CORS; dự báo công khai không cần token cảm biến; không tạo/sửa lệnh điều khiển.
- Quy tắc Cron và Worker assets có trong `wrangler.greensync.jsonc`.
- Toàn bộ file Python trong `firmware/` được so sánh bytes với ZIP gốc và giữ nguyên.

## Môi trường kiểm thử

- Python 3.13.5, Node.js v22.16.0, Chromium headless thông qua Playwright.
- Open-Meteo, KV, Web Push provider và Cloudflare Worker API đều được mock có oracle riêng; kết quả kiểm tra đây là **software verification**.
- Container **không phân giải được DNS `api.open-meteo.com`**, nên **không có bằng chứng gọi API dự báo thật**.
- Website người dùng `https://greensync.tranthanhliem-cmpp.workers.dev/` không đọc được qua công cụ truy xuất ở lần này; **chưa deploy và chưa xác minh bản production**.
- **Chưa có bằng chứng Web Push được hệ điều hành điện thoại hiển thị**, chưa thử cảm biến/relay trên YOLO UNO thật.

## FINAL STATUS

- **SOFTWARE SIGNAL = 1 / PASS**: Đúng trong phạm vi test chạy, không suy rộng đến production.
- **LIVE CLOUD / OPEN-METEO / MOBILE PUSH SIGNAL = UNKNOWN**: Cần triển khai, cấu hình KV/VAPID, đăng ký điện thoại và quan sát sự kiện thật.
- **HARDWARE SIGNAL = UNKNOWN**: Không có thay đổi điều khiển vật lý và không thử phần cứng.
- **FINAL = NEEDS VERIFICATION** cho end-to-end production.

Không tuyên bố phần mềm không có bug hoặc hệ thống đã phát cảnh báo trên thiết bị ngoài đời.
