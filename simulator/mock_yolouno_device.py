#!/usr/bin/env python3
"""YOLO:UNO A0+I2C logical wire simulator; NO physical GPIO, no I2C writes.
Default: local mock run (3 iterations). Optional --cloud sends mock telemetry to Worker.
"""
import os, sys, time, json, argparse, uuid
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'firmware'))
from core import Controller
from ohstem_sensors import MockYoloUnoWiring
from ohstem_relay import MockI2CRelay
from mock_device import CloudClient

class LocalMockCloud:
    def __init__(self):self.events=[];self.commands_pending=[]
    def commands(self):return {'hardwareAllowed':False,'commands':self.commands_pending[:]}
    def ack(self,command_id,status,detail):
        self.events.append(('ack',command_id,status,detail))
        self.commands_pending=[c for c in self.commands_pending if c['id']!=command_id]
    def telemetry(self,data):self.events.append(('telemetry',data))


def run_cycle(cloud,controller,wires,driver,device_id,boot_id,seq):
    try:
        controller.set_network(True)
        controller.update_sensors(wires.read())
        info=cloud.commands()
        now=time.time()*1000
        for command in info.get('commands',[]):
            issued=command.get('issuedAt')
            if type(issued) not in (int,float) or not -2000 <= now-issued <= 12000:
                ack={'status':'rejected','detail':'expired/unknown issue time'}
            else:
                ack=controller.apply(command)
                if ack['status']=='applied':ack['detail']='MOCK_ONLY: no I2C output'
            cloud.ack(command['id'],ack['status'],ack['detail'])
        controller.tick(utc_s=time.time())
        driver.apply(controller.outputs)
        packet=controller.telemetry(device_id,boot_id,seq,False,'MOCK_YOLO_UNO_I2C_A0')
        cloud.telemetry(packet)
        return packet
    except Exception:
        controller.set_network(False)
        driver.all_off()
        raise


def main():
    parser=argparse.ArgumentParser(description='GreenSync YOLO UNO logical wire simulator: no hardware access')
    parser.add_argument('--cloud',action='store_true',help='use HTTPS Cloudflare endpoint with DEVICE_TOKEN env')
    parser.add_argument('--cut-wire',choices=list(MockYoloUnoWiring.WIRE_TO_SENSORS))
    parser.add_argument('--cycles',type=int,default=3)
    parser.add_argument('--interval',type=float,default=1)
    parser.add_argument('--device',default='farm-01')
    args=parser.parse_args()
    if args.cycles<1 or args.cycles>1000:parser.error('--cycles must be 1..1000')
    wires=MockYoloUnoWiring()
    if args.cut_wire:wires.disconnect(args.cut_wire)
    driver=MockI2CRelay()
    ctrl=Controller(soil_keys=('soilOne',),extra_sensors=True)
    ctrl.manualMode=True
    cloud=CloudClient(os.environ.get('GREENSYNC_WORKER_URL',''),args.device,
        os.environ.get('GREENSYNC_DEVICE_TOKEN','')) if args.cloud else LocalMockCloud()
    boot_id='mock_'+uuid.uuid4().hex[:20]
    for i in range(args.cycles):
        try:
            packet=run_cycle(cloud,ctrl,wires,driver,args.device,boot_id,i)
            print('MOCK seq=%s A0.wetness=%s DHT20=%s/%s LUX=%s CO2=%s outputs=%s'%(
                i,packet['sensors']['soilOne'],packet['sensors']['temperature'],
                packet['sensors']['humidity'],packet['sensors']['lightLux'],
                packet['sensors']['co2Ppm'],packet['outputs']))
        except Exception as exc:
            print('NETWORK FAIL -> mock relays OFF:',repr(exc))
        if i+1<args.cycles:time.sleep(max(0,args.interval))
    driver.all_off()
    print('COMPLETED: simulated wiring only; no physical board or loads driven')

if __name__=='__main__':main()
