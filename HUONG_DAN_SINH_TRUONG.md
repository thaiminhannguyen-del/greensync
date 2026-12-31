# Hướng dẫn: Camera AI theo dõi cải xanh và bắp cải phát triển

Trang này dùng chính camera đang có để đo **diện tích lá nhìn từ trên xuống** mỗi ngày, vẽ biểu đồ và lưu ảnh. Nó chạy riêng, không thay mô hình nhận bệnh và không điều khiển bơm, quạt, đèn.

Đầu trang có hai nút **Cải xanh** và **Bắp cải**. Mỗi loại có cài đặt, khung đo, biểu đồ, lịch tự chụp và nhật ký riêng. Một camera thấy cả hai loại thì cài đặt hai lần, mỗi loại khoanh khung quanh cây của mình.

## 1. Đặt camera
1. Gắn camera cố định phía trên cây, nhìn thẳng xuống. Từ lúc bắt đầu đo không dời camera nữa.
2. Dùng ánh sáng ban ngày hoặc đèn trắng. Đèn tím/hồng làm máy nhận sai màu lá.
3. Để thấy cả tán lá, chừa thêm chỗ cho cây lớn.

## 2. Cài đặt lần đầu (khoảng 5 phút)
1. Trên máy tính cùng Wi‑Fi với camera, bấm đúp `CHAY_TRAM_CAMERA.bat`, rồi bấm **Theo dõi cây phát triển**.
2. Nhập **IP camera** và **Mã ghép nối** (mã bạn vẫn dùng cho thông báo), bấm **Chụp từ camera**.
3. Đặt một cây thước cao ngang mặt tán lá (không đặt dưới đất), chụp lại, bấm **Bấm hai điểm**, chọn hai đầu một đoạn trên thước và nhập độ dài thật. Bước này giúp ra số đo cm².
4. Bấm **Khoanh khung đo** và kéo khung quanh cây. Tránh cỏ nhựa và bảng tên GreenSync màu xanh, vì máy cũng thấy chúng là màu lá.
5. Phần tô hồng phải trùng với lá. Nếu thiếu lá, chọn độ nhạy **Cao**. Nếu tô nhầm nền, chọn **Thấp**.
6. Nhập ngày trồng, bấm **Lưu cài đặt**. Bấm nút loại cây kia ở đầu trang rồi làm lại từ bước 3.
7. Chọn **Tự chụp mỗi ngày**. Giữ cửa sổ trạm và trang này mở, tắt chế độ ngủ của máy tính.

Không để máy tính chạy cả ngày được thì chụp bằng điện thoại từ một giá cố định, mỗi ngày cùng giờ, rồi vào `greensync-thpthothiky.netlify.app/sinh-truong` bấm **Chọn ảnh có sẵn**. Có thể gửi ảnh đã chụp những ngày trước và sửa lại ngày giờ.

## 3. Đọc kết quả
- **Diện tích lá**: phần lá camera nhìn thấy. Lá bị lá khác che thì không tính.
- **Tốc độ lớn**: tốc độ tăng tương đối mỗi ngày, `ln(A2/A1) / số ngày × 100`. Cần ảnh của hai ngày cách nhau ít nhất 3 ngày.
- **Đang lớn / chững lại / giảm**: tăng từ 3% trở lên / ở giữa / giảm từ 5% trở lên. Các mức này do Claude tạm đặt, nên chỉnh lại khi có số đo thật.
- **Giai đoạn (AI, tham khảo)**: do mô hình Teachable Machine SINH_TRUONG_PROTO đoán. Mô hình này chưa đủ tin cậy: khi thử với 500 ảnh nền không có cây cải, nó gọi 261 ảnh là "Thu hoạch". Cần huấn luyện lại bằng ảnh chụp từ chính camera và thêm một lớp "Nền" (ảnh không có cây).

### Lưu ý theo loại cây
- **Cải xanh**: thường thu hoạch sau khoảng 30–40 ngày. Cây không cuốn bắp nên đo được từ cây con đến lúc thu hoạch.
- **Bắp cải**: khi bắp bắt đầu cuốn, diện tích nhìn từ trên tăng chậm lại dù bắp vẫn nặng thêm. Trang có thể báo "chững lại" ở giai đoạn này dù cây bình thường.
- **Không so cm² của hai loại với nhau** để kết luận cây nào khỏe hơn. Hãy so mỗi loại với chính nó theo ngày.
- Lá càng gần camera thì trông càng to, nên **số cm² bị cao hơn thật** khi cây cao, nhất là cải xanh. Gắn camera càng cao càng tốt và mỗi tuần dùng thước đo thêm chiều cao cây để ghi cạnh số liệu.
- Khi lá các cây che lên nhau, diện tích gần như đứng lại dù cây vẫn lớn. Nên khoanh khung quanh một cây có khoảng trống xung quanh.
- Lá đã vàng không được tính là lá xanh. Lá vàng nhiều thì diện tích sẽ giảm.

## 4. Dùng cho báo cáo
Bấm **Tải CSV** để lấy bảng số liệu. Để biết sai số, cắt giấy màu xanh lá có diện tích biết trước (ví dụ 10 × 10 cm), đặt dưới camera và so với số máy đo, lặp lại ít nhất 5 lần.
