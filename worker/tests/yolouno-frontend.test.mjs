import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root = new URL('../../site/', import.meta.url);
const firmwareUrl = new URL('../../firmware/GreenSync_OhStem_Final.py', import.meta.url);
const html = readFileSync(new URL('index.html',root),'utf8');
const client = readFileSync(new URL('greensync-http.js',root),'utf8');
const config = readFileSync(new URL('farm-config.js',root),'utf8');
const scripts = readFileSync(new URL('scripts.js',root),'utf8');
const firmware = readFileSync(firmwareUrl,'utf8');
test('site contains history overview/detail and door D12 controls and the Telegram panel',()=>{
  for(const id of ['gsHistorySummary','gsHistoryChart','gsHistoryHours','gsHistoryMetric','doorSyncToggle','doorOpenButton','doorCloseButton']) assert.ok(html.includes(`id="${id}"`),id);
  assert.ok(html.includes('Lịch sử môi trường'));
  assert.match(html,/history\.js/);
  assert.match(html,/history\.css/);
  for(const id of ['telegramPanel','telegramLink','telegramTest','telegramToggle','telegramUnlink']) assert.ok(html.includes(`id="${id}"`),id);
});
test('MQTT username is fixed to greensync and door channels are reserved',()=>{
  assert.match(config,/username: 'greensync'/);
  assert.match(config,/doorSync: \{[^}]*channel: 'V22'/);
  assert.match(config,/door: \{[^}]*channel: 'V23'/);
  assert.match(config,/result\.username = 'greensync'/);
  assert.ok(firmware.includes("MQTT_USERNAME = 'greensync'"));
});
test('R1 remains manual-only and D12 servo follows fan only when enabled',()=>{
  assert.match(firmware,/if not manual_mode and payload == '1'/);
  assert.match(firmware,/servo_D12\.servo_write\(90 if opened else 0\)/);
  assert.match(firmware,/if not door_sync_fan or outputs\.get\('fan'\) is None/);
  assert.ok(scripts.includes("publishChannel('door',String(angle))"));
  assert.ok(scripts.includes("publishChannel('doorSync',enabled?'1':'0')"));
});
test('missing A0 or soil B is reset instead of retaining stale values',()=>{
  assert.ok(client.includes('greensync:bridge-missing-sensors'));
  assert.ok(client.includes('required.filter(k=>!data.online'));
  assert.ok(scripts.includes("window.addEventListener('greensync:bridge-missing-sensors'"));
  assert.ok(scripts.includes('state.sensors[key]=null'));
});
