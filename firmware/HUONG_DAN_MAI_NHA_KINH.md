# Mái nhà kính tự động – GreenSync (cập nhật 10/12/2026: servo MG996R, mở 90°, quay chậm)

Firmware: `GreenSync_OhStem_MaiNhaKinh.py` (hoặc `.json` để mở trong OhStem). Dựa trên `GreenSync_OhStem_Final.py`, giữ nguyên 4 relay, chỉ thêm phần mái và cảm biến mưa. **Chưa thử trên mạch thật.**

## Đấu dây
| Thiết bị | Chân YOLO UNO | Ghi chú |
|---|---|---|
| Servo mái MG996R (180°) – dây tín hiệu (cam) | D12 | Nguồn 5–6V RIÊNG ≥ 2,5A (MG996R kéo dòng lớn, KHÔNG lấy 5V của mạch), nối chung GND với mạch |
| Cảm biến mưa (tấm giọt mưa) – chân AO | A3 | Đặt NGOÀI mái, nghiêng ~30° để nước thoát |
Nếu chân khác, sửa `ROOF_SERVO_PIN_NAME`, `RAIN_PIN_NAME`. A3 không trùng chân camera (A1/A2) hay cảm biến đất (A0), nên mái chạy được cả khi bật camera.

## Servo mái (servo 180°)
- Đóng mái: servo về **0°** (`ROOF_CLOSED_ANGLE`). Mở mái: servo nâng lên **90°** (`ROOF_OPEN_ANGLE`).
- Mái mở chưa đủ thì tăng `ROOF_OPEN_ANGLE` (ví dụ 100), mở quá thì giảm. Đóng chưa kín thì chỉnh `ROOF_CLOSED_ANGLE` (ví dụ 5).
- Firmware chính `GreenSync_OhStem_Final.py` cũng dùng 0° / 90°: chỉnh `DOOR_OPEN_ANGLE`, `DOOR_CLOSED_ANGLE` ở đầu file.
- **Quay chậm:** servo nhích `ROOF_SPEED` độ mỗi `ROOF_STEP_MS` ms (mặc định 1° mỗi 30 ms, mở hết 90° mất khoảng 2,7 giây). Muốn chậm hơn nữa thì tăng `ROOF_STEP_MS` (ví dụ 50); muốn nhanh hơn thì tăng `ROOF_SPEED` (ví dụ 3). Bản chính dùng `DOOR_SPEED`, `DOOR_STEP_MS`.

## Quy tắc (chế độ tự động)
Ưu tiên từ trên xuống:
1. Mất dữ liệu cảm biến mưa → đóng (an toàn, đóng ngay).
2. Mưa lớn (độ ướt ≥ 75%, giữ 15 giây) → đóng ngay. Hết mưa lớn khi < 55%.
3. Mưa nhỏ (≥ 30%) → mở hứng nước, **chỉ khi đất chưa đủ ẩm** (độ ẩm đất < ngưỡng khô + 12). Đất đủ ẩm thì đóng để tránh úng và giảm bệnh lá (sương mai, thối đen ưa lá ướt).
4. Nhiệt độ ≥ 35 °C → mở; đóng lại khi < 32 °C.
5. Còn lại → đóng.
Mái chỉ đổi trạng thái cách nhau ≥ 60 giây, trừ khi đóng khẩn cấp (mục 1, 2).
Điều khiển trên web (mục **Điều khiển → Cửa nhà kính**): nút **Mở cửa** (gửi `V23 = 90`) mở mái, **Đóng cửa** (`V23 = 0`) đóng mái; bấm nút thì mái chuyển sang bấm tay. Bật công tắc **Đồng bộ cửa** (`V22 = 1`) để mái quay lại tự động theo mưa và nhiệt độ. Dù bấm tay, mái vẫn tự đóng khi mưa lớn.

## Dữ liệu gửi đi
- `V24`: độ ướt cảm biến mưa (%).
- `V19`: thêm `door_open`, `door_sync_fan`, `door_moving` (để web hiện trạng thái cửa) và `roof: {open, auto, moving, angle, rain_state, reason}` và `outputs.roof` (`angle` = góc servo hiện tại).
- LCD có thêm trang "MAI: MO/DONG/DANG MO/DANG DONG – MUA: KHO/CO MUA/MUA LON".

## Kiểm tra trước khi dùng
1. Bấm **Mở cửa · 90°** trên web, xem mái nâng đủ chưa; bấm **Đóng cửa · 0°**, xem đóng kín chưa. Chỉnh `ROOF_OPEN_ANGLE` / `ROOF_CLOSED_ANGLE` cho khớp, tránh servo bị kẹt vào khung (nóng, cháy servo).
2. Tấm mưa khô → V24 gần 0%; nhỏ vài giọt → 30–60%; dội nước → > 75%. Nếu ngược, đặt `RAIN_INVERT = False`.
3. Hơ nóng DHT20 lên 35 °C → mái mở; để nguội < 32 °C → đóng.
4. Rút dây cảm biến mưa → mái đóng.

## Giới hạn
Tấm giọt mưa đo "độ ướt", không đo lượng mưa (mm/h), nên "mưa lớn" chỉ là ước lượng. Muốn chính xác hơn: dùng cảm biến đo mưa kiểu gầu lật, hoặc kết hợp lượng mưa từ Open-Meteo mà website đã có.
Nút trên web vẫn gửi lệnh `V23 = 90` (giữ nguyên để không phải sửa máy chủ); firmware hiểu đó là "mở" và nâng servo tới góc `ROOF_OPEN_ANGLE` / `DOOR_OPEN_ANGLE` (90°).
