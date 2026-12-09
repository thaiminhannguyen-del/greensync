"""Deterministic logical sensor wiring and readings for simulator only."""
class MockWiring:
    """Logical wires, not measured GPIO continuity or voltages."""
    SENSOR_WIRES={
        "temperature":"dht22_data",
        "humidity":"dht22_data",
        "soilOne":"soilOne_adc",
        "soilTwo":"soilTwo_adc",
        "light":"light_adc"
    }
    RELAY_WIRES={"light":"light_relay","pump":"pump_relay","fan":"fan_relay"}
    def __init__(self):
        self.readings={"temperature":27.0,"humidity":63.0,"soilOne":68.0,"soilTwo":66.0,"light":72.0}
        self.disconnected=set()
    def disconnect(self,wire):self.disconnected.add(wire)
    def reconnect(self,wire):self.disconnected.discard(wire)
    def set_reading(self,key,value):
        if key not in self.SENSOR_WIRES:raise ValueError("Unknown wire")
        self.readings[key]=value
    def read(self):
        return {key:(None if wire in self.disconnected else self.readings[key])
                for key,wire in self.SENSOR_WIRES.items()}
