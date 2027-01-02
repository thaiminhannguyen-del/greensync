"""Mạch 2: chạy đúng mã firmware với phần cứng giả."""
import asyncio, json, sys, types, unittest
from pathlib import Path
from unittest.mock import patch
SRC = Path(__file__).resolve().parents[1]/'firmware'/'GreenSync_Mach2_Dat_MucNuoc.py'


def load(wifi=False, uart=None, pin_level=1):
    sent, tasks = [], []
    clock = types.ModuleType('time')
    state = {'now': 0}
    clock.ticks_ms = lambda: state['now']
    clock.ticks_diff = lambda a, b: a-b
    mods = {n: types.ModuleType(n) for n in ('pins', 'mqtt_as', 'yolo_uno', 'machine')}
    mods['time'] = clock
    mods['pins'].D3_PIN, mods['pins'].D4_PIN, mods['pins'].D5_PIN = 6, 7, 8
    g = {'__name__': 'firmware'}

    class Client:
        def __init__(self, cfg): self.cfg = cfg
        async def connect(self): pass
        async def publish(self, ch, msg): sent.append((ch, msg, dict(self.cfg)))
        def close(self): pass
    mods['mqtt_as'].MQTTClient, mods['mqtt_as'].config = Client, {}
    mods['machine'].UART = lambda *a, **k: uart(k)
    class Pin:
        IN = 0
        def __init__(self, n, mode): self.n = n
        def value(self): return pin_level
    mods['machine'].Pin = Pin

    async def asleep_ms(ms):
        state['now'] += ms
        if state['now'] >= state.get('stop', 30000): g['shutdown'] = True
    mods['yolo_uno'].asleep_ms = asleep_ms
    mods['yolo_uno'].create_task = tasks.append
    mods['yolo_uno'].run_loop = lambda coro: coro.close()
    text = SRC.read_text(encoding='utf-8')
    if wifi: text = text.replace("'NHAP_WIFI_SSID'", "'nha'")
    with patch.dict(sys.modules, mods), patch('builtins.print'):
        exec(compile(text, str(SRC), 'exec'), g)
    g['print'] = lambda *a: None
    return g, sent, state

# Khung mẫu trong tài liệu của hãng: ẩm 65,8 %, nhiệt -10,1 °C, EC 1000, pH 5,6.
WIKI = bytes.fromhex('01030802 92FF9B 03E80038 57B6'.replace(' ', ''))


class Probe:
    """Đầu dò giả: trả lời khi nhận đúng câu lệnh, có tiếng vọng."""
    def __init__(self, dead_after=10**9): self.buf, self.n, self.dead_after = b'', 0, dead_after
    def any(self): return len(self.buf)
    def read(self): out, self.buf = self.buf, b''; return out or None
    def write(self, data):
        self.n += 1
        if data == bytes.fromhex('010300000004 4409'.replace(' ', '')) and self.n <= self.dead_after:
            self.buf = data+WIKI


class Board2(unittest.TestCase):
    def test_manufacturer_frames(self):
        g, _, _ = load()
        self.assertEqual(g['soil_request']().hex(), '0103000000044409')
        self.assertEqual(g['parse_soil'](WIKI), {'moisture': 65.8, 'temperature': -10.1, 'ec': 1000, 'ph': 5.6})
        self.assertIsNone(g['parse_soil'](WIKI[:-1]+b'\x00'))
        self.assertIsNone(g['parse_soil'](b''))

    def test_read_with_echo_then_unplugged_is_cleared(self):
        for dead, want in ((10**9, 5.6), (2, None)):
            probe = Probe(dead)
            g, _, state = load(uart=lambda k: probe)
            state['stop'] = 60000
            asyncio.run(g['task_soil']())
            self.assertEqual(g['soil']['ph'], want)

    def test_uart_falls_back_to_gpio_numbers(self):
        calls = []
        def uart(k):
            calls.append((k['tx'], k['rx']))
            if len(calls) == 1: raise TypeError('expecting a pin')
            return Probe()
        g, _, _ = load(uart=uart)
        g['RS485_TX'] = g['RS485_RX'] = object()
        g['open_uart']()
        self.assertEqual(calls[1], (7, 6))

    def test_water_needs_three_equal_samples(self):
        g, _, _ = load()
        for level in (1, 1): g['water_sample'](level)
        self.assertIsNone(g['water_present'])
        g['water_sample'](1); self.assertTrue(g['water_present'])
        for level in (0, 1, 0, 0): g['water_sample'](level)
        self.assertTrue(g['water_present'])
        g['water_sample'](0); self.assertFalse(g['water_present'])

    def test_publishes_only_its_own_channel(self):
        g, sent, _ = load(wifi=True)
        asyncio.run(g['task_network']())
        self.assertGreater(len(sent), 3)
        self.assertEqual({c for c, _, _ in sent}, {'V26'})
        self.assertEqual(json.loads(sent[0][1])['protocol'], 'GS2')
        self.assertEqual(sent[0][2]['user'], 'greensync')

    def test_json_program_matches_python(self):
        data = json.loads(SRC.with_suffix('.json').read_text(encoding='utf-8'))
        self.assertEqual(data['python'], SRC.read_text(encoding='utf-8'))


if __name__ == '__main__': unittest.main()
