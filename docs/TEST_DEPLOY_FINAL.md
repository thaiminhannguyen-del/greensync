# GreenSync deploy final - Telegram on/off - 2026-12-08

Status: NEEDS VERIFICATION (not deployed; live Telegram, email, Web Push and camera not tested).

## Changes
- Account-level Telegram pause/resume (all linked browsers for the same chat), server-side persisted. Old registrations remain enabled. No phone numbers collected. First enabling needs the existing one-time /start link. New browser link to a paused chat preserves pause. Unlink and /stop semantics remain intact.
- Authenticated POST /api/monitor/telegram-toggle with strict boolean; paused recipients excluded from automatic messages and test delivery. A message already in flight may still arrive; no replay of missed alerts. Other recipients and Email/Web Push remain independent.
- UI switch reuses existing Web Push visual styling; cache name updated. Token and webhook secret are not embedded.
- All 19 firmware files, mail/Code.gs, camera/camera_monitor.py, telegram/setup_telegram.py, and worker/wrangler.greensync.jsonc are byte-identical to the previous Telegram ZIP.

## Executed tests
| Check | Result |
|---|---|
| Node syntax for changed JS files | PASS |
| node --test worker/tests/telegram.test.mjs worker/tests/monitor.test.mjs worker/tests/bridge.test.mjs worker/tests/weather.test.mjs | 46/46 PASS (mock Worker storage / network) |
| python qa/browser_telegram.py | PASS (offline Chromium DOM with mocked Worker): first-enable/link, status poll, pause, resume without relinking, send-test, unlink, unsafe link rejection |
| python qa/browser_dynamic_model.py | PASS (offline Chromium DOM with mocked model): dynamic labels, result, reload, invalid update |
| node qa/test_mail.cjs | PASS (VM/mock MailApp; no real email) |
| node --test worker/tests/*.test.mjs | 50/55 PASS; same five failing legacy tests as previous 48/53 run, not resolved |

Raw logs: qa/deploy_logs/. Existing failures: GreenSync config normalization, weather-endpoints test file, old CO2/lux UI assumptions, old canonical topic assumptions, old provider safety default assumptions. See all-worker.log for details. Do not treat these failures as passing or waive physical acceptance tests.

## Before deployment
Check active Cloudflare Worker name, account, SITE_ORIGIN and KV bindings (see BAT_DAU.md). Deploy to the existing Worker only. Configure real Mail and Telegram secrets privately. Verify all four relays, email, phone push, bot linking/test/pause/resume, camera stream/model, and continuous monitoring with a live station before unattended use.
