# GreenSync · Dynamic Teachable Machine models

Release 2026-12-08 — NEEDS LIVE VERIFICATION. Historical report from before Telegram integration; see TEST_TELEGRAM.md for the current release.

## Contract
- Default URL: https://teachablemachine.withgoogle.com/models/QaF13FUWm/
- HTTPS public Teachable Machine Image Model only, 2–100 distinct labels, 120 characters each, total serialized label list up to 12 KB. Exact text/order from metadata; no fixed 4-label display, aliases or fabricated scores.
- Worker fetches and validates metadata; versioned configuration shared with authorized browsers and local Camera Station. Model and weight files are fetched fresh when running, metadata SHA-256 and model output count checked; a model update rejects results for the previous revision. The previous configuration is kept if metadata fetch fails. Published-model weights are verified only at runtime, not when saving metadata. Manual refresh needed after re-publishing at the same URL.
- Existing known disease defaults selected on first load of old default URL; all other new labels require explicit opt-in. Retain selections by exact label. Only selected labels can trigger the AI alert after two >90% reports at least 4 seconds apart. No AI relay commands. Legacy UART single-class output is excluded from dynamic results/alerts.

## Executed checks
| Command | Result |
|---|---|
| `node --test worker/tests/monitor.test.mjs` | 12/12 PASS: 10,000 random distributions across 2–100 labels, shuffled results, exact labels including punctuation and prototype property names, metadata URL allowlist/size/type, 4→5→3 classes, same-link reload, failed model update, stale version rejection, simultaneous conflicting writes, alert opt-in, 90% threshold, 1,000 concurrent sensor events, email and auth checks. In-memory Durable Object mock, not Cloudflare production. |
| `node --test worker/tests/bridge.test.mjs worker/tests/weather.test.mjs` | 26/26 PASS. |
| `python qa/test_monitor_integration.py` | 6/6 PASS: firmware JSON/PY agreement, relay mapping, camera URL/stream safety, dynamic markup. |
| `node qa/test_mail.cjs` | PASS: mocked Apps Script authorization, header injection, 1,000 replays and daily cap. No email sent. |
| `python qa/browser_dynamic_model.py` | PASS: real Chromium DOM offline, mocked server, metadata, camera JPEG and model. Default URL, 4→5 classes, exact text, markup injection displayed as text, mocked score, automatic reload, alert selection, invalid link retains previous model. Not live model validation. |
| `node --check` for changed JS; `python -m py_compile camera/camera_monitor.py` | PASS. |
| Compare previous archive bytes | Final firmware PY/JSON, mail/Code.gs, worker bridge/weather, wrangler configuration, farm and push config unchanged. |

Full regression: Worker 42 pass / 5 fail (original previous ZIP 39 pass / same 5 fail). The existing failures are legacy frontend transport, weather-endpoints dependency and old YOLO UNO static expectations. Python legacy 92 tests, 1 failure, 1 error, 1 skip, matching the original archive. These old failing tests are **not** counted as PASS. Logs in `qa/dynamic_logs/`.

## Unverified / blockers
The actual default model metadata could not be retrieved from this environment; no claim about its real label list, accessibility or inference accuracy. Need public model link, true image stream, browser CORS/mixed-content permissions, Internet access and deployed Worker, Gmail, mobile Push. Browser test uses a synthetic model/network and camera frame explicitly; production code has no mock prediction path. New link settings require existing pairing token. If camera cannot be read from HTTPS, keep the local camera station open. This archive was not deployed, and does not change hardware. Telegram not implemented.
