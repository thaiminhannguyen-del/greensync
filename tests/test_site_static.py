import unittest,re,sys
from pathlib import Path
from html.parser import HTMLParser
ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'site'
class HTMLScan(HTMLParser):
    def __init__(self):
        super().__init__();self.tags=[];self.ids=set();self.refs=[]
    def handle_starttag(self,tag,attrs):
        attr=dict(attrs);self.tags.append((tag,attr))
        if 'id' in attr:self.ids.add(attr['id'])
        if tag=='script' and 'src' in attr:self.refs.append(attr['src'])
class StaticSiteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html=(SITE/'index.html').read_text()
        cls.dom=HTMLScan();cls.dom.feed(cls.html)
    def test_01_brand_name_in_title(self):
        self.assertIn('<title>GreenSync',self.html)
    def test_02_brand_logo_present(self):
        self.assertIn('alt="Logo GreenSync"',self.html)
        self.assertTrue((SITE/'logo.png').exists())
    def test_03_essential_nav_views_exist(self):
        self.assertTrue({'view-overview','view-control','view-monitor','view-settings'}.issubset(self.dom.ids))
    def test_04_all_local_scripts_exist(self):
        for ref in self.dom.refs:
            if not ref.startswith(('https://','http://')):self.assertTrue((SITE/ref).exists(),ref)
    def test_05_new_transport_loads_before_dashboard_script(self):
        self.assertLess(self.dom.refs.index('greensync-http.js'),self.dom.refs.index('scripts.js'))
    def test_06_pwa_manifest_branded(self):
        import json
        m=json.loads((SITE/'manifest.webmanifest').read_text())
        self.assertEqual(m['name'],'GreenSync')
        self.assertTrue((SITE/'icons/icon-192.png').exists())
    def test_07_safety_banner_user_visible(self):
        self.assertIn('gsSafetyText',self.dom.ids)
        self.assertIn('MÔ PHỎNG AN TOÀN',self.html)
    def test_08_all_service_worker_shell_assets_exist(self):
        s=(SITE/'service-worker.js').read_text()
        shell=s.split('const APP_SHELL = [',1)[1].split('];',1)[0]
        for rel in re.findall(r"'(\./[^']+)'",shell):
            self.assertTrue((SITE/rel[2:]).exists(),rel)
    def test_09_no_hardcoded_device_token_in_public_html(self):
        self.assertNotIn('DEVICE_TOKEN',self.html)
        self.assertNotIn('APP_ACCESS_TOKEN',self.html)
    def test_10_user_facing_brand_replaced(self):
        self.assertNotIn('AGRINOVA',self.html)
    def test_11_ui_has_3_actuator_toggles(self):
        self.assertTrue({'lightToggle','pumpToggle','fanToggle'}.issubset(self.dom.ids))
if __name__=='__main__':unittest.main()
