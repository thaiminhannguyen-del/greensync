# Mạch 2: cảm biến đất pH và mực nước

Mạch YOLO UNO thứ hai chỉ đọc cảm biến và gửi số đo lên website. **Mạch chính giữ nguyên, không nạp lại.** Chương trình và cách nối này chưa được thử trên mạch thật.

## 1. Cần mua

| Món | Giá ngày 2/1/2027 |
|---|---|
| [Cảm biến đất SEN0604](https://hshop.vn/cam-bien-phan-tich-dat-4-thong-so-dfrobot-rs485-4-in-1-soil-moisture-temperature-ph-ec-sensor-for-smart-agriculture-ip68-5-30v-sen0604): pH, EC, độ ẩm, nhiệt độ đất | 1.980.000đ |
| [Mạch chuyển TTL sang RS485 V2](https://hshop.vn/bo-mach-chuyen-doi-tin-hieu-ttl-sang-rs485-v2) | 77.000đ |
| [Cảm biến mực nước SEN0204](https://hshop.vn/cam-bien-muc-chat-long-dfrobot-gravity-non-contact-digital-liquid-level-sensor-for-arduino) | 308.000đ |
| 1 mạch YOLO UNO, 1 điện trở 47k, 1 điện trở 100k, dây cắm | chưa tính |

Không cần DS18B20 (SEN0604 đã đo nhiệt độ đất) và không cần YF-S201.

**Đo trước khi mua:** SEN0604 dài 127 mm, rộng 45 mm, dày 15 mm và phải cắm ngập hết kim. Nó không vừa ô khay ươm. Hãy chắc chắn có chậu hoặc hộp đất đủ lớn.

## 2. Nối dây

Xem hình `So_do_noi_day_mach_2.png`. Rút nguồn trước khi nối.

| Từ | Tới YOLO UNO thứ hai |
|---|---|
| RS485 VCC | **3V3** |
| RS485 GND | GND |
| RS485 TXD | D3 |
| RS485 RXD | D4 |
| SEN0604 nâu (nguồn) | **5V** |
| SEN0604 đen | GND |
| SEN0604 vàng | chân A+ của mạch RS485 |
| SEN0604 xanh dương | chân B− của mạch RS485 |
| SEN0204 VCC | 5V |
| SEN0204 GND | GND |
| SEN0204 OUT | qua điện trở 47k tới D5; từ D5 nối thêm điện trở 100k xuống GND |

- Lấy nguồn ở chân có in chữ **5V** và **3V3**, không đoán theo màu dây.
- Không được bỏ hai điện trở: OUT là 5V, D5 chỉ chịu 3,3V.
- Dán SEN0204 sát mặt ngoài bồn nhựa, thành dày không quá 13 mm, ngay mức nước thấp nhất cho phép. Không dùng với bồn kim loại.
- Cấp nguồn mạch 2 bằng củ sạc 5V riêng. Đặt mạch ở chỗ khô, cao hơn bồn nước.

## 3. Nạp chương trình

1. Mở trang lập trình OhStem, chọn thiết bị **Yolo UNO**, mở tệp `GreenSync_Mach2_Dat_MucNuoc.json`.
2. Ở đầu chương trình, sửa `WIFI_SSID` và `WIFI_PASSWORD` thành tên và mật khẩu Wi‑Fi. Giữ nguyên `MQTT_USERNAME = 'greensync'`.
3. Cắm **mạch thứ hai** vào máy tính. Rút mạch chính ra khỏi máy tính để tránh nạp nhầm.
4. Kết nối, lưu chương trình vào mạch và chạy.
5. Mở cửa sổ Console. Dòng `DAT SEN0604: pH=... EC=...` là đọc được đất; `MUC NUOC: co nuoc` là đọc được bồn; `DA KET NOI MQTT` là đã có mạng.

## 4. Lỗi thường gặp

| Console báo | Cách xử lý |
|---|---|
| `khong doc duoc, nhan 0 byte` | Rút nguồn, đổi chỗ hai dây D3 và D4. Vẫn lỗi thì đổi chỗ dây vàng và xanh dương. |
| `khong doc duoc` lúc có lúc không | Nguồn 5V có thể bị sụt, vì 5V là mức thấp nhất SEN0604 chấp nhận. Đổi củ sạc và dây USB tốt hơn. |
| `CHUA NHAP WIFI` | Làm lại bước 2 ở mục 3. |
| Luôn báo `duoi vach / can` | Kiểm tra dây SEN0204, rồi chỉnh độ nhạy ở mặt sau cảm biến. Đứt dây cũng hiện là cạn. |

## 5. Trên website

Khung **Đất và bồn nước · mạch 2** chỉ hiện khi trang đang mở nhận được số đo đầu tiên. Mất tín hiệu quá 20 giây thì hiện `--`, không giữ số cũ.

- Các số này chưa lưu vào trang Lịch sử.
- Mạch 2 không điều khiển bơm. Bồn cạn thì website chỉ cảnh báo khi trang đang mở, bơm không tự ngắt.
- Hãng không công bố sai số pH của SEN0604. Nên đối chiếu với bút đo pH hoặc dung dịch chuẩn trước khi đưa số vào báo cáo.

## Kỹ thuật

Kênh MQTT `V26`, 5 giây một gói: `{"protocol":"GS2","boot","seq","soil":{"moisture","temperature","ec","ph"},"water":true|false|null}`. Modbus RTU 9600 8N1, địa chỉ 1, hàm 0x03, thanh ghi 0 đến 3, theo [tài liệu hãng](https://wiki.dfrobot.com/sen0604/docs/20297).
