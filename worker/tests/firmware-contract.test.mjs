import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const p=new URL('../../firmware/GreenSync_OhStem_Final.py',import.meta.url);
const src=fs.readFileSync(p,'utf8');
test('firmware keeps GreenSync MQTT identity and adds direct history upload every minute',()=>{
  assert.match(src,/MQTT_USERNAME\s*=\s*'greensync'/);
  assert.match(src,/HISTORY_INTERVAL_MS\s*=\s*60000/);
  assert.match(src,/POST \/api\/bridge\/device\/telemetry/);
  assert.match(src,/DEVICE_TOKEN\s*=\s*'NHAP_DEVICE_TOKEN'/);
  assert.match(src,/history_ca\.der/);
});
test('D12 servo uses confirmed 0-degree close and 90-degree open; R1 remains manual-only',()=>{
  assert.match(src,/servo_D12\s*=\s*optional_device\('D12 servo'/);
  assert.match(src,/servo_D12\.servo_write\(90 if opened else 0\)/);
  assert.match(src,/elif key == 'doorSync'/);
  assert.match(src,/elif key == 'door'/);
  assert.match(src,/if not manual_mode and payload == '1'/);
});
test('LCD exposes Wi-Fi, MQTT, server, sensor and servo faults',()=>{
  for(const label of ['WIFI ERROR','MQTT ERROR','SERVER ERROR','SENSOR ERROR','SERVO ERROR'])assert.ok(src.includes(label),label);
});
