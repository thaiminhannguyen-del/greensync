import sys,unittest,datetime,math,json
from pathlib import Path
BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'firmware'))
from core import Controller,valid_irrigation,valid_number
from drivers import MockDriver,RealOutputDriver,validate_candidate_wiring
from mock_sensors import MockWiring
from config import hardware

class FirmwareTests(unittest.TestCase):
    def setUp(self):
        self.ms=[100000]
        self.c=Controller(clock_ms=lambda:self.ms[0])
        self.c.set_network(True)
    def command(self,channel,payload,cid='command_12345678'):
        return self.c.apply({'id':cid,'topic':'greensync/farm-01/feeds/'+channel,'payload':payload,
                             'allowRealOutput':False})
    def test_01_mock_never_physical(self):
        d=MockDriver();d.apply({'light':True,'pump':True,'fan':True})
        self.assertFalse(d.physical);self.assertEqual(d.outputs['pump'],True)
    def test_02_unverified_real_io_unavailable(self):
        self.assertFalse(hardware.HARDWARE_VERIFIED);self.assertFalse(hardware.REAL_OUTPUTS_ENABLED)
        with self.assertRaises(RuntimeError):RealOutputDriver(server_allowed=False)
        with self.assertRaises(RuntimeError):RealOutputDriver(server_allowed=True)
    def test_27_real_sensor_driver_gate_is_disabled(self):
        self.assertFalse(hardware.SENSOR_DRIVER_REAL_AND_VERIFIED)
        self.assertFalse(hardware.ACTUATOR_WIRING_VERIFIED)
        self.assertFalse(hardware.EMERGENCY_STOP_VERIFIED)
    def test_03_candidate_gpio_valid_but_unverified(self):
        self.assertTrue(validate_candidate_wiring()[0])
        self.assertEqual(hardware.BOARD_MODEL,'UNCONFIRMED')
    def test_04_duplicate_pin_detected(self):
        pins=hardware.GPIO.copy();pins['fan_relay']=pins['pump_relay']
        self.assertFalse(validate_candidate_wiring(pins)[0])
    def test_05_adc2_with_wifi_blocked(self):
        pins=hardware.GPIO.copy();pins['soilOne_adc']=14
        self.assertFalse(validate_candidate_wiring(pins)[0])
    def test_06_bootstrap_pin_blocked(self):
        pins=hardware.GPIO.copy();pins['pump_relay']=4
        self.assertFalse(validate_candidate_wiring(pins)[0])
    def test_07_all_off_after_disconnect(self):
        self.c.manualMode=True
        self.assertEqual(self.command('V7','1')['status'],'applied')
        self.assertTrue(self.c.outputs['pump'])
        self.c.set_network(False)
        self.assertFalse(any(self.c.outputs.values()))
    def test_08_manual_mode_gate(self):
        self.assertEqual(self.command('V7','1')['status'],'blocked')
        self.assertFalse(self.c.outputs['pump'])
    def test_09_manual_mode_command(self):
        self.assertEqual(self.command('V9','1')['status'],'applied')
        self.assertTrue(self.c.manualMode)
    def test_10_bad_binary_rejected(self):
        self.c.manualMode=True
        self.assertEqual(self.command('V7','true')['status'],'rejected')
        self.assertFalse(self.c.outputs['pump'])
    def test_11_moisture_pump_stops_by_timeout(self):
        self.c.update_sensors({'temperature':26,'humidity':50,'soilOne':20,'soilTwo':70,'light':90})
        self.assertTrue(self.c.outputs['pump'])
        self.ms[0]+=5000;self.c.tick()
        self.assertFalse(self.c.outputs['pump'])
    def test_12_pump_cooldown_prevents_on_loop(self):
        self.c.update_sensors({'temperature':26,'humidity':50,'soilOne':20,'soilTwo':70,'light':90})
        self.ms[0]+=5000;self.c.tick()
        self.ms[0]+=1000;self.c.tick()
        self.assertFalse(self.c.outputs['pump'])
        self.ms[0]+=60000;self.c.tick()
        self.assertTrue(self.c.outputs['pump'])
    def test_13_no_pump_when_sensor_wire_cut(self):
        w=MockWiring();w.set_reading('soilOne',20);w.disconnect('soilTwo_adc')
        self.c.update_sensors(w.read())
        self.assertIsNone(self.c.sensors['soilTwo']);self.assertFalse(self.c.outputs['pump'])
    def test_14_reconnection_restores_valid_sensor(self):
        w=MockWiring();w.disconnect('soilOne_adc');self.c.update_sensors(w.read())
        self.assertIsNone(self.c.sensors['soilOne'])
        w.reconnect('soilOne_adc');self.c.update_sensors(w.read())
        self.assertEqual(self.c.sensors['soilOne'],68.0)
    def test_15_invalid_sensor_values_fail_closed(self):
        for value in (math.nan,math.inf,-100,500,'20',True):
            self.c.update_sensors({'temperature':value,'humidity':50,'soilOne':None,'soilTwo':None,'light':50})
            self.assertIsNone(self.c.sensors['temperature'])
            self.assertFalse(self.c.outputs['fan'])
    def test_16_fan_hysteresis(self):
        v={'temperature':32,'humidity':50,'soilOne':80,'soilTwo':80,'light':60}
        self.c.update_sensors(v);self.assertTrue(self.c.outputs['fan'])
        v['temperature']=27;self.c.update_sensors(v);self.assertTrue(self.c.outputs['fan'])
        v['temperature']=24;self.c.update_sensors(v);self.assertFalse(self.c.outputs['fan'])
    def test_17_light_hysteresis(self):
        v={'temperature':27,'humidity':50,'soilOne':80,'soilTwo':80,'light':45}
        self.c.update_sensors(v);self.assertTrue(self.c.outputs['light'])
        v['light']=70;self.c.update_sensors(v);self.assertTrue(self.c.outputs['light'])
        v['light']=90;self.c.update_sensors(v);self.assertFalse(self.c.outputs['light'])
    def test_18_threshold_invalid_rolls_back(self):
        before=self.c.thresholds['lightOn']
        self.assertEqual(self.command('V12','90')['status'],'rejected')
        self.assertEqual(self.c.thresholds['lightOn'],before)
    def test_19_irrigation_invalid_days(self):
        invalid={'mode':'schedule','days':[2,2],'slots':[{'time':'08:00','seconds':5}]}
        self.assertFalse(valid_irrigation(invalid))
        self.assertEqual(self.command('V18',json.dumps(invalid))['status'],'rejected')
    def test_20_irrigation_schedule_once(self):
        self.c.irrigation={'mode':'schedule','days':[2],'slots':[{'time':'08:00','seconds':5}]}
        self.c.clockReady=True
        self.c.update_sensors({'temperature':24,'humidity':50,'soilOne':60,'soilTwo':60,'light':90})
        utc=int(datetime.datetime(2026,11,17,1,0,tzinfo=datetime.timezone.utc).timestamp())
        self.c.tick(utc_s=utc)
        self.assertTrue(self.c.outputs['pump'])
        self.ms[0]+=5000;self.c.tick(utc_s=utc+5)
        self.assertFalse(self.c.outputs['pump'])
        self.c.tick(utc_s=utc+10)
        self.assertFalse(self.c.outputs['pump'])
    def test_21_schedule_never_runs_without_clock(self):
        self.c.irrigation={'mode':'schedule','days':[2],'slots':[{'time':'08:00','seconds':5}]}
        self.c.update_sensors({'temperature':24,'humidity':50,'soilOne':20,'soilTwo':20,'light':90})
        utc=int(datetime.datetime(2026,11,17,1,0,tzinfo=datetime.timezone.utc).timestamp())
        self.c.tick(utc_s=utc)
        self.assertFalse(self.c.outputs['pump'])
    def test_22_duplicate_command_does_not_reapply_output(self):
        self.c.manualMode=True
        self.assertEqual(self.command('V7','1')['status'],'applied')
        self.c.outputs['pump']=False
        self.assertEqual(self.command('V7','1')['status'],'applied')
        self.assertFalse(self.c.outputs['pump'])
    def test_26_manual_pump_has_max_duration(self):
        self.c.manualMode=True
        self.assertEqual(self.command('V7','1')['status'],'applied')
        self.assertTrue(self.c.outputs['pump'])
        self.ms[0]+=self.c.thresholds['pumpDuration']*1000
        self.c.tick()
        self.assertFalse(self.c.outputs['pump'])
    def test_23_telemetry_matches_expected_shape(self):
        t=self.c.telemetry('farm-01','boot_abc',0)
        self.assertFalse(t['hardwareVerified'])
        self.assertEqual(set(t['sensors']),{'temperature','humidity','soilOne','soilTwo','light'})
        self.assertIn('irrigationStatus',t)
    def test_24_wire_routes_are_separate(self):
        self.assertEqual(MockWiring.SENSOR_WIRES['soilOne'],'soilOne_adc')
        self.assertEqual(MockWiring.RELAY_WIRES['pump'],'pump_relay')
        self.assertNotIn('pump_relay',MockWiring.SENSOR_WIRES.values())
    def test_25_invalid_packet_cannot_start_actuator(self):
        self.c.manualMode=True
        for cmd in ({'id':'x','topic':'x','payload':'1'},{'id':'xxxxxxxx','topic':None,'payload':1}):
            self.assertEqual(self.c.apply(cmd)['status'],'rejected')
        self.assertFalse(any(self.c.outputs.values()))

if __name__=='__main__':unittest.main()
