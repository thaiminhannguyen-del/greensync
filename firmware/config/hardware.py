"""MỘT NƠI DUY NHẤT CHỨA GPIO & CẤU HÌNH VẬT LÝ.
Các chân dưới đây là GIẢ ĐỊNH cho ESP32 classic, KHÔNG phải sơ đồ thật.
Không đổi HARDWARE_VERIFIED/REAL_OUTPUTS_ENABLED trước khi kiểm tra dây và tải.
"""
BOARD_MODEL = "UNCONFIRMED"
PROFILE = "ESP32_CLASSIC_CANDIDATE_UNVERIFIED"
HARDWARE_VERIFIED = False
REAL_OUTPUTS_ENABLED = False
SENSOR_DRIVER_REAL_AND_VERIFIED = False
ACTUATOR_WIRING_VERIFIED = False
EMERGENCY_STOP_VERIFIED = False
# Relay polarity intentionally unspecified: prevents accidental real activation.
RELAY_ACTIVE_LOW = None
GPIO = {
    "dht22_data": 23,   # digital input, pull-up 4.7k..10k 3.3V tentative
    "soilOne_adc": 32,  # ADC1, analog input 0-3.3V only (no 5V)
    "soilTwo_adc": 33,  # ADC1, analog input 0-3.3V only
    "light_adc": 34,    # ADC1, input-only, analog 0-3.3V
    "light_relay": 25,  # tentative digital output via appropriate relay/driver
    "pump_relay": 26,
    "fan_relay": 27,
}
# Sensor values require calibration on the *actual* board and sensor.
SOIL_DRY_RAW = None
SOIL_WET_RAW = None
LIGHT_DARK_RAW = None
LIGHT_BRIGHT_RAW = None
# Recheck device voltage, relay power, transistor/diode, and ground continuity.
SENSOR_SUPPLY_V = 3.3
MAX_ADC_V = 3.3
RELAY_EXTERNAL_SUPPLY_V = None
DEVICE_ID = "farm-01"
WIFI_LOST_FAILSAFE_S = 15
