# Implementation Plan — Spec 006 (SafeDrive AI Platform Upgrade)

1. **Baseline & Safety Snapshot (Phase 0):** Inventory repository, verify all `ai_artifacts/` hashes and contracts (including L2CS ONNX vs safetensors parity and MediaPipe `GestureRecognizer` probe), run baseline suites, write `docs/audit/SAFEDRIVE_SYSTEM_BASELINE.md`, snapshot touched files to `.runtime/safedrive-v11-pre/`.
2. **Backend Core Infrastructure (Phases 1–2):**
   - Create `backend/data/dms/model_registry.py` and register all 14 models with manifest verification, runtime stats, and promotion gates.
   - Create `backend/data/dms/async_pipeline.py` with bounded latest-frame workers, session isolation, staleness checks, and graceful shutdown.
   - Wire `/api/dms/models/registry`, `/api/dms/pipeline/metrics`, and additive `/health` summary in `api.py` / `vision.py`.
3. **Backend AI Intelligence Upgrades (Phases 3–5, 7):**
   - Upgrade `backend/data/gaze/service.py` to unify `gaze_v1.onnx` (ONNX Runtime) and safetensors in one pipeline with async support.
   - Upgrade `backend/data/dms/head_pose.py` (neutral roll, tilt candidate, `HeadNodDetector`) and `mouth_metrics.py` (baseline drift cap + repeated yawn window) and attach to `attention.py`.
   - Create `backend/data/dms/hybrid_fusion.py` (`EvidenceItem`, `HybridRiskFusionEngine`), `phone_intelligence.py` (10-scenario Phone+Gaze+Hand state machine), `phone_stage2.py` (Stage 2 manifest/adapter/selector), and `hand_gesture_v1.py` (reviewed MediaPipe Task + Pinch/Swipe/Guard engine).
   - Expose additive `/api/dms/hand/gesture` and `hybrid_fusion` / `phone_intelligence` telemetry while keeping legacy alert contracts 100% intact.
4. **Frontend Cockpit, Calibration, 3D Head & Hand Controls (Phases 6–12):**
   - Fix `InCabinHudPanels.jsx` (`YAWNING`, `attention_state`, `SHORT_GLANCE`/UNKNOWN).
   - Upgrade `DriverHead3D.jsx` (smoothing, axes toggle, reset, `IntersectionObserver`).
   - Upgrade `virtualHand.js`, `VirtualHandScreen.jsx`, `HandControlPanel.jsx` (full gestures, panel routes, ring/cooldown/lost-hand, keyboard/mouse parity).
   - Create `CalibrationWizard.jsx` (multi-step quality-gated calibration) and `ModelRegistryPanel.jsx` (Engineering Mode registry & async pipeline dashboard).
   - Refactor `CockpitView.jsx`, `CockpitNavigation.jsx`, `V7Workspace.jsx`, `cockpit.css`, `v7.css` to eliminate duplicate overlays/WebGL contexts, cleanly separate User vs Engineering mode, add ADAS/Road Simulation navigation, and guarantee clean desktop responsiveness (`1366×768`, `1440×900`, `1920×1080`).
5. **Testing, Benchmarks, Browser E2E & Deliverables (Phases 13–16):**
   - Add comprehensive backend AI-edge-case tests (`test_safedrive_v11_platform.py`) and frontend unit tests (`tests/safedriveV11.test.js`).
   - Run real local CPU latency benchmarks across all ONNX/SolvePnP/MediaPipe models and hard-negative FP evaluation (`scripts/Evaluate-PhoneModels.py`).
   - Run full backend tests, frontend tests, ESLint, Vite production build, and live Browser E2E visual verification with real screenshots at desktop resolutions.
   - Write all 10 required documentation deliverables and update `README.md`.
