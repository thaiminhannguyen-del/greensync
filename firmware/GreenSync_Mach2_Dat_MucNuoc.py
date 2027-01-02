# GreenSync - MACH THU HAI (YOLO UNO / OhStem MicroPython)
# Chi DOC cam bien, khong dieu khien bom/den/quat. Mach chinh giu nguyen chuong trinh cu.
#   - Cam bien dat 4 trong 1 SEN0604 (pH, EC, do am, nhiet do dat) qua mach chuyen TTL-RS485
#   - Cam bien muc nuoc khong cham SEN0204, qua cau dien tro 47k / 100k
# Gui moi 5 giay mot goi JSON len kenh V26 cua tai khoan 'greensync'.

# ====== CHI CAN SUA 2 DONG NAY ======
WIFI_SSID = 'NHAP_WIFI_SSID'
WIFI_PASSWORD = 'NHAP_WIFI_PASSWORD'
# ====================================

MQTT_USERNAME = 'greensync'   # phai giong mach chinh va website
MQTT_PASSWORD = ''
CHANNEL = 'V26'               # mach chinh dung toi V25, khong doi sang so nho hon
SEND_MS = 5000

from pins import *
from mqtt_as import MQTTClient, config
from yolo_uno import *
import yolo_uno
import machine
import time
import os
import json

# ---- CHAN CAM ----
RS485_RX = D3_PIN             # noi chan TXD cua mach RS485
RS485_TX = D4_PIN             # noi chan RXD cua mach RS485
WATER_PIN = D5_PIN            # diem giua cua cau dien tro
# So GPIO cua D3, D4: chi dung khi thu vien UART khong nhan ten chan.
RS485_RX_GPIO = 6
RS485_TX_GPIO = 7

SOIL_ADDRESS = 1              # dia chi mac dinh cua SEN0604
SOIL_BAUD = 9600              # toc do mac dinh cua SEN0604
SOIL_STALE_MS = 20000         # mat cam bien qua 20 giay thi bao trong, khong giu so cu
WATER_CONFIRM = 3             # phai doc giong nhau 3 lan (3 giay) moi doi trang thai
SOIL_KEYS = ('moisture', 'temperature', 'ec', 'ph')

BOOT = ''.join('%02x' % b for b in os.urandom(8))
soil = {key: None for key in SOIL_KEYS}
soil_at = None
water_present = None          # True = co nuoc, False = duoi vach, None = chua doc
water_last = None
water_count = 0
seq = 0
client = None
shutdown = False


def crc16(data):
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return bytes((crc & 0xFF, crc >> 8))


def soil_request():
    # Ham 0x03: doc 4 o lien tiep tu dia chi 0 (do am, nhiet do, EC, pH).
    head = bytes((SOIL_ADDRESS, 3, 0, 0, 0, 4))
    return head + crc16(head)


def in_range(value, low, high):
    return value if low <= value <= high else None


def parse_soil(buffer):
    # Tim goi tra loi dung CRC; bo qua byte nhieu hoac tieng vong cua cau lenh.
    head = bytes((SOIL_ADDRESS, 3, 8))
    for i in range(len(buffer) - 12):
        frame = buffer[i:i+13]
        if frame[:3] != head or crc16(frame[:11]) != frame[11:]:
            continue
        raw = [frame[3+2*n] * 256 + frame[4+2*n] for n in range(4)]
        temp = raw[1] - 65536 if raw[1] > 32767 else raw[1]
        # Ngoai dai do cong bo cua hang thi coi nhu khong co so lieu.
        return {'moisture': in_range(raw[0] / 10, 0, 100), 'temperature': in_range(temp / 10, -40, 80),
                'ec': in_range(raw[2], 0, 20000), 'ph': in_range(raw[3] / 10, 3, 9)}
    return None


def open_uart():
    try:
        return machine.UART(2, baudrate=SOIL_BAUD, bits=8, parity=None, stop=1, tx=RS485_TX, rx=RS485_RX)
    except (TypeError, ValueError):
        return machine.UART(2, baudrate=SOIL_BAUD, bits=8, parity=None, stop=1, tx=RS485_TX_GPIO, rx=RS485_RX_GPIO)


async def task_soil():
    global soil, soil_at
    uart = None
    while not shutdown:
        try:
            if uart is None:
                uart = open_uart()
            while uart.any():
                uart.read()
            uart.write(soil_request())
            await asleep_ms(300)
            data = uart.read() or b''
            result = parse_soil(data)
            if result is None:
                print('DAT SEN0604: khong doc duoc, nhan %d byte. Kiem tra nguon, day A/B, day TXD/RXD' % len(data))
            else:
                soil, soil_at = result, time.ticks_ms()
                print('DAT SEN0604: pH=%s EC=%s uS/cm am=%s%% nhiet=%sC' % (soil['ph'], soil['ec'], soil['moisture'], soil['temperature']))
        except Exception as exc:
            print('DAT SEN0604:', exc)
        if soil_at is not None and time.ticks_diff(time.ticks_ms(), soil_at) > SOIL_STALE_MS:
            soil, soil_at = {key: None for key in SOIL_KEYS}, None
        await asleep_ms(3000)


def water_sample(level):
    # Chong nhieu: nuoc song sanh khong lam trang thai nhay lien tuc.
    global water_present, water_last, water_count
    level = bool(level)
    water_count = min(water_count + 1, WATER_CONFIRM) if level == water_last else 1
    water_last = level
    if water_count >= WATER_CONFIRM and water_present != level:
        water_present = level
        print('MUC NUOC:', 'co nuoc' if level else 'duoi vach / can')


async def task_water():
    pin = None
    while not shutdown:
        try:
            if pin is None:
                pin = machine.Pin(WATER_PIN, machine.Pin.IN)
            water_sample(pin.value())
        except Exception as exc:
            print('MUC NUOC:', exc)
        await asleep_ms(1000)


def payload():
    global seq
    seq += 1
    return json.dumps({'protocol': 'GS2', 'boot': BOOT, 'seq': seq, 'soil': soil, 'water': water_present})


def led(color):
    try:
        neopix.show(0, hex_to_rgb(color))
    except Exception:
        pass


async def task_network():
    global client
    if WIFI_SSID.startswith('NHAP_'):
        print('CHUA NHAP WIFI: sua WIFI_SSID va WIFI_PASSWORD o dau chuong trinh')
        return
    cfg = config.copy()
    cfg['ssid'], cfg['wifi_pw'] = WIFI_SSID, WIFI_PASSWORD
    cfg['server'], cfg['port'] = 'mqtt.ohstem.vn', 1883
    cfg['user'], cfg['password'] = MQTT_USERNAME, MQTT_PASSWORD
    while not shutdown:
        try:
            client = MQTTClient(cfg)
            await client.connect()
            print('DA KET NOI MQTT, gui len kenh', CHANNEL)
            led('#00ff00')
            while not shutdown:
                await client.publish(CHANNEL, payload())
                await asleep_ms(SEND_MS)
        except Exception as exc:
            print('MQTT:', exc)
            led('#ff0000')
            try:
                client.close()
            except Exception:
                pass
            await asleep_ms(3000)


def deinit():
    global shutdown
    shutdown = True
    try:
        client.close()
    except Exception:
        pass


yolo_uno.deinit = deinit


async def main():
    print('GreenSync MACH 2: dat SEN0604 (D3, D4) + muc nuoc (D5)')
    led('#ff0000')
    create_task(task_soil())
    create_task(task_water())
    create_task(task_network())
    while not shutdown:
        await asleep_ms(100)

run_loop(main())
