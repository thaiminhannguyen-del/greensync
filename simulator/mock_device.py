#!/usr/bin/env python3
"""Run a mock ESP32 against GreenSync Worker. Zero GPIO access.
Set GREENSYNC_WORKER_URL and GREENSYNC_DEVICE_TOKEN in environment.
"""
import os,sys,time,json,uuid,urllib.request,urllib.error,argparse
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'firmware'))
from core import Controller
from drivers import MockDriver
from mock_sensors import MockWiring

class CloudClient:
    def __init__(self,url,device_id,token):
        if not url.startswith('https://') or not token or len(token)<16:
            raise ValueError('Worker phải HTTPS và DEVICE_TOKEN ít nhất 16 ký tự.')
        self.base=url.rstrip('/');self.id=device_id;self.token=token
    def req(self,method,path,data=None):
        body=None if data is None else json.dumps(data).encode()
        headers={'Authorization':'Bearer '+self.token,'Content-Type':'application/json'}
        request=urllib.request.Request(self.base+path,data=body,headers=headers,method=method)
        try:
            with urllib.request.urlopen(request,timeout=10) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            raise RuntimeError('HTTP %d: %s'%(exc.code,exc.read().decode()[:200]))
    def commands(self):return self.req('GET','/api/bridge/device/commands?deviceId='+self.id)
    def telemetry(self,data):return self.req('POST','/api/bridge/device/telemetry',data)
    def ack(self,cid,status,detail):
        return self.req('POST','/api/bridge/device/ack',{'deviceId':self.id,'id':cid,'status':status,'detail':detail})

def run_cycle(api,ctrl,wires,driver,device_id,boot_id,seq):
    try:
        cmds=api.commands()
        ctrl.set_network(True)
        ctrl.update_sensors(wires.read())
        for cmd in cmds.get('commands',[]):
            # Same safe-mode behavioral rules as firmware, command only affects logical outputs.
            if time.time()*1000-cmd.get('issuedAt',0)>12000:
                ack={'status':'rejected','detail':'expired'}
            else:ack=ctrl.apply(cmd)
            api.ack(cmd['id'],ack['status'],ack.get('detail',''))
        ctrl.tick(utc_s=time.time())
        driver.apply(ctrl.outputs)
        packet=ctrl.telemetry(device_id,boot_id,seq,False,'MOCK_DESKTOP_WIRING')
        api.telemetry(packet)
        return packet
    except Exception:
        ctrl.set_network(False);driver.all_off()
        raise

def main():
    arg=argparse.ArgumentParser(description='GreenSync simulated device, no GPIO')
    arg.add_argument('--device',default='farm-01')
    arg.add_argument('--interval',type=float,default=4.0)
    arg.add_argument('--cut-wire',choices=['dht22_data','soilOne_adc','soilTwo_adc','light_adc'])
    args=arg.parse_args()
    base=os.environ.get('GREENSYNC_WORKER_URL','')
    token=os.environ.get('GREENSYNC_DEVICE_TOKEN','')
    api=CloudClient(base,args.device,token)
    ctrl=Controller();wires=MockWiring();driver=MockDriver()
    if args.cut_wire:wires.disconnect(args.cut_wire)
    boot_id='mock_'+uuid.uuid4().hex[:18]
    print('GreenSync mock connected to',base,'device:',args.device,'physical GPIO: NEVER')
    seq=0
    try:
        while True:
            try:
                packet=run_cycle(api,ctrl,wires,driver,args.device,boot_id,seq)
                print('seq:',seq,'sensors:',packet['sensors'],'mock outputs:',packet['outputs'])
                seq+=1
            except Exception as exc:
                print('OFFLINE/SAFE:',str(exc)[:150])
            time.sleep(max(1,args.interval))
    except KeyboardInterrupt:
        driver.all_off();print('Mock simulator stopped; all outputs OFF')
if __name__=='__main__':main()
