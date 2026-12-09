"""Four-channel I2C relay adapter, locked out by default.
Official OhStem relay_4chs library: relay.set_relay(channel, 0 or 1),
where channel=0 applies to all four relays.  All writes are denied until verified.
"""
from config import yolouno as board

OUTPUT_NAMES = ("light", "pump", "fan")


class MockI2CRelay:
    physical = False
    # Bounded history prevents a long-running polling loop from exhausting ESP32 RAM.
    MAX_LOG_ENTRIES = 60
    def __init__(self):
        self.outputs = {key: False for key in OUTPUT_NAMES}
        self.writes = []
    def apply(self, state):
        for key in OUTPUT_NAMES:
            self.outputs[key] = bool(state[key])
            self.writes.append(("SIMULATED_RELAY", board.RELAY_CHANNEL[key], self.outputs[key]))
        if len(self.writes) > self.MAX_LOG_ENTRIES:
            del self.writes[:-self.MAX_LOG_ENTRIES]
    def all_off(self):
        self.apply({key: False for key in OUTPUT_NAMES})


class RealI2CRelay:
    physical = True
    def __init__(self, server_allowed=False, relay_controller=None):
        if not board.outputs_can_be_armed(server_allowed):
            raise RuntimeError("HARDWARE_LOCKED: YOLO UNO relays require hardware + server verification")
        if relay_controller is None:
            from relay_4chs import relay as relay_controller  # external verified OhStem library
        self.relay = relay_controller
        self.outputs = {key: False for key in OUTPUT_NAMES}
        # All four channels OFF, including reserved channel 1, before any ON request.
        self.relay.set_relay(0, 0)

    def apply(self, state):
        for key in OUTPUT_NAMES:
            on = bool(state[key])
            if on != self.outputs[key]:
                self.relay.set_relay(board.RELAY_CHANNEL[key], 1 if on else 0)
                self.outputs[key] = on

    def all_off(self):
        self.relay.set_relay(0, 0)
        for key in OUTPUT_NAMES:
            self.outputs[key] = False
