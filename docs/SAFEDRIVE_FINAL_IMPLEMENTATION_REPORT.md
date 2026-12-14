# SafeDrive AI — Final System Upgrade Implementation Report (V11)

**Date:** 2026-12-14 (Asia/Bangkok)
**Workspace:** `D:/mirofish/dms-master-v3/`
**Branch:** `feat/safedrive-ai-v9-evidence`
**Specification:** `specs/006-safedrive-ai-platform-upgrade/`

---

## 1. Executive Summary & Release Readiness

**Release Readiness Decision:** **CONDITIONAL GO** (Ready for stationary consented local laptop deployment & demo once local MySQL is started; **NO-GO** for unsupervised road/production alert promotion of shadow CNN/Gaze/Phone V2 models until live webcam & independent grouped evaluations complete).

**Evidence Basis:**
- **275 backend tests** (274 PASS, 1 optional SKIP, 0 FAIL).
- **308 frontend tests** (308 PASS, 0 FAIL).
- **ESLint:** 0 errors; **Production Vite Build:** PASS (2.99s).
- **L2CS-Net ONNX parity proven mathematically** (`max diff 4.77e-6` vs safetensors; `out0=yaw`, `out1=pitch`).
- **Real CPU latency benchmarks** measured across all 6 inference modules + **200-image hard-negative FP baseline** (`37.0%` FP on V1 phone ONNX).
- **Real Browser E2E screenshots** captured at `1440×900` and `1366×768` with 0 console errors and 0 horizontal overflow.
- **Conditions remaining:** (1) Start local XAMPP MySQL service (currently stopped -> code 2003); (2) Complete stationary physical webcam checklist; (3) Supply missing `blaze_face_short_range.tflite` + SHA-256 for Yawning V1 live ROI; (4) Drop in Kaggle Phone V2 Stage 2 ONNX once training completes.

---

## 2. Architecture Before vs. After

| Area | Before (Baseline) | After (SafeDrive AI V11) |
| --- | --- | --- |
| **Model Management** | Scattered loaders in `api.py`/`service.py`; registry only a proposal doc | Implemented `CentralModelRegistry` (`model_registry.py`) managing 14 models with 8 states, 6 promotion gates, relative paths, SHA-256 verification, mean/P95 latency, error count, exposed at `/api/dms/models/registry` & Engineering UI |
| **Inference Concurrency** | Synchronous request locks without queue/drop telemetry | Implemented `AsyncInferencePipeline` & `LatestFrameWorker` (`async_pipeline.py`) with capacity-1 latest-frame slot, staleness & session-ID isolation, backpressure counters, graceful shutdown, exposed at `/api/dms/pipeline/metrics` |
| **Gaze L2CS-Net** | Required PyTorch + `.runtime` safetensors only; `gaze_v1.onnx` unverified | Single unified `GazeEstimationService` supporting verified `gaze_v1.onnx` (ONNX Runtime, `out0=yaw`, `out1=pitch` proven `4.77e-6`) + safetensors fallback |
| **Drowsiness & Head Pose** | MAR baseline could drift up to `0.29` masking yawns; no head nodding/tilt; HUD checked `"YAWN"` & `attention.state` | Capped `max_baseline_mar=0.22`, added repeated-yawn sliding window, neutral roll calibration, `head_tilt` & `HeadNodDetector`, fixed all 3 HUD bugs in `InCabinHudPanels.jsx` |
| **Hybrid Risk Fusion** | Frontend-only diagnostic state; no unified backend evidence schema | Backend `HybridRiskFusionEngine` (`hybrid_fusion.py`) with `EvidenceItem` (`VALID/INVALID/UNKNOWN/STALE/UNAVAILABLE`), 6 risk states, hysteresis recovery, dedup, strict shadow isolation |
| **Phone + Gaze + Hand** | Basic visibility + experimental 2D candidate; no Stage 2 readiness | `PhoneGazeHandIntelligence` (10 scenarios, explicit 2D≠3D uncertainty), `PhoneStage2Adapter` + manifest schema + `Evaluate-PhoneModels.py` hard-negative evaluator |
| **Hand Gesture & 3D Head** | Unreviewed `gesture_engine.py`; 3-button virtual menu; 2 duplicate WebGL contexts | Hardened `HandGestureEngine` + `MediaPipeGestureTaskAdapter`; upgraded `VirtualHandScreen` (SVG progress ring, swipe, cooldown, full cockpit navigation, mouse/keyboard parity); single smoothed `DriverHead3D` with reset, XYZ axes, `IntersectionObserver` pause |
| **Calibration & Cockpit UX** | 2-line static calibration box; duplicated overlay strip; Engineering clutter visible in User Mode | Guided 5-step `CalibrationWizard` with quality gates & unsafe-state blocking; clean User Mode vs Engineering Mode separation; direct ADAS Sim & Road Sim cockpit navigation |

---

## 3. Startup Instructions

1. Ensure local **XAMPP MySQL** is running on `127.0.0.1:3306` (database `diquamuaha`).
2. Verify preflight (read-only):
   ```powershell
   $dmsPython = 'D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython -NoExternalIntegrations -CheckOnly
   ```
3. Start Backend (`:8000`) + Frontend (`https://127.0.0.1:5173`):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython -NoExternalIntegrations
   ```
4. Stop cleanly:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
   ```
5. Manual webcam verification: follow [SAFEDRIVE_UI_UX_GUIDE.md](product/SAFEDRIVE_UI_UX_GUIDE.md).
