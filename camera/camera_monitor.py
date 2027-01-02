"""Local, read-only camera station. No GPIO, no public listener, no LAN proxy outside /stream.
Run: python camera/camera_monitor.py   (or double-click CHAY_TRAM_CAMERA.bat on Windows)
"""
import argparse
import ipaddress
import json
import pathlib
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import webbrowser

ROOT = pathlib.Path(__file__).resolve().parents[1] / 'site'
PORT = 8765
HOST = '127.0.0.1'
ORIGIN = f'http://{HOST}:{PORT}'
ALLOWED_NETS = tuple(ipaddress.IPv4Network(x) for x in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','169.254.0.0/16'))
STATIC = {'/':'camera-station.html','/camera-station.html':'camera-station.html','/styles.css':'styles.css','/v2.css':'v2.css','/monitor.css':'monitor.css','/ai-vision.js':'ai-vision.js','/monitor-core.js':'monitor-core.js','/monitor.js':'monitor.js','/sinh-truong':'sinh-truong.html','/sinh-truong.html':'sinh-truong.html','/growth.css':'growth.css','/growth-core.js':'growth-core.js','/growth.js':'growth.js','/assistant.css':'assistant.css','/assistant-core.js':'assistant-core.js','/assistant.js':'assistant.js','/icons/icon-192.png':'icons/icon-192.png'}
API = {'status':'GET','settings':'POST','vision':'POST','sensor':'POST','test':'POST','model':'POST','model-alerts':'POST','model-translate':'POST','model-names':'POST'}
GROWTH_API = {'':'GET','image':'GET','config':'POST','record':'POST','delete':'POST'}
MAX_BODY = 100000
MAX_MODEL = 12_000_000
# Nhận bệnh và theo dõi sinh trưởng dùng chung camera: mỗi lúc chỉ mở một kết nối tới camera.
CAMERA_LOCK = threading.Lock()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))

def validate_ip(raw):
    u = urllib.parse.urlsplit(raw if '://' in raw else 'http://' + raw)
    if u.scheme not in ('http','https') or u.username or u.password or u.query or u.fragment or u.path not in ('','/','/stream','/stream/'):
        raise ValueError('Camera URL invalid')
    ip = ipaddress.IPv4Address(u.hostname or '')
    if not any(ip in n for n in ALLOWED_NETS):
        raise ValueError('Only local camera IPv4 allowed')
    port = u.port
    if port is not None and not 1 <= port <= 65535:
        raise ValueError('Invalid port')
    return f'{u.scheme}://{ip}' + (f':{port}' if port else '') + '/stream'

def validate_worker(raw):
    u = urllib.parse.urlsplit(raw.strip())
    if u.scheme != 'https' or not u.hostname or not re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:workers\.dev|netlify\.app)',u.hostname) or u.username or u.password or u.port or u.path not in ('','/') or u.query or u.fragment:
        raise ValueError('Use the HTTPS GreenSync site origin (*.netlify.app or *.workers.dev)')
    return 'https://' + u.hostname

def get_jpeg(stream):
    pending = bytearray()
    started = False
    total = 0
    while total < 3_000_000:
        chunk = stream.read(4096)
        if not chunk:
            break
        total += len(chunk)
        pending.extend(chunk)
        if not started:
            i = pending.find(b'\xff\xd8')
            if i < 0:
                pending[:] = pending[-1:]
                continue
            del pending[:i]
            started = True
        j = pending.find(b'\xff\xd9',2)
        if j >= 0:
            if j+2>2_000_000: raise ValueError('JPEG too large')
            return bytes(pending[:j+2])
        if len(pending)>2_000_000: raise ValueError('JPEG too large')
    raise ValueError('No complete JPEG from camera')

class Handler(BaseHTTPRequestHandler):
    def log_message(self,fmt,*args):
        # IP and auth values are not logged.
        return
    def respond(self,status,body,ctype='application/json; charset=utf-8'):
        self.send_response(status);self.send_header('Content-Type',ctype);self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.end_headers()
        try:self.wfile.write(body)
        except (BrokenPipeError,ConnectionResetError):pass
    def error(self,status,message):self.respond(status,json.dumps({'ok':False,'error':message}).encode())
    def allowed(self):
        return self.headers.get('Host')==f'{HOST}:{PORT}' and self.headers.get('Origin',ORIGIN)==ORIGIN and self.headers.get('Sec-Fetch-Site','same-origin') in ('same-origin','none')
    def process(self):
        if not self.allowed():return self.error(403,'Local origin required')
        u=urllib.parse.urlsplit(self.path)
        if self.command=='GET' and u.path in STATIC and not u.query:
            p=ROOT/STATIC[u.path];ctype='text/html; charset=utf-8' if p.suffix=='.html' else 'text/css; charset=utf-8' if p.suffix=='.css' else 'image/png' if p.suffix=='.png' else 'application/javascript; charset=utf-8'
            return self.respond(200,p.read_bytes(),ctype)
        if self.command=='GET' and u.path=='/camera/frame':
            try:
                values=urllib.parse.parse_qs(u.query,strict_parsing=True)
                if set(values)!={'ip'} or len(values['ip'])!=1:raise ValueError()
                url=validate_ip(values['ip'][0]);req=urllib.request.Request(url,headers={'Accept':'image/jpeg,multipart/x-mixed-replace','Connection':'close'})
                if not CAMERA_LOCK.acquire(timeout=6):raise TimeoutError()
                try:
                    with OPENER.open(req,timeout=5) as stream:jpeg=get_jpeg(stream)
                finally:CAMERA_LOCK.release()
                return self.respond(200,jpeg,'image/jpeg')
            except Exception:return self.error(502,'Cannot read local camera /stream. Check IP, Wi-Fi, and camera firmware.')
        if self.command=='GET' and re.fullmatch(r'/models/[a-z0-9-]{3,40}/(model\.json|metadata\.json|weights\.bin)',u.path):
            # Lấy mô hình từ website để luôn cùng phiên bản với máy chủ.
            try:
                with OPENER.open(urllib.request.Request(self.server.worker+u.path,headers={'Accept':'*/*'}),timeout=25) as res:
                    raw=res.read(MAX_MODEL+1)
                    if len(raw)>MAX_MODEL:return self.error(502,'Model too large')
                    return self.respond(200,raw,'application/json; charset=utf-8' if u.path.endswith('.json') else 'application/octet-stream')
            except Exception:return self.error(502,'Cannot load model from GreenSync website')
        growth=u.path=='/api/growth' or u.path.startswith('/api/growth/')
        assistant=u.path=='/api/assistant'
        if growth or assistant or (u.path.startswith('/api/monitor/') and not u.query):
            query='';limit=160_000
            if assistant:
                name=''
                if self.command=='GET':
                    if not re.fullmatch(r'crop=(cai-xanh|bap-cai)&problem=[a-z-]{1,20}',u.query):return self.error(400,'Invalid query')
                    query='?'+u.query
                elif self.command!='POST' or u.query:return self.error(404,'Route not allowed')
            elif growth:
                name=u.path[len('/api/growth/'):];limit=1_000_000
                if GROWTH_API.get(name)!=self.command:return self.error(404,'Route not allowed')
                if name=='image':
                    if not re.fullmatch(r'id=[0-9a-f-]{36}',u.query):return self.error(400,'Invalid image id')
                    query='?'+u.query
                elif name=='':
                    if u.query not in ('crop=cai-xanh','crop=bap-cai'):return self.error(400,'Invalid crop')
                    query='?'+u.query
                elif u.query:return self.error(404,'Route not allowed')
            else:
                name=u.path.rsplit('/',1)[-1]
                if u.path!='/api/monitor/'+name or API.get(name)!=self.command:return self.error(404,'Route not allowed')
            auth=self.headers.get('Authorization','')
            if self.command=='POST' and (not auth.startswith('Bearer ') or not 19<=len(auth)<=512):return self.error(401,'Pairing code required')
            if auth and not (auth.startswith('Bearer ') and len(auth)<=512):return self.error(401,'Invalid pairing code')
            data=None
            if self.command=='POST':
                try:n=int(self.headers.get('Content-Length','0'))
                except ValueError:return self.error(400,'Invalid body')
                if not 0<n<=MAX_BODY:return self.error(413,'Invalid body size')
                data=self.rfile.read(n)
            try:
                hdr={'X-GS-Client':self.headers.get('X-GS-Client',''),'Content-Type':'application/json','Accept':'application/json'}
                if auth:hdr['Authorization']=auth
                req=urllib.request.Request(self.server.worker+u.path+query,data=data,method=self.command,headers=hdr)
                try:res=OPENER.open(req,timeout=25)
                except urllib.error.HTTPError as e:res=e
                with res:
                    raw=res.read(limit+1)
                    if len(raw)>limit:return self.error(502,'Response too large')
                    if growth and name=='image' and res.status==200:return self.respond(200,raw,'image/jpeg')
                    return self.respond(res.status,raw)
            except Exception:return self.error(502,'Cannot connect to GreenSync Worker')
        return self.error(404,'Not found')
    do_GET=process
    do_POST=process

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--worker',default='https://greensync-thpthothiky.netlify.app');parser.add_argument('--no-open',action='store_true');a=parser.parse_args()
    worker=validate_worker(a.worker)
    with ThreadingHTTPServer((HOST,PORT),Handler) as server:
        server.worker=worker
        print('GreenSync Camera Station:',ORIGIN,'->',worker,flush=True)
        if not a.no_open:webbrowser.open(ORIGIN+'/sinh-truong')
        try:server.serve_forever()
        except KeyboardInterrupt:pass
if __name__=='__main__':main()
