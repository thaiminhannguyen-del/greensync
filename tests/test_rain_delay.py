"""Hoãn tưới theo dự báo mưa: chạy đúng mã firmware Final với phần cứng và đồng hồ giả."""
import asyncio, json, os, sys, tempfile, types, unittest
from pathlib import Path
from unittest.mock import patch
SRC = Path(__file__).resolve().parents[1]/'firmware'/'GreenSync_OhStem_Final.py'
HOUR = 3600*1000
RAIN = {'prob':90, 'mm':8.0}


class Firmware:
    def __init__(self):
        self.now = 1000
        clock = types.ModuleType('time')
        import time as real
        clock.ticks_ms = lambda: self.now
        # MicroPython: ticks quay vòng sau 2**30 ms.
        clock.ticks_diff = lambda a,b: ((a-b+2**29) % 2**30)-2**29
        clock.ticks_add = lambda a,b: a+b
        clock.gmtime, clock.time = real.gmtime, real.time
        mods = {'time':clock}
        for name in ('pins','relay_4chs','mqtt_as','yolo_uno','servo','dht20','lcd1602','veml6040_sensor','smartcity_acd1100','machine','network','ntptime'):
            mods[name] = types.ModuleType(name)
        mods['mqtt_as'].MQTTClient, mods['mqtt_as'].config = object, {}
        mods['smartcity_acd1100'].ACD1100 = object
        mods['dht20'].DHT20 = mods['lcd1602'].LCD1602 = object
        mods['yolo_uno'].run_loop = lambda coro: coro.close()
        self.relay = {}
        mods['relay_4chs'].relay = types.SimpleNamespace(set_relay=lambda ch,v: self.relay.__setitem__(ch,v))
        self.g = {'__name__':'firmware'}
        with patch.dict(sys.modules, mods), patch('builtins.print'):
            exec(compile(SRC.read_text(encoding='utf-8'), str(SRC), 'exec'), self.g)
        self.g['print'] = lambda *a: None
        self.g['PATH'] = os.path.join(tempfile.mkdtemp(), 'settings.json')
        self.g['stop_pump'](True)
        self.g['last_pump_end'] = None
        self.g['manual_mode'] = False
        self.runs = 0

    def run(self, ms, soil, rain=None, step=1000):
        """Chạy vòng an toàn; giữ độ ẩm đất và dự báo ở giá trị cho trước."""
        g, end = self.g, self.now+ms
        while self.now < end:
            self.now += step
            g['clock_step']()
            g['last_sample'] = self.now
            g['sensors']['soilOne'] = soil
            g['rain_data'], g['rain_at'] = (dict(rain), self.now) if rain else (None, None)
            if g['last_pump_end'] is not None and self.now-g['last_pump_end'] >= g['PUMP_COOLDOWN_MS']: g['last_pump_end'] = None
            if g['pump_deadline'] is not None and self.now >= g['pump_deadline']: g['stop_pump'](True)
            before = g['outputs']['pump']
            g['apply_automatic']()
            if g['outputs']['pump'] and not before: self.runs += 1
        return self.runs

    def schedule(self, hhmm, at):
        h, m = map(int, at.split(':'))
        self.g['irrigation'] = {'mode':'schedule','days':list(range(7)),'slots':[{'time':hhmm,'seconds':7}]}
        self.g['set_clock'](1798502400 + (h-7)*3600 + m*60)  # 2026-12-29 giờ Việt Nam


class RainDelay(unittest.TestCase):
    def setUp(self): self.f = Firmware()

    def test_dry_without_rain_waters(self):
        self.assertEqual(self.f.run(3000, 35, {'prob':20,'mm':0}), 1)

    def test_missing_forecast_waters(self):
        self.assertEqual(self.f.run(3000, 35), 1)

    def test_both_thresholds_are_needed(self):
        self.assertEqual(self.f.run(3000, 35, {'prob':90,'mm':2.9}), 1)
        self.assertEqual(Firmware().run(3000, 35, {'prob':74,'mm':9}), 1)

    def test_rain_holds_then_releases_after_six_hours(self):
        self.assertEqual(self.f.run(6*HOUR-60000, 35, RAIN, 10000), 0)
        self.assertTrue(self.f.g['rain_snapshot']()['hold'])
        self.assertEqual(self.f.run(120000, 35, RAIN), 1)
        # Đất vẫn khô thì tưới tiếp, không bắt đầu một lượt hoãn 6 giờ mới.
        self.assertGreater(self.f.run(5*60000, 35, RAIN), 1)

    def test_forecast_clears_early(self):
        self.assertEqual(self.f.run(HOUR, 35, RAIN, 10000), 0)
        self.assertEqual(self.f.run(3000, 35, {'prob':10,'mm':0}), 1)

    def test_critical_soil_waters_despite_rain(self):
        self.assertEqual(self.f.run(3000, 31, RAIN), 0)
        self.assertEqual(self.f.run(3000, 30, RAIN), 1)

    def test_switch_off_and_persist(self):
        self.f.g['apply_command']('V25','0')
        self.assertEqual(self.f.run(3000, 35, RAIN), 1)
        self.f.g['rain_enabled'] = True
        self.f.g['load_settings']()
        self.assertFalse(self.f.g['rain_enabled'])

    def test_old_settings_file_defaults_on(self):
        Path(self.f.g['PATH']).write_text(json.dumps({'thresholds':{},'manual_mode':True}))
        self.f.g['load_settings']()
        self.assertTrue(self.f.g['rain_enabled'])

    def test_demo_holds_five_minutes(self):
        self.f.g['apply_command']('V25','2')
        self.assertEqual(self.f.run(4*60000, 35), 0)
        self.assertTrue(self.f.g['rain_snapshot']()['demo'])
        self.assertEqual(self.f.run(70000, 35), 1)

    def test_manual_pump_unaffected(self):
        self.f.g['manual_mode'] = True
        self.f.g['rain_data'], self.f.g['rain_at'] = RAIN, self.f.now
        self.f.g['apply_command']('V6','1')
        self.assertTrue(self.f.g['outputs']['pump'])

    def test_stale_forecast_dropped(self):
        self.f.g['rain_data'], self.f.g['rain_at'] = RAIN, self.f.now
        self.assertTrue(self.f.g['rain_expected']())
        self.f.now += 2*HOUR+1000
        self.assertFalse(self.f.g['rain_expected']())

    def test_schedule_postponed_then_runs_once(self):
        self.f.schedule('08:00','07:59')
        self.assertEqual(self.f.run(2*HOUR, 35, RAIN, 10000), 0)
        self.assertEqual(self.f.g['rain_pending'], 7)
        self.assertEqual(self.f.run(HOUR, 35, {'prob':0,'mm':0}, 10000), 1)

    def test_schedule_six_hour_limit(self):
        self.f.schedule('08:00','07:59')
        self.assertEqual(self.f.run(6*HOUR, 35, RAIN, 10000), 0)
        self.assertEqual(self.f.run(HOUR, 35, RAIN, 10000), 1)

    def test_schedule_skipped_when_soil_got_wet(self):
        self.f.schedule('08:00','07:59')
        self.f.run(HOUR, 35, RAIN, 10000)
        self.assertEqual(self.f.run(HOUR, 60, {'prob':0,'mm':0}, 10000), 0)

    def test_schedule_without_rain_or_soil_reading_waters(self):
        self.f.schedule('08:00','07:59')
        self.assertEqual(self.f.run(3*60000, 35), 1)
        other = Firmware(); other.schedule('08:00','07:59')
        self.assertEqual(other.run(3*60000, None, RAIN), 1)

    def test_http_response_parsing(self):
        body = json.dumps({'hourly':{'time':[0]*6,'precipitation_probability':[0,80,75,10,5,0],'precipitation':[0.0,2.5,1.2,0,0,0]}}).encode()
        def get(raw):
            async def go():
                r = asyncio.StreamReader(); r.feed_data(raw); r.feed_eof()
                return self.f.g['parse_rain'](await self.f.g['read_http_json'](r))
            return asyncio.run(go())
        want = {'prob':80,'mm':3.7}
        self.assertEqual(get(b'HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n%s' % (len(body),body)), want)
        self.assertEqual(get(b'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n%x\r\n%s\r\n%x\r\n%s\r\n0\r\n\r\n' % (50,body[:50],len(body)-50,body[50:])), want)
        self.assertEqual(get(b'HTTP/1.1 200 OK\r\n\r\n'+body), want)
        with self.assertRaises(OSError): get(b'HTTP/1.1 500 Error\r\n\r\n')
        with self.assertRaises(ValueError): get(b'HTTP/1.1 200 OK\r\n\r\n'+body.replace(b'80',b'null'))

    def test_json_copy_matches(self):
        self.assertEqual(json.loads(SRC.with_suffix('.json').read_text(encoding='utf-8'))['python'], SRC.read_text(encoding='utf-8'))


if __name__ == '__main__': unittest.main()
