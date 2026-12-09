"""GreenSync ESP32 bootstrap: mock first, no GPIO writes by default.
Upload this tree and device_secrets.py to your MicroPython ESP32 after checking board.
"""
try:
    import network
    import utime as time
except ImportError:
    raise RuntimeError("main.py targets MicroPython ESP32; use tests/ on PC")
try:
    import urandom
except ImportError:
    urandom=None
from core import Controller
from drivers import MockDriver,RealOutputDriver
from mock_sensors import MockWiring
from http_client import HttpClient
from config import hardware,network as netcfg

def connect_wifi(ssid,password,timeout=15):
    station=network.WLAN(network.STA_IF);station.active(True)
    if not station.isconnected():station.connect(ssid,password)
    started=time.time()
    while not station.isconnected():
        if time.time()-started>=timeout:raise RuntimeError("WiFi timeout")
        time.sleep_ms(500)
    return station

def unix_seconds():
    return time.time() + (946684800 if time.gmtime(0)[0]==2000 else 0)

def main():
    try:
        import device_secrets as private
    except ImportError:
        raise RuntimeError("Thiếu device_secrets.py (copy từ device_secrets.example.py)")
    boot_id="boot_%08x_%08x"%(time.ticks_ms() & 0xFFFFFFFF,urandom.getrandbits(32) if urandom else 0)
    model=Controller(clock_ms=lambda:time.ticks_ms())
    wires=MockWiring()
    driver=MockDriver()
    client=HttpClient(netcfg.API_BASE,netcfg.DEVICE_ID,private.DEVICE_TOKEN)
    station=None
    seq=0
    while True:
        try:
            if station is None or not station.isconnected():
                model.set_network(False)
                driver.all_off()
                station=connect_wifi(private.WIFI_SSID,private.WIFI_PASSWORD)
            try:
                import ntptime
                if unix_seconds()<1600000000:ntptime.settime()
            except Exception:
                pass  # clockReady remains false until synchronization
            model.set_network(True)
            # Mock sensors only: hardware sensor drivers must be mapped/verified later.
            model.update_sensors(wires.read())
            info=client.commands()
            server_allowed=info.get("hardwareAllowed") is True
            if (hardware.HARDWARE_VERIFIED and hardware.REAL_OUTPUTS_ENABLED and
                hardware.SENSOR_DRIVER_REAL_AND_VERIFIED and
                hardware.ACTUATOR_WIRING_VERIFIED and hardware.EMERGENCY_STOP_VERIFIED and
                server_allowed and not driver.physical):
                driver=RealOutputDriver(server_allowed=True)
            if not server_allowed and driver.physical:
                driver.all_off();driver=MockDriver()
            for command in info.get("commands",[]):
                # Discard stale commands, even if server failed to filter them.
                age=unix_seconds()*1000-command.get("issuedAt",0)
                if age>12000 and unix_seconds()>1600000000:
                    ack={"status":"rejected","detail":"expired while disconnected"}
                else:
                    ack=model.apply(command)
                # Even if command says allowRealOutput, still require 3 gates.
                if driver.physical and not command.get("allowRealOutput"):
                    driver.all_off()
                client.ack(command["id"],ack["status"],ack.get("detail",""))
            model.tick(utc_s=unix_seconds() if unix_seconds()>1600000000 else None)
            # When the hardware profile is unverified, only MockDriver is constructed.
            driver.apply(model.outputs)
            packet=model.telemetry(netcfg.DEVICE_ID,boot_id,seq,
                hardware_verified=bool(driver.physical),
                wiring_profile=hardware.PROFILE if driver.physical else "MOCK:"+hardware.PROFILE)
            client.telemetry(packet);seq+=1
        except Exception as exc:
            model.set_network(False)
            driver.all_off()
            print("GreenSync error, OFF:",repr(exc))
        time.sleep(netcfg.POLL_SECONDS)

main()
