"""Pure-Python control core, importable under MicroPython and CPython tests.
No direct access to GPIO, WiFi, or device secrets. Fail closed on bad data.
"""
try:
    import ujson as json
except ImportError:
    import json
try:
    import utime as _time
except ImportError:
    import time as _time

SENSOR_RANGES={"temperature":(-40,85),"humidity":(0,100),"soilOne":(0,100),"soilTwo":(0,100),"light":(0,100)}
OUTPUT_KEYS=("light","pump","fan")
OPTIONAL_SENSOR_RANGES={"lightLux":(0,200000),"co2Ppm":(200,100000)}
PARAM_KEYS={12:"lightOn",13:"lightOff",14:"soilDry",15:"pumpDuration",16:"fanOn",17:"fanOff"}
PARAM_RANGES={"lightOn":(0,100),"lightOff":(0,100),"soilDry":(0,100),"pumpDuration":(1,60),"fanOn":(15,45),"fanOff":(10,40)}
DEFAULT_IRRIGATION={"mode":"moisture","days":[0,1,2,3,4,5,6],
                    "slots":[{"time":"08:00","seconds":5},{"time":"17:00","seconds":5}]}
class ProtocolError(Exception): pass

def valid_number(value,limits):
    if isinstance(value,bool) or not isinstance(value,(int,float)): return False
    if value!=value or value==float("inf") or value==-float("inf"): return False
    return limits[0]<=value<=limits[1]

def valid_irrigation(cfg):
    if not isinstance(cfg,dict) or cfg.get("mode") not in ("moisture","schedule"):return False
    days=cfg.get("days")
    slots=cfg.get("slots")
    if not isinstance(days,list) or not 1<=len(days)<=7 or not isinstance(slots,list) or len(slots)>32:return False
    if not all(isinstance(v,int) and not isinstance(v,bool) and 0<=v<=6 for v in days):return False
    if len(set(days))!=len(days) or (cfg["mode"]=="schedule" and not slots):return False
    times=[]
    for slot in slots:
        if not isinstance(slot,dict):return False
        hhmm=slot.get("time");s=slot.get("seconds")
        if not isinstance(hhmm,str) or len(hhmm)!=5 or hhmm[2]!=":":return False
        if not(hhmm[:2].isdigit() and hhmm[3:].isdigit()):return False
        hh=int(hhmm[:2]);mm=int(hhmm[3:])
        if hh>23 or mm>59 or not isinstance(s,int) or isinstance(s,bool) or not 1<=s<=3600:return False
        times.append(hhmm)
    return len(set(times))==len(times)

def as_float(payload,lim):
    if not isinstance(payload,str) or len(payload)>32:raise ProtocolError("Giá trị không hợp lệ")
    try:
        if not payload.strip():raise ValueError
        value=float(payload)
    except (ValueError,TypeError):raise ProtocolError("Cần giá trị số")
    if not valid_number(value,lim):raise ProtocolError("Giá trị vượt giới hạn")
    return int(value) if value==int(value) else value

class Controller:
    def __init__(self,clock_ms=None,soil_keys=("soilOne","soilTwo"),extra_sensors=False):
        if not soil_keys or any(key not in ("soilOne","soilTwo") for key in soil_keys):
            raise ValueError("soil_keys phải chứa ít nhất một vùng đất hợp lệ")
        if len(set(soil_keys))!=len(soil_keys):
            raise ValueError("soil_keys bị trùng")
        self.soil_keys=tuple(soil_keys)
        self.extra_sensors=bool(extra_sensors)
        self.sensorExtras={key:None for key in OPTIONAL_SENSOR_RANGES}
        self.sensors={key:None for key in SENSOR_RANGES}
        self.outputs={key:False for key in OUTPUT_KEYS}
        self.manualMode=False
        self.networkOnline=False
        self.thresholds={"lightOn":50,"lightOff":85,"soilDry":50,"pumpDuration":5,"fanOn":30,"fanOff":25}
        self.irrigation={"mode":DEFAULT_IRRIGATION["mode"],"days":list(DEFAULT_IRRIGATION["days"]),
                         "slots":[dict(s) for s in DEFAULT_IRRIGATION["slots"]]}
        self.clockReady=False
        self.lastScheduleKey=None
        self.pumpUntilMs=None
        self.lastPumpStopMs=-60000
        self.clock_ms=clock_ms or (lambda:int(_time.time()*1000))
        self.processed=[]
        self.bootStartedMs=self.clock_ms()
    def set_network(self,online):
        self.networkOnline=bool(online)
        if not online:self.all_off()
    def all_off(self):
        for key in OUTPUT_KEYS:self.outputs[key]=False
        self.pumpUntilMs=None
    def update_sensors(self,values):
        """Replace bad/missing values by None, never stale readings."""
        for key,lim in SENSOR_RANGES.items():
            value=values.get(key) if isinstance(values,dict) else None
            self.sensors[key]=value if valid_number(value,lim) else None
        for key,lim in OPTIONAL_SENSOR_RANGES.items():
            value=values.get(key) if isinstance(values,dict) else None
            self.sensorExtras[key]=value if valid_number(value,lim) else None
        self.tick()
    def _maybe_pump(self,now,duration):
        if self.outputs["pump"] or (now-self.lastPumpStopMs<60000):return
        self.outputs["pump"]=True
        self.pumpUntilMs=now+int(duration)*1000
    def tick(self,utc_s=None):
        now=self.clock_ms()
        if not self.networkOnline:
            self.all_off();return
        if self.pumpUntilMs is not None and now>=self.pumpUntilMs:
            self.outputs["pump"]=False
            self.lastPumpStopMs=now
            self.pumpUntilMs=None
        if self.manualMode:return
        temp=self.sensors["temperature"];light=self.sensors["light"]
        if light is None:self.outputs["light"]=False
        elif light<=self.thresholds["lightOn"]:self.outputs["light"]=True
        elif light>=self.thresholds["lightOff"]:self.outputs["light"]=False
        if temp is None:self.outputs["fan"]=False
        elif temp>=self.thresholds["fanOn"]:self.outputs["fan"]=True
        elif temp<=self.thresholds["fanOff"]:self.outputs["fan"]=False
        if any(self.sensors[key] is None for key in self.soil_keys):
            # Soil sensor fault: never start or continue pump.
            self.outputs["pump"]=False;self.pumpUntilMs=None
            return
        if self.irrigation["mode"]=="moisture":
            if min(self.sensors[key] for key in self.soil_keys)<=self.thresholds["soilDry"]:
                self._maybe_pump(now,self.thresholds["pumpDuration"])
        elif utc_s is not None and self.clockReady:
            # ISO 0=Sun, JS day 0=Sun; MicroPython weekday Monday=0.
            epoch_delta=946684800 if _time.gmtime(0)[0]==2000 else 0
            local=_time.gmtime(int(utc_s)-epoch_delta+7*3600)
            weekday=(local[6]+1)%7
            key="%04d-%02d-%02d %02d:%02d"%(local[0],local[1],local[2],local[3],local[4])
            if key!=self.lastScheduleKey and weekday in self.irrigation["days"]:
                target="%02d:%02d"%(local[3],local[4])
                for slot in self.irrigation["slots"]:
                    if slot["time"]==target:
                        self._maybe_pump(now,slot["seconds"])
                        self.lastScheduleKey=key
                        break
    def apply(self,command):
        """Return explicit ACK. Remote command only changes mock/desired state;
        physical driver is separate and is gated by hardware + server flags."""
        cid=command.get("id","")
        if not isinstance(cid,str) or len(cid)<8:return {"status":"rejected","detail":"Invalid command ID"}
        if cid in self.processed:return {"status":"applied","detail":"duplicate ignored"}
        topic=command.get("topic","")
        payload=command.get("payload","")
        if not isinstance(topic,str) or not isinstance(payload,str):
            return {"status":"rejected","detail":"Malformed command"}
        channel=topic.rsplit("/",1)[-1]
        try:
            if channel in ("V6","V7","V8"):
                if payload not in ("0","1"):raise ProtocolError("Cần 0 hoặc 1")
                if not self.manualMode:return {"status":"blocked","detail":"Không ở chế độ thủ công"}
                device={"V6":"light","V7":"pump","V8":"fan"}[channel]
                self.outputs[device]=(payload=="1")
                if device=="pump":
                    self.pumpUntilMs=(self.clock_ms()+int(self.thresholds["pumpDuration"])*1000) if payload=="1" else None
            elif channel=="V9":
                if payload not in ("0","1"):raise ProtocolError("Cần 0 hoặc 1")
                self.manualMode=payload=="1";self.all_off()
            elif channel in ("V12","V13","V14","V15","V16","V17"):
                key=PARAM_KEYS[int(channel[1:])]
                previous=self.thresholds[key]
                self.thresholds[key]=as_float(payload,PARAM_RANGES[key])
                if self.thresholds["lightOn"]>=self.thresholds["lightOff"]:
                    self.thresholds[key]=previous
                    raise ProtocolError("Ngưỡng bật đèn phải nhỏ hơn ngưỡng tắt")
                if self.thresholds["fanOff"]>=self.thresholds["fanOn"]:
                    self.thresholds[key]=previous
                    raise ProtocolError("Ngưỡng tắt quạt phải nhỏ hơn ngưỡng bật")
            elif channel=="V18":
                try:cfg=json.loads(payload)
                except Exception:raise ProtocolError("Lịch tưới không phải JSON")
                if not valid_irrigation(cfg):raise ProtocolError("Lịch tưới không hợp lệ")
                self.irrigation=cfg;self.lastScheduleKey=None
            elif channel=="V20":
                epoch=as_float(payload,(1600000000,4102444800))
                self.clockReady=True
            elif channel=="V10":
                if payload.upper() not in ("SYNC_REQUEST","ARE U HERE","HERE"):raise ProtocolError("Presence không hợp lệ")
            else:
                raise ProtocolError("Channel không được phép")
        except ProtocolError as exc:
            return {"status":"rejected","detail":str(exc)}
        self.processed.append(cid)
        if len(self.processed)>80:self.processed=self.processed[-80:]
        return {"status":"applied","detail":"mock output only"}
    def telemetry(self,device_id,boot_id,seq,hardware_verified=False,wiring_profile="mock"):
        sensors=dict(self.sensors)
        if self.extra_sensors:sensors.update(self.sensorExtras)
        return {"deviceId":device_id,"bootId":boot_id,"seq":seq,"sensors":sensors,
                "outputs":dict(self.outputs),"manualMode":self.manualMode,
                "hardwareVerified":bool(hardware_verified),"wiringProfile":wiring_profile,
                "irrigationStatus":{"config":self.irrigation,"manual_mode":self.manualMode,
                                    "clock_ready":self.clockReady}}
