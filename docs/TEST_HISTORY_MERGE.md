# Kiểm thử History hợp nhất — 09/12/2026

Trạng thái: NEEDS VERIFICATION. Đã kiểm thử local, chưa triển khai Cloudflare thật, chưa nghiệm thu thiết bị, email/push và camera thật.

- 51/51 test backend trọng tâm: 43 test VI TOP1 (monitor, model, dịch nhãn, bridge, thời tiết) và 8 test History/Telegram disabled. Các nhóm mới dùng SQLite thực tế `node:sqlite` Node 22, adapter cho API Durable Object, mock KV/fetch. Kiểm tra 6 sensor, null, invalid, timestamp cũ, lọc username, min/max/avg, grouping, CSV, giữ 8 ngày, cap 20 username, 10.080 mẫu phút (7 ngày), so sánh thống kê tại cả 6 độ phân giải với tính toán độc lập; 1000 request đồng thời không sinh bản ghi trùng, auth, lỗi SQL không chặn mail/push, Telegram không gửi dù còn token và liên kết. Không phải test trên hạ tầng Cloudflare.
- Bộ `npm test` toàn bộ: 55/60 PASS; 5 lỗi trùng với bản gốc (55/60 PASS): GreenSync config normalizes HTTPS; weather-endpoints không import được dependency @block65/webcrypto-web-push trong môi trường chưa cài npm; 3 kiểm thử frontend legacy (CO2/lux, canonical Cloudflare topics, unsafe default OhStem provider). 8 test tính năng Telegram cũ được lưu ở `telegram.legacy.mjs` vì chức năng bị tắt; thay bằng test Telegram disabled mới. Không tính test cũ này là PASS của bản mới.
- Chromium offline (mock API) `qa/browser_history.py`: 320, 390, 1366 px, năm tab, bỏ Telegram, chọn nhà kính, thời gian/metric, chart gap, thống kê, export CSV, dữ liệu rỗng, lỗi auth, trở lại tab, ngắt xem không làm mất phiên giám sát.
- Chromium offline `qa/browser_dynamic_model.py`: AI Top 1, nhãn tiếng Việt, 4->5 nhãn, 96% và 60%, đổi tên, lỗi model, dữ liệu hết hạn để trống. PASS.
- `python qa/test_monitor_integration.py`: 6/6 PASS (cấu hình firmware, mapping relay, camera). `node qa/test_mail.cjs`: PASS (mock Apps Script, không gửi email/dịch thật).
- Kiểm tra cú pháp Node cho JS thay đổi. Không chạy Wrangler deploy hoặc dry-run thật vì thiếu môi trường npm/account live; người dùng cần chạy dry-run trước deploy.
- Firmware, Apps Script, camera Python, wrangler config, model-schema, label-names, Telegram module, bridge/weather code được giữ nguyên từng byte so với ZIP VI TOP1. Không thao tác phần cứng.

Hạn chế chủ đích: history lấy từ luồng GS1 đang hoạt động, không có collector trực tiếp trong firmware; sử dụng cùng quyền giám sát hiện tại thay vì read/write token riêng. Các cảnh báo và control không phụ thuộc vào việc lưu history. Không có dữ liệu lịch sử mới nếu không có nguồn thu thập hoạt động. Tài liệu và code triển khai cũ Telegram chỉ để rollback.

Tham chiếu Storage API: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/ (sql.exec, bindings, cursor).
