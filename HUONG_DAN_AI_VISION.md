> **Tài liệu lịch sử UART (không dùng để cấu hình AI nhãn động).** Bản 08/12/2026 dùng ảnh camera và mô hình Teachable Machine từ link trong Cài đặt; xem `BAT_DAU.md`. Không thay dây hay firmware chỉ để đổi nhãn.

# TÀI LIỆU CŨ — KHÔNG ÁP DỤNG CHO BẢN FINAL

Xem `BAT_DAU.md`. Không nạp firmware cũ vì sơ đồ relay không tương thích. Mô phỏng bơm đã được loại khỏi giao diện.

---

# GreenSync GS1 Weather + AI Vision

## 1. Nạp firmware
- Mở OhStem App, chọn YOLO UNO và project GS1 hiện có. Giữ thư viện đang dùng. Cài thêm **AI VISION CAMERA** từ `https://github.com/AITT-VN/yolouno_extension_ai_vision_camera` (không phải AI CAMERA đời cũ).
- Dán toàn bộ `firmware/GreenSync_YOLO_UNO_GS1_AI_Vision.py`, điền Wi-Fi và MQTT username/password đúng như GS1 đang chạy. Không cần đổi username hay xóa greensync_settings.json.
- Camera UART1 115200: camera TX -> A1 (RX YOLO UNO), camera RX -> A2 (TX YOLO UNO), nguồn theo module và GND chung. Kiểm tra chiều dây cổng A1-A2 trước khi cấp nguồn; không sửa dây của phần cứng hiện tại.
- Giữ nguyên A0, I2C, R2 đèn, R3 quạt, R4 bơm, R1 không điều khiển. Camera chỉ quan sát, không tự bật relay.
- Serial: `AI Vision: UART1 RX=A1 TX=A2 baud=115200`. Nếu thư viện thiếu, code vẫn chạy nhà kính, web không có dữ liệu AI.

## 2. Cấu hình camera
- Kết nối camera vào Wi-Fi. Lấy IP hiển thị trên module / giao diện camera, mở HTTP theo IP. Chọn Stream video, nhập model `https://teachablemachine.withgoogle.com/models/6URSNHl0Z/` và bắt đầu nhận diện theo giao diện camera.
- Cần giữ hoạt động trang nhận diện nếu phiên bản camera chạy Teachable Machine trên trình duyệt. Tab `/stream` có thể chỉ phát hình, không chắc tự chạy phân loại. Không cần tự flash lại camera.
- Camera gửi `CLASS:<nhãn>,<%>` qua UART. Thư viện AI Vision chính thức chỉ đọc lớp đứng đầu. Bốn nhãn: Khoe manh, Dom la, Thoi den, Suong mai (chấp nhận chữ hoa/thường và dấu tiếng Việt). Chỉ khi >90% mới xác nhận. Đúng 90% không đạt. Lớp còn lại hiển thị —, không có xác suất giả. Khi mất dữ liệu >2 giây (tại firmware), kết quả không còn hiệu lực. Web nhận snapshot V19 theo chu kỳ MQTT hiện có; không thêm topic hay sửa relay.

## 3. Deploy web
- Sao lưu site cũ. Copy TOÀN BỘ nội dung `GreenSync/site` sang thư mục site của full source trên máy hiện tại. Giữ worker, node_modules, config và secrets hiện tại.
- PowerShell tại worker: `npx.cmd wrangler deploy --config wrangler.greensync.jsonc --keep-vars --dry-run`. Kiểm tra bindings, sau đó bỏ `--dry-run` nếu đúng. Không dùng wrangler.jsonc mặc định (khác Worker). Nếu bắt đầu từ ZIP sạch, cài dependencies bằng `npm.cmd install` tại worker, kiểm tra lại KV IDs và secrets với bản đang triển khai.
- Mở website Ctrl+F5. Vào Giám sát -> Cài đặt IP camera, hoặc Cài đặt -> Địa chỉ camera. Ví dụ nhập `192.168.1.50` (thay IP thật), lưu. Nút Xem video trực tiếp mở `http://192.168.1.50/stream`, Mở trang AI Camera mở `http://192.168.1.50/`. Chỉ chấp nhận IPv4 nội bộ và port tùy chọn. Video mở tab riêng để tránh mixed content; máy xem phải kết nối được LAN camera.

## 4. Thông báo AI
Chỉ cảnh báo Đốm lá, Thối đen, Sương mai với độ tin cậy >90%; Khỏe mạnh, điểm thấp, dữ liệu mất, lỗi camera, nhãn lạ không tạo thông báo AI. Thông báo đi vào chuông và nhật ký hiện có khi web nhận dữ liệu. Mỗi lần chuyển trạng thái bệnh đã xác nhận tạo một sự kiện; cùng bệnh lặp không spam, kể cả reload/reconnect. Xác nhận khỏe rồi lại bệnh sẽ tạo sự kiện mới. Firmware reboot có thể tạo sự kiện mới. Các cảnh báo thời tiết/môi trường cũ không bị thay đổi. Chưa triển khai push bệnh khi tất cả tab đóng (Worker không nghe MQTT).

## 5. Kiểm thử thật
- Cùng username, kiểm tra trạng thái YOLO UNO GS1 trực tuyến. Đặt ảnh mẫu của từng lớp; thử 90% và 91%, xác minh chuông chỉ tăng khi nhận bệnh. Rút UART để kiểm tra mất dữ liệu; không dùng điện 220V để test.
- Phần mở rộng đã đối chiếu mã thư viện AITT-VN (ai_vision_camera.py blob 91d7eb375572dc8289d33addffcd52435feaed2f; dùng cache CLASS đồng bộ của bản này). Chưa xác minh model metadata/tên lớp thực tế qua URL, IP/đường dẫn stream thực tế hoặc board. Không tự sửa broker/reconnect trong lần này.

## 6. Doi chieu ban dang chay va ket qua QA
- Link OhStem share `https://app.ohstem.vn/#!/share/yolouno/3MaXlGsR6RZtCZiztmvdDQZiPv2` chi hien trang dang tai qua cong cu doc web. Chua doc duoc noi dung project nay; firmware dua tren file GS1 truoc da gui. Hay export project dang chay va doi chieu neu co thay doi cuc bo truoc khi nap.
- Kiem thu host firmware camera 16/16; web helper 45/45; browser MQTT gia lap 13/13; browser weather gia lap 46/46; worker weather unit 12/12. Worker src giong V3.2 goc; cac ham GS1 cu giong nguyen, ngoai snapshot va main de gan camera. Chua kiem thu camera/YOLO UNO/broker that.
