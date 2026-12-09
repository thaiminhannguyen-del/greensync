import json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'firmware'))
from config.hardware import GPIO
class WiringDiagramTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.diagram=json.loads((ROOT/'wokwi/diagram.json').read_text())
        cls.links={(str(a),str(b)) for a,b,*_ in cls.diagram['connections']}
    def connected(self,a,b):
        return (a,b) in self.links or (b,a) in self.links
    def test_01_dht_wire_matches_profile(self):
        self.assertTrue(self.connected(f'esp:{GPIO["dht22_data"]}','dht:SDA'))
    def test_02_soil_a_wire_matches_profile(self):
        self.assertTrue(self.connected(f'esp:{GPIO["soilOne_adc"]}','soil1:SIG'))
    def test_03_soil_b_wire_matches_profile(self):
        self.assertTrue(self.connected(f'esp:{GPIO["soilTwo_adc"]}','soil2:SIG'))
    def test_04_light_wire_matches_profile(self):
        self.assertTrue(self.connected(f'esp:{GPIO["light_adc"]}','light:SIG'))
    def test_05_simulated_loads_use_led_indicators_only(self):
        names={p['type'] for p in self.diagram['parts']}
        self.assertIn('wokwi-led',names)
        self.assertNotIn('wokwi-relay-module',names)
        self.assertNotIn('wokwi-dc-motor',names)
    def test_06_led_drive_wire_matches_profile(self):
        for logical,name in [('light_relay','lamp'),('pump_relay','pump'),('fan_relay','fan')]:
            self.assertTrue(self.connected(f'esp:{GPIO[logical]}',f'r_{name}:1'))
    def test_07_sensors_powered_by_3v3_only(self):
        for sensor in ['dht','soil1','soil2','light']:
            self.assertTrue(self.connected('esp:3V3',f'{sensor}:VCC'))
            self.assertFalse(self.connected('esp:5V',f'{sensor}:VCC'))
    def test_08_no_duplicate_signal_source(self):
        analog=['soil1:SIG','soil2:SIG','light:SIG']
        attached=[a for a,b in self.links if b in analog]
        self.assertEqual(len(attached),3)
        self.assertEqual(len(set(attached)),3)
if __name__=='__main__':unittest.main()
