"""Candidate wiring from AGRINOVA V2.json (YOLO:UNO) and official OhStem docs.
DO NOT infer an exact wire from a photo: every electrical detail is still UNVERIFIED.
This is the single hardware configuration file for the YOLO:UNO profile.
No actual actuator writes are permitted by default.
"""
BOARD_FAMILY = "OhStem YOLO:UNO (ESP32-S3)"
PROFILE = "OHSTEM_YOLO_UNO_I2C4CH_UNVERIFIED"
SOURCE = "AGRINOVA V2.json, device=yolouno (provided by user)"

# All hardware and electrical safety approvals must be independently verified.
HARDWARE_VERIFIED = False
SENSOR_DRIVER_REAL_AND_VERIFIED = False
ACTUATOR_WIRING_VERIFIED = False
EMERGENCY_STOP_VERIFIED = False
REAL_OUTPUTS_ENABLED = False
# Real sensor reads may be enabled after board+sensor checks, with outputs still OFF.
REAL_SENSOR_READS_ENABLED = False
LCD_READOUT_ENABLED = False

# OhStem 'pins' firmware constants resolve physical GPIO for this board.  Do not
# use ESP32 classic GPIO numbers from the old /config/hardware.py profile.
SOIL_GROVE_PORT = "A0"
SOIL_PIN_CONSTANT = "A0_PIN"
SOIL_COUNT = 1
I2C_PINS_SOURCE = "pins.SCL_PIN and pins.SDA_PIN"
I2C_PORTS_CANDIDATE = {
    "relay4ch": "I2C1", "veml6040": "I2C2",
    "lcd1602": "I2C3", "dht20": "I2C4",
    "acd1100": "I2C port/Hub UNCONFIRMED",
}
# Addresses given by OhStem; must scan on the actual assembled bus.
I2C_ADDRESS_CANDIDATE = {
    "relay4ch": 0x11, "veml6040": 0x10,
    "lcd1602": 0x21, "dht20": 0x38, "acd1100": 0x2A,
}
# From AGRINOVA V2.json: relay.set_relay(2=light, 3=fan, 4=pump)
RELAY_CHANNEL = {"light": 2, "fan": 3, "pump": 4}
RELAY_CHANNEL_1 = "RESERVED_UNKNOWN_LOAD"  # Never control from GreenSync.
RELAY_OFF = 0
RELAY_ON = 1
RELAY_POWER_V = None
FAN_POWER_V = None
LIGHT_POWER_V = None
PUMP_POWER_V = None
POWER_SUPPLY_VERIFIED = False

# OhStem Green House soil tutorial states raw percent HIGH indicates DRY.
# The web needs *wetness* percent: 0=dry, 100=wet; invert with 100 - raw.
# Verify with actual dry vs wet measurements before actuator authorization.
SOIL_RAW_HIGH_IS_DRY_CANDIDATE = True
SOIL_POLARITY_MEASURED = False
SOIL_DRY_SAMPLE_PCT = None
SOIL_WET_SAMPLE_PCT = None

# VEML6040 library outputs LUX, but GreenSync original light meter uses percent.
# Conversion cannot be known from photo or code; until calibrated, light % is null.
LUX_FULL_SCALE_CALIBRATED = None

# ACD1100 has roughly 120 sec preheat per official extension source.
CO2_PREHEAT_SECONDS_CANDIDATE = 120
CO2_SENSOR_CONFIRMED = False

# Explicitly do not turn on electrical outputs until a safe hands-on test.
ALLOW_PHYSICAL_OUTPUTS = False

def validate_mapping(mapping=None):
    mapping = RELAY_CHANNEL if mapping is None else mapping
    if set(mapping) != {"light", "fan", "pump"}:
        return False, "Invalid logical output set"
    values = list(mapping.values())
    if any(type(v) is not int or not 1 <= v <= 4 for v in values):
        return False, "Relay channel must be 1..4"
    if len(set(values)) != 3:
        return False, "Duplicate relay channel"
    if 1 in values:
        return False, "Relay 1 reserved until its load is verified"
    return True, "Candidate mapping valid; physical wiring not verified"


def outputs_can_be_armed(server_allowed):
    good, _ = validate_mapping()
    return bool(good and server_allowed is True and all((
        HARDWARE_VERIFIED, SENSOR_DRIVER_REAL_AND_VERIFIED,
        ACTUATOR_WIRING_VERIFIED, EMERGENCY_STOP_VERIFIED,
        REAL_OUTPUTS_ENABLED, ALLOW_PHYSICAL_OUTPUTS,
        POWER_SUPPLY_VERIFIED, SOIL_POLARITY_MEASURED,
    )))
