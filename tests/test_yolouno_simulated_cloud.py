import sys, time, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'firmware'))
sys.path.insert(0,str(ROOT/'simulator'))
from core import Controller
from ohstem_sensors import MockYoloUnoWiring
from ohstem_relay import MockI2CRelay
from mock_yolouno_device import LocalMockCloud,run_cycle
class SimulatedYoloCloud(unittest.TestCase):
    def setUp(self):
        self.clock=[10000]
        self.ctrl=Controller(clock_ms=lambda:self.clock[0],soil_keys=('soilOne',),extra_sensors=True)
        self.ctrl.manualMode=True
        self.wires=MockYoloUnoWiring()
        self.driver=MockI2CRelay()
        self.cloud=LocalMockCloud()
    def cycle(self,seq=0):
        return run_cycle(self.cloud,self.ctrl,self.wires,self.driver,'farm-01','boot_yolo',seq)
    def cmd(self,ch,data,n):
        self.cloud.commands_pending.append({'id':'test_yolo_%04d'%n,
         'topic':'greensync/farm-01/feeds/'+ch,'payload':data,'issuedAt':int(time.time()*1000),
         'allowRealOutput':False})
    def test_01_single_probe_cloud_telemetry(self):
        d=self.cycle()
        self.assertIsNone(d['sensors']['soilTwo'])
        self.assertEqual(d['sensors']['soilOne'],45)
        self.assertEqual(d['sensors']['co2Ppm'],650)
        self.assertEqual(d['sensors']['lightLux'],25)
        self.assertFalse(d['hardwareVerified'])
        self.assertIn('MOCK_YOLO',d['wiringProfile'])
    def test_02_manual_light_routes_logical_relay2_only(self):
        self.cmd('V6','1',1)
        self.cycle()
        self.assertTrue(self.driver.outputs['light'])
        self.assertFalse(self.driver.outputs['pump'])
        self.assertIn(('SIMULATED_RELAY',2,True),self.driver.writes)
        self.assertFalse(self.driver.physical)
    def test_03_manual_pump_routes_logical_relay4_only(self):
        self.cmd('V7','1',1)
        self.cycle()
        self.assertTrue(self.driver.outputs['pump'])
        self.assertNotIn(('SIMULATED_RELAY',1,True),self.driver.writes)
        self.assertIn(('SIMULATED_RELAY',4,True),self.driver.writes)
    def test_04_wrong_legacy_topic_not_equated_with_light(self):
        self.cmd('V5','1',1)  # V5 is a SENSOR on GreenSync, not an actuator
        self.cycle()
        self.assertFalse(any(self.driver.outputs.values()))
        self.assertIn(('ack','test_yolo_0001','rejected','Channel không được phép'),self.cloud.events)
    def test_05_stale_command_never_activates(self):
        self.cmd('V7','1',1)
        self.cloud.commands_pending[0]['issuedAt']=int((time.time()-60)*1000)
        self.cycle()
        self.assertFalse(self.driver.outputs['pump'])
        self.assertEqual(self.cloud.events[0][2],'rejected')
    def test_06_network_error_forces_mock_off_and_recovers(self):
        self.cmd('V7','1',1)
        self.cycle()
        orig=self.cloud.commands
        def fail():raise OSError('disconnected')
        self.cloud.commands=fail
        with self.assertRaises(OSError):self.cycle(1)
        self.assertFalse(self.driver.outputs['pump'])
        self.cloud.commands=orig
        self.cycle(2)
        self.assertFalse(self.driver.physical)
    def test_07_cut_i2c_wire_fan_stops_auto(self):
        self.cmd('V9','0',1)  # web V9 auto
        self.wires.temperature=44
        self.cycle()
        self.assertTrue(self.driver.outputs['fan'])
        self.wires.disconnect('I2C:0x38')
        self.cycle(1)
        self.assertFalse(self.driver.outputs['fan'])
    def test_08_stale_soil_reading_no_auto_pump(self):
        self.cmd('V9','0',1)
        self.wires.raw_soil_dryness=95
        self.wires.disconnect('A0')
        self.cycle()
        self.assertFalse(self.driver.outputs['pump'])
    def test_09_no_automatic_output_at_boot(self):
        self.cycle()
        self.assertTrue(self.ctrl.manualMode)
        self.assertFalse(any(self.driver.outputs.values()))
if __name__=='__main__':unittest.main()
