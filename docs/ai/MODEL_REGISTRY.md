# V9 model registry — local evidence snapshot

Updated 2026-12-11. Paths are relative to `DiQuaMuaHaa/` unless noted. SHA-256 values identify bytes, not provenance, safety, accuracy, or permission to deserialize. No model was loaded or benchmarked in this V9 checkpoint.

| Model / status | Artifact and SHA-256 | Runtime contract and evidence gap |
| --- | --- | --- |
| MediaPipe FaceMesh / ACTIVE method | Browser package/assets; no local weight inventory | 468/478 face landmarks feed EAR, MAR, pose, and geometry identity. Real webcam quality and PAD unvalidated. |
| MediaPipe Hands / OPTIONAL method | Browser package/assets; no local weight inventory | Hand landmarks feed a 63-feature classifier. False actions and handedness evaluation pending. |
| Landmark MLP / LEGACY | `backend/driver_training/models/landmark_model.pkl` (6,449,221 B), `1190dc2a0b22b75ec2e9780adf5a3427c6f1bf12158b4eb00c720f9fa1b8b6d5` | Lazy sklearn classifier, not the main cockpit fatigue loop. Prior compatibility warning; independent accuracy unknown. Treat pickle as executable content. |
| Hand MLP / OPTIONAL | `backend/driver_training/models/hand_model.pkl` (209,427 B), `f51b742ebef87cf6abba977ff8df98600300702a4852977c400d8f2ebcdd305d` | 63-feature hand classification. Historical synthetic-route evidence only; no real gesture false-action benchmark. |
| Phone YOLOv8 ONNX / OPTIONAL | `backend/driver_training/models/phone_yolo.onnx` (12,161,678 B), `09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d` | ONNX Runtime, reported input `1×3×640×640`, output `1×5×8400` in prior probe. This checkpoint verifies file bytes, not load or precision/recall. |
| L2CS-Net ResNet50 / OPTIONAL | root ignored `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` (95,773,960 B), `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e` | Hash matches `data/gaze/service.py` pin. Authenticated crop inference provides yaw/pitch/vector, never target confidence. Earlier synthetic latency is historical; real target accuracy unvalidated. |
| Phone target association / BLOCKED | No promoted predictor artifact or approved evaluation | Production `phoneTargetAdapter` defaults unvalidated. Phone visibility + 2D geometry cannot confirm fixation. |
| Road YOLO `.pt` / BLOCKED by default | `backend/driver_training/models/road_yolo.pt` (6,549,796 B), `f59b3d833e2ff32e194b5bb8e08d211dc7c5bdf144b90d2c8412c47ccfc83b36` | File exists, correcting an older runbook's missing-file statement. Source provenance/license and independent detection metrics are not established here. V9 requires explicit trust and matching `ADAS_OBJECT_MODEL_SHA256` before loader invocation. |
| Depth Anything Metric Small / OPTIONAL, default disabled | `backend/driver_training/models/depth_outdoor_small/model.safetensors` (99,173,660 B), `ad065c77a7421ca55159a1f0db9433397a607690f2d76bb8a6fc54b1be7a3124` | Local directory exists. No V9 load or calibrated distance evaluation; `ADAS_DEPTH_ENABLED` defaults off. |
| Smoking image detector / MISSING | `smoking_model.pkl` absent; existing landmark smoking path disabled | Mouth/hand geometry alone is insufficient to assert cigarette or smoke. |

`phone_yolo.pt` and legacy `phone_model.pkl` are absent in this workspace. Training set origin, license, current package version, latency, memory, and accuracy remain UNKNOWN unless a linked independent evaluation supplies them. Candidate promotion requires versioned artifact, trusted source/license, grouped holdout, calibration, latency, and rollback review.
