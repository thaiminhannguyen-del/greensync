"""Read-only OHStem YOLO:UNO sensor adapter + deterministic simulated wires.
Only imports on-board sensor libraries when REAL_SENSOR_READS_ENABLED is true.
Never touches output GPIO or the I2C relay.
"""
from config import yolouno as board


def humidity_from_raw(raw_percent):
    """Translate documented OhStem soil raw 0=wet, 100=dry to 0=dry 100=wet."""
    if type(raw_percent) not in (int, float) or raw_percent != raw_percent or not 0 <= raw_percent <= 100:
        return None
    if board.SOIL_RAW_HIGH_IS_DRY_CANDIDATE is not True:
        return None
    return round(100 - raw_percent, 2)


def normalized_light(lux):
    """No guessed lux-to-percent conversion: unavailable until calibrated."""
    maximum = board.LUX_FULL_SCALE_CALIBRATED
    if type(lux) not in (int, float) or lux != lux or lux < 0 or maximum is None or maximum <= 0:
        return None
    return round(min(100, max(0, (lux / maximum) * 100)), 2)


class MockYoloUnoWiring:
    """Simulates A0 + I2C components on the same bus; not an electrical test."""
    WIRE_TO_SENSORS = {
        "A0": ("soilOne",),
        "I2C:0x38": ("temperature", "humidity"),
        "I2C:0x10": ("lightLux", "light"),
        "I2C:0x2A": ("co2Ppm",),
    }
    def __init__(self):
        self.failed_wires = set()
        self.raw_soil_dryness = 55  # synthetic; web receives wetness=45%
        self.lux = 25
        self.temperature = 29
        self.humidity = 64
        self.co2 = 650
    def disconnect(self, wire):
        if wire not in self.WIRE_TO_SENSORS: raise ValueError("Unknown simulated wire")
        self.failed_wires.add(wire)
    def reconnect(self, wire):
        self.failed_wires.discard(wire)
    def read(self):
        soil = None if "A0" in self.failed_wires else humidity_from_raw(self.raw_soil_dryness)
        lux = None if "I2C:0x10" in self.failed_wires else self.lux
        return {
            "soilOne": soil, "soilTwo": None,
            "temperature": None if "I2C:0x38" in self.failed_wires else self.temperature,
            "humidity": None if "I2C:0x38" in self.failed_wires else self.humidity,
            "lightLux": lux, "light": normalized_light(lux),
            "co2Ppm": None if "I2C:0x2A" in self.failed_wires else self.co2,
        }
    async def read_async(self):
        return self.read()


class YoloUnoSensors:
    """Optional real READ-ONLY adapter. Tested only using fake modules on CPython.
    Must run on OhStem firmware with relevant libraries installed before real reads.
    """
    def __init__(self):
        if not board.REAL_SENSOR_READS_ENABLED or not board.HARDWARE_VERIFIED:
            raise RuntimeError("SENSOR_READS_LOCKED: verify YOLO UNO, sensors and supply first")
        from pins import Pins, A0_PIN, SCL_PIN, SDA_PIN
        from dht20 import DHT20
        from veml6040_sensor import veml6040_sensor
        from smartcity_acd1100 import ACD1100
        from machine import SoftI2C
        self.soil = Pins(A0_PIN)
        self.dht20 = DHT20()
        self.veml6040 = veml6040_sensor
        self.co2 = ACD1100(i2c_bus=SoftI2C(scl=SCL_PIN, sda=SDA_PIN))
        self.co2_begin_ok = self.co2.begin()  # scan/read only; no actuation

    async def read_async(self):
        result = {"soilOne": None, "soilTwo": None, "temperature": None,
                  "humidity": None, "light": None, "lightLux": None, "co2Ppm": None}
        try:
            result["soilOne"] = humidity_from_raw(self.soil.read_analog_percent())
        except Exception as exc:
            print("SOIL READ FAIL:", repr(exc))
        try:
            result["temperature"] = await self.dht20.atemperature()
            result["humidity"] = await self.dht20.ahumidity()
        except Exception as exc:
            print("DHT20 READ FAIL:", repr(exc))
        try:
            lux = self.veml6040.get_lux()
            if type(lux) in (float, int) and 0 <= lux <= 200000:
                result["lightLux"] = lux
                result["light"] = normalized_light(lux)
        except Exception as exc:
            print("VEML6040 READ FAIL:", repr(exc))
        try:
            if self.co2_begin_ok and self.co2.preheat_done():
                ppm = self.co2.get_co2_concentration()
                if type(ppm) in (int, float) and 200 <= ppm <= 100000:
                    result["co2Ppm"] = ppm
        except Exception as exc:
            print("CO2 READ FAIL:", repr(exc))
        return result
