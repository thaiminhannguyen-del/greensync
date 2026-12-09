import unittest,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'firmware'))
sys.path.insert(0,str(ROOT/'simulator'))
from core import Controller
from drivers import MockDriver
from mock_sensors import MockWiring
from mock_device import run_cycle
class MemoryCloud:
    def __init__(self):self.pending=[];self.saved=None;self.acks=[];self.fail=False
    def commands(self):
        if self.fail:raise RuntimeError("Internet disconnected")
        return {'commands':self.pending[:]}
    def ack(self,cid,status,detail):
        self.acks.append((cid,status,detail));self.pending=[x for x in self.pending if x['id']!=cid]
    def telemetry(self,data):self.saved=data
class SimCloudTests(unittest.TestCase):
    def setUp(self):
        self.api=MemoryCloud();self.clock=[100000]
        self.c=Controller(clock_ms=lambda:self.clock[0]);self.w=MockWiring();self.d=MockDriver()
    def cycle(self,seq=0):
        return run_cycle(self.api,self.c,self.w,self.d,'farm-01','boot_mock',seq)
    def add(self,channel,payload,index):
        self.api.pending.append({'id':'mock_comm_%04d'%index,
            'topic':'greensync/farm-01/feeds/'+channel,'payload':payload,'issuedAt':int(time.time()*1000),
            'allowRealOutput':False})
    def test_01_publishes_mock_telemetry_in_full_schema(self):
        p=self.cycle()
        self.assertEqual(p['sensors']['soilOne'],68.0)
        self.assertFalse(p['hardwareVerified'])
        self.assertEqual(self.api.saved['wiringProfile'],'MOCK_DESKTOP_WIRING')
    def test_02_manual_mode_command_ack_and_mock_relay(self):
        self.add('V9','1',1);self.add('V7','1',2)
        p=self.cycle()
        self.assertTrue(p['manualMode']);self.assertTrue(self.d.outputs['pump'])
        self.assertEqual([x[1] for x in self.api.acks],['applied','applied'])
        self.assertFalse(self.d.physical)
    def test_03_internet_loss_resets_every_mock_output(self):
        self.add('V9','1',1);self.add('V7','1',2)
        self.cycle();self.api.fail=True
        with self.assertRaises(RuntimeError):self.cycle(1)
        self.assertFalse(self.d.outputs['pump']);self.assertFalse(any(self.c.outputs.values()))
    def test_04_wire_disconnect_disables_auto_pump(self):
        self.w.set_reading('soilOne',5)
        self.w.disconnect('soilTwo_adc')
        p=self.cycle()
        self.assertIsNone(p['sensors']['soilTwo'])
        self.assertFalse(p['outputs']['pump'])
    def test_05_recovered_connection_resumes_telemetry(self):
        self.api.fail=True
        with self.assertRaises(RuntimeError):self.cycle()
        self.api.fail=False
        p=self.cycle()
        self.assertEqual(p['seq'],0)
        self.assertFalse(self.d.physical)
if __name__=='__main__':unittest.main()
