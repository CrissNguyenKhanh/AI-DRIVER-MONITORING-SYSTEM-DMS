# SafeDrive AI — AI Model Evaluation & Parity Report

**Date:** 2026-12-14 (Asia/Bangkok)
**Hardware:** Local Windows laptop CPU (Python `3.11.9`, ONNX Runtime `1.19.2`, OpenCV `4.11.0`, MediaPipe `0.10.9`, PyTorch + safetensors)

---

## 1. L2CS-Net Gaze V1 ONNX Parity Verification (NEW PROOF)

Before this upgrade, `ai_artifacts/gaze/models/metadata.json` listed `angle_contract_verified: false` and `preprocessing_verified: false`.

We executed a direct tensor-by-tensor parity probe comparing `ai_artifacts/gaze/models/gaze_v1.onnx` against the reviewed PyTorch network (`backend/data/gaze/service.py` + `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors`) on an identical random `(1, 3, 448, 448)` float32 input:

| Tensor Pair | Max Absolute Difference | Conclusion |
| --- | ---: | --- |
| `gaze_logits_0` vs `fc_yaw_gaze` | **`4.768e-06`** | **EXACT FP32 PARITY → `gaze_logits_0` is YAW (horizontal)** |
| `gaze_logits_1` vs `fc_pitch_gaze` | **`4.768e-06`** | **EXACT FP32 PARITY → `gaze_logits_1` is PITCH (vertical)** |
| `gaze_logits_0` vs `fc_pitch_gaze` | `15.114` | Distinct heads confirmed |
| `gaze_logits_1` vs `fc_yaw_gaze` | `15.114` | Distinct heads confirmed |

- **Angle Decoding Contract:** 90 bins, `softmax(logits) @ arange(90) * 4.0 - 180.0` (degrees).
- **Camera Coordinate System:** `camera_x_right_y_down_forward_negative_z` (`gaze_vector(yaw, pitch)` unit vector verified by `test_dms_v62.py`).
- **License Verified:** MIT License (`DiQuaMuaHaa/ai_artifacts/gaze/LICENSE`, Copyright 2022 Ahmed Abdelrahman).
- **Remaining Gate:** Personal webcam angular calibration accuracy and phone target association remain `LIVE_VALIDATED: PENDING` (`target_validated: False`).

---

## 2. Phone Detection V1 ONNX — 200-Image Hard Negative False Positive Benchmark (NEW EVIDENCE)

Evaluated `DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx` (`640×640`, `conf=0.40`, `iou=0.50`, 2 CPU threads) using `scripts/Evaluate-PhoneModels.py` on all 200 phone-free hard negative images in `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/hard_negatives/train/images/`:

| Category | Images | False Positive Images | False Positive Rate | Total FP Boxes |
| --- | ---: | ---: | ---: | ---: |
| `mouse` | 100 | 36 | **36.0%** | 36 |
| `wallet` | 100 | 38 | **38.0%** | 38 |
| **Total** | **200** | **74** | **37.0%** | **74** |

- **Mean / P95 CPU Inference Latency on Real Hard-Negative Images:** **135.37 ms / 235.99 ms**.
- **Architectural Implication:** A 37.0% false positive rate on wallets and computer mice proves quantitatively why:
  1. Phone detection alone MUST NEVER trigger a distraction warning.
  2. `PhoneGazeHandIntelligence` stays shadow-only (`alert_authorized=False`) and requires hand + gaze/head temporal evidence.
  3. **Phone V2 Stage 2** retraining with these 200 hard negatives (plus holdout negatives) is essential before promoting a V2 phone detector.

---

## 3. Summary Across All 7 Asset Groups

| Component | Offline / Reported Metrics | Local Technical Verification (2026-12-14) | Independent / Live Webcam Status | Promotion Gate |
| --- | --- | --- | --- | --- |
| **Eye State V1** | 217/218 (99.54%), closed 109/109, open 108/109 | ONNX hash, contract & CPU forward PASS (mean 1.88 ms, P95 3.07 ms) | Subject-independent & webcam **PENDING** | `INTEGRATED_SHADOW` |
| **Yawning V1** | 342/346 (98.84%), yawn recall 99.45% | ONNX hash, contract & CPU forward PASS (mean 3.77 ms, P95 5.84 ms); **BlazeFace `.tflite` MISSING** | Live ROI **BLOCKED**; webcam **PENDING** | `INTEGRATED_SHADOW` |
| **Gaze V1 (L2CS ONNX)** | Kaggle CPU 262 ms, PyTorch parity 8.58e-6 | Direct parity vs safetensors **PASS (`4.77e-6`)**; local CPU mean 224.87 ms, P95 277.96 ms | Webcam calibration & target mapping **PENDING** | `INTEGRATED_SHADOW` |
| **Head Pose V1** | 8/8 synthetic PASS, 0.12 ms Kaggle | 8/8 + V11 nodding/tilt tests PASS; local CPU mean 0.42 ms, P95 0.58 ms | Real webcam angle thresholds **PENDING** | `TECHNICAL_VALIDATED` |
| **Hand Gesture V1** | Kaggle no-hand 21.13 ms | `gesture_recognizer.task` loads & runs on Windows CPU (mean 23.88 ms, P95 26.47 ms); hardened engine tested | Real hand & false-trigger rate **PENDING** | `INTEGRATED_SHADOW` |
| **Phone V2 Stage 1** | YOLOv11s 20 ep @ 960 (`mAP50=0.629`, `mAP50-95=0.426`) | Inspected `args.yaml`, `results.csv`, `training_config_v2.json`; `.pt` NOT auto-loaded | `driver_independent_verified=false` | `ARTIFACT_AVAILABLE` |
| **Phone V2 Stage 2** | Training in progress on Kaggle (200 hard negatives) | `PhoneStage2Adapter`, manifest validator, `Evaluate-PhoneModels.py` tested | Final ONNX **MISSING (Training on Kaggle)** | `ARTIFACT_AVAILABLE` |
