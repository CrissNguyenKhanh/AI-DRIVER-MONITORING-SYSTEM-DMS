# SafeDrive AI — Central AI Model Promotion Matrix (V13)

- **Date:** 2026-12-15
- **Source of Truth:** `DiQuaMuaHaa/backend/data/dms/model_registry.py` (`build_default_registry()`)
- **Registry Summary (Default Startup Config):** `14` total models — `1 READY`, `4 SHADOW`, `8 DISABLED`, `0 MISSING`, `1 UNVERIFIED`, `0 DEGRADED/ERROR`.
- **Promotion Gates:** `ARTIFACT_AVAILABLE` → `TECHNICAL_VALIDATED` → `INTEGRATED_SHADOW` → `OFFLINE_EVALUATED` → `LIVE_VALIDATED` → `APPROVED_FOR_ACTIVATION`.

> [!IMPORTANT]
> **Shadow Testing vs Official Alert Authority:** Enabling a model in **AI Engineering Test Center** (`POST /api/dms/test-center/probe`) or shadow mode allows real inference inspection, latency measurement, and side-by-side comparison against the geometric baseline (`EAR/PERCLOS`, `MAR`, `SolvePnP`). It **NEVER** grants official safety-alert authority (`alert_activation_allowed: false` until `APPROVED_FOR_ACTIVATION`).

---

## 1. Complete Model Registry & Promotion Status Matrix (14 Models)

| # | `model_id` | Type | Version | Artifact Present | Default Load Status | Promotion Gate | Alert Auth (`allowed`) | Feature Flag(s) | Fallback Strategy | Exact Blocker / Reason Not Promoted |
|---|---|---|---|---:|---|---|---:|---|---|---|
| 1 | `head_pose_pnp_v1` | `head_pose` | `1.0.0` | Yes (`1.1 KiB` meta) | **`READY`** | `TECHNICAL_VALIDATED` | Baseline geometric (`false` for new ML gate) | Default ON | `POSE_UNKNOWN` | 8/8 synthetic geometry tests PASS; live webcam angle thresholds remain provisional until physical webcam sign-off. |
| 2 | `eye_state_v1` | `eye_state` | `1.0.0` | Yes (`5.81 MiB` ONNX) | **`DISABLED`** | `INTEGRATED_SHADOW` | **`false`** | `EYE_STATE_CNN_ENABLED=0` | `EAR_PERCLOS_BASELINE` | Offline 217/218 (`99.54%`) reported; subject-independent holdout & live webcam validation pending. |
| 3 | `yawning_v1` | `yawning` | `1.0.0` | Yes (`5.81 MiB` ONNX + `224 KiB` BlazeFace) | **`DISABLED`** | `INTEGRATED_SHADOW` | **`false`** | `YAWNING_CNN_ENABLED=0`, `YAWNING_CNN_DETECTOR_SHA256` | `MAR_YAWN_TRACKER` | Official Google MediaPipe Tasks `blaze_face_short_range.tflite` recovered (`b4578f35...`) & verified `15/15` on real faces + `2,376` soak runs; original Kaggle detector hash unarchived, subject-independent webcam yawn/talk/speech validation pending. |
| 4 | `gaze_v1_onnx` | `gaze` | `1.0.0` | Yes (`91.01 MiB` ONNX) | **`SHADOW`** | `INTEGRATED_SHADOW` | **`false`** | `DMS_GAZE_ENABLED=1`, `DMS_GAZE_BACKEND=onnx` | `GAZE_UNKNOWN_HEAD_POSE_BASELINE` | ONNX↔safetensors parity verified (`max_diff=4.77e-6`); 3D target mapping / phone fixation & webcam calibration validation remain unvalidated. |
| 5 | `gaze_l2cs_safetensors` | `gaze` | `1.0.0` | Yes (`91.34 MiB`) | **`SHADOW`** | `INTEGRATED_SHADOW` | **`false`** | `DMS_GAZE_ENABLED=1` (fallback) | `GAZE_V1_ONNX_OR_UNKNOWN` | Fallback PyTorch backend inside unified `GazeEstimationService`; target mapping unvalidated. |
| 6 | `hand_gesture_v1` | `hand_gesture` | `1.0.0` | Yes (`7.99 MiB` `.task`) | **`DISABLED`** | `INTEGRATED_SHADOW` | **`false`** | `HAND_GESTURE_TASK_ENABLED=0` | `HAND_CONTROL_DISABLED_MOUSE_KEYBOARD` | Server-verified `PARKED_DEMO`/`SIMULATION` UI control only; never controls real vehicle or dismisses safety alerts; live webcam hand-tracking validation pending. |
| 7 | `phone_yolo_v1_onnx` | `phone_detection` | `1.0.0` | Yes (`11.60 MiB` ONNX) | **`SHADOW`** | `INTEGRATED_SHADOW` | **`false`** | `DISABLE_PHONE_YOLO=0` (`DMS_PHONE_MODEL_SELECT=v1_onnx`) | `MODEL_UNAVAILABLE` | Active visibility detector (`149 ms` mean, `5.5%` FP @0.70 on 200 unseen mouse/wallet images). Visibility alone never authorizes distraction alerts; 3D fixation unverified. |
| 8 | `phone_v2_stage1` | `phone_detection` | `2.0.0-stage1` | Yes (`36.34 MiB` ONNX) | **`DISABLED`** | `INTEGRATED_SHADOW` | **`false`** | `PHONE_V2_STAGE1_ENABLED=0`, `PHONE_V2_STAGE1_SHA256` | `PHONE_YOLO_V1_ONNX` | Exported from verified Stage 1 YOLO11s (`67494fd8...`) with 100% NMS parity; **disqualified from active alerting** due to `44.0%–55.5%` unseen mouse/wallet FP rate (`67–75%` on mice) and `1,113 ms` CPU latency at 960×960. |
| 9 | `phone_v2_stage2` | `phone_detection` | `2.0.0-stage2` | Yes (`36.34 MiB` ONNX) | **`DISABLED`** | `INTEGRATED_SHADOW` | **`false`** | `PHONE_V2_STAGE2_ENABLED=0`, `PHONE_V2_STAGE2_SHA256` | `PHONE_YOLO_V1_ONNX` | Authentic 30-epoch YOLO11s ONNX (`15af4440...` / `7481aca3...`, parity PASS, `0.0%` training-fit FP). Remains shadow until independent holdout (`FP <= 5%`, recall `>= V1`), laptop CPU P95 (`1,239 ms` @960 / `700 ms` @640 vs `<=400 ms`), and live webcam sign-off. |
| 10 | `hand_mlp_legacy` | `hand_gesture` | `0.9.0-legacy` | Yes (`204.5 KiB` `.pkl`) | **`SHADOW`** | `INTEGRATED_SHADOW` | **`false`** | `DISABLE_HAND_DETECT=0` | `HAND_CONTROL_DISABLED` | Legacy 63-feature sklearn classifier; trusted local pickle only; independent evaluation pending. |
| 11 | `landmark_mlp_legacy` | `landmark_legacy` | `0.9.0-legacy` | Yes (`6.15 MiB` `.pkl`) | **`UNVERIFIED`** | `ARTIFACT_AVAILABLE` | **`false`** | Default ON (lazy unused) | `EAR_MAR_PNP_ATTENTION` | Legacy classifier not used by primary cockpit fatigue engine; independent evaluation pending. |
| 12 | `smoking_detector` | `smoking` | `0.0.0` | No | **`DISABLED`** | `ARTIFACT_AVAILABLE` | **`false`** | `DISABLE_SMOKING_DETECT=1` | `DISABLED_FAIL_CLOSED` | Intentionally fail-closed; no validated visual ROI smoking model exists (landmark-only produces false positives). |
| 13 | `adas_road_object_detector` | `adas_object` | `1.0.0` | Yes (`6.25 MiB` `.pt`) | **`DISABLED`** | `ARTIFACT_AVAILABLE` | **`false`** | `ALLOW_TRUSTED_LOCAL_PT_MODELS=0` | `ADAS_RISK_UNCERTAIN_LANE_ONLY` | Requires explicit trust + SHA-256 pin; ADAS simulation visualization only, no real vehicle control. |
| 14 | `adas_depth_estimator` | `adas_depth` | `1.0.0` | Yes (`94.58 MiB` safetensors) | **`DISABLED`** | `ARTIFACT_AVAILABLE` | **`false`** | `ADAS_DEPTH_ENABLED=0` | `DISTANCE_UNKNOWN` | Relative monocular depth only; never calibrated metric distance or physical TTC. |

---

## 2. Cryptographic Integrity Pins (SHA-256)

| Artifact | Path | Verified SHA-256 |
|---|---|---|
| Eye State V1 ONNX | `DiQuaMuaHaa/ai_artifacts/models/eye_state_v1.onnx` | `94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9` |
| Yawning V1 ONNX | `DiQuaMuaHaa/ai_artifacts/yawning/models/yawning_v1.onnx` | `ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6` |
| Yawning BlazeFace ROI (Recovered Official) | `DiQuaMuaHaa/ai_artifacts/yawning/models/blaze_face_short_range.tflite` | `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f` |
| Gaze L2CS-Net V1 ONNX | `DiQuaMuaHaa/ai_artifacts/gaze/models/gaze_v1.onnx` | `4d057f1d4c635a7707dc2adc4963c60337027e6e5845414d015e92843a5a5862` |
| Gaze L2CS-Net Safetensors | `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` | `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e` |
| Hand Gesture MediaPipe Task | `DiQuaMuaHaa/ai_artifacts/hand_gesture/models/gesture_recognizer.task` | `97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482` |
| Phone YOLO V1 ONNX | `DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx` | `09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d` |
| Phone V2 Stage 1 ONNX (960) | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/phone_v2_stage1.onnx` | `e90360d5cbb87bf592f33f3182ed9b25529abdb8c6a93928d3008a8907172f03` |
| Phone V2 Stage 1 Checkpoint (Blocked for Stage 2) | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/best.pt` | `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d` |
| Phone V2 Stage 2 Checkpoint (Authentic 30-Epoch) | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/best.pt` | `15af4440dd2cd307fd3e10a6eb5b442b5bb1663574df8d35e3ea78c5744ba5d7` |
| Phone V2 Stage 2 ONNX (960 Reference) | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx` | `7481aca36d0071b4e98913fa656b01326ba2b866434f7e91dd6f59a26f89f061` |
| Phone V2 Stage 2 ONNX (640 Experimental) | `.runtime/phone_v2_stage2_640.onnx` | `656733c950d22e33d2b57fa8d3c632157c66f2b390555151ab180996a0741469` |
| ADAS Depth Estimator | `DiQuaMuaHaa/backend/driver_training/models/depth_outdoor_small/model.safetensors` | `ad065c77a7421ca55159a1f0db9433397a607690f2d76bb8a6fc54b1be7a3124` |
