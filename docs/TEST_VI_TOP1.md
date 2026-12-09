# Kiểm thử bản VI TOP1 — 08/12/2026

Tất cả kết quả dưới đây là kiểm thử cục bộ; không phải nghiệm thu cloud hoặc thiết bị thật.

- Backend trọng tâm cũ (monitor + telegram + bridge + weather): 46/46 đạt, gồm 10.000 phân bố xác suất và kiểm thử lặp/concurrency của bản cũ.
- Backend dịch nhãn mới: 5/5 đạt. Kiểm tra từ điển và dịch trả về từng nhãn, fallback từng nhãn, URL/redirect, không chuyển secret qua redirect, trùng tên tiếng Việt không gộp nhãn, giữ tên trên cùng URL, chuyển URL không mang tên sai, cấu hình cũ không mất người nhận, kiểm tra quyền, dữ liệu không hợp lệ, optimistic version, race đổi tên, sử dụng tên hiển thị trong job chung Email/Push/Telegram nhưng identity vẫn là nhãn gốc.
- Full worker test: 55/60 đạt. Đối chiếu bản DEPLOY_FINAL trong cùng môi trường: 50/55 đạt. 5 mục fail giống baseline (config normalize, weather-endpoints thiếu dependency, 3 test frontend GS1 legacy). Không coi bộ full là PASS.
- Apps Script VM: kiểm tra xác thực, chống header injection, 1000 replay, quota email 60; dịch mock, tự detect language, xử lý lỗi từng nhãn và quota dịch riêng 500. Không gửi email/không dịch thực tế.
- Python integration: 6/6 đạt (firmware JSON/Python, relay mapping, kiểm soát IP, JPEG, cấu trúc giao diện, URL Worker).
- Chromium offline: luồng ban đầu trống, 96% và 60% đều hiện tên top-1, thay 4->5 nhãn, dịch, XSS text-only, tự nạp lại mô hình, sửa tên, chọn cảnh báo, link lỗi giữ mô hình, dữ liệu hết hạn lại trống. Telegram liên kết/đợi/poll/test/tắt/bật lại/hủy/URL không hợp lệ: PASS trong Chromium với backend, ảnh và mô hình mock.
- So sánh thư mục firmware và telegram với ZIP gốc: không khác biệt từng byte. Wrangler config giống ZIP gốc; bản vá không mang file Wrangler để giữ bản cấu hình local của người dùng. Backend index, weather, bridge và telegram không thay đổi.

Các log thô nằm ở `qa/vi_logs` trong gói đầy đủ. Cần test thật: Apps Script LanguageApp và email đã cập nhật deployment, đúng Worker và secrets, nguồn Teachable Machine thực tế, camera, các kênh thông báo trên điện thoại. Giữ nguyên 4 relay và không cấp quyền điều khiển cho AI.
