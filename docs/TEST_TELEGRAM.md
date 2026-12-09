# GreenSync Telegram + Dynamic AI — 08/12/2026

Status: **NEEDS LIVE VERIFICATION**. Built from GreenSync_FULL_Dynamic_AI.zip, no production deployment.

## Contract

- Fixed bot username `GreenSync_HTK_STEM_CM_bot`; actual BotFather token not supplied. `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` are Worker secrets. Setup script validates bot identity and webhook registration with Telegram API on the user's machine. Do not send tokens to the assistant.
- Private chat linking uses one-time 192-bit random capability, TTL 10 minutes, existing monitor pairing and browser ID. Repeated link requests reuse valid pending link. Webhook rejects missing/incorrect secret, group/channel or stale messages, accepts recognized private bot commands. Replay cache stores recent 512 IDs; nonce consumed exactly once. Website exposes no chat IDs or other browsers' tokens. Same chat deduplicated across registrations. Per-browser unlink, bot `/stop` removes all linked browsers for that chat. In-flight messages may still arrive.
- Telegram alert delivery shares existing durable claim, 15-minute per-kind cooldown, existing 60 events/day; independent Telegram cap 120 sends/day (alerts/test), 20 browser subscriptions, 40 pending links, 60 seconds between test messages per chat. Telegram-only tests never send email/push. Weather is not pushed twice. Sends are best effort; no blind retries after a claim. Telegram API 403/429/failure does not become accepted. No command to drive relay. Legacy `/api/event` remains push-only.
- Existing four-relay firmware, MQTT transport, Google Apps Script, model schema, camera station, and weather preserved. Dynamic model still supports 2–100 labels from published Image Model and original default URL. No real camera/model/Telegram/Email/Cloudflare acceptance claimed. Existing model requires continuous monitoring browser or Camera Station for live sensor and AI alerts.

## Executed checks

| Check | Result |
|---|---|
| `node --test worker/tests/telegram.test.mjs worker/tests/monitor.test.mjs worker/tests/bridge.test.mjs worker/tests/weather.test.mjs` | 44/44 PASS, including 6 Telegram groups, 12 Dynamic AI groups (10,000 random score sets), 26 bridge/weather tests. Telegram includes 1,000 concurrent webhook replays, expiry/cap, private chat validation, dedup, unsubscribe, selected dynamic label alerts, weather, outage/recovery, disabled secrets and errors. Mock Durable Object and mock HTTP services. |
| `python qa/browser_telegram.py` | PASS: real Chromium DOM offline, mocked Worker and bot state. Link, Start state sync, test, unlink, reject unsafe URL. |
| `python qa/browser_dynamic_model.py` | PASS: existing real Chromium DOM with mocked camera/model, labels 4→5, failed update atomic. |
| `python qa/test_monitor_integration.py` | 6/6 PASS: firmware, mapping, local camera input restrictions, markup. |
| `node qa/test_mail.cjs` | PASS: Apps Script VM tests, including 1,000 replays; no email actually sent. |
| Full Worker legacy suite | 48 PASS / 5 FAIL, same five failures as baseline Dynamic AI (42 PASS / 5 FAIL). Legacy transport, missing dependency for weather endpoint, old static YOLO expectations. |
| Full Python legacy suite | 92 tests, 1 failure, 1 error, 1 skip; same as baseline. |
| Byte comparison with original ZIP | 10 critical files identical, including firmware JSON/PY, mail script, weather/bridge, camera station, worker config and model core. |

Logs: `qa/telegram_logs/`. Prior test logs are retained for comparison. No real Telegram messages, production Worker, live camera or hardware verified. Deploy on existing Worker only, configure secrets, register webhook, and test real message receipt. Telegram bot existence and token ownership must be verified with `getMe` at deployment. Cloudflare plan/request limits and delivery performance with multiple recipients remain unverified.
