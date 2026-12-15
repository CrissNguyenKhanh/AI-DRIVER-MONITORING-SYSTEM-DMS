# SafeDrive AI V12 — Finalization, Runtime Integration & Validation Report

- **Date:** 2026-12-14
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Git Branch:** `feat/safedrive-ai-v9-evidence`
- **Release Readiness Verdict:** **CONDITIONAL GO (Demo & Live Webcam Validation Ready)** — All code-level runtime integration gaps from V11 are fixed, MySQL + default Python startup preflight PASSES, 279 backend + 312 frontend tests + ESLint (0 errors) + Vite production build PASS, full concurrent A–F + soak benchmarks PASS with 0 errors, and 3-resolution (`1366×768`, `1440×900`, `1920×1080`) browser layout validation against live Flask+MySQL PASSES. Promotion of shadow AI models to official alert authority remains intentionally gated behind physical webcam validation and the two external artifact dependencies (`blaze_face_short_range.tflite`, `phone_v2_stage2.onnx`).

---

## 1. Independent V11 Self-Review Findings (Phase 1)

Independent inspection of V11 source code exposed **7 real runtime integration gaps** that were fixed directly in V12:

| # | V11 Gap Found | V12 Resolution Applied | Verification Evidence |
| --- | --- | --- | --- |
| 1 | `AsyncInferencePipeline` registered `"gaze"`, but `/api/gaze/estimate` still called `gaze_service.infer(crop)` synchronously; other channels were untracked. | Routed `/api/gaze/estimate` through bounded capacity-1 `LatestFrameWorker.submit(..., wait=True)` and added `record_direct()` telemetry across `head_pose`, `eye_state`, `yawning`, `phone`, `hand_gesture`. | `vision.py`, `async_pipeline.py`, `test_safedrive_v12_integration.py` |
| 2 | `HybridRiskFusionEngine` ran inside `AttentionAnalyzer.update()` with `session_id=None, frame_id=None` BEFORE `eye_cnn`, `yawning_cnn`, `gaze`, `phone`, `hand` were attached. | Added `run_fusion=False` + `AttentionRegistry.evaluate_fusion()` in `attention.py` and wired `dms_attention()` in `api.py` + `attentionTransport.js` + `thucmuctest.jsx` so fusion runs **once per frame** with real `session_id`, `frame_id`, and all active shadow channels. | `attention.py`, `api.py`, `attentionTransport.js`, `thucmuctest.jsx`, `test_safedrive_v12_integration.py` |
| 3 | `CentralModelRegistry` only received live latency/status updates from `gaze/service.py`; `eye_state_v1`, `yawning_v1`, `head_pose_pnp_v1`, `phone_yolo_v1_onnx`, `hand_mlp_legacy`, `hand_gesture_v1` never updated runtime counts. | Wired `get_model_registry().update_status()` and `.record_inference()` across all runtime loaders and inference paths in `api.py` and `vision.py`. | `api.py`, `vision.py`, `test_safedrive_v12_integration.py` |
| 4 | Backend V11 routes `/api/dms/hand/gesture` and `/api/dms/phone/intelligence` had zero frontend consumers. | Wired throttled, authenticated, fail-closed calls from `VirtualHandScreen.jsx` -> `/api/dms/hand/gesture` and `thucmuctest.jsx` -> `/api/dms/phone/intelligence`, surfacing live status in UI. | `VirtualHandScreen.jsx`, `thucmuctest.jsx`, `CockpitView.jsx` |
| 5 | `MediaPipeGestureTaskAdapter` (`gesture_recognizer.task`) was uninstantiated at runtime. | Instantiated lazy singleton `gesture_task_adapter` (gated by `HAND_GESTURE_TASK_ENABLED=0`), exposed in `/api/vision/status` + `/api/dms/models/registry`, and executable via AI Test Center. | `vision.py`, `test_safedrive_v12_integration.py` |
| 6 | Hand gesture label split: frontend `handControl.js` only accepted legacy labels (`open`, `no_sign`, `map`, `music`, `phonecall`), while backend `HandGestureEngine` expected MediaPipe labels (`Open_Palm`, `Closed_Fist`, ...). | Unified both sides via `V1_GESTURE_ACTIONS` + `normalizeHandGestureLabel()` (`handControl.js`) and `normalize_gesture_label()` (`vision.py`), preserving exact `HAND_ACTIONS` backward compatibility. | `handControl.js`, `vision.py`, `safedriveV12.test.js`, `handControl.test.js` |
| 7 | Overlays lacked Face bounding box, independent Hand bounding box toggle, Virtual Pointer reticle on camera canvas, and strict User Mode hiding of debug controls. | Upgraded `visionGeometry.js`, `VisionOverlay.jsx`, `productPreferences.js`, and `CockpitView.jsx`. | `visionGeometry.js`, `safedriveV12.test.js`, `visionGeometry.test.js` |

---

## 2. Runtime Integration Matrix (Feature → Backend → Frontend → Runtime → Test → Evidence)

| Feature | Backend | Frontend | Runtime Wired | Tests | Evidence / Status |
| --- | --- | --- | --- | --- | --- |
| **Central Model Registry (14 models)** | `model_registry.py`, `GET /api/dms/models/registry` | `ModelRegistryPanel.jsx`, `AIEngineeringTestCenter.jsx` | **YES** (live inference counts + latencies recorded across all active paths) | `test_safedrive_v11_platform.py`, `test_safedrive_v12_integration.py` | **PASS** (Unit + Integration) |
| **Async Inference Pipeline** | `async_pipeline.py`, `GET /api/dms/pipeline/metrics` | `ModelRegistryPanel.jsx`, `AIEngineeringTestCenter.jsx` | **YES** (`/api/gaze/estimate` async worker + direct channel metrics) | `test_safedrive_v11_platform.py`, `test_safedrive_v12_integration.py` | **PASS** (Unit + Concurrent A–F Benchmark) |
| **Hybrid Risk Fusion Engine** | `hybrid_fusion.py`, `attention.py`, `POST /api/dms/attention` | `attentionTransport.js`, `thucmuctest.jsx`, `CockpitView.jsx` | **YES** (single eval/frame with session_id, frame_id & shadow channels) | `test_safedrive_v11_platform.py`, `test_safedrive_v12_integration.py` | **PASS** (Shadow alerts strictly OFF) |
| **AI Engineering Test Center** | `POST /api/dms/test-center/probe` (`vision.py`) | `AIEngineeringTestCenter.jsx`, `CockpitNavigation.jsx` (`testCenter`) | **YES** (6 models independently testable, auth-enforced, `alert_authorized=false`) | `test_safedrive_v12_integration.py`, ESLint + Vite build | **PASS** (Live CPU ONNX/MediaPipe/OpenCV forward passes) |
| **Yawning V1 Preprocessing & Blocker** | `yawning_cnn.py` (`inspect_blazeface_blocker`, `verify_yawning_preprocessing_pipeline`) | `AIEngineeringTestCenter.jsx`, `CockpitView.jsx` | **PARTIAL** (post-ROI ONNX verified; live BlazeFace ROI blocked on missing asset) | `test_yawning_cnn.py`, `test_safedrive_v12_integration.py` | **BLOCKED (External Asset)** — `BLAZEFACE_ASSET_MISSING` fail-closed |
| **Realtime AI Overlays** | `vision.py`, `api.py` | `visionGeometry.js`, `VisionOverlay.jsx`, `GazeDirectionOverlay.jsx` | **YES** (FaceMesh, FaceBox, Eyes, Mouth, Pose Axes, Gaze, PhoneBox, Hand Skeleton/Box, Virtual Pointer) | `visionGeometry.test.js`, `safedriveV12.test.js` | **PASS** (Unit + Build; Webcam visual PENDING) |
| **Virtual Hand Screen** | `hand_gesture_v1.py`, `POST /api/dms/hand/gesture` | `VirtualHandScreen.jsx`, `virtualHand.js`, `handControl.js` | **YES** (unified legacy + MediaPipe labels, pointer/pinch/swipe/keyboard, `PARKED_DEMO`/`SIMULATION` only) | `handControl.test.js`, `virtualHand.test.js`, `safedriveV12.test.js` | **PASS** (Unit + Integration; Live hand PENDING) |
| **3D Driver Head** | `head_pose.py` | `DriverHead3D.jsx`, `headPresentation.js` | **YES** (smoothing, XYZ axes, reset, offscreen `IntersectionObserver`, NO FACE/stale guard) | `cockpitRestoration.test.js`, `safedriveV11.test.js` | **PASS** (Unit + Build; Live pose PENDING) |
| **Adaptive Calibration Wizard** | `attention.py`, `head_pose.py` | `CalibrationWizard.jsx`, `calibrationWizardState.js` | **YES** (5-step quality-gated, unsafe-state block, scalar-only `sessionStorage` persistence) | `safedriveV11.test.js`, `safedriveV12.test.js` | **PASS** (Unit + Build; Live webcam PENDING) |
| **Phone + Gaze + Hand Intelligence** | `phone_intelligence.py`, `POST /api/dms/phone/intelligence` | `thucmuctest.jsx`, `CockpitView.jsx`, `AIEngineeringTestCenter.jsx` | **YES** (throttled live shadow sync; visibility alone never triggers alerts) | `test_safedrive_v11_platform.py` | **PASS** (Unit + Integration) |
| **Phone V2 Stage 2 Readiness** | `phone_stage2.py`, `scripts/Evaluate-PhoneModels.py` | `ModelRegistryPanel.jsx`, `AIEngineeringTestCenter.jsx` | **READY / AWAITING MODEL** (`MISSING` fail-closed) | `test_safedrive_v11_platform.py`, CLI missing-model check | **PASS (Readiness)** — Holdout vs training hard-negative separation enforced |
| **MySQL & Startup Scripts** | `api.py`, `scripts/Start-DmsDevelopment.ps1` | `.env.local` proxy | **YES** (live XAMPP MySQL 3306 + default `D:\python\python.exe`) | `-CheckOnly` preflight + live `/health` probe | **PASS** (`mysql`, 11/11 tables verified read-only) |

---

## 3. Blockers Resolved vs. Remaining Blockers

### Resolved in V12
1. **Local MySQL & Default Python Startup Blocker RESOLVED:** XAMPP MySQL (`d:\xamppoii\mysql\bin\mysqld.exe`, port `3306`) is active with all 11 DMS tables intact, and default `D:\python\python.exe` (Python `3.10.11`) has all required backend dependencies installed. `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` now passes out of the box with exit code `0` (no sibling `.venv` flag required).
2. **All 7 V11 Runtime Wiring Gaps RESOLVED** (Async gaze worker, full multi-channel Hybrid Fusion, live CentralModelRegistry telemetry, frontend consumption of `/api/dms/hand/gesture` & `/api/dms/phone/intelligence`, unified hand gesture labels, instantiated `MediaPipeGestureTaskAdapter`, and complete per-layer overlays).

### Remaining External / Hardware Blockers (Documented Honestly)
1. **Yawning BlazeFace ROI Asset (`DiQuaMuaHaa/ai_artifacts/yawning/models/blaze_face_short_range.tflite`):** Not present in workspace or local caches. MediaPipe ships `face_detection_short_range.tflite` (229,714 B, SHA-256 `bbff11ce...`), which is **intentionally NOT substituted** because parity with the Kaggle Yawning V1 training `.tflite` is unproven. Live Yawning CNN shadow mode fails closed (`BLAZEFACE_ASSET_MISSING`), MAR remains authoritative, and post-ROI ONNX preprocessing (`224×224 RGB LANCZOS NCHW`) is fully verifiable in `AI Engineering Test Center`.
2. **Phone V2 Stage 2 Final Artifact (`DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx`):** Not yet exported from Kaggle training (`MISSING` state preserved; `phone_yolo.onnx` remains active fallback).
3. **Physical Webcam & Authenticated Driver E2E:** No physical webcam stream or live driver credentials were bypassed during automated verification (`LIVE WEBCAM TEST: PENDING`, `AUTHENTICATED BIOMETRIC E2E: PENDING`). See `docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`.

---

## 4. AI Model States (All 14 Entries in `CentralModelRegistry`)

| Model ID | Type | Default Status | Promotion Gate | Alert Authority |
| --- | --- | --- | --- | --- |
| `head_pose_pnp_v1` | Head Pose (SolvePnP) | `READY` | `TECHNICAL_VALIDATED` | **Authoritative (Baseline)** |
| `eye_state_v1` | Eye State CNN (ONNX) | `DISABLED` (flag `EYE_STATE_CNN_ENABLED=0`) | `INTEGRATED_SHADOW` | OFF (EAR/PERCLOS authoritative) |
| `yawning_v1` | Yawning CNN (ONNX) | `DISABLED` (`YAWNING_CNN_ENABLED=0`; `BLAZEFACE_ASSET_MISSING`) | `INTEGRATED_SHADOW` | OFF (MAR authoritative) |
| `gaze_v1_onnx` | L2CS-Net Gaze (ONNX) | `SHADOW` (`DMS_GAZE_ENABLED=1`) | `INTEGRATED_SHADOW` | OFF (target association unvalidated) |
| `gaze_l2cs_safetensors` | L2CS-Net Gaze (Fallback) | `SHADOW` | `INTEGRATED_SHADOW` | OFF |
| `hand_gesture_v1` | MediaPipe Gesture `.task` | `DISABLED` (`HAND_GESTURE_TASK_ENABLED=0`) | `INTEGRATED_SHADOW` | OFF (Demo/Sim UI only) |
| `phone_yolo_v1_onnx` | Phone Detection (ONNX) | `SHADOW` | `INTEGRATED_SHADOW` | OFF (visibility only) |
| `phone_v2_stage1` | Phone V2 Stage 1 (`.pt`) | `UNVERIFIED` | `ARTIFACT_AVAILABLE` | OFF (not auto-loaded) |
| `phone_v2_stage2` | Phone V2 Stage 2 (ONNX) | `MISSING` | `ARTIFACT_AVAILABLE` | OFF (awaiting Kaggle export + holdout eval) |
| `hand_mlp_legacy` | Legacy Hand Classifier | `SHADOW` | `INTEGRATED_SHADOW` | OFF |
| `landmark_mlp_legacy` | Legacy Landmark Classifier | `UNVERIFIED` | `ARTIFACT_AVAILABLE` | OFF |
| `smoking_detector` | Smoking | `DISABLED` (fail-closed) | `ARTIFACT_AVAILABLE` | OFF |
| `adas_road_object_detector` | ADAS Object (`.pt`) | `DISABLED` (`ALLOW_TRUSTED_LOCAL_PT_MODELS=0`) | `ARTIFACT_AVAILABLE` | OFF (simulation only) |
| `adas_depth_estimator` | ADAS Relative Depth | `DISABLED` (`ADAS_DEPTH_ENABLED=0`) | `ARTIFACT_AVAILABLE` | OFF (relative only) |

---

## 5. Full Pipeline Performance Summary (Phase 7)

Full report: `docs/reviews/V12_FULL_PIPELINE_BENCHMARK.md` (`SYNTHETIC_FIXTURE_REPLAY_NOT_LIVE_WEBCAM`).

- **All 6 Configurations (A–F) + 45s & 25s Soak:** Held **24.76 – 25.00 FPS** camera loop with **0 errors** across 6,750 concurrent submissions.
- **Full Concurrent Load (Config F — all 6 models simultaneously):**
  - Normalized CPU (8 cores): **53.0% – 55.6%**
  - Working Set RSS: **424.41 → 433.26 MiB** (`+8.85 MiB` over 25s soak, peak `434.43 MiB`, no leak)
  - DMS Core P95: **4.31 – 7.83 ms** (25 Hz)
  - Effective concurrent rates: `eye_state` **6.3–7.0 Hz** (`19 ms` mean), `yawning` **4.0 Hz** (`27 ms` mean), `hand_gesture` **5.3–5.7 Hz** (`110–115 ms` mean), `phone` **1.33 Hz** (`495–573 ms` mean), `gaze` **0.67 Hz** (`875–922 ms` mean).

---

## 6. Verification & Regression Summary (Strictly Separated by Scope)

| Verification Layer | Command / Tool | Result | Notes |
| --- | --- | --- | --- |
| **Backend Unit & Integration Tests** | `python -m unittest discover -s tests -q` | **279 PASS, 0 FAIL, 1 SKIP** (280 total, 34.43s) | Includes 5 new V12 runtime integration & AI Test Center tests (`test_safedrive_v12_integration.py`) |
| **Frontend Unit & State Tests** | `node --test tests/*.test.js` | **312 PASS, 0 FAIL** (7.85s) | Includes 4 new V12 tests (`safedriveV12.test.js`) |
| **Frontend Lint (ESLint)** | `npm run lint` | **0 ERRORS**, 2 pre-existing warnings (`src/User/`) | Zero warnings or errors introduced by V12 |
| **Frontend Production Build** | `VITE_API_BASE=/ npm run build` | **PASS** (6.08s) | Clean rolldown-vite bundle |
| **Startup & MySQL Preflight** | `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | **PASS (exit 0)** | Default `D:\python\python.exe` (3.10.11) + live MySQL (`dms_db`, 11 tables) |
| **Live Browser Layout Validation (3 Desktop Resolutions)** | Live Flask `:8000` + MySQL + built frontend `:4175` via browser subagent (`BROWSER_HOST_FACTS` verified origin `http://127.0.0.1:4175`) | **PASS (Layout / Unauth Routes)** across `1366×768`, `1440×900`, `1920×1080` | 0 horizontal overflow, 0 clipping, 0 console errors; `/health` confirmed `database.available: true (mysql)`; `/test3`, `/dms/admin/enrollment`, `/adas-simulation`, `/demo/road-driving`, `/` inspected |
| **Authenticated Cockpit E2E** | Requires live admin bootstrap secret + driver enrollment code | **PENDING** | No authentication bypass created |
| **Physical Webcam & Live AI Validation** | Requires physical camera + human subjects | **PENDING** | Checklist published at `docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md` |

### Host-Verified Browser Screenshot Evidence
- **V12 Live Stack (`1920×1080`, `/test3` over live Flask+MySQL):** `C:/Users/duong/.gemini/antigravity/brain/669ce2be-08ca-42ed-8a00-080253a24123/browser_evidence/b82a5138-9e0b-48c7-b44a-6ae6106adb22/final_step_16.png`
- **V11/V12 Companion Host-Verified Evidence (`1440×900` / `1366×768`):** `C:/Users/duong/.gemini/antigravity/brain/669ce2be-08ca-42ed-8a00-080253a24123/browser_evidence/8fc5181f-d462-4837-8d97-b87361fd7a43/final_step_4.png` and `final_step_16.png`

---

## 7. Startup Commands (Ready for Local Demo)

```powershell
# 1. Verify MySQL & environment (read-only)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly

# 2. Start Backend (:8000) + Frontend (:5173)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations

# 3. Stop cleanly when finished
powershell -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```
