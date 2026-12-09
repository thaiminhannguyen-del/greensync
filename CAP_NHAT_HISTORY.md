# Cập nhật History chạy ngầm · 09/12/2026

History hiện ghi trực tiếp từ YOLO UNO lên endpoint đã xác thực `/api/bridge/device/telemetry`, sau đó Worker gọi cùng Durable Object `MONITOR_STATE` và cùng SQLite `HistoryStore`.

- Không tạo Worker mới.
- Không tạo D1 mới.
- Không thêm binding hoặc secret riêng cho History nếu `DEVICE_TOKEN` hiện có đã hoạt động.
- Firmware gửi mỗi 60 giây, username lưu lịch sử cố định `greensync`, giữ 8 ngày.
- Cần `DEVICE_TOKEN` trên Cloudflare và cùng giá trị trong firmware; cần `history_ca.der` để xác thực HTTPS.
- Worker Cron chạy mỗi phút để phát hiện thiết bị ngoại tuyến sau 2 phút.
- Browser/Camera Station và firmware direct đều ghi cùng một bảng; mỗi phút chỉ một row/user và upsert các trường không null.
- Website đóng vẫn ghi History; Camera AI vẫn cần Camera Station/trình duyệt xử lý hình ảnh.

Cửa servo D12 được thêm qua MQTT V22 (đồng bộ quạt) và V23 (góc 0/90). R1 không tự bật. MQTT username được cố định `greensync`.

**Wrangler:** giữ nguyên file cấu hình hiện có của `greensync-stem` (đặc biệt KV IDs, Durable Object binding/migration). Bản vá không thay thế file này. Đảm bảo Cron `*/1 * * * *`.
