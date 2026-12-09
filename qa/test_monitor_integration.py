"""Source-level and offline regression checks for the current GS1 build."""
import ast, io, importlib.util, json, pathlib, unittest, zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
F=ROOT/'firmware/GreenSync_OhStem_Final.py'
spec=importlib.util.spec_from_file_location('station',ROOT/'camera/camera_monitor.py');station=importlib.util.module_from_spec(spec);spec.loader.exec_module(station)
class MonitorIntegration(unittest.TestCase):
    def test_json_equals_firmware(self):
        d=json.loads(F.with_suffix('.json').read_text());self.assertEqual(d['python'],F.read_text());self.assertEqual(d['device'],'yolouno')
    def test_relays_and_no_hardware_ai(self):
        tree=ast.parse(F.read_text());assigns={n.targets[0].id:n.value for n in tree.body if isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name)}
        self.assertEqual(ast.literal_eval(assigns['RELAY_MAP']),{'light':2,'fan':4,'pump':3,'ricePump':1})
        self.assertEqual(ast.literal_eval(assigns['COMMANDS'])['V21'],'ricePump')
        self.assertEqual(ast.literal_eval(assigns['CAMERA_MODE']),'off')
        names={'camera_label','camera_accept','camera_snapshot','task_camera'}
        for fn in (n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name in names):
            calls={n.func.id for n in ast.walk(fn) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name)}
            self.assertFalse(calls & {'set_output','start_pump','start_rice_pump','stop_pump','stop_rice_pump','apply_command','apply_automatic'})
    def test_camera_private_addresses_only(self):
        for raw in ('192.168.1.2','http://10.0.0.5:81/stream','https://172.16.0.1','169.254.0.2'):
            self.assertTrue(station.validate_ip(raw).endswith('/stream'))
        for raw in ('https://evil.invalid','127.0.0.1','8.8.8.8','http://192.168.0.3/admin','http://u:p@192.168.1.1','http://192.168.1.1?x=2','http://192.168.1.1#x','http://[::1]','http://2130706433','file:///etc/passwd','http://192.168.1.1:99999'):
            with self.assertRaises(ValueError,msg=raw):station.validate_ip(raw)
    def test_jpeg_mjpeg_and_truncated(self):
        image=b'\xff\xd8'+b'X'*5000+b'\xff\xd9';self.assertEqual(station.get_jpeg(io.BytesIO(b'boundary'+image+b'next'+image)),image)
        self.assertEqual(station.get_jpeg(io.BytesIO(b'a'*4095+image)),image)
        for raw in (b'',b'garbage',b'\xff\xd8partial',b'\xff\xd8'+b'x'*2000001+b'\xff\xd9'):
            with self.assertRaises(ValueError):station.get_jpeg(io.BytesIO(raw))
    def test_static_controls(self):
        html=(ROOT/'site/index.html').read_text()
        for id in ('lightToggle','pumpToggle','ricePumpToggle','fanToggle'):self.assertEqual(html.count('id="'+id+'"'),1)
        self.assertNotIn('id="aiDemoPumpToggle"',html);self.assertNotIn('src="ai-demo.js"',html);self.assertEqual(html.count('id="aiVisionState"'),1);self.assertNotIn('id="aiClassList"',html);self.assertIn('id="aiTopTrack"',html);self.assertNotIn('data-ai-class=',html);self.assertIn('id="modelUrl"',html)
        self.assertIn('QaF13FUWm',html)
    def test_worker_target_validation(self):
        self.assertEqual(station.validate_worker('https://greensync-stem.tranthanhliem-cmpp.workers.dev/'),'https://greensync-stem.tranthanhliem-cmpp.workers.dev')
        for raw in ('http://greensync.foo.workers.dev','https://worker.evil.com','https://greensync.foo.workers.dev/path','https://u:p@greensync.foo.workers.dev'):
            with self.assertRaises(ValueError):station.validate_worker(raw)
if __name__=='__main__':unittest.main()
