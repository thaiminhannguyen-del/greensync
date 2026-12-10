# Mái nhà kính tự động – GreenSync (cập nhật 10/12/2026: servo MG996R, mở nhanh 90°, đóng chậm theo chặng)

Firmware: `GreenSync_OhStem_MaiNhaKinh.py` (hoặc `.json` để mở trong OhStem). Dựa trên `GreenSync_OhStem_Final.py`, giữ nguyên 4 relay, chỉ thêm phần mái và cảm biến mưa. **Chưa thử trên mạch thật.**

## Đấu dây
| Thiết bị | Chân YOLO UNO | Ghi chú |
|---|---|---|
| Servo mái MG996R (180°) – dây tín hiệu (cam) | D12 | Nguồn 5–6V RIÊNG ≥ 2,5A (MG996R kéo dòng lớn, KHÔNG lấy 5V của mạch), nối chung GND với mạch |
| Cảm biến mưa (tấm giọt mưa) – chân AO | A3 | Đặt NGOÀI mái, nghiêng ~30° để nước thoát |
Nếu chân khác, sửa `ROOF_SERVO_PIN_NAME`, `RAIN_PIN_NAME`. A3 không trùng chân camera (A1/A2) hay cảm biến đất (A0), nên mái chạy được cả khi bật camera.

## Servo mái (MG996R) – cách quay
Servo quay theo từng chặng, mỗi chặng có **góc tới** và **tốc độ** (1 = chậm nhất, nhích 1° mỗi 30 ms; 100 = nhanh nhất, nhảy thẳng tới góc đó):

| | Chặng | Cài trong code |
|---|---|---|
| **Đóng** | 90° → 15° chậm (1), 15° → 5° chậm (1), 5° → 0° nhanh (100) | `ROOF_CLOSE_STEPS = [(15, 1), (5, 1), (0, 100)]` |
| **Mở** | 0° → 90° nhanh (100) | `ROOF_OPEN_STEPS = [(90, 100)]` |

- Đóng hết mất khoảng 2,7 giây; mở gần như tức thì.
- Muốn đổi: sửa số trong hai danh sách trên (bản chính dùng `DOOR_CLOSE_STEPS`, `DOOR_OPEN_STEPS`). Góc cuối của danh sách là góc đóng/mở.
- Muốn chậm hơn nữa: tăng `ROOF_STEP_MS` / `DOOR_STEP_MS` (ví dụ 50).
- Đang đóng mà bấm Mở (hoặc ngược lại): servo đổi chiều ngay từ chỗ đang dừng.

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
1. Bấm **Mở cửa · 90°** trên web, xem mái nâng đủ chưa; bấm **Đóng cửa · 0°**, xem đóng kín chưa. Chỉnh góc trong `ROOF_OPEN_STEPS` / `ROOF_CLOSE_STEPS` cho khớp, tránh servo bị kẹt vào khung (nóng, cháy servo).
2. Tấm mưa khô → V24 gần 0%; nhỏ vài giọt → 30–60%; dội nước → > 75%. Nếu ngược, đặt `RAIN_INVERT = False`.
3. Hơ nóng DHT20 lên 35 °C → mái mở; để nguội < 32 °C → đóng.
4. Rút dây cảm biến mưa → mái đóng.

## Giới hạn
Tấm giọt mưa đo "độ ướt", không đo lượng mưa (mm/h), nên "mưa lớn" chỉ là ước lượng. Muốn chính xác hơn: dùng cảm biến đo mưa kiểu gầu lật, hoặc kết hợp lượng mưa từ Open-Meteo mà website đã có.
Nút trên web vẫn gửi lệnh `V23 = 90` (giữ nguyên để không phải sửa máy chủ); firmware hiểu đó là "mở" và quay servo theo `ROOF_OPEN_STEPS` / `DOOR_OPEN_STEPS` (tới 90°).
