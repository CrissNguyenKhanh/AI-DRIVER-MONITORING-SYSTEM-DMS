# SafeDrive AI V9 — project memory

This file contains durable project facts. Consult [CURRENT_HANDOFF.md](CURRENT_HANDOFF.md) for the current state and [NEXT_TASKS.md](NEXT_TASKS.md) for priorities. Recheck code and Git before acting; historical reports are evidence from their own dates.

## Purpose and boundaries

- Driver monitoring uses webcam observations, geometric eye/mouth/head signals, optional learned models, temporal attention decisions, and alerts. Road perception and the Three.js road simulation are separate; simulation does not actuate a vehicle.
- Unknown, stale, invalid, or failed inference must remain `UNKNOWN`/`UNAVAILABLE`, never silently become safe/normal. Phone visibility or gaze direction alone cannot confirm looking at a phone.
- Codex owns backend, inference, evaluation, telemetry contracts, and minimal client wiring. Antigravity owns the V8 visual frontend. Preserve existing styling and components.

## Stack and entry points

- Backend: Python, Flask and Flask-SocketIO; `DiQuaMuaHaa/backend/app.py` starts the service. `backend/data/api/api.py` owns most routes and Socket.IO handlers; `vision.py` and `cockpit.py` expose focused routes. `backend/data/dms/`, `gaze/`, and `adas/` contain analysis services.
- Frontend: React 19, Vite, JavaScript; `DiQuaMuaHaa/frontend/demothuattoanpro/src/dms/` contains phone/gaze synchronization, attention, telemetry, and visual adapters. `src/dms/useL2csGaze.js` connects observation streams to attention analysis.
- Training code: `DiQuaMuaHaa/backend/driver_training/`. Training is offline and produces candidate artifacts; runtime and training must remain separate.
- Setup and verification: `docs/RUN_PROJECT.md`, `docs/audit/VALIDATION_MATRIX.md`, and root `AGENTS.md`.

## Model and artifact map

| Model or method | Configured artifact | Role / restriction |
| --- | --- | --- |
| MediaPipe FaceMesh and Hands | External package/assets | Landmark observations; availability depends on runtime. |
| Landmark MLP | `backend/driver_training/models/landmark_model.pkl` | Legacy classifier; trusted artifact loading only. |
| Hand MLP | `backend/driver_training/models/hand_model.pkl` | Optional gesture classifier; trusted artifact loading only. |
| Phone YOLOv8 ONNX | `backend/driver_training/models/phone_yolo.onnx` | Optional phone object detector; visibility is not attention. |
| L2CS ResNet50 | ignored `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` | Optional gaze estimator; local hash and licensing checks apply. |
| Road YOLO | `backend/driver_training/models/road_yolo.pt` | Optional ADAS object detector; `.pt` requires trust/hash policy review. File existence alone does not establish a running integration. |
| Depth Anything Metric Small | `backend/driver_training/models/depth_outdoor_small/model.safetensors` | Optional ADAS depth, disabled by default; uncalibrated output is not validated physical distance. |

The phone target association production adapter is unvalidated and defaults unavailable. Smoking image detection has no validated active model. Artifact existence, runtime load, and accuracy validation are distinct states.

## Key contracts and decisions

- Phone detector observations carry stream/driver context, capture timestamp, frame ID, status, and normalized boxes. Gaze observations carry context and timestamp. `PhoneAttentionAnalyzer` checks context, freshness, synchronization, face state, and qualified target evidence before any phone warning.
- `PhoneTargetAssociationAdapter` requires a developer-controlled promotion record and an independently evaluated predictor. Six-point calibration is diagnostic reference only; a 2D arrow crossing a phone box is insufficient proof of 3D fixation.
- Phone Study v2 stores opt-in scalar samples in RAM, requires stationary use and separate independent target labels, and evaluates participant/recording-disjoint splits. Scenario names are not labels.
- Time-weighted PERCLOS excludes intervals ending at missing-eye observations; a missing endpoint does not justify carrying the last open/closed eye state forward. Accuracy still requires independent recordings.
- ADAS local `.pt` object loading now requires `ALLOW_TRUSTED_LOCAL_PT_MODELS=1` and a reviewed matching `ADAS_OBJECT_MODEL_SHA256`; absent trust keeps object perception unavailable and risk `UNCERTAIN`.
- Authentication, enrollment, verification grant consumption, owner approval, and driving session ownership are separate backend-owned boundaries. Do not bypass or infer authorization from UI indicators.
- Keep secrets, tokens, biometric data, private logs, datasets, and local model caches out of Git. Do not train on private user data without consent. Do not deserialize untrusted `.pkl`/`.pt` artifacts, auto-promote candidates, change real databases, send Telegram messages, push, merge, or deploy without separate authorization.
- Preserve unrelated work and use a dedicated feature branch; `health.json` was already untracked before V9 work. Do not delete or commit it without review.
