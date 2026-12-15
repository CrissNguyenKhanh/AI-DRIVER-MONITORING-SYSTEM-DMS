# SafeDrive AI — AI Runtime Validation (All 6 Model Groups)

Live runtime probe results collected on `http://127.0.0.1:8000` (`D:\python\python.exe`, Windows CPU, `2026-12-15`) via `GET /api/dms/models/registry` and `POST /api/dms/test-center/probe` (synthetic/fixture probe inputs — NOT physical webcam accuracy!).

---

## 1. Central Model Registry Live Snapshot

- **Total Registry Entries:** `14` (`ready: 1`, `shadow: 4`, `disabled: 8`, `unverified: 1`, `missing: 0`, `degraded_or_error: 0`).
- **Yawning BlazeFace ROI:** `ready = True` (Official MediaPipe Tasks `blaze_face_short_range.tflite` recovered; `BLAZEFACE_ASSET_MISSING` resolved).
- **Phone Active Selection (Cold Start after `BUG-002` fix):** `selected = v1_onnx` (fail-closed if `DISABLE_PHONE_YOLO=1` or ONNX artifact absent).

---

## 2. Six AI Model Groups — Live Probe Measurements

| Model Group | Probe Target | HTTP | Runtime Status | Validation Status | Inference Latency | Alert Authorized | Error Reason |
|---|---|---|---|---|---|---|---|
| **1. Eye State** | `eye_state` (MobileNetV3 96×96) | 200 | `SHADOW` | `OFFLINE_REPORTED` | `5.31 ms` | `false` | `null` |
| **2. Yawning** | `yawning` (BlazeFace + MobileNetV3 224×224) | 200 | `DISABLED` (flag off, probe OK) | `TECHNICAL_VALIDATED_REAL_IMAGES` | `4.18 ms` | `false` | `null` |
| **3. Gaze** | `gaze` (L2CS-Net ONNX 448×448) | 200 | `SHADOW` | `TECHNICAL_PARITY_VERIFIED` | `276.45 ms` | `false` | `null` |
| **4. Head Pose** | `head_pose` (MediaPipe + SolvePnP) | 200 | `READY` | `SYNTHETIC_ONLY` | `0.72 ms` | `false` | `null` |
| **5. Hand Gesture** | `hand_gesture` (MediaPipe `.task` + Guard) | 200 | `SHADOW` | `TECHNICAL_VALIDATED` | `26.27 ms` | `false` | `null` |
| **6a. Phone V1** | `phone` (`v1_onnx`, 640×640) | 200 | `SHADOW` | `INDEPENDENT_PENDING` | `257.70 ms` | `false` | `null` |
| **6b. Phone V2 Stage 1** | `phone` (`v2_stage1`, YOLO11s 960×960) | 200 | `SHADOW` | `TECHNICAL_PARITY_VERIFIED` | `1573.57 ms` (cold) | `false` | `null` |
| **6c. Phone V2 Stage 2** | `phone` (`v2_stage2`, YOLO11s 960×960, 30 ep) | 200 | `SHADOW` | `TECHNICAL_PARITY_VERIFIED` | `948.70 ms` (cold) | `false` | `null` |

---

## 3. Evidence Classification & Strict Non-Claims

- **Fixture / Synthetic Probe PASS != Real-World Accuracy:** The latencies and `HTTP 200` / `error_reason=null` results above confirm that ONNX Runtime, MediaPipe Tasks, BlazeFace ROI, and SolvePnP execute cleanly end-to-end on this Windows laptop without crashing or leaking alert authority (`alert_authorized=false` on every probe).
- **Phone V2 Stage 2 Promotion Gate:** Remains `SHADOW_ONLY`. Training-set fit (`0% FP` on 200 training hard negatives) is NOT independent generalization; independent holdout evaluation and live webcam lookalike tests (wallet, mouse, remote, bare hand) remain **PENDING**.
- **Smoking Detection:** Remains intentionally fail-closed (`DISABLED`).
