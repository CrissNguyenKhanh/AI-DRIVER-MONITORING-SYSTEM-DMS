# SafeDrive AI — Complete AI Model Inventory

**Measured Date:** 2026-12-14 (Asia/Bangkok)
**Scope:** `DiQuaMuaHaa/ai_artifacts/`, `DiQuaMuaHaa/backend/driver_training/models/`, `.runtime/models/`

| Model ID | Version | Relative Path | Size (MB) | SHA-256 (Verified Local Bytes) | Runtime Provider | Default Flag | Promotion Gate | Fallback |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `eye_state_v1` | `1.0.0` | `DiQuaMuaHaa/ai_artifacts/models/eye_state_v1.onnx` | 5.807 | `94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9` | `onnxruntime_cpu` | `EYE_STATE_CNN_ENABLED=0` | `INTEGRATED_SHADOW` | `EAR_PERCLOS_BASELINE` |
| `yawning_v1` | `1.0.0` | `DiQuaMuaHaa/ai_artifacts/yawning/models/yawning_v1.onnx` | 5.807 | `ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6` | `onnxruntime_cpu` | `YAWNING_CNN_ENABLED=0` | `INTEGRATED_SHADOW` | `MAR_YAWN_TRACKER` (BlazeFace asset missing) |
| `gaze_v1_onnx` | `1.0.0` | `DiQuaMuaHaa/ai_artifacts/gaze/models/gaze_v1.onnx` | 91.005 | `4d057f1d4c635a7707dc2adc4963c60337027e6e5845414d015e92843a5a5862` | `onnxruntime_cpu` | `DMS_GAZE_ENABLED=1`, `DMS_GAZE_BACKEND=auto` | `INTEGRATED_SHADOW` | `GAZE_UNKNOWN_HEAD_POSE_BASELINE` |
| `gaze_l2cs_safetensors` | `1.0.0` | `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` | 91.337 | `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e` | `pytorch_safetensors` | `DMS_GAZE_BACKEND=safetensors` | `INTEGRATED_SHADOW` | `GAZE_V1_ONNX_OR_UNKNOWN` |
| `head_pose_pnp_v1` | `1.0.0` | `DiQuaMuaHaa/ai_artifacts/head_pose/models/metadata.json` | 0.001 | `d547dcfc582c125e...` | `opencv_solvepnp` | Always active | `TECHNICAL_VALIDATED` | `POSE_UNKNOWN` |
| `hand_gesture_v1` | `1.0.0` | `DiQuaMuaHaa/ai_artifacts/hand_gesture/models/gesture_recognizer.task` | 7.986 | `97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482` | `mediapipe_tasks` | `HAND_GESTURE_TASK_ENABLED=0` | `INTEGRATED_SHADOW` | `HAND_CONTROL_DISABLED_MOUSE_KEYBOARD` |
| `phone_yolo_v1_onnx` | `1.0.0` | `DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx` | 11.598 | `09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d` | `onnxruntime_cpu` | `DISABLE_PHONE_YOLO=0` | `INTEGRATED_SHADOW` | `MODEL_UNAVAILABLE` |
| `phone_v2_stage1` | `2.0.0-stage1` | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/best.pt` | 18.311 | `67494fd89a2a7a48...` | `ultralytics_pt` | Blocked (`UNVERIFIED`) | `ARTIFACT_AVAILABLE` | `PHONE_YOLO_V1_ONNX` |
| `phone_v2_stage2` | `2.0.0-stage2` | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx` | — | Pending Kaggle export (`PHONE_V2_STAGE2_SHA256`) | `onnxruntime_cpu` | `PHONE_V2_STAGE2_ENABLED=0` | `ARTIFACT_AVAILABLE` | `PHONE_YOLO_V1_ONNX` |
| `hand_mlp_legacy` | `0.9.0-legacy` | `DiQuaMuaHaa/backend/driver_training/models/hand_model.pkl` | 0.200 | `f51b742ebef87cf6abba977ff8df98600300702a4852977c400d8f2ebcdd305d` | `sklearn_pickle` | `DISABLE_HAND_DETECT=0` | `INTEGRATED_SHADOW` | `HAND_CONTROL_DISABLED` |
| `landmark_mlp_legacy` | `0.9.0-legacy` | `DiQuaMuaHaa/backend/driver_training/models/landmark_model.pkl` | 6.150 | `1190dc2a0b22b75ec2e9780adf5a3427c6f1bf12158b4eb00c720f9fa1b8b6d5` | `sklearn_pickle` | Lazy legacy route only | `ARTIFACT_AVAILABLE` | `EAR_MAR_PNP_ATTENTION` |
| `smoking_detector` | `0.0.0` | `DiQuaMuaHaa/backend/driver_training/models/smoking_model.pkl` | — | Absent | `unavailable` | `DISABLE_SMOKING_DETECT=1` | `ARTIFACT_AVAILABLE` | `DISABLED_FAIL_CLOSED` |
| `adas_road_object_detector` | `1.0.0` | `DiQuaMuaHaa/backend/driver_training/models/road_yolo.pt` | 6.246 | `f59b3d833e2ff32e194b5bb8e08d211dc7c5bdf144b90d2c8412c47ccfc83b36` | `ultralytics_pt` | `ALLOW_TRUSTED_LOCAL_PT_MODELS=0` | `ARTIFACT_AVAILABLE` | `ADAS_RISK_UNCERTAIN_LANE_ONLY` |
| `adas_depth_estimator` | `1.0.0` | `DiQuaMuaHaa/backend/driver_training/models/depth_outdoor_small/model.safetensors` | 94.579 | `ad065c77a7421ca55159a1f0db9433397a607690f2d76bb8a6fc54b1be7a3124` | `pytorch_safetensors` | `ADAS_DEPTH_ENABLED=0` | `ARTIFACT_AVAILABLE` | `DISTANCE_UNKNOWN` |

### Non-Runtime Training Archives Preserved Under `DiQuaMuaHaa/ai_artifacts/`
- `checkpoints/best_model_v1.pth` (5.927 MB — Eye State PyTorch checkpoint, not loaded at runtime)
- `yawning/checkpoints/best_model_v1.pth` (5.928 MB — Yawning PyTorch checkpoint, not loaded at runtime)
- `gaze/checkpoints/L2CSNet_gaze360.pkl` (91.410 MB — L2CS PyTorch pickle archive, MIT license, not unpickled at runtime)
- `Phone_V2_Stage1/backups/{best_latest,resume_latest}.pt` (90.486 MB each — Kaggle resume checkpoints)
- `Phone_V2_Stage2/{stage1_best.pt, SafeDrive_Phone_V2_Stage2_Input.zip, SafeDrive_Phone_V2_Stage2_Kaggle.zip, hard_negatives/train/{images,labels} (200 pairs)}`
- All artifacts above are ignored by `.gitignore` and never committed to Git.
