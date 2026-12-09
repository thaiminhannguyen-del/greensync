# GreenSync GS1 AI Vision - YOLO UNO / OhStem MicroPython
# Add-on only: camera UART A1 RX, A2 TX; all original relay mappings unchanged.
# EXACT ORIGINAL HARDWARE: soil A0; I2C DHT20, LCD1602, VEML6040, ACD1100, relay_4chs.
# Relay 2 LIGHT, 3 FAN, 4 PUMP. Relay 1 is deliberately never written.
# Fill settings locally. Keep the exact username of your running GS1 web; do not reuse legacy AGRINOVA.
WIFI_SSID = 'NHAP_TEN_WIFI_2_4G'
WIFI_PASSWORD = 'NHAP_MAT_KHAU_WIFI'
MQTT_USERNAME = 'NHAP_USERNAME_MOI'
MQTT_PASSWORD = ''
# Relative light index; NOT an absolute measurement of percent light.
# Adjust using measured low/high lux in the greenhouse; raw lux is always sent.
LUX_FULL_SCALE = 1000.0
MAX_PUMP_SECONDS = 60
PUMP_COOLDOWN_MS = 60000
CAMERA_CONFIDENCE_THRESHOLD = 90  # strictly greater than 90
CAMERA_HOLD_MS = 2000
CAMERA_MODEL_URL = "https://teachablemachine.withgoogle.com/models/6URSNHl0Z/"  # configure on camera UI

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

try:
    import ai_vision_camera as vision
except ImportError:
    vision = None

PROTOCOL = 'GS1'
PATH = 'greensync_settings.json'
RELAY_MAP = {'light': 2, 'fan': 3, 'pump': 4}
COMMANDS = {'V5':'light', 'V6':'pump', 'V7':'fan', 'V8':'mode',
            'V12':'lightOn', 'V13':'lightOff', 'V14':'soilDry',
            'V15':'pumpDuration', 'V16':'fanOn', 'V17':'fanOff',
            'V18':'irrigation', 'V20':'clock'}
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
outputs = {'light': None, 'fan': None, 'pump': None}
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
last_sample = None
camera_result = {"status":"no_data", "label":None, "confidence":None, "event":None}
camera_last_read = None
camera_last_confirmed = None
camera_episode = 0
CAMERA_LABELS = {"khoe manh":"healthy", "dom la":"leaf_spot", "thoi den":"black_rot", "suong mai":"downy_mildew"}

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
        if (day_ok or (local is None and len(irrigation['days']) == 7)) and soil is not None and soil <= thresholds['soilDry']:
            start_pump(thresholds['pumpDuration'], 'moisture')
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
    global manual_mode, irrigation, error_text, thresholds
    key = COMMANDS.get(channel)
    error_text = ''
    if key in RELAY_MAP:
        if payload not in ('0','1'): return
        if not manual_mode and payload == '1':
            error_text = 'Select manual mode first'; return
        if key == 'pump':
            if payload == '0': stop_pump(True)
            elif not start_pump(thresholds['pumpDuration'], 'manual') and outputs['pump'] is not True:
                error_text = 'Pump unavailable'
        else: set_output(key, payload == '1')
    elif key == 'mode':
        if payload not in ('0','1'): return
        new = payload == '1'
        if new != manual_mode:
            stop_pump(True)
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
        try: result['soilOne'] = number(soil_A0.read_analog_percent(),0,100)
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
        sensors.update(result)
        last_sample = time.ticks_ms()
        await asleep_ms(5000)


async def task_safety():
    global last_pump_end
    while not shutdown:
        clock_step()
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


async def task_lcd():
    page = 0
    while not shutdown:
        try:
            if page == 0: a,b='DO AM DAT:',fmt(sensors['soilOne'],'%')
            elif page == 1: a,b='NHIET DO:',fmt(sensors['temperature'],'C')
            elif page == 2: a,b='DO AM KK:',fmt(sensors['humidity'],'%')
            elif page == 3: a,b='DO SANG:',fmt(sensors['lightLux'],' lux')+' '+fmt(sensors['light'],'%')
            else: a,b='NONG DO CO2:',fmt(sensors['co2Ppm'],' ppm')
            lcd1602.clear()
            lcd1602.show(a[:16],0,0)
            lcd1602.show(b[:16],1,0)
        except Exception as exc: print('LCD',exc)
        page = (page+1)%5
        await asleep_ms(5000)


# AI Vision is an independent observer. Never calls any relay or pump function.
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
            'light_full_scale_lux':LUX_FULL_SCALE,'error':error_text,
            'camera':camera_snapshot()}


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
            if ntptime is not None and clock_ms is None and outputs['pump'] is False:
                try:
                    ntptime.settime()
                    adj = 946684800 if time.gmtime(0)[0] == 2000 else 0
                    set_clock(time.time()+adj)
                except Exception as exc: print('NTP pending',exc)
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
    set_output('light',False,True)
    set_output('fan',False,True)
    try: client.close()
    except Exception: pass


yolo_uno.deinit = deinit

async def main():
    print('GreenSync GS1, original wiring: A0, I2C; R2 light R3 fan R4 pump; R1 unused')
    stop_pump(True)
    set_output('light',False,True)
    set_output('fan',False,True)
    load_settings()
    # An unconfigured unit cannot start automatic loads even with saved data.
    if WIFI_SSID.startswith('NHAP_') or MQTT_USERNAME.startswith('NHAP_'):
        global manual_mode
        manual_mode = True
    try: neopix.show(0,hex_to_rgb('#ff0000'))
    except Exception: pass
    create_task(task_safety())
    create_task(task_sensors())
    create_task(task_lcd())
    create_task(task_network())
    create_task(task_camera())
    while not shutdown: await asleep_ms(100)

run_loop(main())
