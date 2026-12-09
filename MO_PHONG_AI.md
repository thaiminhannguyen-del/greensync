# TÀI LIỆU CŨ — KHÔNG ÁP DỤNG CHO BẢN FINAL

Xem `BAT_DAU.md`. Không nạp firmware cũ vì sơ đồ relay không tương thích. Mô phỏng bơm đã được loại khỏi giao diện.

---

# Bản mô phỏng giao diện AI
Chỉ mô phỏng trạng thái trên trình duyệt; không gửi MQTT, không bật relay thật. Công tắc mặc định tắt. Chu kỳ 10 giây, nghỉ 60 giây (chỉ là tham số mô phỏng). Dữ liệu mất hoặc không xác nhận thì dừng mô phỏng AI. Không sử dụng để phun thuốc. Firmware gốc giữ nguyên; bản ZIP gốc có R3 quạt, R4 bơm, khác đoạn code văn bản mới. Chưa đồng bộ phần cứng do chưa xác minh đường nước/thuốc R3. Không nạp firmware trong ZIP này để đổi sơ đồ relay.
