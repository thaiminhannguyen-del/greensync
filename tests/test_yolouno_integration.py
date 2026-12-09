import asyncio, math, sys, unittest
from pathlib import Path
from unittest.mock import patch
BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'firmware'))
from config import yolouno as board
from core import Controller
from ohstem_sensors import MockYoloUnoWiring, YoloUnoSensors, humidity_from_raw, normalized_light
from ohstem_relay import MockI2CRelay, RealI2CRelay
from ohstem_clock import RolloverSafeClock
from ohstem_legacy import interpret_legacy, LEGACY_OUTPUT_TOPICS, GREENSYNC_OUTPUT_TOPICS

class CapturingRelay:
    def __init__(self): self.writes=[]
    def set_relay(self,channel,value): self.writes.append((channel,value))

class TestYoloUnoMapping(unittest.TestCase):
    def test_01_mapping_source(self):
        self.assertEqual(board.RELAY_CHANNEL,{'light':2,'fan':3,'pump':4})
        self.assertEqual(board.SOIL_GROVE_PORT,'A0')
        self.assertEqual(board.I2C_ADDRESS_CANDIDATE['relay4ch'],0x11)
        self.assertEqual(board.I2C_ADDRESS_CANDIDATE['acd1100'],0x2a)
    def test_02_default_hardware_locked(self):
        self.assertFalse(board.outputs_can_be_armed(True))
        self.assertFalse(board.REAL_OUTPUTS_ENABLED)
        self.assertFalse(board.REAL_SENSOR_READS_ENABLED)
        with self.assertRaises(RuntimeError): RealI2CRelay(True,relay_controller=CapturingRelay())
    def test_03_conflicting_relay_mapping_rejected(self):
        self.assertFalse(board.validate_mapping({'light':2,'fan':2,'pump':4})[0])
        self.assertFalse(board.validate_mapping({'light':1,'fan':3,'pump':4})[0])
        self.assertFalse(board.validate_mapping({'light':2,'fan':3,'pump':5})[0])
    def test_04_old_channels_are_not_new_channels(self):
        self.assertEqual(LEGACY_OUTPUT_TOPICS,{'V5':'light','V6':'pump','V7':'fan'})
        self.assertEqual(GREENSYNC_OUTPUT_TOPICS,{'light':'V6','pump':'V7','fan':'V8'})
        self.assertEqual(interpret_legacy('user/feeds/V6','1'),{'kind':'output','name':'pump','on':True})
        self.assertEqual(interpret_legacy('V5','0'),{'kind':'output','name':'light','on':False})
        self.assertEqual(interpret_legacy('V7','1'),{'kind':'output','name':'fan','on':True})
        self.assertIsNone(interpret_legacy('V6','yes'))
        self.assertIsNone(interpret_legacy('V99','1'))
    def test_05_mode_opposite_old_and_new(self):
        self.assertEqual(interpret_legacy('V8','1')['greensyncPayload'],'0')
        self.assertEqual(interpret_legacy('V8','0')['greensyncPayload'],'1')
        self.assertTrue(interpret_legacy('V8','0')['manual'])
    def test_06_bad_legacy_telemetry_not_accepted(self):
        for p in ('', 'NaN', 'Infinity', 'hi', None):
            self.assertIsNone(interpret_legacy('V1',p))

class TestYoloUnoSensorsAndControls(unittest.TestCase):
    def setUp(self):
        self.t=[50000]
        self.core=Controller(clock_ms=lambda:self.t[0],soil_keys=('soilOne',),extra_sensors=True)
        self.core.set_network(True)
        self.w=MockYoloUnoWiring()
    def test_07_one_probe_no_invented_second_probe(self):
        data=self.w.read()
        self.assertEqual(data['soilOne'],45)
        self.assertIsNone(data['soilTwo'])
        self.core.update_sensors(data)
        self.assertIsNone(self.core.telemetry('farm-01','boot_1',0)['sensors']['soilTwo'])
    def test_08_ohstem_soil_high_is_dry_inverted_for_web(self):
        self.assertEqual(humidity_from_raw(100),0)
        self.assertEqual(humidity_from_raw(0),100)
        self.assertEqual(humidity_from_raw(45),55)
        for invalid in (math.nan,math.inf,-1,101,'30',True):
            self.assertIsNone(humidity_from_raw(invalid))
    def test_09_missing_lux_scale_never_guess_percent(self):
        self.assertIsNone(normalized_light(70))
        self.assertIsNone(self.w.read()['light'])
        self.assertEqual(self.w.read()['lightLux'],25)
        with patch.object(board,'LUX_FULL_SCALE_CALIBRATED',200):
            self.assertEqual(normalized_light(70),35)
            self.assertEqual(normalized_light(500),100)
    def test_10_cutting_A0_never_starts_auto_pump(self):
        self.w.raw_soil_dryness=90
        self.w.disconnect('A0')
        self.core.update_sensors(self.w.read())
        self.assertFalse(self.core.outputs['pump'])
        self.w.reconnect('A0')
        self.core.update_sensors(self.w.read())
        self.assertTrue(self.core.outputs['pump'])
    def test_11_no_second_probe_does_not_block_single_probe(self):
        self.w.raw_soil_dryness=90
        self.core.update_sensors(self.w.read())
        self.assertIsNone(self.core.sensors['soilTwo'])
        self.assertTrue(self.core.outputs['pump'])
        self.t[0]+=5000
        self.core.tick()
        self.assertFalse(self.core.outputs['pump'])
    def test_12_co2_and_lux_nullable_in_payload(self):
        self.core.update_sensors(self.w.read())
        s=self.core.telemetry('farm-01','boot_abc',0)['sensors']
        self.assertEqual(s['co2Ppm'],650)
        self.assertEqual(s['lightLux'],25)
        self.w.disconnect('I2C:0x2A')
        self.core.update_sensors(self.w.read())
        self.assertIsNone(self.core.sensorExtras['co2Ppm'])
    def test_13_co2_error_like_codes_are_not_ppm(self):
        self.w.co2=16  # OhStem library error-like value, not measured ppm
        self.core.update_sensors(self.w.read())
        self.assertIsNone(self.core.sensorExtras['co2Ppm'])
        self.w.co2=math.nan
        self.core.update_sensors(self.w.read())
        self.assertIsNone(self.core.sensorExtras['co2Ppm'])
    def test_14_i2c_disconnect_DHT20_no_fan(self):
        self.w.temperature=40
        self.w.disconnect('I2C:0x38')
        self.core.update_sensors(self.w.read())
        self.assertIsNone(self.core.sensors['temperature'])
        self.assertFalse(self.core.outputs['fan'])
    def test_15_network_loss_stops_pump(self):
        self.w.raw_soil_dryness=95
        self.core.update_sensors(self.w.read())
        self.assertTrue(self.core.outputs['pump'])
        self.core.set_network(False)
        self.assertFalse(any(self.core.outputs.values()))
    def test_16_mock_relays_never_touch_hardware(self):
        m=MockI2CRelay();m.apply({'light':True,'pump':True,'fan':True})
        self.assertFalse(m.physical)
        self.assertEqual({w[1] for w in m.writes},{2,3,4})
    def test_17_staged_simulator_cannot_arm_outputs(self):
        for flags in (False,True):
            self.assertFalse(board.outputs_can_be_armed(flags))
    def test_18_real_relay_driver_with_fake_hal_only_under_all_gates(self):
        changes={
          'HARDWARE_VERIFIED':True,'SENSOR_DRIVER_REAL_AND_VERIFIED':True,
          'ACTUATOR_WIRING_VERIFIED':True,'EMERGENCY_STOP_VERIFIED':True,
          'REAL_OUTPUTS_ENABLED':True,'ALLOW_PHYSICAL_OUTPUTS':True,
          'POWER_SUPPLY_VERIFIED':True,'SOIL_POLARITY_MEASURED':True}
        from contextlib import ExitStack
        with ExitStack() as stack:
            for key,val in changes.items():stack.enter_context(patch.object(board,key,val))
            self.assertFalse(board.outputs_can_be_armed(False))
            fake=CapturingRelay()
            driver=RealI2CRelay(server_allowed=True,relay_controller=fake)
            self.assertEqual(fake.writes,[(0,0)])
            driver.apply({'light':True,'pump':False,'fan':True})
            self.assertEqual(fake.writes[-2:],[(2,1),(3,1)])
            self.assertNotIn((1,1),fake.writes)
            driver.all_off()
            self.assertEqual(fake.writes[-1],(0,0))
    def test_19_live_sensor_init_denied_by_default(self):
        with self.assertRaises(RuntimeError):YoloUnoSensors()
    def test_20_invalid_soil_key_declined(self):
        for keys in ((),('soilOne','soilOne'),('soilThree',)):
            with self.assertRaises(ValueError):Controller(soil_keys=keys)
    def test_21_legacy_sensor_map_preserves_lux(self):
        self.assertEqual(interpret_legacy('user/feeds/V1','65')['name'],'soilOne')
        self.assertEqual(interpret_legacy('user/feeds/V2','30')['name'],'temperature')
        self.assertEqual(interpret_legacy('user/feeds/V3','70')['name'],'humidity')
        self.assertEqual(interpret_legacy('user/feeds/V4','120')['name'],'lightLux')
    def test_22_auto_mock_does_not_change_I2C_after_network_fault(self):
        self.w.raw_soil_dryness=95
        self.core.update_sensors(self.w.read())
        drv=MockI2CRelay()
        drv.apply(self.core.outputs)
        self.core.set_network(False)
        drv.all_off()
        self.assertFalse(drv.outputs['pump'])
        self.assertFalse(drv.physical)

    def test_23_mock_log_remains_bounded_after_long_polling(self):
        driver=MockI2CRelay()
        for i in range(1000):
            driver.apply({'light':bool(i%2),'pump':False,'fan':False})
        self.assertLessEqual(len(driver.writes),driver.MAX_LOG_ENTRIES)
        self.assertEqual(len(driver.outputs),3)
        self.assertFalse(driver.physical)

    def test_24_micro_python_tick_rollover_does_not_extend_pump_forever(self):
        modulus=1<<30
        raw=[modulus-1500]
        def ticks_diff(a,b):
            half=modulus//2
            return (a-b+half)%modulus-half
        clock=RolloverSafeClock(lambda:raw[0],ticks_diff)
        self.assertEqual(clock(),0)
        raw[0]=modulus-500
        self.assertEqual(clock(),1000)
        raw[0]=500
        self.assertEqual(clock(),2000)
        ctrl=Controller(clock_ms=clock,soil_keys=('soilOne',))
        ctrl.set_network(True)
        ctrl.update_sensors({'soilOne':1,'temperature':25,'humidity':60,'light':50})
        self.assertTrue(ctrl.outputs['pump'])
        raw[0]=6500
        ctrl.tick()
        self.assertFalse(ctrl.outputs['pump'])

    def test_25_stalled_monotonic_clock_is_rejected(self):
        raw=[5000]
        clock=RolloverSafeClock(lambda:raw[0],lambda a,b:a-b)
        raw[0]=4900
        with self.assertRaises(RuntimeError): clock()

if __name__=='__main__':unittest.main()
