# SafeDrive AI V14 — Stabilization, Live Validation Readiness & Git Release Report

- **Date:** 2026-12-15
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Remote Target:** `https://github.com/CrissNguyenKhanh/AI-DRIVER-MONITORING-SYSTEM-DMS.git` (not pushed automatically; see [`docs/reviews/SAFEDRIVE_GIT_CHECKPOINT_REPORT.md`](reviews/SAFEDRIVE_GIT_CHECKPOINT_REPORT.md))
- **Overall Status:** **`CONDITIONAL GO (STAGING / OPERATOR WEBCAM VALIDATION READY)`** — **NOT** claimed 100% production-ready until physical webcam validation, authenticated biometric E2E, and authentic 30-epoch Phone V2 Stage 2 independent holdout sign-off are completed.

---

## 1. End-to-End Acceptance Matrix

**Strict Status Taxonomy:** `IMPLEMENTED` · `TECHNICAL_VALIDATED` · `INTEGRATED_SHADOW` · `OFFLINE_EVALUATED` · `LIVE_VALIDATED` · `BLOCKED` · `PENDING`

| Feature | Implementation | Runtime Evidence | Offline Test | Physical Webcam | Alert Authority | Status |
|---|---|---|---|---|---|---|
| **Central AI Model Registry (`model_registry.py`)** | `14` models, 8 states, 6 promotion gates, SHA-256 pins | Live `GET /api/dms/models/registry` | `287` backend PASS | `PENDING` | Governance only (`false`) | `TECHNICAL_VALIDATED` |
| **Bounded Async Inference Pipeline (`async_pipeline.py`)** | Capacity-1 latest-frame workers + honest `execution_mode` | `600s` soak (`25.00 FPS` ingest, `25,561` inferences, `0` errors) | `test_safedrive_v11/12/13` PASS | `PENDING` | N/A (transport) | `TECHNICAL_VALIDATED` |
| **DMS Core Geometric Baseline (`EAR/PERCLOS/MAR/SolvePnP`)** | `attention.py`, `eye_metrics.py`, `mouth_metrics.py`, `head_pose.py` | DMS P95 `6.66 ms` (`25.33 Hz` inline) | `test_dms_attention.py` + `8/8` synth PnP PASS | `PENDING` | **Active Baseline** (`true`) | `TECHNICAL_VALIDATED` |
| **Eye State V1 CNN (`eye_state_v1.onnx`)** | MobileNetV3 `96×96`, SHA-256 pinned, `EYE_STATE_CNN_ENABLED=0` | `4,080` async inferences in `600s` soak (`6.67 Hz`) | `217/218` (`99.54%`) offline reported | `PENDING` | **`false`** (Shadow) | `INTEGRATED_SHADOW` |
| **Yawning V1 CNN + Recovered BlazeFace (`yawning_v1.onnx`)** | MobileNetV3 `224×224` + official MediaPipe Tasks `blaze_face_short_range.tflite` (`b4578f35...`, `training_hash_archived=false`) | **`2,376` real BlazeFace+Yawning runs** in `600s` soak (`4.00 Hz`) | `15/15` real faces VALID; `342/346` (`98.84%`) offline reported | `PENDING` | **`false`** (MAR authoritative) | `INTEGRATED_SHADOW` |
| **Gaze L2CS-Net ONNX (`gaze_v1.onnx`)** | Unified ONNX + safetensors (`out0=yaw`, `out1=pitch`), async worker | `537` async inferences in `600s` soak (`0.67 Hz`) | ONNX↔safetensors `max_diff=4.77e-6` | `PENDING` | **`false`** (target unvalidated) | `INTEGRATED_SHADOW` |
| **Phone YOLO V1 (`phone_yolo.onnx`, 640)** | Active visibility detector (`DMS_PHONE_MODEL_SELECT=v1_onnx`) | `1,032` async inferences in `600s` soak (`1.67 Hz`) | `200` unseen mouse/wallet: `5.5%` FP `@0.70`, `149.1 ms` | `PENDING` | Visibility only (`false` for distraction) | `INTEGRATED_SHADOW` |
| **Phone V2 Stage 1 ONNX (`phone_v2_stage1.onnx`, 960)** | Exported YOLO11s FP32 ONNX (`e90360d5...`) + metadata manifest | Test Center selectable; `1,344 ms` under full 6-model load | `0/8` NMS parity diffs; **44.0–55.5% FP** on 200 unseen mouse/wallet | `PENDING` | **`false`** (disqualified from alerts) | `INTEGRATED_SHADOW` |
| **Phone V2 Stage 2 (`phone_v2_stage2.onnx`, 960 & 640 exp)** | Authentic 30-epoch YOLO11s (`15af4440...` / ONNX `7481aca3...`); provenance guard still blocks Stage 1 copies | Selectable & live-probed in AI Engineering Test Center (`alert_authorized=false`) | `0/8` neg + `0.0 px` pos parity (`0.8791` conf); `0.0%` training-fit FP (independent holdout & `<=400 ms` CPU P95 gate pending) | `PENDING` | **`false`** (Shadow) | **`INTEGRATED_SHADOW`** |
| **Phone + Gaze + Hand Fusion (`phone_intelligence.py`)** | 10-scenario state machine, `reason_codes` wired to Cockpit + Test Center | Unit + API integrated (`fixation_3d_verified=false`) | All 10 scenarios PASS (`test_safedrive_v13_integration.py`) | `PENDING` | **`false`** (Shadow) | `INTEGRATED_SHADOW` |
| **Hand Gesture V1 + Virtual Hand Screen** | MediaPipe `.task` + server-verified `POST /api/dms/hand/context` + `(Demo)` app labels | `2,536` async runs in `600s` soak (`4.00 Hz`) | `test_safedrive_v11/12/13` + `virtualHand.test.js` PASS | `PENDING` | UI Demo only (no alerts/vehicle) | `INTEGRATED_SHADOW` |
| **3D Driver Head (`DriverHead3D.jsx`) & Overlays** | Single-context Three.js, smoothing, XYZ axes, offscreen pause, granular toggles | Integrated in Cockpit; stale/NO FACE verified | `safedriveV11/12/13.test.js` PASS | `PENDING` | Visualization only | `IMPLEMENTED` |
| **Adaptive Calibration Wizard** | 5-step quality-gated, scalar-only `sessionStorage` isolated by `driverId` + `sessionId` | Integrated in Cockpit | `safedriveV11/12/13.test.js` PASS | `PENDING` | Baseline config | `IMPLEMENTED` |
| **Live AI Engineering Test Mode (`AIEngineeringTestCenter.jsx`)** | Per-model switches, one-click `Live Frame` sweep, bounded 2s `Live Auto-Probe`, `RAW WEBCAM STORAGE: OFF`, real config thresholds | Authenticated `POST /api/dms/test-center/probe` | `test_safedrive_v13_integration.py` + `safedriveV13.test.js` PASS | `PENDING` | **`false`** (hardcoded) | `TECHNICAL_VALIDATED` |
| **Smoking Detector** | Intentionally fail-closed (`DISABLE_SMOKING_DETECT=1`) | Disabled safely | Verified fail-closed in tests | N/A | **`false`** | **`BLOCKED`** |
| **Desktop UI Layout (`1366×768`, `1440×900`, `1920×1080`)** | `/`, `/test5`, `/dms/admin/enrollment`, `/adas-simulation`, `/demo/road-driving`, `/test3` | Live Flask `:8000` + `:4175` browser check PASS (login gate + unauth routes) | `316` frontend PASS, ESLint `0` errors, Vite build PASS | `PENDING` (auth cockpit) | N/A | `TECHNICAL_VALIDATED` |

---

## 2. Concrete Defects Fixed (V13 → V14)

1. **Phone Stage 2 Provenance Guard + Authentic 30-Epoch Recovery & Export:** Forensic audit first caught and blocked Stage 1 duplicate files (`67494fd8...`). After the operator extracted the authentic 30-epoch run into `Phone_V2_Stage2_Verify/` (`15af4440...`, `mAP50=65.69%`), V14 verified provenance, exported both `phone_v2_stage2.onnx` (`960×960`, `7481aca3...`) and `.runtime/phone_v2_stage2_640.onnx` (`640×640`, `656733c9...`) with bit-exact positive & negative PyTorch↔ONNX parity, confirmed `0.0%` training-fit FP on the 200 mouse/wallet training images, and wired Stage 2 cleanly into `CentralModelRegistry` & AI Engineering Test Center as `INTEGRATED_SHADOW`.
2. **Yawning BlazeFace Blocker Resolved:** Recovered official Google MediaPipe Tasks `blaze_face_short_range.tflite` (`b4578f35...`), verified `15/15` real human faces + `2,376` soak runs, and fixed the outdated V12 checklist that still instructed users to re-download it.
3. **Live AI Test Mode Without Manual `.env` Edits:** Upgraded `AIEngineeringTestCenter.jsx` with per-model live switches, one-click `Chạy toàn bộ (Live Frame)`, bounded 2-second `Live Auto-Probe`, `RAW WEBCAM STORAGE: OFF`, last-inference timestamp, effective Hz, and uniform `reason_codes` from `vision.py`.
4. **Hardcoded Head-Pose Thresholds Removed from Probe:** `vision.py` now reads `yaw_threshold_degrees`, `pitch_threshold_degrees`, `roll_tilt_threshold_degrees`, and `distraction_seconds` directly from `api.DMS_ATTENTION_CONFIG`.
5. **Security & Isolation Fixes:** Enforced server-side session-bound `POST /api/dms/hand/context` for `PARKED_DEMO`/`SIMULATION`, isolated calibration by BOTH `driverId` and `sessionId`, and fixed `PhoneGazeHandIntelligence` `reason_codes` drop in `vision.py` & `CockpitView.jsx`.
6. **Virtual Hand Demo Clarity:** Explicitly labeled Maps, Music, and Phone tiles in `VirtualHandScreen.jsx` as `Bản đồ (Demo)`, `Nhạc (Demo)`, and `Điện thoại (Demo)`.
7. **Road Driving Toolbar & Sidebar Clipping Fixed:** Resolved horizontal toolbar clipping and right-sidebar vertical clipping in `RoadDrivingDemo.css`, verified clean across `1366×768`, `1440×900`, and `1920×1080`.
8. **Repository & Git Hygiene Hardened:** Split all V11–V14 work into clean Conventional Commits and excluded large unapproved binaries (`.onnx`, `.pt`, `.pth`, `.task`, `.tflite`, `.zip`, `.safetensors` under `ai_artifacts/`), personal `hard_negatives/` photos, `health.json`, and `output/` via `.gitignore`.

---

## 3. Working Capabilities vs Pending Items

- **Verified Working in Code / Local Staging:** Full DMS authentication + MySQL `11/11` tables, Central Model Registry (`14` models), Bounded Async Pipeline (`600s` soak PASS, zero monotonic leak observed within the 10-minute replay window), AI Engineering Test Center + Live Auto-Probe, Eye CNN / Yawning CNN+BlazeFace / L2CS Gaze ONNX / Hand Gesture Task / Phone V1 & Stage 1 ONNX shadow inference, 10-scenario Phone+Gaze+Hand state machine, Virtual Hand Screen with server-verified demo context, 3D Driver Head, Adaptive Calibration Wizard, ADAS & Road Driving Simulation UI (`1366×768`, `1440×900`, `1920×1080`).
- **Pending Operator / Hardware Verification:**
  1. Physical laptop webcam validation across all 12 drowsiness/yawning, 10 phone+gaze+hand, 14 virtual hand, and 10 3D head/overlay checks ([`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`](ai/AI_LIVE_VALIDATION_CHECKLIST.md)).
  2. Authenticated browser E2E inside the live cockpit after genuine driver sign-in & face verification (no auth bypass).
  3. Independent holdout evaluation (`FP <= 5%`, recall `>= V1`) and CPU latency budget verification (`P95 <= 350–400 ms` vs current `1,239 ms` @960 / `700 ms` @640) before promoting `phone_v2_stage2` over `phone_yolo.onnx` (V1).

---

## 4. Model Testing vs Official Alert Authority

- **Models Executable in Engineering Live Test Mode / Shadow Mode (`alert_authorized: false`):** `eye_state_v1`, `yawning_v1` (with recovered BlazeFace), `gaze_v1_onnx`, `hand_gesture_v1`, `phone_yolo_v1_onnx`, `phone_v2_stage1`, and **`phone_v2_stage2`** (authentic 30-epoch ONNX).
- **Models Authorized for Active Baseline Alerts:** Only the geometric baseline (`EAR/PERCLOS`, `MAR` yawn tracker, `SolvePnP` head pose). **Zero** shadow ML models hold official alert authority (`alert_activation_allowed: false`).

---

## 5. Phone Stage 2 Provenance Status

- **Authentic 30-Epoch Checkpoint Verified & Installed:** `Phone_V2_Stage2/models/best.pt` (`19,202,330 B`, SHA-256 `15af4440...`, `run=phone_v2_stage2_20261214_150828`, `epochs=30`, `mAP50=65.69%`, `mAP50-95=44.47%`).
- **Exported ONNX Artifacts:** `phone_v2_stage2.onnx` (`960×960`, SHA-256 `7481aca3...`, mean `848.1 ms` / P95 `1,239.4 ms`) and `.runtime/phone_v2_stage2_640.onnx` (`640×640` experimental, SHA-256 `656733c9...`, mean `366.8 ms` / P95 `699.5 ms`).
- **Provenance Guard Retained:** `phone_stage2.py` continues to block Stage 1 duplicate hashes (`67494fd8...`) in unit tests and runtime. Stage 2 stays **`INTEGRATED_SHADOW`** (`alert_authorized: false`) until independent holdout + CPU latency + live webcam gates pass.

---

## 6. Final V14 Regression & Performance Evidence

- **Backend (`D:/python/python.exe -m unittest discover -s tests -q`):** **`288` tests run (`287 PASS`, `0 FAIL`, `1 SKIP`, `19.21s`)**.
- **Frontend (`node --test tests/*.test.js`):** **`316 PASS`, `0 FAIL` (`4.58s`)**.
- **ESLint (`npm run lint`):** **`0` errors** (`2` pre-existing warnings in legacy `src/User/`).
- **Vite Production Build (`$env:VITE_API_BASE="/"; npm run build`):** **PASS (`5.70s`, `2,416` modules)**.
- **MySQL Preflight (`Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly`):** **PASS (exit 0)**.
- **6-Model Performance & 600s Soak (Reused from V13 — zero threading/scheduling changes in V14):** `25.00 FPS` ingest loop, `64.4%` normalized CPU, `762.10 → 775.88 MiB` RSS (peak `785.61 MiB`, `2,376` real BlazeFace+Yawning runs, `0` errors). Replay fixture evidence only; not physical webcam FPS.

---

## 7. Verified Startup & Shutdown Commands (Exact Script URLs)

```powershell
# Preflight (read-only MySQL probe + Python D:\python\python.exe check)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly

# Local Demo Mode (Telegram off; Frontend https://127.0.0.1:5173 | Backend http://127.0.0.1:8000)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations

# Full External Integrations Mode (Telegram polling/webhook enabled if configured in backend/.env)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1

# Clean shutdown (stops only owned PIDs recorded in .runtime/dev-processes.json)
powershell -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

---

## 8. Git Commit History & Release Blockers

- **Git Checkpoint & Full Commit SHA Table:** See [`docs/reviews/SAFEDRIVE_GIT_CHECKPOINT_REPORT.md`](reviews/SAFEDRIVE_GIT_CHECKPOINT_REPORT.md) (`21+` logical Conventional Commits from previous HEAD `dd3abe7`, zero binaries/secrets staged, not pushed automatically).
- **Demo Readiness:** **READY** for local operator demo and Engineering Mode live webcam evaluation.
- **Remaining Release Blockers Before Production Promotion:**
  1. Sign-off of physical webcam checklist ([`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`](ai/AI_LIVE_VALIDATION_CHECKLIST.md)) and authenticated cockpit E2E across `1366×768`, `1440×900`, `1920×1080`.
  2. Independent driver-disjoint positive + hard-negative holdout evaluation (`FP <= 5%`, recall `>= V1`) and CPU latency optimization (`P95 <= 350–400 ms` target) before promoting `phone_v2_stage2` over `phone_yolo.onnx` (V1).
  3. Validated visual ROI smoking model (remains fail-closed `DISABLED_FAIL_CLOSED`).
