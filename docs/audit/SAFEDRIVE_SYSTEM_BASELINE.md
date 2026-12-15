# SafeDrive AI — System Baseline Audit

**Date:** 2026-12-14 (Asia/Bangkok)
**Workspace:** `D:/mirofish/dms-master-v3/`
**Branch:** `feat/safedrive-ai-v9-evidence`
**HEAD:** `dd3abe7` (`fix(dms): exclude missing-eye intervals from PERCLOS`)
**Audit Method:** Direct repository inspection, SHA-256 byte verification, ONNX/MediaPipe contract probes, and automated backend/frontend baseline suites. No existing uncommitted changes were reverted or discarded.

---

## 1. Git & Environment Snapshot

- **Working Tree:** Dirty on `feat/safedrive-ai-v9-evidence` with preserved V9–V10.5 changes, Eye State V1 and Yawning V1 shadow integrations, untracked `DiQuaMuaHaa/ai_artifacts/`, and pre-existing untracked `health.json`.
- **Backup Snapshot:** Private copies of files targeted for upgrade are saved under ignored `.runtime/safedrive-v11-pre/`.
- **Verified Runtimes:**
  - Python: `3.11.9` (`D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe`)
  - Packages: `onnxruntime 1.19.2` (`CPUExecutionProvider`), `opencv-python 4.11.0`, `mediapipe 0.10.9`, `torch` + `safetensors` installed.
  - Node.js / npm: `v24.22.3` / `11.19.1`.
- **Database Preflight (`Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly`):** Runtime & package checks pass; local MySQL service probe returned `OperationalError 2003` (local XAMPP MySQL not running at audit time; no database mutation performed).

---

## 2. Baseline Automated Test Results

| Suite | Command | Result |
| --- | --- | --- |
| Backend unit & API tests | `python -B -m unittest discover -s tests -q` | **256 total: 255 PASS, 1 optional SKIP** (12.86s) |
| Frontend unit & contract tests | `node --test tests/*.test.js` | **306/306 PASS** (2.57s) |
| Frontend lint / build | Verified prior checkpoint (`0 errors`, `vite build PASS`) | Will be re-verified after upgrade |
| Startup `-CheckOnly` | `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | Exit 1 at MySQL probe (`code 2003`; DB service stopped) |
| Live webcam / audio / Telegram | Not executed during audit | `NOT VERIFIED / PENDING` |

---

## 3. Complete AI Artifacts Inventory (`DiQuaMuaHaa/ai_artifacts/` & Runtime Weights)

All hashes below were measured directly from local bytes on 2026-12-14. Checkpoints (`.pth`/`.pt`/`.pkl`) were **never** blindly deserialized.

| Asset / Role | Relative Path (from `DiQuaMuaHaa/`) | Size (MB) | SHA-256 (prefix / full verified) | Current Contract & Runtime Status |
| --- | --- | ---: | --- | --- |
| **Eye State V1 ONNX** | `ai_artifacts/models/eye_state_v1.onnx` | 5.807 | `94c1465f5e25268e...` | Input `image [B,3,96,96] float32 NCHW RGB`, output `logits [B,2]` (`closed=0, open=1`). Shadow-integrated (`EYE_STATE_CNN_ENABLED=0`). Offline 217/218 (99.54%). |
| Eye State V1 Metadata | `ai_artifacts/models/metadata.json` | 0.001 | `6345036dff9cefe4...` | Matches ONNX SHA-256; `subject_independent_verified=false`, `production_ready=false`. |
| Eye State V1 Checkpoint | `ai_artifacts/checkpoints/best_model_v1.pth` | 5.927 | `acbbf6cce9b93edb...` | Archive only; not loaded in runtime. |
| **Yawning V1 ONNX** | `ai_artifacts/yawning/models/yawning_v1.onnx` | 5.807 | `ff7d357509e47690...` | Input `image [B,3,224,224] float32 NCHW RGB`, output `logits [B,2]` (`no_yawn=0, yawn=1`). Shadow-integrated (`YAWNING_CNN_ENABLED=0`). Offline 342/346 (98.84%, yawn recall 99.45%). Duplicate byte-identical copy also at `ai_artifacts/models/yawning_v1.onnx`. |
| Yawning V1 Metadata | `ai_artifacts/yawning/models/metadata.json` | 0.002 | `e8f99fbe83474803...` | Requires `blaze_face_short_range.tflite` (**MISSING** from `ai_artifacts/yawning/models/`). Live ROI `UNAVAILABLE`. |
| Yawning V1 Checkpoint | `ai_artifacts/yawning/checkpoints/best_model_v1.pth` | 5.928 | `3dc54d17a2dd35b1...` | Archive only; not loaded in runtime. |
| **Gaze V1 ONNX (L2CS-Net)** | `ai_artifacts/gaze/models/gaze_v1.onnx` | 91.005 | `4d057f1d4c635a77...` | Input `face_image [1,3,448,448] float32`, outputs `gaze_logits_0 [1,90]`, `gaze_logits_1 [1,90]`. **NEWLY VERIFIED ON 2026-12-14:** Direct numerical parity against `service.py` L2CS ResNet50 proves `gaze_logits_0 == fc_yaw_gaze` (`max diff 4.77e-6`) and `gaze_logits_1 == fc_pitch_gaze` (`max diff 4.77e-6`). Local CPU forward ~173.6 ms. MIT license verified (`ai_artifacts/gaze/LICENSE`). |
| Gaze V1 Checkpoint | `ai_artifacts/gaze/checkpoints/L2CSNet_gaze360.pkl` | 91.410 | `8a7f3480d868dd48...` | Archive `.pkl`; runtime uses ONNX or hash-pinned safetensors, never unpickles `.pkl`. |
| Gaze Runtime Safetensors | `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` | 91.337 | `75405bdc01f7086b...` | Existing `backend/data/gaze/service.py` PyTorch runtime asset. |
| **Head Pose V1 Config/Eval** | `ai_artifacts/head_pose/models/metadata.json` | 0.001 | `d547dcfc582c125e...` | 6-point SolvePnP (`[1, 152, 33, 263, 61, 291]`), matches `backend/data/dms/head_pose.py`. 8/8 synthetic tests PASS. `webcam_verified=false`. |
| **Hand Gesture V1 Task** | `ai_artifacts/hand_gesture/models/gesture_recognizer.task` | 7.986 | `97952348cf6a6a49...` | MediaPipe Tasks `GestureRecognizer` (8 classes + 21 landmarks). Verified load & forward on local Windows CPU (`mp 0.10.9`): 47.1 ms first call. |
| Hand Gesture V1 Config/Ref | `ai_artifacts/hand_gesture/config/gesture_config.json` & `reference_source/gesture_engine.py` | 0.006 | `78712a1d...` / `d9c27df2...` | Experimental reference source; requires security/edge-case hardening (no `assert`, monotonic timestamps, hand-ID & lost-hand guards). |
| **Phone V2 Stage 1** | `ai_artifacts/Phone_V2_Stage1/models/best.pt` | 18.311 | `67494fd89a2a7a48...` | YOLOv11s trained 20 epochs at `imgsz=960` on Kaggle (`mAP50=0.629`, `mAP50-95=0.426`, `driver_independent_verified=false`). Untrusted `.pt`; **NOT** auto-loaded into runtime. |
| **Phone V2 Stage 2** | `ai_artifacts/Phone_V2_Stage2/hard_negatives/train/` | 200 pairs | `stage1_best.pt` (`67494fd8...`) | 200 hard-negative images + 200 empty labels (wallet, remote, mouse, power bank, bottle, hand-near-face, normal). Final Stage 2 ONNX model **MISSING** (training in progress on Kaggle). |
| **Phone YOLO V1 Runtime** | `backend/driver_training/models/phone_yolo.onnx` | 11.598 | `09ce78348bd89f38...` | Active optional phone detector (`images [1,3,640,640] -> output0 [1,5,8400]`). |
| Legacy Hand MLP | `backend/driver_training/models/hand_model.pkl` | 0.200 | `f51b742ebef87cf6...` | Optional 63-feature classifier; pickle trust caveat. |
| Legacy Landmark MLP | `backend/driver_training/models/landmark_model.pkl` | 6.150 | `1190dc2a0b22b75e...` | Legacy classifier; not main attention loop. |
| ADAS Road YOLO | `backend/driver_training/models/road_yolo.pt` | 6.246 | `f59b3d833e2ff32e...` | Blocked by default behind `ALLOW_TRUSTED_LOCAL_PT_MODELS=1` + `ADAS_OBJECT_MODEL_SHA256`. |
| Smoking Detector | N/A (`smoking_model.pkl` absent) | — | — | Intentionally disabled / fail-closed. |

---

## 4. Entry Points, Architecture & Contracts

- **Backend Entry Point:** `DiQuaMuaHaa/backend/app.py` (port `8000`, Flask + Flask-SocketIO `threading` mode on Windows).
  - Core REST/Socket API: `backend/data/api/api.py` (auth, enrollment, identity, Telegram webhook/polling, `/health`, `/api/dms/attention`, `/api/adas/process-frame`, `/api/hand/*`, `/api/phone/*`, driving sessions, Socket.IO `phone_frame` / `smoking_frame`).
  - Vision routes: `backend/data/api/vision.py` (`/api/gaze/prepare`, `/api/gaze/estimate`, `/api/vision/status`).
  - Cockpit entry routes: `backend/data/api/cockpit.py` (`/api/driving/entry/challenge`, `/api/driving/entry/verify`, challenge cancel/inspect).
  - DMS core: `backend/data/dms/{attention,config,eye_metrics,mouth_metrics,perclos,head_pose,geometry,eye_state_cnn,yawning_cnn}.py`.
  - Gaze core: `backend/data/gaze/service.py`.
  - ADAS core: `backend/data/adas/{config,pipeline,lane_detector,obstacle_detector,depth_estimator,tracking,risk_analyzer,path_planner,frame_codec}.py`.
- **Frontend Entry Point:** `DiQuaMuaHaa/frontend/demothuattoanpro/src/App.jsx` (React 19 + Vite, HTTPS port `5173`).
  - Routes: `/`, `/login`, `/admin`, `/spam`, `/test1`, `/test2`, `/test3` (`SmartDriverCockpit`), `/test4` (`DectionHand`), `/test5` (`SmartDriverCockpit setupOnly`), `/adas-simulation`, `/dms/admin/enrollment`, `/demo/road-driving` (`RoadDrivingDemo`).
  - Camera pipelines: single shared `cameraSession.js` lease owner in `thucmuctest.jsx` (Cockpit), plus legacy route camera hooks in `dectionhand.jsx` and `face_detect.jsx`.

---

## 5. Defects, Regressions & Technical Gaps Identified in Baseline

1. **No Implemented Central AI Model Registry:** `docs/ai/AI_MODEL_REGISTRY_PROPOSAL.md` is only a proposal; `/health` reports only 5 legacy keys and lacks SHA-256 verification state, promotion gates, latencies, error counts, and `ai_artifacts` inventory.
2. **No Unified Async Inference Pipeline:** Heavy models (`gaze_v1.onnx` / L2CS, `phone_yolo.onnx`) run synchronously inside request/socket handlers using simple non-blocking locks; no bounded latest-frame async worker queue, dropped-frame telemetry, or unified session-scoped cancellation metrics.
3. **L2CS Gaze Not Wired to `gaze_v1.onnx`:** `service.py` requires PyTorch + `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors`, ignoring the verified `ai_artifacts/gaze/models/gaze_v1.onnx` (which has identical outputs `max diff 4.77e-6` and runs via ONNX Runtime without PyTorch).
4. **Prolonged Yawn & HUD State Bugs (Confirmed in Source):**
   - **Frontend HUD Bug (`InCabinHudPanels.jsx:64`):** Checks `mouthState === "YAWN"` instead of backend's `"YAWNING"`, so the Yawning indicator never activates!
   - **Frontend HUD Bug (`InCabinHudPanels.jsx:151,155`):** Reads `attention?.state` instead of `attention?.attention_state`, so the 3rd driver status ring stays stuck on `"STANDBY"`!
   - **Frontend HUD Bug (`InCabinHudPanels.jsx:60`):** Checks `distractionState === "WARNING"` instead of `"SHORT_GLANCE"` and shows an artificial 18% bar during `UNKNOWN`.
   - **Backend Yawn Baseline Drift (`mouth_metrics.py:144`):** Adapts `baseline_mar` up to `< 0.30`; if baseline drifts to `0.26–0.29` while speaking/breathing, `baseline_mar * 2.4` reaches `0.62–0.70`, masking genuine prolonged yawns (`MAR ~0.48–0.58`)! Also lacks repeated-yawn sliding window counter.
5. **Head Pose Missing Tilt & Nodding Candidates:** `head_pose.py` tracks Yaw/Pitch direction but lacks neutral roll calibration, `head_tilt` candidate, and temporal `head_nodding` detection for drowsiness.
6. **Backend Hybrid Risk Fusion & Phone+Gaze+Hand Intelligence Incomplete:** Frontend has `driverStateFusion.js` and `phoneTargetCandidate.js`, but backend lacks a unified evidence-schema `HybridRiskFusionEngine` (with `NORMAL/OBSERVATION/CAUTION/WARNING/CRITICAL/UNKNOWN`, hysteresis, confirmation, recovery, dedup) and a unified `PhoneGazeHandIntelligence` state machine covering all 10 phone scenarios + Stage 2 model readiness adapter.
7. **Hand Gesture V1 Not Integrated & Reference Source Needs Hardening:** `gesture_recognizer.task` and `gesture_engine.py` are unintegrated; `VirtualHandScreen.jsx` only supports 3 demo buttons (`maps`, `music`, `phonecall`) and lacks swipe, thumb confirm/cancel, victory mode switch, activation ring, and full panel navigation (`Dashboard`, `Diagnostics`, `Calibration`, `Reports`, `Simulation`, `Demo Display`).
8. **Duplicate UI & WebGL Context Overhead (`CockpitView.jsx`):**
   - Renders TWO simultaneous `DriverHead3D` WebGL canvases when `toolsOpen` is true (lines 432 and 506).
   - Duplicates the entire camera overlay checkbox strip (lines 394–416 and 491–503).
   - Leaks engineering/research panels into User (`driving`) mode inside `cockpit-tools`, and lacks dedicated ADAS / Road Simulation entry links in `CockpitNavigation.jsx`.
9. **3D Driver Head Missing Smoothing, Axis Debug, Reset & Offscreen Pause:** `DriverHead3D.jsx` snaps directly to raw angles without temporal smoothing, lacks Engineering coordinate axes & orientation reset, and checks only `document.hidden` (not viewport visibility via `IntersectionObserver`).
10. **Adaptive Calibration Wizard Incomplete:** `calibration` view in `CockpitView.jsx` only shows a 2-sentence static card (`v7-studio-guide`) instead of a guided multi-step calibration wizard with quality gates, timeouts, retry/cancel, and unsafe-state blocking.
11. **Unused Orphan Draft Files:** `src/cockpit/EyeStateValidationPanel.jsx`, `eyeValidation.js`, `eyeValidation.css` are unreferenced drafts (recorded for cleanup report; preserved unless explicitly verified safe).
