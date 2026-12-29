# GreenSync GS1 - YOLO UNO / OhStem MicroPython
# EXACT ORIGINAL HARDWARE: soil A0; I2C DHT20, LCD1602, VEML6040, ACD1100, relay_4chs.
# Relay 2 LIGHT, 4 FAN, 3 WATER PUMP, 1 MEDICINE PUMP (manual).
# MQTT username is fixed to greensync to match the GreenSync website.
WIFI_SSID = 'NHAP_WIFI_SSID'
WIFI_PASSWORD = 'NHAP_WIFI_PASSWORD'
MQTT_USERNAME = 'greensync'
MQTT_PASSWORD = ''
# Direct background history upload to the Netlify site. DEVICE_TOKEN = Netlify env var DEVICE_TOKEN.
HISTORY_HOST = 'greensync-thpthothiky.netlify.app'
DEVICE_ID = 'farm-01'
DEVICE_TOKEN = 'NHAP_DEVICE_TOKEN'  # Paste the same value as Netlify environment variable DEVICE_TOKEN.
HISTORY_CA_FILE = 'history_ca.der'  # Export once with tools/export_worker_ca.ps1 and upload to YOLO UNO.
# Chung chi goc du phong: neu history_ca.der khong khop may chu, mach tu thu lan luot cac file nay,
# roi toi cac chung chi goc cong khai gan san trong code (KHONG can tai file len mach).
HISTORY_CA_FALLBACKS = ('ca_digicert_g2.der','ca_isrg_x1.der')
HISTORY_INTERVAL_MS = 60000
# Relative light index; NOT an absolute measurement of percent light.
# Adjust using measured low/high lux in the greenhouse; raw lux is always sent.
LUX_FULL_SCALE = 1000.0
MAX_PUMP_SECONDS = 60
PUMP_COOLDOWN_MS = 60000
# ---- CAM BIEN DO AM DAT (A0) - HIEU CHINH KHO / UOT ----
# Mo cua so Console: moi 5 giay mach in dong "DAT A0: tho=... -> ...%".
# B1: rut cam bien ra, lau kho, de ngoai khong khi -> ghi so "tho" vao SOIL_RAW_DRY.
# B2: cam cam bien vao coc nuoc (khong qua vach) -> ghi so "tho" vao SOIL_RAW_WET.
# De None = dung cach cu (phan tram tho 0-100 cua chan A0).
# Neu cam bien nguoc (kho so lon, uot so nho) cong thuc van tu dung.
SOIL_RAW_DRY = None
SOIL_RAW_WET = None
SOIL_PRINT_RAW = True
# AN TOAN BOM: tuoi tu dong toi da SOIL_MAX_DRY_RUNS lan lien tiep ma do am dat
# khong tang it nhat SOIL_MIN_RISE % thi NGUNG tuoi tu dong (cam bien co the bi
# rut ra / dut day). Tu chay lai khi do am dat len tren nguong hoac khoi dong lai.
SOIL_MAX_DRY_RUNS = 3
SOIL_MIN_RISE = 3
# ---- HOAN TUOI THEO DU BAO MUA (Open-Meteo, khong can tai khoan hay ma khoa) ----
# Mach tu lay du bao 6 gio toi. Neu sap mua thi hoan tuoi TU DONG toi da 6 gio.
# Dat qua kho (thap hon nguong dat kho RAIN_SOIL_MARGIN %) hoac mat du bao -> van tuoi nhu thuong.
# Nguong mua giong thong bao "Du bao mua trong 6 gio" tren website.
RAIN_LAT = '9.1764'
RAIN_LON = '105.1524'
RAIN_MIN_PROB = 75        # xac suat mua cao nhat trong 6 gio toi (%)
RAIN_MIN_MM = 3           # tong luong mua du bao trong 6 gio toi (mm)
RAIN_SOIL_MARGIN = 10
RAIN_HOLD_MS = 6*3600*1000
RAIN_FETCH_MS = 30*60*1000
RAIN_RETRY_MS = 5*60*1000
RAIN_STALE_MS = 2*3600*1000
RAIN_DEMO_MS = 5*60*1000  # nut "Thu voi mua gia lap" tren web
# Optional existing UART only. Off by default: full four-class recognition is on the camera station.
# Use 'vision_a1_a2' ONLY if the previous AI Vision extension and wiring A1/A2 are already present.
CAMERA_MODE = 'off'
CAMERA_MODEL_URL = 'https://teachablemachine.withgoogle.com/models/QaF13FUWm/'
CAMERA_CONFIDENCE_THRESHOLD = 90
CAMERA_HOLD_MS = 2000
# ---- CUA / MAI NHA KINH: SERVO 180 DO o chan D12 ----
# Dung thu vien servo cua OhStem: servo1.run_angle(angle=..., speed=...), giong code mau cua nhom.
# Moi chang: (goc toi, toc do 1..100, nghi sau chang ms). Toc do 1 = cham nhat, 100 = nhanh nhat.
# DONG: 90 -> 15 (toc do 1), nghi 200 ms -> 5 (toc do 1), nghi 350 ms -> 0 (toc do 100).
DOOR_CLOSE_STEPS = [(15, 1, 200), (5, 1, 350), (0, 100, 0)]
# MO: -> 90 voi toc do 90.
DOOR_OPEN_STEPS = [(90, 90, 0)]
DOOR_OPEN_ANGLE = DOOR_OPEN_STEPS[-1][0]      # goc cuoi khi MO (lay tu danh sach tren)
DOOR_CLOSED_ANGLE = DOOR_CLOSE_STEPS[-1][0]   # goc cuoi khi DONG

from pins import *
from relay_4chs import *
from mqtt_as import MQTTClient, config
from yolo_uno import *
from servo import *
from dht20 import *
from lcd1602 import *
from veml6040_sensor import *
from smartcity_acd1100 import ACD1100
import yolo_uno
import machine
import time
import os
import json
import network
import ssl
try:
    import uasyncio as asyncio
except ImportError:
    import asyncio
try:
    import ntptime
except ImportError:
    ntptime = None

PROTOCOL = 'GS1'
PATH = 'greensync_settings.json'
RELAY_MAP = {'light': 2, 'fan': 4, 'pump': 3, 'ricePump': 1}
COMMANDS = {'V5':'light', 'V6':'pump', 'V7':'fan', 'V8':'mode',
            'V12':'lightOn', 'V13':'lightOff', 'V14':'soilDry',
            'V15':'pumpDuration', 'V16':'fanOn', 'V17':'fanOff',
            'V18':'irrigation', 'V20':'clock', 'V21':'ricePump',
            'V22':'doorSync', 'V23':'door', 'V25':'rainDelay'}
SENSOR_TOPICS = [('soilOne','V1'), ('temperature','V2'), ('humidity','V3'),
                 ('lightLux','V4'), ('co2Ppm','V9'), ('light','V11')]
DEFAULT_THRESHOLDS = {'lightOn': 3, 'lightOff': 5, 'soilDry': 40,
                      'pumpDuration': 5, 'fanOn': 42, 'fanOff': 26}
# Default light thresholds 3%/5% = original 30/50 lux at the initial 1000-lux scale.
DEFAULT_IRRIGATION = {'mode':'moisture', 'days':[0,1,2,3,4,5,6],
                      'slots':[{'time':'08:00','seconds':5}, {'time':'17:00','seconds':5}]}

try:
    BOOT = ''.join('%02x' % b for b in os.urandom(8))
except Exception:
    import random
    BOOT = '%08x%08x' % (time.ticks_ms() & 0xffffffff, random.getrandbits(32))

sensors = {key: None for key, _ in SENSOR_TOPICS}
outputs = {'light': None, 'fan': None, 'pump': None, 'ricePump': None}
thresholds = dict(DEFAULT_THRESHOLDS)
irrigation = json.loads(json.dumps(DEFAULT_IRRIGATION))
manual_mode = True  # safe default; remote/auto needs an explicit user selection
last_slots = []
last_pump_end = None
pump_deadline = None
pump_source = None
error_text = ''
door_sync_fan = False
rain_enabled = True
rain_data = None          # {'prob':%, 'mm':mm} cua 6 gio toi
rain_at = None            # luc lay du bao (ticks)
rain_demo_at = None       # luc bat dau mua gia lap (ticks)
rain_hold_start = None
rain_hold_done = False    # da hoan du 6 gio, khong hoan them
rain_pending = None       # so giay cua moc lich dang hoan
door_open = False
door_error = False
sensor_errors = {}
mqtt_online = False
history_server_state = None
history_seq = 0
history_ssl_context = None
hello_queue = []
clock_ms = None
clock_tick = time.ticks_ms()
client = None
shutdown = False
rice_pump_deadline = None
last_sample = None
camera_result = {'status':'no_data','label':None,'confidence':None,'event':None}
camera_last_read = None
camera_last_confirmed = None
camera_episode = 0
CAMERA_LABELS = {'healthy':'healthy','khoe manh':'healthy','cay khoe manh':'healthy','la khoe manh':'healthy','khong benh':'healthy','binh thuong':'healthy','leaf spot':'leaf_spot','dom la':'leaf_spot','benh dom la':'leaf_spot','black rot':'black_rot','thoi den':'black_rot','benh thoi den':'black_rot','downy mildew':'downy_mildew','suong mai':'downy_mildew','benh suong mai':'downy_mildew'}

# Same construction / pin names as Smart Green House.json. A failed optional
# sensor is isolated so it cannot stop the local pump timeout.
def optional_device(label, factory):
    try:
        return factory()
    except Exception as exc:
        print(label, exc)
        return None

soil_A0 = optional_device('A0', lambda: Pins(A0_PIN))
i2c_bus = optional_device('I2C', lambda: machine.SoftI2C(scl=SCL_PIN, sda=SDA_PIN))
dht20 = optional_device('DHT20', DHT20)
lcd1602 = optional_device('LCD1602', LCD1602)
servo_D12 = optional_device('D12 servo', lambda: Servo(D12_PIN, 180))
co2_sensor = optional_device('ACD1100', lambda: ACD1100(i2c_bus=i2c_bus)) if i2c_bus is not None else None


def clamp(n, lo, hi):
    return max(lo, min(hi, n))


def number(value, lo, hi):
    try:
        n = float(value)
        if n != n or not lo <= n <= hi:
            return None
        return n
    except Exception:
        return None


def valid_irrigation(value):
    if not isinstance(value, dict) or value.get('mode') not in ('moisture', 'schedule'):
        return False
    days, slots = value.get('days'), value.get('slots')
    if not isinstance(days, list) or not days or len(days) > 7:
        return False
    if any(type(d) is not int or not 0 <= d <= 6 for d in days) or len(set(days)) != len(days):
        return False
    if not isinstance(slots, list) or len(slots) > 32 or (value['mode'] == 'schedule' and not slots):
        return False
    times = []
    for slot in slots:
        if not isinstance(slot, dict): return False
        t, sec = slot.get('time'), slot.get('seconds')
        if not isinstance(t, str) or len(t) != 5 or t[2] != ':' or not (t[:2]+t[3:]).isdigit(): return False
        if int(t[:2]) > 23 or int(t[3:]) > 59 or t in times: return False
        if type(sec) is not int or not 1 <= sec <= MAX_PUMP_SECONDS: return False
        times.append(t)
    return True


def normalize_threshold(key, value):
    bounds = {'pumpDuration':(1,MAX_PUMP_SECONDS), 'fanOn':(15,45), 'fanOff':(10,40)}
    lo, hi = bounds.get(key, (0,100))
    n = number(value, lo, hi)
    return int(round(n)) if n is not None else None


def fix_threshold_bounds():
    if thresholds['lightOff'] <= thresholds['lightOn']:
        thresholds['lightOff'] = min(100, thresholds['lightOn'] + 5)
        if thresholds['lightOff'] == thresholds['lightOn']:
            thresholds['lightOn'] = max(0, thresholds['lightOff'] - 5)
    if thresholds['fanOff'] >= thresholds['fanOn']:
        thresholds['fanOff'] = max(10, thresholds['fanOn'] - 1)
        if thresholds['fanOff'] == thresholds['fanOn']:
            thresholds['fanOn'] = min(45, thresholds['fanOff'] + 1)


def save_settings():
    # Commit to a temporary file, then retain a backup for interrupted writes.
    try:
        with open(PATH+'.tmp', 'w') as f:
            json.dump({'thresholds':thresholds, 'irrigation':irrigation,
                       'manual_mode':manual_mode, 'last_slots':last_slots,
                       'door_sync_fan':door_sync_fan,'rain_enabled':rain_enabled}, f)
        try: os.remove(PATH+'.bak')
        except OSError: pass
        try: os.rename(PATH, PATH+'.bak')
        except OSError: pass
        os.rename(PATH+'.tmp', PATH)
        return True
    except Exception as exc:
        print('SAVE', exc)
        return False


def load_settings():
    global irrigation, manual_mode, last_slots, door_sync_fan, rain_enabled
    for file in (PATH, PATH+'.bak'):
        try:
            with open(file, 'r') as f: data = json.load(f)
            if not isinstance(data, dict): continue
            for key in thresholds:
                n = normalize_threshold(key, data.get('thresholds', {}).get(key))
                if n is not None: thresholds[key] = n
            fix_threshold_bounds()
            if valid_irrigation(data.get('irrigation')):
                irrigation = data['irrigation']
                manual_mode = data.get('manual_mode') is not False
            last_slots = [x for x in data.get('last_slots',[]) if isinstance(x,str)][-32:]
            door_sync_fan = data.get('door_sync_fan') is True
            rain_enabled = data.get('rain_enabled') is not False
            return
        except Exception as exc:
            print('LOAD', file, exc)


# Cua chay trong task_door: lan luot await servo_D12.run_angle(...) theo DOOR_*_STEPS.
door_want = None               # True = can mo, False = can dong, None = khong co lenh moi
door_busy = False


def door_moving():
    return door_busy or door_want is not None


async def run_door(opened):
    global door_busy
    door_busy = True
    steps = DOOR_OPEN_STEPS if opened else DOOR_CLOSE_STEPS
    print('SERVO D12:', 'MO' if opened else 'DONG', steps)
    try:
        for step in steps:
            if door_want is not None and door_want != opened: break   # co lenh nguoc chieu -> doi huong
            angle, spd, pause = step
            await servo_D12.run_angle(angle=clamp(int(angle),0,180), speed=clamp(int(spd),1,100))
            if pause: await asleep_ms(int(pause))
        else:
            print('SERVO D12: da toi', steps[-1][0], 'do')
    finally:
        door_busy = False


def door_close_blocking():
    # Khi tat chuong trinh: dua cua ve goc dong ngay (khong cho cham).
    try:
        write = getattr(servo_D12, 'write_angle', None) or getattr(servo_D12, 'angle', None)
        if write: write(DOOR_CLOSED_ANGLE)
    except Exception as exc:
        print('SERVO D12:', exc)


async def task_door():
    global door_want, door_error, error_text
    while not shutdown:
        want = door_want
        if want is not None:
            door_want = None
            try: await run_door(want)
            except Exception as exc:
                door_error = True
                error_text = 'Servo D12 error'
                print('SERVO D12:', exc)
        await asleep_ms(20)


def set_door(opened, force=False):
    global door_open, door_error, error_text, door_want
    opened=bool(opened)
    if servo_D12 is None:
        if not door_error: print('SERVO D12 unavailable')
        door_error=True
        error_text='Servo D12 error'
        return False
    if not force and door_open==opened and not door_error: return True
    door_want=opened
    door_open=opened
    door_error=False
    return True


def sync_door_with_fan():
    # Do not move the door if the temperature sensor is stale or failed.
    if not door_sync_fan or outputs.get('fan') is None: return
    fresh=last_sample is not None and time.ticks_diff(time.ticks_ms(),last_sample)<=12000
    if not fresh or sensors.get('temperature') is None: return
    set_door(outputs['fan'] is True)


def set_output(name, on, force=False):
    global error_text
    on = bool(on)
    if not force and outputs[name] == on: return True
    try:
        result = relay.set_relay(RELAY_MAP[name], 1 if on else 0)
        if result is False: raise OSError('Relay rejected write')
        outputs[name] = on
        if name=='fan': sync_door_with_fan()
        return True
    except Exception as exc:
        outputs[name] = None
        error_text = 'Relay '+name+' write error'
        print(error_text, exc)
        return False


def stop_pump(force=False):
    global pump_deadline, pump_source, last_pump_end
    was_active = outputs['pump'] is not False or pump_deadline is not None
    ok = set_output('pump', False, force)
    pump_deadline = None
    pump_source = None
    if was_active: last_pump_end = time.ticks_ms()
    return ok


def start_pump(seconds, source):
    global pump_deadline, pump_source, error_text
    # A second ON never extends a running cycle. Unknown state is fail-closed.
    if outputs['pump'] is not False or pump_deadline is not None: return False
    seconds = int(clamp(seconds, 1, MAX_PUMP_SECONDS))
    if source != 'manual' and last_pump_end is not None and time.ticks_diff(time.ticks_ms(), last_pump_end) < PUMP_COOLDOWN_MS:
        return False
    if not set_output('pump', True):
        stop_pump(True)
        return False
    pump_deadline = time.ticks_add(time.ticks_ms(), seconds * 1000)
    pump_source = source
    return True


def stop_rice_pump(force=False):
    global rice_pump_deadline
    ok = set_output('ricePump', False, force)
    rice_pump_deadline = None
    return ok


def start_rice_pump(seconds):
    global rice_pump_deadline
    # Same manual limit as R3; repeated ON must not extend the cycle.
    if outputs['ricePump'] is not False or rice_pump_deadline is not None: return False
    seconds = int(clamp(seconds, 1, MAX_PUMP_SECONDS))
    if not set_output('ricePump', True):
        stop_rice_pump(True)
        return False
    rice_pump_deadline = time.ticks_add(time.ticks_ms(), seconds * 1000)
    return True


def set_clock(epoch):
    global clock_ms, clock_tick
    try: n = int(epoch)
    except Exception: return False
    if not 1704067200 <= n <= 4102444800: return False
    clock_ms = n*1000
    clock_tick = time.ticks_ms()
    return True


def clock_step():
    global clock_ms, clock_tick
    now = time.ticks_ms()
    if clock_ms is not None: clock_ms += max(0, time.ticks_diff(now, clock_tick))
    clock_tick = now


def local_parts():
    if clock_ms is None: return None
    # MicroPython firmware may use an epoch starting in 2000 rather than 1970.
    epoch_adjust = 946684800 if time.gmtime(0)[0] == 2000 else 0
    return time.gmtime(clock_ms//1000 - epoch_adjust + 7*3600)

soil_last_raw = None
def read_soil_percent():
    global soil_last_raw
    if SOIL_RAW_DRY is None or SOIL_RAW_WET is None or SOIL_RAW_DRY == SOIL_RAW_WET:
        try: soil_last_raw = soil_A0.read_analog()
        except Exception: soil_last_raw = None
        pct = soil_A0.read_analog_percent()
    else:
        soil_last_raw = soil_A0.read_analog()
        pct = round(clamp((soil_last_raw - SOIL_RAW_DRY) * 100 / (SOIL_RAW_WET - SOIL_RAW_DRY), 0, 100))
    if SOIL_PRINT_RAW: print('DAT A0: tho=%s -> %s%%' % (soil_last_raw, pct))
    return pct

soil_auto_runs = 0
soil_auto_start = None
soil_auto_blocked = False
def soil_auto_reset():
    global soil_auto_runs, soil_auto_start, soil_auto_blocked
    soil_auto_runs, soil_auto_start, soil_auto_blocked = 0, None, False

def soil_auto_water(soil):
    # Returns after starting at most one moisture watering; blocks if soil never rises.
    global soil_auto_runs, soil_auto_start, soil_auto_blocked, error_text
    if soil_auto_start is None or soil >= soil_auto_start + SOIL_MIN_RISE:
        soil_auto_runs = 0
        soil_auto_start = soil
        soil_auto_blocked = False
    if soil_auto_runs >= SOIL_MAX_DRY_RUNS:
        if not soil_auto_blocked:
            soil_auto_blocked = True
            error_text = 'Soil A0 khong tang sau %d lan tuoi: ngung bom tu dong, kiem tra cam bien' % SOIL_MAX_DRY_RUNS
            print(error_text)
        return
    if start_pump(thresholds['pumpDuration'], 'moisture'): soil_auto_runs += 1


def rain_expire():
    # Bo du lieu qua han. Goi thuong xuyen de ticks_diff khong bi tran vong.
    global rain_data, rain_demo_at
    now = time.ticks_ms()
    if rain_data is not None and time.ticks_diff(now, rain_at) > RAIN_STALE_MS: rain_data = None
    if rain_demo_at is not None and time.ticks_diff(now, rain_demo_at) > RAIN_DEMO_MS: rain_demo_at = None


def rain_expected():
    rain_expire()
    if not rain_enabled: return False
    if rain_demo_at is not None: return True
    return rain_data is not None and rain_data['prob'] >= RAIN_MIN_PROB and rain_data['mm'] >= RAIN_MIN_MM


def rain_reset():
    global rain_hold_start, rain_hold_done, rain_pending
    rain_hold_start, rain_hold_done, rain_pending = None, False, None


def rain_hold(soil):
    # True = dang can tuoi nhung nen cho mua. Moi truong hop khong chac chan deu tra ve False (tuoi).
    global rain_hold_start, rain_hold_done
    if not rain_expected():
        rain_hold_start, rain_hold_done = None, False
        return False
    if rain_hold_done: return False
    if soil is None or soil <= thresholds['soilDry'] - RAIN_SOIL_MARGIN:
        rain_hold_start = None
        return False
    now = time.ticks_ms()
    if rain_hold_start is None:
        rain_hold_start = now
        print('HOAN TUOI: sap mua', 'gia lap' if rain_demo_at is not None else rain_data)
    if time.ticks_diff(now, rain_hold_start) >= RAIN_HOLD_MS:
        rain_hold_start, rain_hold_done = None, True
        print('HOAN TUOI: da du 6 gio, tuoi binh thuong')
        return False
    return True


def rain_snapshot():
    data = rain_data or {}
    left = None
    if rain_hold_start is not None:
        left = max(0, RAIN_HOLD_MS - time.ticks_diff(time.ticks_ms(), rain_hold_start))//60000
    return {'enabled':rain_enabled,'prob':data.get('prob'),'mm':data.get('mm'),
            'hold':rain_hold_start is not None,'left_min':left,'demo':rain_demo_at is not None}


def apply_automatic():
    global last_slots, error_text, rain_pending
    if manual_mode:
        rain_reset()
        return
    # A stale or absent reading turns its dependent load off.
    fresh = last_sample is not None and time.ticks_diff(time.ticks_ms(),last_sample) <= 12000
    light = sensors['light'] if fresh else None
    temp = sensors['temperature'] if fresh else None
    if light is None or light >= thresholds['lightOff']: set_output('light',False)
    elif light <= thresholds['lightOn']: set_output('light',True)
    if temp is None or temp <= thresholds['fanOff']: set_output('fan',False)
    elif temp >= thresholds['fanOn']: set_output('fan',True)
    sync_door_with_fan()
    local = local_parts()
    # Schedule requires a valid clock. Moisture mode can work every day offline
    # if all 7 days selected; a restricted day selection needs a clock as well.
    day_ok = local is not None and ((local[6]+1)%7 in irrigation['days'])
    if irrigation['mode'] == 'moisture':
        soil = sensors['soilOne'] if fresh else None
        if soil is None or soil >= thresholds['soilDry']+12:
            if pump_source == 'moisture': stop_pump()
        if soil is not None and soil > thresholds['soilDry']:
            soil_auto_reset()
        if (day_ok or (local is None and len(irrigation['days']) == 7)) and soil is not None and soil <= thresholds['soilDry']:
            if outputs['pump'] is False and not rain_hold(soil): soil_auto_water(soil)
        else: rain_reset()
        return
    soil = sensors['soilOne'] if fresh else None
    if rain_pending is not None and outputs['pump'] is False:
        # Moc lich dang hoan: tuoi bu khi het mua / du 6 gio / dat qua kho; bo qua neu dat da du am.
        if soil is not None and soil >= thresholds['soilDry']+12: rain_reset()
        elif not rain_hold(soil) and start_pump(rain_pending, 'schedule'): rain_reset()
    if not day_ok or local is None or outputs['pump'] is not False: return
    hhmm = '%02d:%02d' % (local[3], local[4])
    date_key = '%04d-%02d-%02d' % (local[0],local[1],local[2])
    for slot in irrigation['slots']:
        key = date_key+' '+slot['time']
        if slot['time'] != hhmm or key in last_slots: continue
        if last_pump_end is not None and time.ticks_diff(time.ticks_ms(), last_pump_end) < PUMP_COOLDOWN_MS: return
        previous = last_slots
        last_slots = (last_slots+[key])[-32:]
        # Record before energizing: no accidental duplicate after a reboot.
        if not save_settings():
            last_slots = previous
            error_text = 'Schedule save failed; pump not started'
            return
        if rain_pending is None: rain_hold_seconds = slot['seconds']
        else: rain_hold_seconds = max(rain_pending, slot['seconds'])
        if rain_hold(soil): rain_pending = rain_hold_seconds
        elif start_pump(slot['seconds'], 'schedule'): rain_reset()
        return


def as_text(value):
    return value.decode('utf-8') if isinstance(value,bytes) else str(value)


def apply_command(channel, payload):
    global manual_mode, irrigation, error_text, thresholds, door_sync_fan, rain_enabled, rain_demo_at
    key = COMMANDS.get(channel)
    error_text = ''
    if key in RELAY_MAP:
        if payload not in ('0','1'): return
        if not manual_mode and payload == '1':
            error_text = 'Select manual mode first'; return
        if key == 'pump':
            if payload == '0': stop_pump(True)
            # Manual ON ignores the automatic irrigation duration; hard safety limit remains.
            elif not start_pump(MAX_PUMP_SECONDS, 'manual') and outputs['pump'] is not True:
                error_text = 'Pump unavailable'
        elif key == 'ricePump':
            if payload == '0': stop_rice_pump(True)
            elif not start_rice_pump(MAX_PUMP_SECONDS) and outputs['ricePump'] is not True:
                error_text = 'Medicine pump unavailable'
        else: set_output(key, payload == '1')
    elif key == 'mode':
        if payload not in ('0','1'): return
        new = payload == '1'
        if new != manual_mode:
            stop_pump(True)
            stop_rice_pump(True)
            set_output('light',False)
            set_output('fan',False)
            manual_mode = new
            if not save_settings():
                manual_mode = True
                error_text = 'Mode save failed; manual safe mode'
    elif key in thresholds:
        n = normalize_threshold(key,payload)
        if n is None: error_text = 'Invalid threshold'; return
        old = dict(thresholds)
        thresholds[key] = n
        fix_threshold_bounds()
        if old != thresholds and not save_settings():
            thresholds = old
            error_text = 'Threshold save failed'
    elif key == 'irrigation':
        try: candidate = json.loads(payload)
        except Exception: candidate = None
        if not valid_irrigation(candidate): error_text = 'Invalid irrigation; 1-60 seconds per slot'; return
        previous = irrigation
        if candidate != previous:
            stop_pump(True)
            irrigation = candidate
            rain_reset()
            if not save_settings():
                irrigation = previous
                error_text = 'Irrigation save failed'
    elif key == 'doorSync':
        if payload not in ('0','1'): error_text='Invalid door sync'; return
        previous=door_sync_fan
        door_sync_fan=payload=='1'
        if not save_settings():
            door_sync_fan=previous
            error_text='Door sync save failed'
            return
        if door_sync_fan: sync_door_with_fan()
    elif key == 'door':
        if payload not in ('0','90'): error_text='Invalid door angle'; return
        previous=door_sync_fan
        door_sync_fan=False
        if not save_settings():
            door_sync_fan=previous
            error_text='Door manual save failed'
            return
        if not set_door(payload=='90',True): error_text='Servo D12 error'
    elif key == 'rainDelay':
        # 0 = tat, 1 = bat, 2 = thu 5 phut voi mua gia lap (khong luu).
        if payload not in ('0','1','2'): error_text='Invalid rain delay'; return
        if payload == '2':
            rain_demo_at = time.ticks_ms()
            return
        previous=rain_enabled
        rain_enabled=payload=='1'
        rain_demo_at=None
        if rain_enabled!=previous and not save_settings():
            rain_enabled=previous
            error_text='Rain delay save failed'
    elif key == 'clock':
        if not set_clock(payload): error_text = 'Invalid UTC time'


async def on_mqtt_message(topic, msg):
    # Use the native OhStem callback signature and channel suffix.
    try:
        channel = as_text(topic).split('/')[-1]
        text = as_text(msg).strip()
        if channel == 'V10':
            if text.startswith('GS1:HELLO:'):
                nonce = text[10:]
                if 8 <= len(nonce) <= 64 and all(c in '0123456789abcdef' for c in nonce):
                    if nonce not in hello_queue:
                        hello_queue.append(nonce)
                        if len(hello_queue) > 4: hello_queue.pop(0)
            return
        prefix = 'GS1:'+BOOT+':'
        # Bare legacy 1/0, telemetry echoes and retained commands from an old
        # boot are intentionally ignored; this is not authentication.
        if text.startswith(prefix): apply_command(channel,text[len(prefix):])
    except Exception as exc:
        print('MQTT callback:', exc)


async def task_sensors():
    global last_sample, sensor_errors
    while not shutdown:
        result = {key:None for key,_ in SENSOR_TOPICS}
        try: result['soilOne'] = number(read_soil_percent(),0,100)
        except Exception as exc: print('A0',exc)
        sensor_errors['soilOne']=result['soilOne'] is None
        try: result['temperature'] = number(await dht20.atemperature(),-20,80)
        except Exception as exc: print('DHT20 temperature',exc)
        try: result['humidity'] = number(await dht20.ahumidity(),0,100)
        except Exception as exc: print('DHT20 humidity',exc)
        sensor_errors['temperature']=result['temperature'] is None
        sensor_errors['humidity']=result['humidity'] is None
        try:
            result['lightLux'] = number(veml6040_sensor.get_lux(),0,1000000)
            if result['lightLux'] is not None:
                result['light'] = round(clamp(result['lightLux']/LUX_FULL_SCALE*100,0,100),1)
        except Exception as exc: print('VEML6040',exc)
        sensor_errors['light']=result['light'] is None
        if co2_sensor is not None:
            try: result['co2Ppm'] = number(co2_sensor.get_co2_concentration(),200,100000)
            except Exception as exc: print('ACD1100',exc)
            sensor_errors['co2Ppm']=result['co2Ppm'] is None
        else:
            sensor_errors['co2Ppm']=False
        sensors.update(result)
        last_sample = time.ticks_ms()
        await asleep_ms(5000)


async def task_safety():
    global last_pump_end
    while not shutdown:
        clock_step()
        if rice_pump_deadline is not None and time.ticks_diff(time.ticks_ms(),rice_pump_deadline) >= 0:
            stop_rice_pump(True)
        if outputs['ricePump'] is None and rice_pump_deadline is None: stop_rice_pump(True)
        if last_pump_end is not None and time.ticks_diff(time.ticks_ms(), last_pump_end) >= PUMP_COOLDOWN_MS:
            last_pump_end = None
        if pump_deadline is not None and time.ticks_diff(time.ticks_ms(),pump_deadline) >= 0:
            stop_pump(True)
        if outputs['pump'] is None and pump_deadline is None: stop_pump(True)
        try: apply_automatic()
        except Exception as exc: print('AUTO',exc); stop_pump(True)
        await asleep_ms(200)


def fmt(value, unit):
    return '--' if value is None else '%s%s' % (round(value,1),unit)


def wifi_connected():
    try: return network.WLAN(network.STA_IF).isconnected()
    except Exception: return False


def lcd_errors():
    errors=[]
    if not wifi_connected(): errors.append(('WIFI ERROR','Kiem tra WiFi'))
    elif not mqtt_online: errors.append(('MQTT ERROR','Mat ket noi broker'))
    if history_server_state=='setup': errors.append(('SERVER SETUP','Thieu token/CA'))
    elif history_server_state=='clock': errors.append(('TIME WAIT','Cho dong bo NTP'))
    elif history_server_state is False: errors.append(('SERVER ERROR','Khong gui History'))
    for key,label in [('temperature','DHT20 TEMP'),('humidity','DHT20 HUM'),('soilOne','SOIL A0'),('light','LIGHT SENSOR'),('co2Ppm','CO2 ACD1100')]:
        if sensor_errors.get(key): errors.append(('SENSOR ERROR',label))
    if door_error: errors.append(('SERVO ERROR','Kiem tra D12'))
    if error_text: errors.append(('DEVICE ERROR',error_text[:16]))
    return errors


async def task_lcd():
    # Xoay vong: 5 trang so lieu + trang cua/servo + tung loi (neu co), moi trang 2.5 giay.
    page=0
    while not shutdown:
        try:
            pages=[('DO AM DAT:',fmt(sensors['soilOne'],'%')),
                   ('NHIET DO:',fmt(sensors['temperature'],'C')),
                   ('DO AM KK:',fmt(sensors['humidity'],'%')),
                   ('DO SANG:',fmt(sensors['lightLux'],' lux')+' '+fmt(sensors['light'],'%')),
                   ('NONG DO CO2:',fmt(sensors['co2Ppm'],' ppm'))]
            if servo_D12 is not None:
                state='DANG CHAY' if door_moving() else ('MO %d do' % DOOR_OPEN_ANGLE if door_open else 'DONG %d do' % DOOR_CLOSED_ANGLE)
                pages.append(('CUA (SERVO D12):',state))
            if rain_hold_start is not None: pages.append(('HOAN TUOI:','Mua gia lap' if rain_demo_at is not None else 'Sap co mua'))
            if rain_enabled: pages.append(('MUA 6 GIO TOI:','Chua co du bao' if rain_data is None else '%d%% %smm' % (rain_data['prob'],rain_data['mm'])))
            pages+=lcd_errors()
            page%=len(pages)
            a,b=pages[page]
            page+=1
            lcd1602.clear()
            lcd1602.show(a[:16],0,0)
            lcd1602.show(b[:16],1,0)
        except Exception as exc: print('LCD',exc)
        await asleep_ms(2500)


# Optional, read-only UART observer; never calls any output.
def camera_label(raw):
    # Accept the supplied unaccented labels, case/space/underscore variations,
    # plus Vietnamese accented spellings. No fuzzy guesses about unknown classes.
    text = str(raw).lower().strip()
    for chars, plain in (("àáạảãâầấậẩẫăằắặẳẵ", "a"), ("èéẹẻẽêềếệểễ", "e"),
                         ("ìíịỉĩ", "i"), ("òóọỏõôồốộổỗơờớợởỡ", "o"),
                         ("ùúụủũưừứựửữ", "u"), ("ỳýỵỷỹ", "y"), ("đ", "d")):
        for c in chars:
            text = text.replace(c, plain)
    text = " ".join(text.replace("_", " ").replace("-", " ").split())
    return CAMERA_LABELS.get(text)


def camera_accept(raw, confidence, now):
    global camera_result, camera_last_read, camera_last_confirmed, camera_episode
    label = camera_label(raw)
    conf = number(confidence, 0, 100)
    if not raw or conf is None: return
    camera_last_read = now
    accepted = label is not None and conf > CAMERA_CONFIDENCE_THRESHOLD
    if accepted and label != camera_last_confirmed:
        camera_last_confirmed = label
        if label != "healthy": camera_episode += 1
    camera_result = {"status":"confirmed" if accepted else "uncertain", "label":label,
                     "confidence":conf if label is not None else None,
                     "event":str(camera_episode) if accepted and label != "healthy" else None}


def camera_snapshot():
    if camera_result["status"] == "unavailable": return camera_result
    if camera_last_read is None or time.ticks_diff(time.ticks_ms(), camera_last_read) > CAMERA_HOLD_MS:
        return {"status":"no_data", "label":None, "confidence":None, "event":None}
    return camera_result


async def task_camera():
    global camera_result
    if CAMERA_MODE != 'vision_a1_a2': return
    try:
        import ai_vision_camera as vision
    except ImportError:
        vision = None
    if vision is None:
        camera_result = {"status":"unavailable", "label":None, "confidence":None, "event":None}
        print("AI Vision: install AI VISION CAMERA extension")
        return
    try:
        vision.camera_ai_init(A1_PIN, A2_PIN)
        print("AI Vision: UART1 RX=A1 TX=A2 baud=115200")
        print("AI model: configure on camera Stream video page:", CAMERA_MODEL_URL)
    except Exception as exc:
        camera_result = {"status":"unavailable", "label":None, "confidence":None, "event":None}
        print("AI Vision init:", exc)
        return
    last_frame = None
    while not shutdown:
        try:
            # AITT-VN AI Vision driver caches the latest complete CLASS record.
            # Read all fields from the same record, not two separate UART polls.
            # The official extension's cache expires after 200 ms.
            vision.camera_ai_vision_update()
            stamp = getattr(vision, "_class_time", 0)
            if stamp and stamp != last_frame and time.ticks_diff(time.ticks_ms(), stamp) <= 200:
                last_frame = stamp
                camera_accept(vision._class_name, vision._class_conf, stamp)
        except Exception as exc:
            print("AI Vision read:", exc)
            await asleep_ms(1000)
        await asleep_ms(50)



def snapshot():
    fresh = last_sample is not None and time.ticks_diff(time.ticks_ms(),last_sample) <= 12000
    return {'protocol':PROTOCOL, 'boot':BOOT, 'config':irrigation,
            'manual_mode':manual_mode,'clock_ready':clock_ms is not None,
            'outputs':outputs,'thresholds':thresholds,
            'sensors':sensors if fresh else {k:None for k,_ in SENSOR_TOPICS},
            'door_open':door_open,'door_moving':door_moving(),'door_sync_fan':door_sync_fan,'door_error':door_error,
            'wifi_online':wifi_connected(),'mqtt_online':mqtt_online,'history_server_ok':history_server_state is True,
            'light_full_scale_lux':LUX_FULL_SCALE,'error':error_text,'rain':rain_snapshot(),'camera':camera_snapshot()}


async def task_network():
    global client, mqtt_online
    if WIFI_SSID.startswith('NHAP_') or MQTT_USERNAME.startswith('NHAP_'):
        print('Fill WIFI_SSID and WIFI_PASSWORD locally before connection')
        return
    cfg = config.copy()
    cfg['topics'] = list(cfg.get('topics',[]))
    cfg['ssid'],cfg['wifi_pw'] = WIFI_SSID,WIFI_PASSWORD
    cfg['server'],cfg['port'] = 'mqtt.ohstem.vn',1883
    cfg['user'],cfg['password'] = MQTT_USERNAME,MQTT_PASSWORD
    for channel in list(COMMANDS)+['V10']:
        cfg['topics'].append((channel,on_mqtt_message))
    while not shutdown:
        try:
            client = MQTTClient(cfg)
            await client.connect()
            mqtt_online=True
            neopix.show(0,hex_to_rgb('#00ff00'))
            index = 0
            # Clock can be supplied by the browser; NTP is optional. Avoid
            # blocking NTP calls once a pump cycle is active.
            if ntptime is not None and clock_ms is None and outputs['pump'] is False and outputs['ricePump'] is False:
                ntptime.timeout = 3
                ntp_hosts = ('pool.ntp.org', 'time.google.com', 'vn.pool.ntp.org')
                synced = False
                for host in ntp_hosts:
                    try:
                        ntptime.host = host
                        ntptime.settime()
                        adj = 946684800 if time.gmtime(0)[0] == 2000 else 0
                        set_clock(time.time()+adj)
                        synced = True
                        break
                    except Exception as exc:
                        print('NTP pending', host, exc)
                if not synced:
                    print('NTP pending: all hosts timed out')
            while not shutdown:
                while hello_queue:
                    nonce = hello_queue.pop(0)
                    await client.publish('V10','GS1:READY:'+nonce+':'+BOOT)
                    await asleep_ms(300)
                await client.publish('V19',json.dumps(snapshot()))
                await asleep_ms(1000)
                key,channel = SENSOR_TOPICS[index]
                reading = sensors[key]
                if reading is not None: await client.publish(channel,str(round(reading,2)))
                index = (index+1)%len(SENSOR_TOPICS)
                await asleep_ms(1500)
        except Exception as exc:
            mqtt_online=False
            print('MQTT network',exc)
            try: client.close()
            except Exception: pass
            try: neopix.show(0,hex_to_rgb('#ff0000'))
            except Exception: pass
            await asleep_ms(3000)
        finally:
            mqtt_online=False


def history_context():
    if not HISTORY_HOST or DEVICE_TOKEN.startswith('NHAP_') or not DEVICE_TOKEN:
        raise ValueError('DEVICE_TOKEN is not configured')
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.verify_mode=ssl.CERT_REQUIRED
    try: ctx.check_hostname=True
    except Exception: pass
    sources=history_ca_sources()
    name=sources[history_ca_index%len(sources)]
    if name in HISTORY_CA_EMBEDDED:
        import binascii
        ca=binascii.a2b_base64(HISTORY_CA_EMBEDDED[name])
    else:
        with open(name,'rb') as f: ca=f.read()
    if not ca: raise ValueError('CA certificate is empty')
    ctx.load_verify_locations(cadata=ca)
    print('History CA:',name)
    return ctx


# Chung chi goc cong khai (DER, base64), giong cac file trong tools/ca/.
HISTORY_CA_EMBEDDED = {
    'embedded:DigiCert Global Root G2':'MIIDjjCCAnagAwIBAgIQAzrx5qcRqaC7KGSxHQn65TANBgkqhkiG9w0BAQsFADBhMQswCQYDVQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3d3cuZGlnaWNlcnQuY29tMSAwHgYDVQQDExdEaWdpQ2VydCBHbG9iYWwgUm9vdCBHMjAeFw0xMzA4MDExMjAwMDBaFw0zODAxMTUxMjAwMDBaMGExCzAJBgNVBAYTAlVTMRUwEwYDVQQKEwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5jb20xIDAeBgNVBAMTF0RpZ2lDZXJ0IEdsb2JhbCBSb290IEcyMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuzfNNNx7a8myaJCtSnX/RrohCgiN9RlUyfuI2/Ou8jqJkTx65qsGGmvPrC3oXgkkRLpimn7Wo6h+4FR1IAWsULecYxpsMNzaHxmx1x7e/dfgy5SDN67sH0NO3Xss0r0upS/kqbitOtSZpLYl6ZtrAGCSYP9PIUkY92eQq2EGnI/yuum06ZIya7XzV+hdG82MHauVBJVJ8zUtluNJbd134/tJS7SsVQepj5WztCO7TG1F8PapspUwtP1MVYwnSlcUfIKdzXOS0xZKBgyMUNGPHgm+F6HmIcr9g+UQvIOlCsRnKPZzFBQ9RnbDhxSJITRNrw9FDKZJobq7nMWxM4MphQIDAQABo0IwQDAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUTiJUIBiV5uNu5g/6+rkS7QYXjzkwDQYJKoZIhvcNAQELBQADggEBAGBnKJRvDkhj6zHd6mcY1Yl9PMWLSn/pvtsrF9+wX3N3KjITOYFnQoQj8kVnNeyIv/iPsGEMNKSuIEyExtv4NeF22d+mQrvHRAiGfzZ0JFrabA0UWTW98kndth/Jsw1HKj2ZL7tcu7XUIOGZX1NGFdtom/DzMNU+MeKNhJ7jitralj41E6Vf8PlwUHBHQRFXGU7Aj64GxJUTFy8bJZ918rGOmaFvE7FBcf6IKshPECBV1/MUReXgRPTqh5Uykw7+U0b6LJ3/iyK5S9kJRaTepLiaWN0bfVKfjllDiIGknibVb63dDcY3fe0Dkhvld1927jyNxF1WW6LZZm6zNTflMrY=',
    'embedded:ISRG Root X1':'MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAwTzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2VhcmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJuZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBYMTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygch77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6UA5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sWT8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyHB5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UCB5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUvKBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWnOlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTnjh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbwqHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CIrU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkqhkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZLubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KKNFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7UrTkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdCjNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVcoyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPAmRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57demyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=',
}
history_ca_index=0
def history_ca_sources():
    found=[]
    for name in (HISTORY_CA_FILE,)+tuple(HISTORY_CA_FALLBACKS):
        try:
            if name and name not in found and os.stat(name)[6]>0: found.append(name)
        except OSError: pass
    return found+list(HISTORY_CA_EMBEDDED)


async def wait_for_ms(awaitable,ms):
    if hasattr(asyncio,'wait_for_ms'):
        return await asyncio.wait_for_ms(awaitable,ms)
    if hasattr(asyncio,'wait_for'):
        return await asyncio.wait_for(awaitable,ms/1000)
    return await awaitable


async def read_http_json(reader):
    status=await reader.readline()
    parts=status.split()
    if len(parts)<2: raise OSError('Invalid HTTP response')
    code=int(parts[1])
    headers={}
    for _ in range(40):
        line=await reader.readline()
        if not line or line in (b'\r\n',b'\n'): break
        if b':' in line:
            k,v=line.split(b':',1);headers[k.strip().lower()]=v.strip().lower()
    if code!=200: raise OSError('HTTP {}'.format(code))
    data=b''
    if b'content-length' in headers:
        size=int(headers[b'content-length'])
        if size<0 or size>6000: raise ValueError('History response too large')
        data=await reader.readexactly(size)
    elif b'chunked' in headers.get(b'transfer-encoding',b''):
        for _ in range(32):
            line=await reader.readline()
            size=int(line.split(b';',1)[0].strip(),16)
            if size==0: break
            data+=await reader.readexactly(size)
            await reader.readexactly(2)
    else:
        data=await reader.read(6000)
    return json.loads(data.decode('utf-8'))


async def post_history(payload,ctx):
    reader,writer=await asyncio.open_connection(HISTORY_HOST,443,ssl=ctx)
    try:
        body=json.dumps(payload).encode('utf-8')
        request=('POST /api/bridge/device/telemetry HTTP/1.1\r\nHost: {}\r\n'
                 'Authorization: Bearer {}\r\nContent-Type: application/json\r\n'
                 'Accept: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n').format(
                    HISTORY_HOST,DEVICE_TOKEN,len(body)).encode('utf-8')+body
        writer.write(request)
        await writer.drain()
        result=await read_http_json(reader)
        if result.get('ok') is not True: raise OSError('Worker rejected telemetry')
        if result.get('history',{}).get('error'): raise OSError('History storage failed')
        return result
    finally:
        try: writer.close()
        except Exception: pass
        try: await writer.wait_closed()
        except Exception: pass


def parse_rain(result):
    hourly=result['hourly']
    probs=[number(v,0,100) for v in hourly['precipitation_probability'][:6]]
    mms=[number(v,0,500) for v in hourly['precipitation'][:6]]
    # Thieu du chi mot gio cung coi nhu khong co du bao -> tuoi binh thuong.
    if len(probs)<6 or len(mms)<6 or None in probs or None in mms: raise ValueError('Forecast incomplete')
    return {'prob':int(max(probs)),'mm':round(sum(mms),1)}


async def fetch_rain():
    # Du lieu cong khai, khong gui thong tin rieng nao nen dung HTTP thuong cho nhe bo nho.
    host='api.open-meteo.com'
    reader,writer=await asyncio.open_connection(host,80)
    try:
        writer.write(('GET /v1/forecast?latitude={}&longitude={}&timeformat=unixtime&forecast_hours=6'
                      '&hourly=precipitation_probability,precipitation HTTP/1.1\r\nHost: {}\r\n'
                      'Accept: application/json\r\nConnection: close\r\n\r\n').format(RAIN_LAT,RAIN_LON,host).encode('utf-8'))
        await writer.drain()
        return parse_rain(await read_http_json(reader))
    finally:
        try: writer.close()
        except Exception: pass
        try: await writer.wait_closed()
        except Exception: pass


async def task_rain():
    global rain_data, rain_at
    last_try=None
    wait=0
    while not shutdown:
        rain_expire()
        tick=time.ticks_ms()
        pumps_idle=outputs['pump'] is False and outputs['ricePump'] is False
        if rain_enabled and wifi_connected() and pumps_idle and (last_try is None or time.ticks_diff(tick,last_try)>=wait):
            try:
                rain_data=await wait_for_ms(fetch_rain(),12000)
                rain_at=time.ticks_ms()
                wait=RAIN_FETCH_MS
                print('Du bao mua 6 gio toi:',rain_data)
            except Exception as exc:
                wait=RAIN_RETRY_MS
                print('Du bao mua:',exc)
            last_try=time.ticks_ms()
        await asleep_ms(1000)


async def task_history():
    global history_server_state,history_ssl_context,history_seq,history_ca_index
    try:
        history_ssl_context=history_context()
        history_server_state=None
        print('History HTTPS ready:',HISTORY_HOST)
    except Exception as exc:
        history_server_state='setup'
        print('History setup:',exc)
        return
    last_send=None
    while not shutdown:
        tick=time.ticks_ms()
        fresh=last_sample is not None and time.ticks_diff(tick,last_sample)<=12000
        pumps_idle=outputs['pump'] is False and outputs['ricePump'] is False and pump_deadline is None and rice_pump_deadline is None
        if clock_ms is None:
            history_server_state='clock'
        else:
            if history_server_state=='clock': history_server_state=None
        if clock_ms is not None and wifi_connected() and fresh and pumps_idle and (last_send is None or time.ticks_diff(tick,last_send)>=HISTORY_INTERVAL_MS):
            history_seq+=1
            payload={'deviceId':DEVICE_ID,'bootId':BOOT,'seq':history_seq,
                'sensors':{'temperature':sensors['temperature'],'humidity':sensors['humidity'],
                    'soilOne':sensors['soilOne'],'soilTwo':None,'light':sensors['light'],
                    'lightLux':sensors['lightLux'],'co2Ppm':sensors['co2Ppm']},
                'outputs':{'light':outputs['light'] is True,'pump':outputs['pump'] is True,'fan':outputs['fan'] is True},
                'manualMode':bool(manual_mode),'hardwareVerified':False,
                'wiringProfile':'OhStem YOLO UNO GS1 original wiring',
                'thresholds':{'fanOn':thresholds['fanOn'],'soilDry':thresholds['soilDry'],'lightOn':thresholds['lightOn']}}
            try:
                result=await wait_for_ms(post_history(payload,history_ssl_context),12000)
                history_server_state=True
                last_send=time.ticks_ms()
                print('History sync OK',history_seq)
            except Exception as exc:
                history_server_state=False
                last_send=time.ticks_ms()
                print('History HTTPS:',exc)
                # Chung chi khong khop: thu file CA ke tiep (van kiem tra chung chi day du).
                if len(history_ca_sources())>1:
                    history_ca_index+=1
                    try: history_ssl_context=history_context()
                    except Exception as e2: print('History CA:',e2)
        await asleep_ms(1000)


def deinit():
    global shutdown
    shutdown = True
    stop_pump(True)
    stop_rice_pump(True)
    set_output('light',False,True)
    set_output('fan',False,True)
    door_close_blocking()
    try: client.close()
    except Exception: pass


yolo_uno.deinit = deinit

async def main():
    print('GreenSync GS1: R2 light R4 fan R3 water pump R1 medicine pump')
    stop_pump(True)
    stop_rice_pump(True)
    set_output('light',False,True)
    set_output('fan',False,True)
    load_settings()
    set_door(False,True)
    # An unconfigured unit cannot start automatic loads even with saved data.
    if WIFI_SSID.startswith('NHAP_') or MQTT_USERNAME.startswith('NHAP_'):
        global manual_mode
        manual_mode = True
    try: neopix.show(0,hex_to_rgb('#ff0000'))
    except Exception: pass
    create_task(task_safety())
    if servo_D12 is not None: create_task(task_door())
    if CAMERA_MODE != 'off': create_task(task_camera())
    create_task(task_sensors())
    create_task(task_lcd())
    create_task(task_network())
    create_task(task_history())
    create_task(task_rain())
    while not shutdown: await asleep_ms(100)

run_loop(main())