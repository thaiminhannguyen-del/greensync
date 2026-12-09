"""Mạng và giao thức. Không chứa mật khẩu / token thật."""
API_BASE = "https://REPLACE-WITH-YOUR-GREENSYNC-WORKER.workers.dev"
DEVICE_ID = "farm-01"
POLL_SECONDS = 4
TELEMETRY_SECONDS = 8
# Existing MQTT OhStem provider remains available in website,
# but this ESP firmware uses GreenSync HTTPS polling by default.
PROTOCOL_VERSION = 1
