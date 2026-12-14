# Spec 006 — SafeDrive AI Platform Upgrade (V11)

## Problem Statement

SafeDrive AI has strong foundational modules (auth/enrollment, FaceMesh attention, Eye/Yawning ONNX shadow adapters, L2CS gaze, Three.js 3D head, Virtual Hand screen, ADAS video/road simulation), but suffers from:
1. Fragmented model loading without a central AI Model Registry, promotion gates, or runtime latency/error telemetry.
2. Synchronous heavy-model execution without bounded latest-frame async workers and session-scoped backpressure tracking.
3. Unintegrated `ai_artifacts/` assets (`gaze_v1.onnx`, `gesture_recognizer.task`, `Phone_V2_Stage1` inspection, `Phone_V2_Stage2` readiness) and missing Head Pose tilt/nodding + backend Hybrid Risk Fusion + Phone/Gaze/Hand intelligence.
4. Real UI/detection defects (yawning baseline drift, HUD state-key bugs in `InCabinHudPanels.jsx`, duplicate `DriverHead3D` WebGL contexts and duplicated overlay toolbars in `CockpitView.jsx`, incomplete calibration flow, User vs Engineering mode mixing).

## Non-Negotiable Safety & Preservation Constraints

- Preserve all acceptance criteria from specs `001` through `005` and all 256 backend + 306 frontend passing tests.
- Fail closed: missing, stale, invalid, or unverified observations remain `UNKNOWN`/`UNAVAILABLE`, never `NORMAL` or `SAFE`.
- Promotion gates: unvalidated models (`eye_state_v1`, `yawning_v1`, `gaze_v1_onnx` target mapping, `hand_gesture_v1`, `phone_v2_stage1/2`) stay in `SHADOW`/`DISABLED`/`UNVERIFIED` mode and NEVER gain production alert authority without independent validation.
- No authentication bypass, no real vehicle control, no secret/biometric leakage, no automatic Git push/merge/reset.

## Acceptance Criteria

- **AC-01 (Model Registry):** Central `ModelRegistry` tracks all 14 SafeDrive models with relative paths, SHA-256 status, 8 runtime states, 6 promotion gates, latency mean/P95, error count, flags, and fallback strategy; exposed at `GET /api/dms/models/registry` and summarized in `/health`.
- **AC-02 (Async Pipeline):** Bounded latest-frame `AsyncInferencePipeline` enforces monotonic timestamps, staleness rejection, frame/session isolation, backpressure dropping, and graceful shutdown; exposed at `GET /api/dms/pipeline/metrics`.
- **AC-03 (Unified L2CS Gaze):** Single `GazeEstimationService` supports verified `gaze_v1.onnx` (`out0=yaw`, `out1=pitch` parity proven `<= 1e-5`) and existing safetensors with async execution, MIT license attribution, and no duplicate pipeline.
- **AC-04 (Hybrid Fusion & Drowsiness):** Backend `HybridRiskFusionEngine` produces unified evidence items (`VALID/INVALID/UNKNOWN/STALE/UNAVAILABLE`) and explainable risk states (`NORMAL/OBSERVATION/CAUTION/WARNING/CRITICAL/UNKNOWN`) with hysteresis, confirmation, recovery, and dedup. Yawning baseline drift is capped, repeated yawns & head tilt/nodding are tracked, and prolonged yawns reliably trigger `YAWNING` without duplicate alerts.
- **AC-05 (Phone + Gaze + Hand & Stage 2 Readiness):** `PhoneGazeHandIntelligence` distinguishes all 10 phone/gaze/hand states fail-closed without equating 2D ray intersection to 3D fixation. `PhoneStage2Adapter` + manifest schema + feature flag + `Evaluate-PhoneModels.py` evaluator (including 200 hard-negative FP evaluation) are ready for Stage 2 ONNX drop-in.
- **AC-06 (Hand Gesture V1 & Virtual Controls):** Reviewed `HandGestureEngine` supports `Open_Palm`, `Closed_Fist`, `Pointing_Up`, `Thumb_Up`, `Thumb_Down`, `Victory`, `Pinch_Click/Release`, `Swipe_Left/Right`, hold, cooldown, release-required, hand identity, lost-hand timeout, stale rejection, and `PARKED_DEMO`/`SIMULATION` context guard. Frontend `VirtualHandScreen` includes full navigation targets, progress ring, cooldown/lost-hand states, and mouse/keyboard alternatives.
- **AC-07 (3D Driver Head):** Single active `DriverHead3D` instance with smooth orientation interpolation, eye/mouth/gaze sync, `NO FACE` state, orientation reset, Engineering coordinate axes, and `IntersectionObserver` + `document.hidden` pause.
- **AC-08 (Adaptive Calibration):** Guided multi-step `CalibrationWizard` with quality gates, progress, timeout, retry, cancel, recalibrate, and automatic blocking during DROWSY/DISTRACTED/HIGH_RISK.
- **AC-09 (Cockpit UI/UX & ADAS Integration):** Fixed `InCabinHudPanels` bugs, eliminated duplicate WebGL/overlay strips, clean User Mode vs Engineering Mode separation (with live Model Registry & Async Pipeline diagnostics in Engineering Mode), ADAS/Road Simulation links in cockpit navigation, zero horizontal overflow across `1366×768`, `1440×900`, `1920×1080`.
- **AC-10 (Verification & Docs):** All backend, frontend, AI-edge-case tests, lint, production build, local CPU benchmarks, real browser E2E screenshots, and all 10 deliverables + updated `README.md` completed.
