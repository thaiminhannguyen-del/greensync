# Nhận cảnh báo GreenSync qua Zalo

Dùng Zalo Bot (gói miễn phí): 3.000 tin/tháng, tối đa 50 người dùng mỗi bot. Hạn mức tính đến 12/2026.
GreenSync tự giới hạn 85 cảnh báo Zalo mỗi ngày để không vượt hạn mức.

## 1. Tạo bot (trên điện thoại)

1. Mở **Zalo**, tìm **Zalo Bot Manager** và mở khung chat.
2. Trong menu ở khung chat, bấm **Tạo bot**.
3. Đặt tên bắt đầu bằng chữ **Bot**, ví dụ `Bot GreenSync`, điền các mục còn lại rồi bấm **Tạo Bot**.
4. Zalo nhắn lại cho bạn một **Bot Token** dạng `123456789:abc...`. Không gửi mã này cho người khác.

## 2. Đưa token lên Netlify

1. Vào Netlify, mở dự án `greensync-thpthothiky`.
2. **Project configuration → Environment variables → Add a variable → Add a single variable**.
3. **Key**: `ZALO_BOT_TOKEN`. **Value**: dán token. Bấm **Create variable**.
4. **Deploys → Trigger deploy → Deploy site**, chờ hiện **Published**.

## 3. Liên kết Zalo của bạn

1. Mở bảng điều khiển GreenSync → **Cài đặt** → **Thông báo Zalo** → **Liên kết Zalo**.
2. Web hiện mã dạng `GS-ABC234`. Trong Zalo, mở khung chat với bot vừa tạo và nhắn đúng mã đó (trong 10 phút).
3. Bot trả lời "Liên kết thành công". Trên web bấm **Gửi thử** để kiểm tra.

Muốn dừng: nhắn `STOP` cho bot, hoặc bấm **Hủy liên kết** trên web.
Webhook được đăng ký tự động khi bấm **Liên kết Zalo**, không cần chạy lệnh nào.
