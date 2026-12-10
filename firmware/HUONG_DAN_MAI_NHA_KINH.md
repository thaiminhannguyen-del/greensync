# Mái nhà kính tự động – GreenSync (cập nhật 10/12/2026: servo 360°)

Firmware: `GreenSync_OhStem_MaiNhaKinh.py` (hoặc `.json` để mở trong OhStem). Dựa trên `GreenSync_OhStem_Final.py`, giữ nguyên 4 relay, chỉ thêm phần mái và cảm biến mưa. **Chưa thử trên mạch thật.**

## Đấu dây
| Thiết bị | Chân YOLO UNO | Ghi chú |
|---|---|---|
| Servo mái **360° (quay liên tục)**, ví dụ MG996R 360 / FS90R – dây tín hiệu | D12 | Nguồn 5V RIÊNG ≥ 2A, nối chung GND với mạch |
| Cảm biến mưa (tấm giọt mưa) – chân AO | A3 | Đặt NGOÀI mái, nghiêng ~30° để nước thoát |
Nếu chân khác, sửa `ROOF_SERVO_PIN_NAME`, `RAIN_PIN_NAME`. A3 không trùng chân camera (A1/A2) hay cảm biến đất (A0), nên mái chạy được cả khi bật camera.

## Servo 360° hoạt động thế nào
Servo 360° không quay tới một "góc" được. Code chỉ ra lệnh **quay chiều nào, nhanh bao nhiêu**, quay trong một khoảng thời gian rồi **dừng**:
- Mở mái: quay chiều mở trong `ROOF_OPEN_MS` mili giây, rồi dừng.
- Đóng mái: quay chiều ngược lại trong `ROOF_CLOSE_MS` mili giây, rồi dừng.
- Đang mở giữa chừng mà phải đóng (ví dụ mưa lớn): đảo chiều ngay, chỉ quay phần đã đi.
- Đã mở rồi thì lệnh "mở" không quay thêm (tránh servo ép vào chặn, cháy servo).

Vì servo không biết mình đang ở đâu, **khi cấp điện mái phải đang ĐÓNG**. Tắt chương trình đúng cách thì code tự đóng mái trước. Nếu mất điện lúc mái đang mở, hãy đẩy mái về vị trí đóng bằng tay trước khi bật lại.

### Các số cần chỉnh (đầu file code)
| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `ROOF_OPEN_MS` | 1500 | Thời gian quay để mở hết (ms). Mở chưa đủ thì tăng, quá thì giảm. |
| `ROOF_CLOSE_MS` | 1500 | Thời gian quay để đóng hết. Thường khác lúc mở một chút (do trọng lực). |
| `ROOF_SPEED_US` | 300 | Tốc độ: 100 chậm, 500 nhanh nhất. Chậm thì dễ canh và êm hơn. |
| `ROOF_OPEN_DIR` | 1 | Lệnh mở mà mái lại đóng thì đổi thành `-1`. |
| `ROOF_STOP_US` | 1500 | Xung "dừng". Nếu servo vẫn nhích khi dừng, chỉnh trong khoảng 1480–1520. |
| `ROOF_STOP_CUT_SIGNAL` | True | Sau khi dừng thì tắt hẳn xung, servo đứng im hoàn toàn. |

Mẹo: đổi `ROOF_SPEED_US` thì phải đo lại hai thời gian `ROOF_OPEN_MS`, `ROOF_CLOSE_MS`.

## Quy tắc (chế độ tự động)
Ưu tiên từ trên xuống:
1. Mất dữ liệu cảm biến mưa → đóng (an toàn, đóng ngay).
2. Mưa lớn (độ ướt ≥ 75%, giữ 15 giây) → đóng ngay. Hết mưa lớn khi < 55%.
3. Mưa nhỏ (≥ 30%) → mở hứng nước, **chỉ khi đất chưa đủ ẩm** (độ ẩm đất < ngưỡng khô + 12). Đất đủ ẩm thì đóng để tránh úng và giảm bệnh lá (sương mai, thối đen ưa lá ướt).
4. Nhiệt độ ≥ 35 °C → mở; đóng lại khi < 32 °C.
5. Còn lại → đóng.
Mái chỉ đổi trạng thái cách nhau ≥ 60 giây, trừ khi đóng khẩn cấp (mục 1, 2).
Chế độ thủ công: điều khiển bằng kênh MQTT `V22` (1 = mở, 0 = đóng); vẫn tự đóng khi mưa lớn.

## Dữ liệu gửi đi
- `V23`: độ ướt cảm biến mưa (%).
- `V19`: thêm `roof: {open, moving, pos, rain_state, reason}` và `outputs.roof` (`moving` = đang quay, `pos` = vị trí ước lượng 0–100%).
- LCD có thêm trang "MAI: MO/DONG/DANG MO/DANG DONG – MUA: KHO/CO MUA/MUA LON".

## Kiểm tra trước khi dùng
1. Canh thời gian servo 360°: để mái ĐÓNG, bật mạch, chuyển sang chế độ thủ công, gửi `V22 = 1` (mở) và xem mái mở đủ chưa; rồi gửi `V22 = 0` (đóng). Sửa `ROOF_OPEN_MS` / `ROOF_CLOSE_MS` cho tới khi mở đủ và đóng kín, không bị ép vào chặn. Lần đầu nên đặt thời gian ngắn (ví dụ 800) rồi tăng dần.
2. Tấm mưa khô → V23 gần 0%; nhỏ vài giọt → 30–60%; dội nước → > 75%. Nếu ngược, đặt `RAIN_INVERT = False`.
3. Hơ nóng DHT20 lên 35 °C → mái mở; để nguội < 32 °C → đóng.
4. Rút dây cảm biến mưa → mái đóng.

## Giới hạn
Tấm giọt mưa đo "độ ướt", không đo lượng mưa (mm/h), nên "mưa lớn" chỉ là ước lượng. Muốn chính xác hơn: dùng cảm biến đo mưa kiểu gầu lật, hoặc kết hợp lượng mưa từ Open-Meteo mà website đã có.
Website chưa có nút mở/đóng mái; cần thêm vào `site/` nếu muốn điều khiển trên web.
