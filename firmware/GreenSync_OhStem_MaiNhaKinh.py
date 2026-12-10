# GreenSync GS1 - YOLO UNO / OhStem MicroPython
# + MAI NHA KINH TU DONG (servo 180 do, quay cham) + CAM BIEN MUA (ban 10/12/2026, CAN KIEM TRA TREN MACH THAT)
# EXACT ORIGINAL HARDWARE: soil A0; I2C DHT20, LCD1602, VEML6040, ACD1100, relay_4chs.
# Relay 2 LIGHT, 4 FAN, 3 WATER PUMP, 1 MEDICINE PUMP (manual).
# Fill settings locally. Use a NEW unique MQTT username, not the previous project.
WIFI_SSID = 'NHAP_WIFI_SSID'
WIFI_PASSWORD = 'NHAP_WIFI_PASSWORD'
MQTT_USERNAME = 'greensync'
MQTT_PASSWORD = ''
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
# Optional existing UART only. Off by default: full four-class recognition is on the camera station.
# Use 'vision_a1_a2' ONLY if the previous AI Vision extension and wiring A1/A2 are already present.
CAMERA_MODE = 'off'
CAMERA_MODEL_URL = 'https://teachablemachine.withgoogle.com/models/QaF13FUWm/'
CAMERA_CONFIDENCE_THRESHOLD = 90
CAMERA_HOLD_MS = 2000

# ---------------- MAI NHA KINH (servo) + CAM BIEN MUA ----------------
# Servo MG996R mo/dong mai: tin hieu D12, nguon 5-6V RIENG (khong lay tu mach), noi chung GND.
# Cam bien mua (tam cam bien giot mua, ngo ra analog AO) noi A3, dat BEN NGOAI mai.
# A3 khong trung camera (A1/A2) hay cam bien dat (A0): dung chung voi camera duoc.
ROOF_ENABLED = True
ROOF_SERVO_PIN_NAME = 'D12_PIN'   # doi neu servo cam chan khac
RAIN_PIN_NAME = 'A3_PIN'
# Cach quay: danh sach (goc toi, toc do). Toc do 1 = cham nhat (1 do moi buoc), 100 = nhanh nhat (nhay thang).
# DONG: 90 -> 15 cham (1), 15 -> 5 cham (1), 5 -> 0 nhanh (100).
ROOF_CLOSE_STEPS = [(15, 1), (5, 1), (0, 100)]
# MO: 0 -> 90 nhanh (100). Muon mo cham thi doi 100 thanh 1.
ROOF_OPEN_STEPS = [(90, 100)]
ROOF_STEP_MS = 30                # thoi gian giua 2 buoc (ms). Tang (vd 50) = cham hon nua
ROOF_OPEN_ANGLE = ROOF_OPEN_STEPS[-1][0]      # goc cuoi khi MO (lay tu danh sach tren)
ROOF_CLOSED_ANGLE = ROOF_CLOSE_STEPS[-1][0]   # goc cuoi khi DONG
ROOF_HOT_OPEN = 35               # >= 35 do C: mo mai thoat nhiet
ROOF_HOT_CLOSE = 32              # < 32 do C: dong lai (vung tre 3 do)
RAIN_INVERT = True               # tam mua thuong cho gia tri CAO khi KHO -> dao lai
RAIN_ON = 30                     # % uot >= 30: bat dau mua
RAIN_OFF = 15                    # % uot < 15: het mua
RAIN_HEAVY_ON = 75               # % uot >= 75: mua lon
RAIN_HEAVY_OFF = 55              # % uot < 55: het mua lon
RAIN_CONFIRM_MS = 15000          # trang thai mua phai giu 15 giay moi tinh
ROOF_MIN_MOVE_MS = 60000         # mo/dong cach nhau toi thieu 60 giay (tru khi dong khan cap)
ROOF_RAIN_NEEDS_DRY_SOIL = True  # chi mo hung mua khi dat chua du am (tranh ung, giam benh la)

from pins import *
from relay_4chs import *
from mqtt_as import MQTTClient, config
from yolo_uno import *
from dht20 import *
from lcd1602 import *
from veml6040_sensor import *
from smartcity_acd1100 import ACD1100
import yolo_uno
import machine
import time
import os
import json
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
            'V22':'doorSync', 'V23':'door'}   # trung kenh voi nut 'Cua nha kinh' tren web
SENSOR_TOPICS = [('soilOne','V1'), ('temperature','V2'), ('humidity','V3'),
                 ('lightLux','V4'), ('co2Ppm','V9'), ('light','V11'),
                 ('rain','V24')]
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
outputs = {'light': None, 'fan': None, 'pump': None, 'ricePump': None, 'roof': None}
thresholds = dict(DEFAULT_THRESHOLDS)
irrigation = json.loads(json.dumps(DEFAULT_IRRIGATION))
manual_mode = True  # safe default; remote/auto needs an explicit user selection
last_slots = []
last_pump_end = None
pump_deadline = None
pump_source = None
error_text = ''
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
co2_sensor = optional_device('ACD1100', lambda: ACD1100(i2c_bus=i2c_bus)) if i2c_bus is not None else None

# ---------------- MAI NHA KINH ----------------
roof_ready = ROOF_ENABLED
ROOF_SERVO_PIN = globals().get(ROOF_SERVO_PIN_NAME) if roof_ready else None
RAIN_PIN = globals().get(RAIN_PIN_NAME) if roof_ready else None
if roof_ready and (ROOF_SERVO_PIN is None or RAIN_PIN is None):
    print('ROOF: khong tim thay chan', ROOF_SERVO_PIN_NAME, RAIN_PIN_NAME)
    roof_ready = False
roof_pwm = optional_device('ROOF servo', lambda: machine.PWM(machine.Pin(ROOF_SERVO_PIN), freq=50)) if roof_ready else None
rain_sensor = optional_device('RAIN', lambda: Pins(RAIN_PIN)) if roof_ready else None
rain_state = 'kho'          # 'kho' | 'mua' | 'mua_lon'
rain_candidate = None
rain_candidate_at = None
roof_moved_at = None
roof_reason = 'chua khoi dong'
roof_auto = True            # web 'Dong bo cua' (V22): 1 = mai tu dong theo mua/nhiet, 0 = bam tay


roof_angle = None           # goc hien tai (None = chua biet, luc moi cap dien)
roof_plan = []              # cac chang con lai: [(goc, toc do), ...]
roof_step_at = 0


def servo_pulse(us):
    # Xung trong chu ky 20 ms.
    try:
        roof_pwm.duty_u16(int(us * 65535 / 20000))
    except AttributeError:
        roof_pwm.duty(int(us * 1023 / 20000))


def servo_angle(angle):
    servo_pulse(500 + clamp(angle, 0, 180) * 2000 / 180)


def roof_moving():
    return len(roof_plan) > 0


def make_plan(current, steps, closing):
    # Chi giu cac chang nam phia truoc theo chieu quay (dao chieu giua chung van dung).
    plan = []
    for a, spd in steps:
        a = clamp(int(a), 0, 180)
        if (closing and a < current) or (not closing and a > current):
            plan.append((a, clamp(int(spd), 1, 100)))
    return plan


def roof_tick():
    # Quay theo tung chang: moi ROOF_STEP_MS ms nhich toi diem ke tiep voi toc do cua chang do.
    global roof_angle, roof_step_at
    if roof_pwm is None or not roof_plan: return
    now = time.ticks_ms()
    if time.ticks_diff(now, roof_step_at) < ROOF_STEP_MS: return
    roof_step_at = now
    goal, spd = roof_plan[0]
    if spd >= 100 or abs(goal - roof_angle) <= spd: roof_angle = goal
    else: roof_angle += spd if goal > roof_angle else -spd
    servo_angle(roof_angle)
    if roof_angle == goal:
        roof_plan.pop(0)
        if not roof_plan: print('ROOF da toi', roof_angle, 'do')


def set_roof(open_, reason, force=False):
    global roof_moved_at, roof_reason, error_text, roof_angle, roof_plan
    if roof_pwm is None:
        outputs['roof'] = None
        return False
    open_ = bool(open_)
    roof_reason = reason
    if not force and outputs['roof'] == open_: return True
    try:
        target = clamp(int(ROOF_OPEN_ANGLE if open_ else ROOF_CLOSED_ANGLE), 0, 180)
        if roof_angle is None:
            # Moi cap dien: chua biet servo o dau -> dua thang ve goc dich.
            servo_angle(target)
            roof_angle = target
        roof_plan = make_plan(roof_angle, ROOF_OPEN_STEPS if open_ else ROOF_CLOSE_STEPS, not open_)
        outputs['roof'] = open_
        roof_moved_at = time.ticks_ms()
        print('ROOF', 'MO' if open_ else 'DONG', '->', roof_plan, '-', reason)
        return True
    except Exception as exc:
        outputs['roof'] = None
        error_text = 'Roof servo error'
        print(error_text, exc)
        return False


def roof_close_blocking():
    # Dung khi tat chuong trinh: dong cham roi moi thoat.
    if roof_pwm is None: return
    try:
        set_roof(False, 'tat chuong trinh', True)
        t0 = time.ticks_ms()
        while roof_moving() and time.ticks_diff(time.ticks_ms(), t0) < 15000:
            roof_tick()
            time.sleep_ms(5)
    except Exception as exc:
        print('ROOF', exc)


async def task_roof():
    while not shutdown:
        try: roof_tick()
        except Exception as exc: print('ROOF', exc)
        await asleep_ms(5)


def rain_classify(wet, current):
    # Vung tre cho tung muc, tranh mai dong mo lien tuc khi cam bien dao dong.
    if current == 'mua_lon':
        if wet >= RAIN_HEAVY_OFF: return 'mua_lon'
        return 'mua' if wet >= RAIN_OFF else 'kho'
    if wet >= RAIN_HEAVY_ON: return 'mua_lon'
    if current == 'mua':
        return 'mua' if wet >= RAIN_OFF else 'kho'
    return 'mua' if wet >= RAIN_ON else 'kho'


def rain_update(wet):
    global rain_state, rain_candidate, rain_candidate_at
    if wet is None:
        rain_candidate = None
        return
    target = rain_classify(wet, rain_state)
    if target == rain_state:
        rain_candidate = None
        return
    now = time.ticks_ms()
    if target != rain_candidate:
        rain_candidate, rain_candidate_at = target, now
    elif time.ticks_diff(now, rain_candidate_at) >= RAIN_CONFIRM_MS:
        rain_state, rain_candidate = target, None
        print('RAIN ->', rain_state)


def roof_target(fresh):
    # Thu tu uu tien: mat cam bien > mua lon > mua > nong > binh thuong.
    temp = sensors['temperature'] if fresh else None
    soil = sensors['soilOne'] if fresh else None
    rain = sensors['rain'] if fresh else None
    if rain is None:
        return False, 'mat du lieu cam bien mua: dong an toan', True
    if rain_state == 'mua_lon':
        return False, 'mua lon: dong mai', True
    if rain_state == 'mua':
        if ROOF_RAIN_NEEDS_DRY_SOIL and (soil is None or soil >= thresholds['soilDry'] + 12):
            return False, 'dang mua nhung dat du am: dong mai', False
        return True, 'mua nho: mo mai hung nuoc', False
    if temp is not None:
        if temp >= ROOF_HOT_OPEN:
            return True, 'nhiet do cao: mo mai thoat nhiet', False
        if outputs['roof'] is True and temp > ROOF_HOT_CLOSE:
            return True, 'dang ha nhiet', False
    return False, 'binh thuong: dong mai', False


def apply_roof():
    if roof_pwm is None: return
    fresh = last_sample is not None and time.ticks_diff(time.ticks_ms(), last_sample) <= 12000
    if manual_mode or not roof_auto:
        # Che do thu cong van tu dong dong mai khi mua lon de bao ve cay.
        if rain_state == 'mua_lon' and outputs['roof'] is not False:
            set_roof(False, 'mua lon: tu dong dong (an toan)')
        return
    want, reason, urgent = roof_target(fresh)
    if outputs['roof'] == want:
        return
    if not urgent and roof_moved_at is not None and \
            time.ticks_diff(time.ticks_ms(), roof_moved_at) < ROOF_MIN_MOVE_MS:
        return
    set_roof(want, reason)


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
                       'manual_mode':manual_mode, 'last_slots':last_slots}, f)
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
    global irrigation, manual_mode, last_slots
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
            return
        except Exception as exc:
            print('LOAD', file, exc)


def set_output(name, on, force=False):
    global error_text
    on = bool(on)
    if not force and outputs[name] == on: return True
    try:
        result = relay.set_relay(RELAY_MAP[name], 1 if on else 0)
        if result is False: raise OSError('Relay rejected write')
        outputs[name] = on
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


def apply_automatic():
    global last_slots, error_text
    if manual_mode: return
    # A stale or absent reading turns its dependent load off.
    fresh = last_sample is not None and time.ticks_diff(time.ticks_ms(),last_sample) <= 12000
    light = sensors['light'] if fresh else None
    temp = sensors['temperature'] if fresh else None
    if light is None or light >= thresholds['lightOff']: set_output('light',False)
    elif light <= thresholds['lightOn']: set_output('light',True)
    if temp is None or temp <= thresholds['fanOff']: set_output('fan',False)
    elif temp >= thresholds['fanOn']: set_output('fan',True)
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
            soil_auto_water(soil)
        return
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
        start_pump(slot['seconds'], 'schedule')
        return


def as_text(value):
    return value.decode('utf-8') if isinstance(value,bytes) else str(value)


def apply_command(channel, payload):
    global manual_mode, irrigation, error_text, thresholds, roof_auto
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
    elif key == 'doorSync':
        # Web bat "Dong bo cua" -> mai tu dong; tat -> giu nguyen, cho bam tay.
        if payload not in ('0','1'): return
        roof_auto = payload == '1'
    elif key == 'door':
        # Nut "Mo cua 90" / "Dong cua 0" tren web: 90 = mo mai, 0 = dong mai (chuyen sang bam tay).
        if payload not in ('0','90'): error_text = 'Invalid door angle'; return
        if roof_pwm is None: error_text = 'Roof not installed'; return
        if payload == '90' and rain_state == 'mua_lon': error_text = 'Heavy rain: roof stays closed'; return
        roof_auto = False
        set_roof(payload == '90', 'thu cong tu web', True)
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
            if not save_settings():
                irrigation = previous
                error_text = 'Irrigation save failed'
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
    global last_sample
    while not shutdown:
        result = {k:None for k,_ in SENSOR_TOPICS}
        try: result['soilOne'] = number(read_soil_percent(),0,100)
        except Exception as exc: print('A0',exc)
        try:
            result['temperature'] = number(await dht20.atemperature(),-20,80)
            result['humidity'] = number(await dht20.ahumidity(),0,100)
        except Exception as exc: print('DHT20',exc)
        try:
            result['lightLux'] = number(veml6040_sensor.get_lux(),0,1000000)
            if result['lightLux'] is not None:
                result['light'] = round(clamp(result['lightLux']/LUX_FULL_SCALE*100,0,100),1)
        except Exception as exc: print('VEML6040',exc)
        try: result['co2Ppm'] = number(co2_sensor.get_co2_concentration(),0,100000)
        except Exception as exc: print('ACD1100',exc)
        if rain_sensor is not None:
            try:
                raw = number(rain_sensor.read_analog_percent(),0,100)
                if raw is not None: result['rain'] = round(100-raw if RAIN_INVERT else raw, 1)
            except Exception as exc: print('RAIN',exc)
            rain_update(result['rain'])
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
        try: apply_roof()
        except Exception as exc: print('ROOF',exc); set_roof(False, 'loi chuong trinh: dong an toan', True)
        await asleep_ms(200)


def fmt(value, unit):
    return '--' if value is None else '%s%s' % (round(value,1),unit)


async def task_lcd():
    page = 0
    while not shutdown:
        try:
            if page == 0: a,b='DO AM DAT:',fmt(sensors['soilOne'],'%')
            elif page == 1: a,b='NHIET DO:',fmt(sensors['temperature'],'C')
            elif page == 2: a,b='DO AM KK:',fmt(sensors['humidity'],'%')
            elif page == 3: a,b='DO SANG:',fmt(sensors['lightLux'],' lux')+' '+fmt(sensors['light'],'%')
            elif page == 4: a,b='NONG DO CO2:',fmt(sensors['co2Ppm'],' ppm')
            else:
                a = 'MAI: ' + (('DANG MO' if outputs['roof'] else 'DANG DONG') if roof_moving() else 'MO' if outputs['roof'] is True else 'DONG' if outputs['roof'] is False else '--')
                b = 'MUA: ' + {'kho':'KHO','mua':'CO MUA','mua_lon':'MUA LON'}[rain_state]
            lcd1602.clear()
            lcd1602.show(a[:16],0,0)
            lcd1602.show(b[:16],1,0)
        except Exception as exc: print('LCD',exc)
        page = (page+1)%(6 if roof_pwm is not None else 5)
        await asleep_ms(5000)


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
            'light_full_scale_lux':LUX_FULL_SCALE,'error':error_text,'camera':camera_snapshot(),
            'door_open':outputs['roof'],'door_sync_fan':roof_auto,'door_moving':roof_moving(),'door_error':roof_pwm is None,
            'roof':{'open':outputs['roof'],'auto':roof_auto,'moving':roof_moving(),'angle':roof_angle,'rain_state':rain_state,'reason':roof_reason}}


async def task_network():
    global client
    if WIFI_SSID.startswith('NHAP_') or MQTT_USERNAME.startswith('NHAP_'):
        print('Fill WIFI_SSID, WIFI_PASSWORD, MQTT_USERNAME locally before connection')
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
            print('MQTT network',exc)
            try: client.close()
            except Exception: pass
            try: neopix.show(0,hex_to_rgb('#ff0000'))
            except Exception: pass
            await asleep_ms(3000)


def deinit():
    global shutdown
    shutdown = True
    stop_pump(True)
    stop_rice_pump(True)
    set_output('light',False,True)
    set_output('fan',False,True)
    roof_close_blocking()
    try: client.close()
    except Exception: pass


yolo_uno.deinit = deinit

async def main():
    global roof_reason
    print('GreenSync GS1: R2 light R4 fan R3 water pump R1 medicine pump + roof servo')
    stop_pump(True)
    stop_rice_pump(True)
    set_output('light',False,True)
    set_output('fan',False,True)
    set_roof(False, 'khoi dong: dong mai', True)
    load_settings()
    # An unconfigured unit cannot start automatic loads even with saved data.
    if WIFI_SSID.startswith('NHAP_') or MQTT_USERNAME.startswith('NHAP_'):
        global manual_mode
        manual_mode = True
    try: neopix.show(0,hex_to_rgb('#ff0000'))
    except Exception: pass
    create_task(task_safety())
    if roof_pwm is not None: create_task(task_roof())
    if CAMERA_MODE != 'off': create_task(task_camera())
    create_task(task_sensors())
    create_task(task_lcd())
    create_task(task_network())
    while not shutdown: await asleep_ms(100)

run_loop(main())