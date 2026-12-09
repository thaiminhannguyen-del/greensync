"""No GPIO touched unless hardware is positively verified and server approved.
Mock IO can be tested on a desktop, no ESP32 board needed.
"""
from config import hardware

OUTPUT_NAMES=("light","pump","fan")
OUTPUT_PIN_KEYS={"light":"light_relay","pump":"pump_relay","fan":"fan_relay"}
DANGEROUS_BOOT_PINS={0,2,4,5,12,15}
ESP32_CLASSIC_ADC1={32,33,34,35,36,39}
def validate_candidate_wiring(pins=None):
    pins=hardware.GPIO if pins is None else pins
    names=("dht22_data","soilOne_adc","soilTwo_adc","light_adc","light_relay","pump_relay","fan_relay")
    if set(pins)!=set(names):return False,"Sai tập tín hiệu"
    vals=list(pins.values())
    if any(not isinstance(x,int) or isinstance(x,bool) for x in vals):return False,"GPIO thiếu / không phải số"
    if len(set(vals))!=len(vals):return False,"Trùng GPIO"
    if set(vals)&DANGEROUS_BOOT_PINS:return False,"GPIO boot strapping không an toàn trong profile này"
    if any(pins[k] not in ESP32_CLASSIC_ADC1 for k in ("soilOne_adc","soilTwo_adc","light_adc")):
        return False,"WiFi dùng ADC1, không dùng ADC2"
    if hardware.SENSOR_SUPPLY_V>hardware.MAX_ADC_V:return False,"Điện áp cảm biến vượt ADC"
    return True,"Ứng viên ESP32 classic hợp lệ về pin; dây thật chưa được kiểm tra"

class MockDriver:
    physical=False
    def __init__(self):
        self.writes=[]
        self.outputs={key:False for key in OUTPUT_NAMES}
    def apply(self,values):
        for key in OUTPUT_NAMES:
            value=bool(values[key]);self.outputs[key]=value
            self.writes.append((key,value))
    def all_off(self):
        self.apply({key:False for key in OUTPUT_NAMES})

class RealOutputDriver:
    physical=True
    def __init__(self,server_allowed=False):
        if not (hardware.HARDWARE_VERIFIED and hardware.REAL_OUTPUTS_ENABLED and
                hardware.SENSOR_DRIVER_REAL_AND_VERIFIED and hardware.ACTUATOR_WIRING_VERIFIED and
                hardware.EMERGENCY_STOP_VERIFIED and server_allowed):
            raise RuntimeError("HARDWARE_LOCKED: thiếu xác minh cảm biến/tải/E-stop/máy chủ")
        if hardware.BOARD_MODEL=="UNCONFIRMED" or hardware.RELAY_ACTIVE_LOW not in (True,False):
            raise RuntimeError("HARDWARE_LOCKED: model/polarity chưa xác định")
        good,msg=validate_candidate_wiring()
        if not good:raise RuntimeError(msg)
        try:
            from machine import Pin
        except ImportError:
            raise RuntimeError("Chỉ dùng GPIO thật trên MicroPython ESP32")
        inactive=1 if hardware.RELAY_ACTIVE_LOW else 0
        self.pins={}
        # Configure OFF levels at creation before any ON request.
        for name,key in OUTPUT_PIN_KEYS.items():
            self.pins[name]=Pin(hardware.GPIO[key],Pin.OUT,value=inactive)
    def apply(self,values):
        active=0 if hardware.RELAY_ACTIVE_LOW else 1
        inactive=1-active
        for name,pin in self.pins.items():
            pin.value(active if values[name] else inactive)
    def all_off(self):
        self.apply({key:False for key in OUTPUT_NAMES})

def make_output_driver(server_allowed=False):
    if not server_allowed:return MockDriver()
    return RealOutputDriver(server_allowed=True)
