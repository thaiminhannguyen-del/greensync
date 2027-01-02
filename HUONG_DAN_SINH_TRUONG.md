# Hướng dẫn: một camera cho cả nhận bệnh và theo dõi cải xanh, bắp cải phát triển

Trang này dùng chính camera đang có để đo **diện tích lá nhìn từ trên xuống** mỗi ngày, vẽ biểu đồ và lưu ảnh. Cùng camera đó nhận diện bệnh lá, sâu, ốc liên tục trên cùng một trang. Trang không tự điều khiển bơm, quạt, đèn.

Đầu trang có hai nút **Cải xanh** và **Bắp cải**. Mỗi loại có cài đặt, khung đo, biểu đồ, lịch tự chụp và nhật ký riêng. Một camera thấy cả hai loại thì cài đặt hai lần, mỗi loại khoanh khung quanh cây của mình.

## 1. Đặt camera
1. Gắn camera cố định phía trên cây, nhìn thẳng xuống. Từ lúc bắt đầu đo không dời camera nữa.
2. Dùng ánh sáng ban ngày hoặc đèn trắng. Đèn tím/hồng làm máy nhận sai màu lá.
3. Để thấy cả tán lá, chừa thêm chỗ cho cây lớn.

## 2. Cài đặt lần đầu (khoảng 5 phút)
1. Trên máy tính cùng Wi‑Fi với camera, bấm đúp `CHAY_TRAM_CAMERA.bat`. Trang **Camera AI cây cải** tự mở.
2. Mở phần **Cài đặt**, nhập **IP camera** và **Mã ghép nối** (mã bạn vẫn dùng cho thông báo). Chuyển sang phần **Chụp và đo**, bấm **Chụp từ camera**.
3. Đặt một cây thước cao ngang mặt tán lá (không đặt dưới đất), chụp lại. Nhập độ dài thật của một đoạn trên thước, bấm **Bấm hai điểm**, rồi bấm hai đầu đoạn đó trên ảnh. Bước này giúp ra số đo cm².
4. Bấm **Khoanh khung đo** và kéo khung quanh cây. Tránh cỏ nhựa và bảng tên GreenSync màu xanh, vì máy cũng thấy chúng là màu lá.
5. Phần tô hồng phải trùng với lá. Nếu thiếu lá, mở **Tùy chọn nâng cao** và chọn độ nhạy **Cao**. Nếu tô nhầm nền, chọn **Thấp**.
6. Nhập ngày trồng, bấm **Lưu cài đặt**. Bấm nút loại cây kia ở đầu trang rồi làm lại từ bước 3.
7. Chọn **Tự chụp mỗi ngày**. Giữ cửa sổ trạm và trang này mở, tắt chế độ ngủ của máy tính.

Không để máy tính chạy cả ngày được thì chụp bằng điện thoại từ một giá cố định, mỗi ngày cùng giờ, rồi vào `greensync-thpthothiky.netlify.app/sinh-truong`, phần **Chụp và đo**, bấm **Chọn ảnh có sẵn**. Có thể gửi ảnh đã chụp những ngày trước và sửa lại ngày giờ.

## 3. Bật nhận diện bệnh
1. Huấn luyện mô hình 7 lớp theo hướng dẫn trong thư mục `ai-benh-la`, rồi chép link Teachable Machine.
2. Trong phần **Cài đặt**, dán link vào ô **Link mô hình**, bấm **Lưu mô hình**. Dòng "Chưa có mô hình" cạnh khung ảnh sẽ biến mất.
3. Đánh dấu các nhãn cần báo (Thối đen, Sương mai, Đốm lá, Sâu ăn lá, Ốc sên), bấm **Lưu nhãn cảnh báo**. Bỏ qua bước này thì không có cảnh báo Telegram, Zalo hay email.
4. Bấm **Chạy nhận bệnh** ngay dưới khung ảnh. Khi nhận bệnh đang chạy, mỗi ảnh sinh trưởng được lưu sẽ ghi kèm kết quả bệnh của cây đó trong cột **Bệnh (AI)**.

Lần sau mở trạm, chỉ cần nhập lại mã ghép nối, phần nhận bệnh tự chạy tiếp. Camera chụp từ trên xuống dễ bỏ sót bệnh ở mặt dưới lá, nên vẫn cần lật lá kiểm tra bằng mắt.

## 4. Đọc kết quả
- **Diện tích lá**: phần lá camera nhìn thấy. Lá bị lá khác che thì không tính.
- **Tốc độ lớn**: tốc độ tăng tương đối mỗi ngày, `ln(A2/A1) / số ngày × 100`. Cần ảnh của hai ngày cách nhau ít nhất 3 ngày.
- **Đang lớn / lớn chậm / đang giảm**: tăng từ 3% trở lên / ở giữa / giảm từ 5% trở lên. Các mức này do Claude tạm đặt, nên chỉnh lại khi có số đo thật.
- **Giai đoạn (AI, tham khảo)**: do mô hình Teachable Machine SINH_TRUONG_PROTO đoán. Mô hình này chưa đủ tin cậy: khi thử với 500 ảnh nền không có cây cải, nó gọi 261 ảnh là "Thu hoạch". Cần huấn luyện lại bằng ảnh chụp từ chính camera và thêm một lớp "Nền" (ảnh không có cây).

### Lưu ý theo loại cây
- **Cải xanh**: thường thu hoạch sau khoảng 30–40 ngày. Cây không cuốn bắp nên đo được từ cây con đến lúc thu hoạch.
- **Bắp cải**: khi bắp bắt đầu cuốn, diện tích nhìn từ trên tăng chậm lại dù bắp vẫn nặng thêm. Trang có thể báo "lớn chậm" ở giai đoạn này dù cây bình thường.
- **Không so cm² của hai loại với nhau** để kết luận cây nào khỏe hơn. Hãy so mỗi loại với chính nó theo ngày.
- Lá càng gần camera thì trông càng to, nên **số cm² bị cao hơn thật** khi cây cao, nhất là cải xanh. Gắn camera càng cao càng tốt và mỗi tuần dùng thước đo thêm chiều cao cây để ghi cạnh số liệu.
- Khi lá các cây che lên nhau, diện tích gần như đứng lại dù cây vẫn lớn. Nên khoanh khung quanh một cây có khoảng trống xung quanh.
- Lá đã vàng không được tính là lá xanh. Lá vàng nhiều thì diện tích sẽ giảm.

## 5. Dùng cho báo cáo
Bấm **Tải CSV** để lấy bảng số liệu. Để biết sai số, cắt giấy màu xanh lá có diện tích biết trước (ví dụ 10 × 10 cm), đặt dưới camera và so với số máy đo, lặp lại ít nhất 5 lần.

## Trợ lý AI xử lý sâu bệnh

Khi camera phát hiện thối đen, sương mai, đốm lá, sâu ăn lá hoặc ốc sên, phần **Kết quả** hiện cách xử lý.

- **Cẩm nang** (bên trái) luôn hiện, không cần mã. Nội dung tóm tắt từ tài liệu khuyến nông, có ghi nguồn.
- **Trợ lý AI** (bên phải) là mô hình ngôn ngữ Claude. AI đọc cẩm nang, số đo trung bình 12 giờ và tuổi cây rồi viết lời khuyên; có ô hỏi thêm. Cần mã ghép nối. Lời khuyên đã viết thì ai mở trang cũng xem được.
- AI chạy qua Netlify AI Gateway nên không cần khóa riêng, nhưng trừ vào credit của gói Netlify. Mỗi ngày tối đa 30 lượt. Nếu trang báo "chưa bật", kiểm tra mục AI Features của team trên Netlify.
- Đổi mô hình (không bắt buộc): thêm biến `ASSISTANT_MODEL` trên Netlify. Mô hình lớn hơn tốn nhiều credit hơn; hết credit thì cả website bị tạm dừng.
- AI có thể sai. Trợ lý không tự bật bơm thuốc hay thiết bị nào.
