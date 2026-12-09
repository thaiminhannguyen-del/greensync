"""Explicit, safe mapping from AGRINOVA V2.json topics to GreenSync semantic keys.
No broker connection, GPIO, relay or disk writes. Never route topics by offset.
"""
LEGACY_SENSOR_TOPICS = {"V1": "soilOne", "V2": "temperature", "V3": "humidity", "V4": "lightLux"}
LEGACY_OUTPUT_TOPICS = {"V5": "light", "V6": "pump", "V7": "fan"}
GREENSYNC_SENSOR_TOPICS = {"soilOne": "V3", "temperature": "V1", "humidity": "V2", "light": "V5"}
GREENSYNC_OUTPUT_TOPICS = {"light": "V6", "pump": "V7", "fan": "V8"}


def interpret_legacy(topic, payload):
    """Translate old message to a semantic event; does not execute anything.
    Original MODE=1 meant auto, MODE=0 meant manual.
    GreenSync V9 reverses the numeric meaning: 0=auto, 1=manual.
    """
    channel = topic.rsplit('/', 1)[-1] if isinstance(topic, str) else ''
    text = payload.decode() if isinstance(payload, bytes) else payload
    if channel in LEGACY_SENSOR_TOPICS:
        try:
            num = float(text)
        except (ValueError, TypeError):
            return None
        if num != num or abs(num) == float('inf'):
            return None
        return {"kind": "sensor", "name": LEGACY_SENSOR_TOPICS[channel], "value": num}
    if channel in LEGACY_OUTPUT_TOPICS and text in ("0", "1"):
        return {"kind": "output", "name": LEGACY_OUTPUT_TOPICS[channel], "on": text == "1"}
    if channel == "V8" and text in ("0", "1"):
        return {"kind": "mode", "manual": text == "0", "greensyncChannel": "V9",
                "greensyncPayload": "1" if text == "0" else "0"}
    return None
