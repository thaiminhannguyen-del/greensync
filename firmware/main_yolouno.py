"""GreenSync YOLO:UNO ESP32-S3 app (MicroPython OhStem firmware).
THIS IS NOT AN ESP32-CLASSIC DIRECT-GPIO DRIVER.  It is SAFE-MOCK by default.
Rename this file to main.py on the validated YOLO:UNO *after backing up the old app*.
Device power remains disconnected from relay loads during initial commissioning.
"""
try:
    import uasyncio as asyncio
    import network
    import utime as time
    import urandom
except ImportError:
    raise RuntimeError("Only run main_yolouno.py on a verified MicroPython YOLO:UNO board")

from config import yolouno as board
from config import network as netcfg
from core import Controller
from http_client import HttpClient
from ohstem_sensors import MockYoloUnoWiring, YoloUnoSensors
from ohstem_relay import MockI2CRelay, RealI2CRelay
from ohstem_lcd import OptionalLCD
from ohstem_clock import RolloverSafeClock


def utc_now():
    return time.time() + (946684800 if time.gmtime(0)[0] == 2000 else 0)


async def wifi_connect(ssid, password, timeout_s=16):
    station = network.WLAN(network.STA_IF)
    station.active(True)
    if not station.isconnected():
        station.connect(ssid, password)
    started = time.ticks_ms()
    while not station.isconnected():
        if time.ticks_diff(time.ticks_ms(), started) > timeout_s*1000:
            raise OSError("YOLO UNO Wi-Fi timeout")
        await asyncio.sleep_ms(250)
    return station


def should_accept(command, now_s):
    issued = command.get("issuedAt")
    if type(issued) not in (float, int) or issued < 1600000000000:
        return False
    # Never execute an old or grossly future-dated command after reconnection.
    age_ms = now_s*1000 - issued
    return -2000 <= age_ms <= 12000


async def run():
    import device_secrets as secrets
    boot_id = "boot_%08x_%08x" % (time.ticks_ms() & 0xffffffff, urandom.getrandbits(32))
    uptime = RolloverSafeClock(time.ticks_ms, time.ticks_diff)
    model = Controller(clock_ms=uptime,
                       soil_keys=("soilOne",), extra_sensors=True)
    # Boot into manual/off; explicit V9=0 required for automatic rules.
    model.manualMode = True
    model.all_off()
    sensors = YoloUnoSensors() if board.REAL_SENSOR_READS_ENABLED else MockYoloUnoWiring()
    lcd = OptionalLCD()
    driver = MockI2CRelay()
    client = HttpClient(netcfg.API_BASE, netcfg.DEVICE_ID, secrets.DEVICE_TOKEN)
    station = None
    seq = 0
    last_sync_ms = 0
    while True:
        try:
            if station is None or not station.isconnected():
                model.set_network(False)
                driver.all_off()
                station = await wifi_connect(secrets.WIFI_SSID, secrets.WIFI_PASSWORD)
            model.set_network(True)
            if time.ticks_diff(time.ticks_ms(), last_sync_ms) > 600000 or last_sync_ms == 0:
                try:
                    import ntptime
                    ntptime.settime()
                except Exception as exc:
                    print("NTP unavailable (schedules require clock):", repr(exc))
                last_sync_ms = time.ticks_ms()
            data = await sensors.read_async()
            model.update_sensors(data)
            info = client.commands()
            server_allowed = info.get("hardwareAllowed") is True
            if not server_allowed and driver.physical:
                driver.all_off()
                driver = MockI2CRelay()
            if (not driver.physical and board.outputs_can_be_armed(server_allowed)
                    and isinstance(sensors, YoloUnoSensors)):
                driver = RealI2CRelay(server_allowed=True)
            now_s = utc_now()
            for command in info.get("commands", []):
                cid = command.get("id", "")
                if not isinstance(cid, str):
                    continue
                if now_s < 1600000000 or not should_accept(command, now_s):
                    ack = {"status": "rejected", "detail": "Stale/uncertain command time"}
                else:
                    ack = model.apply(command)
                    if ack["status"] == "applied" and not driver.physical:
                        ack["detail"] = "Simulated logical state only; relay I2C locked"
                client.ack(cid, ack["status"], ack.get("detail", ""))
            model.tick(utc_s=now_s if now_s > 1600000000 else None)
            # The only possible path to the physical relay is the strictly gated driver.
            driver.apply(model.outputs)
            lcd.display(data)
            payload = model.telemetry(netcfg.DEVICE_ID, boot_id, seq,
                hardware_verified=bool(driver.physical),
                wiring_profile=board.PROFILE if driver.physical else "MOCK:"+board.PROFILE)
            client.telemetry(payload)
            seq += 1
        except Exception as exc:
            model.set_network(False)
            try:
                driver.all_off()
            except Exception as off_exc:
                print("ALARM: failed to confirm relay OFF:", repr(off_exc))
            print("GreenSync YOLO:UNO failsafe:", repr(exc))
        await asyncio.sleep(netcfg.POLL_SECONDS)


def main():
    asyncio.run(run())

if __name__ == "__main__":
    main()
