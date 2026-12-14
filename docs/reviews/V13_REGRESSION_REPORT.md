# SafeDrive AI V13 — Regression & Verification Report

- **Date:** 2026-12-15
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Interpreter / Toolchain:** `D:/python/python.exe` (`Python 3.10.11`), `Node v24.22.3`, `npm 11.19.1`, `rolldown-vite 7.1.14`, `MySQL (XAMPP, 11/11 tables)`.

> [!IMPORTANT]
> **Strict Verification Scope Separation:** Every test category below is reported separately. Browser layout verification is **NOT** equated with authenticated E2E testing, and fixture replay / offline AI tests are **NOT** equated with physical webcam validation.

---

## 1. Verification Matrix by Category

| Category | Status | Command / Method | Quantitative Result | Notes / Limits |
|---|---|---|---|---|
| **Backend Unit & Integration Tests** | **PASS** | `D:/python/python.exe -m unittest discover -s tests -q` (in `DiQuaMuaHaa/backend`) | **`287` run: `286 PASS`, `0 FAIL`, `1 SKIP`** (`16.97s`) | Includes V11, V12, and new `test_safedrive_v13_integration.py` (Stage 1 duplicate guard, hash mismatch, class mapping mismatch, BlazeFace recovery + real-face ROI, `execution_mode`, server-side hand context auth, all 10 Phone+Gaze+Hand scenarios). |
| **Frontend Unit & Component Tests** | **PASS** | `node --test tests/*.test.js` (in `DiQuaMuaHaa/frontend/demothuattoanpro`) | **`314 PASS`, `0 FAIL`** (`3.45s`) | Includes new `tests/safedriveV13.test.js` (calibration v2 isolation by `driverId` + `sessionId`, VirtualHand server context sync, Test Center Phone model selector & Stage 1 duplicate warning). |
| **Frontend Static Lint (ESLint)** | **PASS** | `npm run lint` | **`0 errors`, `2` pre-existing warnings** | Both warnings are pre-existing `react-hooks/exhaustive-deps` in legacy `src/User/khanhku.jsx` and `src/User/vippoint.jsx`. |
| **Frontend Production Build** | **PASS** | `$env:VITE_API_BASE="/"; npm run build` | **PASS in `3.74s`** (`2,416` modules) | Verified rebuilt cleanly after `RoadDrivingDemo.css` fix. |
| **Git Whitespace / Patch Hygiene** | **PASS** | `git diff --check` | **Exit `0`** (zero conflict markers or trailing-whitespace errors) | Only standard Windows CRLF warnings on LF files. |
| **Database & Startup Preflight** | **PASS** | `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | **Exit `0`** (`Database read-only probe: PASS (mysql)`) | Uses `D:/python/python.exe`, reads `.env` without echoing secrets, performs zero destructive DB mutations. |
| **Offline AI Technical Validation** | **PASS (with Scope Limits)** | `scripts/Export-PhoneYoloOnnx.py`, `.runtime/v13_phone_model_comparison.json`, `BlazeFaceRoi` real-face test | **Stage 1 ONNX parity `0/8` box diffs; BlazeFace `15/15` real faces VALID; 200-image mouse/wallet FP comparison completed** | Independent positive+negative holdout for Stage 2 remains **PENDING** (Stage 2 dir holds Stage 1 duplicate). |
| **Concurrent 6-Model Fixture Replay & 10-Min Soak** | **PASS (Fixture Replay Only)** | `scripts/Benchmark-FullPipelineV13.py --config-seconds 6 --soak-seconds 600` | **`8/8` configs + `600.0s` soak, `25,561` inferences, `2,376` real BlazeFace+Yawning runs, `0` errors, RSS `+13.78 MiB`** | `REAL_FACE_PHOTO_FIXTURE_REPLAY_NOT_LIVE_WEBCAM`; does not test physical webcam or browser canvas/WebGL FPS. |
| **Browser Layout & Unauthenticated Route Validation** | **PASS (3 Viewports)** | Live Flask `:8000` + plain-HTTP proxy `:4175` across `1366×768`, `1440×900`, `1920×1080` | **All 6 routes PASS (`0` overflow, `0` clipping after CSS fix, `0` console errors, `/test3` & `/adas-simulation` auth gates enforced)** | Host-verified origin `http://127.0.0.1:4175`; host-verified screenshots: `final_step_54.png` (`/test5`), `final_step_64.png` (`/demo/road-driving` post-fix). |
| **Authenticated Browser E2E (Driver Login + Face Verify + Telegram)** | **PENDING** | Requires real driver enrollment code / biometric verification without auth bypass | **Not executed (by security rule)** | Never bypassed authentication to fake E2E PASS. |
| **Physical Laptop Webcam Live Validation** | **PENDING** | Requires operator hardware (`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`) | **Not executed in headless session** | Eye CNN, Yawning CNN, L2CS Gaze, Head Pose thresholds, Hand Gestures, and Phone+Gaze remain shadow/unpromoted until physical webcam sign-off. |

---

## 2. New V13 Test Coverage Added

### Backend (`DiQuaMuaHaa/backend/tests/test_safedrive_v13_integration.py`)
1. `test_stage2_rejects_stage1_duplicate_checkpoint_and_onnx` — proves Stage 1 checkpoint SHA-256 (`67494fd8...`) and Stage 1 ONNX SHA-256 (`e90360d5...`) are rejected when attempting to impersonate Stage 2.
2. `test_stage2_manifest_rejects_hash_mismatch_class_mismatch_and_invalid_schema` — tests manifest schema validation, SHA-256 mismatch fail-closed, and invalid class mapping rejection.
3. `test_stage1_adapter_loads_and_infers_with_real_exported_onnx` — executes real `PhoneStage2Adapter` load, warmup, and `infer_bgr()` on exported `phone_v2_stage1.onnx` (`960×960`).
4. `test_yawning_blazeface_recovered_and_runs_real_face_roi` — verifies recovered `blaze_face_short_range.tflite` (`b4578f35...`) detects a real human face, expands 20% crop, and completes `YawningModel` ONNX forward pass.
5. `test_yawning_blazeface_missing_fails_closed_cleanly` — proves missing/wrong-hash BlazeFace fails closed without crashing the DMS pipeline.
6. `test_hand_gesture_requires_server_verified_stationary_context` — proves client-spoofed `context="PARKED_DEMO"` is rejected until authenticated `POST /api/dms/hand/context` authorizes stationary demo for the active session, and revoking to `"DRIVING"` immediately blocks gesture commands.
7. `test_phone_gaze_hand_all_ten_behavioral_scenarios` — exercises all 10 required scenarios (forward no phone, idle phone on table, held looking forward, near ear, sustained downward interaction, wallet/mouse low-conf rejection, temporary gaze loss with `reason_codes`, phone occlusion/recovery, brief side glance).
8. `test_async_pipeline_reports_execution_mode_honestly` — confirms `record_direct()` reports `execution_mode="inline_direct"` while real workers report `execution_mode="async_worker"`.

### Frontend (`DiQuaMuaHaa/frontend/demothuattoanpro/tests/safedriveV13.test.js`)
1. Calibration v2 `sessionStorage` isolation by BOTH `driverId` AND `sessionId` (different driver OR different session cannot load another profile; only scalar thresholds persisted, zero raw face images/embeddings).
2. `VirtualHandScreen` server context authorization lifecycle (`POST /api/dms/hand/context` on activation, revocation on deactivate/unmount).
3. `AIEngineeringTestCenter` Phone model selector (`v1_onnx` / `v2_stage1` / `v2_stage2`), BlazeFace readiness indicator, and Stage 1 duplicate warning visibility.

---

## 3. Defects Caught & Fixed During V13 Self-Review

1. **Phone Intelligence `reason_codes` Key Mismatch (`vision.py:1023`, `CockpitView.jsx:699`):** `PhoneGazeHandIntelligence._emit()` returned `"reason_codes"`, whereas `vision.py` and `CockpitView.jsx` read `.reasons` (silently dropping diagnostic reason codes in the Cockpit HUD and Test Center probe). Fixed in both backend and frontend and locked down in unit tests.
2. **Client-Spoofable Hand Gesture Context (`vision.py`):** V12 accepted `context="PARKED_DEMO"` directly from the JSON payload of `POST /api/dms/hand/gesture`. Hardened in V13 with server-side session-bound `POST /api/dms/hand/context` authorization (`_hand_demo_contexts`) and automatic revocation on unmount/session end.
3. **Calibration `sessionStorage` Cross-Session Reuse (`calibrationWizardState.js`):** V12 scoped calibration only by `driverId`; V13 upgraded to schema v2 requiring BOTH `driverId` AND `sessionId` match.
4. **`/demo/road-driving` Toolbar & Sidebar Clipping (`RoadDrivingDemo.css`):** Caught by live 3-resolution browser verification (buttons `Bật âm thanh`, `Test âm`, `Ghi demo` clipped off-right and right sidebar `Thời gian` clipped at `max-height: 780px`). Fixed via `flex-wrap: wrap` and removing rigid sidebar `max-height: 780px`, then re-verified PASS on `1366×768`, `1440×900`, and `1920×1080` (`final_step_64.png`).
