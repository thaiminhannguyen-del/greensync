# GreenSync — Bản cập nhật tên tiếng Việt + Top 1 (08/12/2026)

## Cập nhật từ GreenSync_DEPLOY_FINAL (khuyến nghị dùng bản vá)

1. Sao lưu thư mục GreenSync đang dùng. Giải nén `GreenSync_PATCH_VI_TOP1.zip` **vào thư mục GreenSync hiện tại** (nơi đã có `site`, `worker`, `mail`, `camera`). Chọn ghi đè các file trùng. Không giải nén vào một thư mục con khác. Bản vá không có file Wrangler, firmware, file cấu hình riêng hoặc script Telegram.
2. Mở Google Apps Script gửi email hiện tại bằng Gmail CLB, thay nội dung `Code.gs` bằng `mail/Code.gs` mới. Lưu. Chọn Triển khai → Quản lý các bản triển khai → chọn bản Web App đang sử dụng → Chỉnh sửa → Phiên bản mới → Triển khai. Giữ nguyên URL `/exec`, chế độ thực thi bằng tài khoản CLB và quyền truy cập cũ. Nếu Google yêu cầu quyền mới, cấp quyền bằng Gmail CLB. Không tạo bản triển khai mới nếu không cần; nếu URL thực sự đổi, cập nhật `MAIL_WEBAPP_URL` trên đúng Worker. Giữ nguyên `MAIL_SHARED_SECRET`.
3. Trong thư mục `worker` đang sử dụng, chạy:

   ```powershell
   npx.cmd wrangler whoami
   npx.cmd wrangler deploy --config wrangler.greensync.jsonc --keep-vars --dry-run
   ```

   Xác nhận tên Worker thực tế là Worker đang chạy (trước đây là `greensync-stem`), SITE_ORIGIN, tài khoản và KV đúng như hiện tại. Không tạo lại Worker hay KV. Nếu đúng, chạy:

   ```powershell
   npx.cmd wrangler deploy --config wrangler.greensync.jsonc --keep-vars
   ```

4. Mở lại website, Ctrl+F5. Nếu là PWA, đóng và mở lại, không xóa dữ liệu trình duyệt vì sẽ mất định danh đăng ký. Nếu đang dùng Camera Station thì dừng rồi chạy lại bằng thư mục đã cập nhật; giữ URL Worker/IP/MQTT cũ. Mở Cài đặt → Mô hình Camera AI, kết nối quyền giám sát. Nhãn đã đồng bộ sẽ tự dịch; nếu chưa có nhãn, bấm Lưu và cập nhật mô hình AI. Link mặc định cũ giữ nguyên. Kiểm tra mục Tên tiếng Việt; nhãn chưa dịch có thể bấm Dịch lại hoặc sửa thủ công và Lưu tên hiển thị.
5. Kiểm tra Email, Web Push, Telegram đã liên kết cũ; không cần đổi token, webhook, secret, firmware hoặc phần cứng. Chỉ cảnh báo AI cho nhãn gốc đã được chọn và khi hai lần nhận diện tin cậy >90% cách nhau ít nhất 4 giây.

Nếu dùng ZIP đầy đủ thay vì bản vá: giữ lại `worker/wrangler.greensync.jsonc` đã cấu hình từ thư mục đang chạy; file mặc định trong gói đầy đủ vẫn chứa cấu hình nguồn cũ, không deploy mù.

## Hoạt động

- Giám sát chỉ hiện tên tiếng Việt của nhãn có xác suất cao nhất và phần trăm, kể cả dưới 90%. Khung trống khi không có dữ liệu hợp lệ, đổi mô hình hoặc kết quả đã hết hạn (30 giây; trang đang hoạt động kiểm tra mỗi giây). Không sinh dữ liệu giả. Tên và phần trăm luôn đi cùng một kết quả; hòa điểm chọn nhãn xuất hiện trước theo metadata. Không hiển thị danh sách tất cả xác suất.
- Cài đặt vẫn có tất cả nhãn để chọn cảnh báo và chỉnh tên. Mô hình và backend tiếp tục dùng tên nguyên văn của metadata để đối chiếu xác suất; các tên tiếng Việt trùng nhau không gộp nhãn. Tên hiển thị được lưu trong Durable Object, đồng bộ giữa các trình duyệt/trạm đã xác thực; không sửa metadata, revision hoặc trọng số khi chỉ sửa bản dịch.
- Có từ điển cho một số bệnh cây quen thuộc; nhãn khác được gửi (chỉ văn bản tên nhãn, không gửi ảnh, IP hay thông tin người nhận) qua Apps Script LanguageApp, tự phát hiện ngôn ngữ và dịch sang tiếng Việt. Tối đa 8 nhãn/lần; quota bảo vệ riêng 500 nhãn/ngày, không dùng chung quota email 60 thư/ngày. Việc dịch tự khởi chạy khi trang giám sát có quyền kết nối và nhận cấu hình; phải giữ trang mở đến khi hoàn tất. Bản dịch thành công được lưu, không dịch lại khi mỗi khung ảnh tới; cập nhật cùng URL giữ bản dịch đã lưu theo đúng tên gốc, đổi URL thì tạo danh sách tên theo mô hình mới. Cấu hình cũ được đọc tương thích, không cần xóa dữ liệu.
- Nếu Apps Script chưa cập nhật, hết quota, không truy cập được, dịch không hợp lệ hoặc timeout, giữ nhãn gốc và cho thử lại/sửa tên. Dịch máy không đảm bảo đúng mọi thuật ngữ, đặc biệt `Class 1` không chứa thông tin bệnh. Có thể chỉnh tên thủ công. Cảnh báo Email, Web Push và Telegram của phần AI dùng tên hiển thị tại thời điểm phát cảnh báo; cooldown vẫn theo nhãn gốc. Không gửi lại cảnh báo cũ khi đổi tên.
- Camera Station/trình duyệt vẫn cần hoạt động liên tục để có dữ liệu; bản này không thay đổi khả năng kết nối camera HTTP/CORS hay các giới hạn hệ thống cũ.

Trạng thái: NEEDS VERIFICATION. Chưa triển khai lên Worker của cậu, chưa gọi Apps Script thật, chưa kiểm thử camera/bot/điện thoại thực tế. Xem `docs/TEST_VI_TOP1.md` trong gói đầy đủ hoặc bản vá.
