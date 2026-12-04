---
name: dms-regression
description: "Run and document focused and full DMS regression across backend, frontend, transports, camera lifecycle and retained simulation after behavior or architecture changes."
---

Use root `AGENTS.md` and `docs/RUN_PROJECT.md`. Preserve the current environment; do not silently install, migrate, enroll or send external messages as a side effect of tests.

- Capture before/after commands, environment and exit codes in private `.runtime/`; publish sanitized summaries in `docs/audit/VALIDATION_MATRIX.md`.
- Backend: `python -B -m unittest discover -s tests -v` from backend. Frontend: `node --test tests/*.test.js`, `npm.cmd run lint`, `VITE_API_BASE=/` then `npm.cmd run build` from frontend.
- Run targeted tests after each relevant change: observation validity/time, yawning/closure/head pose/phone, identity/grants/ownership, API/Socket.IO parity, camera cleanup/reconnect, alert/session synchronization, ADAS/simulator separation.
- Use official Playwright CLI for browser smoke when available; snapshot before element references, keep artifacts in ignored `output/playwright/`, and use isolated fake media only for automated camera checks. Fake media is not a real webcam test.
- Run startup `-CheckOnly` and read-only API/DB probes when configured. Never treat mocked DB or Telegram tests as live integration.
- Mark unexecuted webcam/audio/real identity/Telegram/performance as `NOT VERIFIED`. If a change regresses established behavior, restore that step and investigate before proceeding.
