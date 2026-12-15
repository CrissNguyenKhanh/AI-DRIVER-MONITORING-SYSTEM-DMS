<div align="center">

![AI Driver Monitoring System - DMS](docs/images/dms-banner.png)

# SafeDrive AI — Intelligent Driver Monitoring & Smart Driving Platform (v14.1 Demo)

**Real-time webcam Driver Monitoring System (DMS) + AI Runtime Profiles + 3D Driver Head + Parked-Only Virtual Hand Controls + Mobile / iPhone Automotive Display + Integrated Smart Driving Cockpit (Live DMS + 3D Virtual Road & ADAS Simulation).**

[![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Flask](https://img.shields.io/badge/Flask-API-000000?logo=flask&logoColor=white)](https://flask.palletsprojects.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-5173-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-3D%20Cockpit-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)

</div>

---

SafeDrive AI combines an authenticated full-stack **Driver Monitoring System** (Flask `:8000` + React/Vite `:5173` + MySQL) with interactive **Smart Driving** (`/smart-driving`), **ADAS Road Video Simulation** (`/adas-simulation`), and **Deterministic Road Driving Simulation** (`/demo/road-driving`).

> **Safety & Simulation Boundary (`SIMULATION ONLY`):** All ADAS overlays, 3D Virtual Road braking/lane-centering maneuvers, and Smart Driving reactions are strictly visualization/simulation-only. SafeDrive AI has **no CAN bus or real vehicle actuator control** and must only be tested in stationary/demo settings. Smoking detection remains fail-closed until a validated image detector is integrated. See [docs/SMART_DRIVING_GUIDE.md](docs/SMART_DRIVING_GUIDE.md) and [ADAS_SIMULATION.md](ADAS_SIMULATION.md).

Operational, audit, and user documentation:

- [Smart Driving Cockpit Guide (`/smart-driving`)](docs/SMART_DRIVING_GUIDE.md) · [Current Handoff](docs/ai/CURRENT_HANDOFF.md)
- [SafeDrive AI V14 Stabilization Report](docs/SAFEDRIVE_V14_STABILIZATION_REPORT.md) · [Git Checkpoint Report](docs/reviews/SAFEDRIVE_GIT_CHECKPOINT_REPORT.md) · [Live Webcam Validation Checklist](docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md)
- [SafeDrive AI V13 Final Integration Report](docs/SAFEDRIVE_V13_FINAL_INTEGRATION_REPORT.md) · [Phone V2 Evaluation](docs/ai/PHONE_V2_FINAL_EVALUATION.md) · [AI Model Promotion Matrix](docs/ai/AI_MODEL_PROMOTION_MATRIX.md)
- [V13 6-Model Performance & 10-Min Soak Report](docs/reviews/V13_PERFORMANCE_REPORT.md) · [V13 Regression Report](docs/reviews/V13_REGRESSION_REPORT.md)
- [SafeDrive AI V12 Finalization Report](docs/SAFEDRIVE_V12_FINALIZATION_REPORT.md) · [SafeDrive AI V11 Final Implementation Report](docs/SAFEDRIVE_FINAL_IMPLEMENTATION_REPORT.md)
- [Central AI Model Registry](docs/ai/AI_MODEL_REGISTRY.md) · [Hybrid Fusion Architecture](docs/ai/HYBRID_FUSION_ARCHITECTURE.md) · [UI/UX Guide](docs/product/SAFEDRIVE_UI_UX_GUIDE.md)
- [Windows Setup & Runbook](docs/RUN_PROJECT.md) · [System Runtime Flow](docs/SYSTEM_RUNTIME_FLOW.md) · [Project Status](docs/PROJECT_STATUS.md)

### SafeDrive AI v14.1 Demo Highlights

- **DMS Core & False-Drowsiness Hardening (`/test3`):** Live MediaPipe FaceMesh, `EAR` / `PERCLOS`, posture-adaptive eye baseline (prevents upward baseline ratchet, sticky `PARTIAL` lock, and low-FPS Wi-Fi blink PERCLOS inflation while preserving real prolonged eye-closure detection), `MAR` yawning, orientation-aware `SolvePnP` Head Pose + explicit neutral calibration (`POST /api/dms/attention/calibrate-neutral`), Gaze, Phone visibility, server-backed returning-driver identity verification, Telegram owner approval, and driving session reports (CSV/PDF).
- **AI Runtime Profiles & Engineering Test Center:** Switchable `Eco`, `Standard`, `Advanced AI Demo`, and `Custom Engineering` profiles; Central AI Model Registry (`GET /api/dms/models/registry`, 14 models with SHA-256 pins, telemetry, and bounded capacity-1 async inference); isolated `Trung tâm AI` probe (`alert_authorized: false`, `RAW WEBCAM STORAGE: OFF`).
- **3D Driver Head & Parked-Only Virtual Hand Controls:** Real-time procedural Three.js 3D Driver Head with wireframe/axes/reset/NO-FACE safeguards; MediaPipe Gesture Recognizer + Virtual Hand Screen (`Open Palm`, `Pointer`, `Pinch`, `Swipe`, `Closed Fist`) strictly gated by server `PARKED_DEMO` authorization (`POST /api/dms/hand/context`) and automatically locked whenever the simulated car is moving.
- **Mobile Responsive Cockpit & iPhone 15 Pro Max Automotive Display:** Touch-first bottom navigation + slide-out drawer, `VisualViewport` (`--sd-vvh` / `--sd-vv-top`) & safe-area support, `sd-auto-body-locked` scroll lock, standalone dark PWA manifest (`manifest.webmanifest`) for iOS Home Screen fullscreen, two-way `Mở rộng / Thu gọn` immersive expand fallback on iOS Safari, and token-free QR Code LAN launcher.
- **Smart Driving Cockpit (`/smart-driving`):** Reuses the single `DriverMonitorDMS` camera/AI/auth runtime (zero duplicate camera streams or BroadcastChannel token hacks) side-by-side with the Three.js 3D Virtual Road, 3 operating modes (`Live DMS + Virtual Road`, `Offline Simulation`, `Live DMS + Road Video`), transparent Combined Risk Fusion decision table (BUG-018 transient-`UNKNOWN` deduplication + 2s Recovery Guard speed lock), `"Vì sao AI cảnh báo?"` explainability panel, and 13-scenario lab (`SD01`–`SD13`).
- **Independent ADAS & Road Simulators Preserved:** `/adas-simulation` (authenticated road video analysis via `/api/adas/process-frame`) and `/demo/road-driving` (`S01`–`S20` deterministic showcase) remain intact and independent.

### Quick Verification & Startup (Laptop + Phone over Wi-Fi LAN)

#### 1) Laptop Local Development

```powershell
# Preflight check (Python interpreter + read-only MySQL probe)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly

# Start Demo Mode on laptop (Telegram off; Frontend https://127.0.0.1:5173 | Backend http://127.0.0.1:8000)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations

# Stop owned development processes cleanly
powershell -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

#### 2) Phone / iPhone 15 Pro Max over Same Wi-Fi LAN

```powershell
# Expose ONLY Vite same-origin HTTPS proxy on LAN :5173 (Flask :8000 and MySQL :3306 stay bound to 127.0.0.1)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -EnableLan
```

1. Ensure the phone and laptop are on the **same Wi-Fi network** and open the printed LAN HTTPS URL (e.g. `https://<LAN_IP>:5173/test3` or `https://<LAN_IP>:5173/smart-driving`), or scan the token-free **QR Code** from the desktop header.
2. Trust the local development HTTPS certificate when prompted so mobile browsers allow `getUserMedia` front-camera access in a secure context.
3. On **iPhone Safari**, tap **Share -> Add to Home Screen** (`Thêm vào Màn hình chính`) to launch SafeDrive as a full-screen standalone PWA without the Safari address bar, then rotate to landscape and tap **Chế độ Ô tô** (`Automotive Display`).
4. On mobile devices, prefer the **Standard** AI Runtime Profile for balanced responsiveness.

#### 3) Automated Verification Commands

```powershell
# Backend (299 tests: 298 PASS, 1 SKIP)
cd DiQuaMuaHaa\backend
D:\python\python.exe -B -m unittest discover -s tests -q

# Frontend (355 tests, ESLint 0 errors, Vite build)
cd ..\frontend\demothuattoanpro
node --test (Get-ChildItem tests\*.test.js).FullName
npm.cmd run lint
$env:VITE_API_BASE="/"; npm.cmd run build
```

---

## Table of Contents

- [Overview](#overview)
- [Core Features](#core-features)
- [Architecture and Data Flow](#architecture-and-data-flow)
- [AI and ML Diagrams](#ai-and-ml-diagrams)
- [Tech Stack](#tech-stack)
- [Project Structure (DMS)](#project-structure-dms)
- [Requirements](#requirements)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [HTTP API (DMS)](#http-api-dms)
- [Socket.IO (Real-time)](#socketio-real-time)
- [Driving Sessions and Alert Logs](#driving-sessions-and-alert-logs)
- [Frontend Routes (DMS)](#frontend-routes-dms)
- [Model Training](#model-training)
- [Model and Data Assets](#model-and-data-assets)
- [Security Notes](#security-notes)
- [Acknowledgments](#acknowledgments)

---

## Overview

The DMS is a full-stack system where the browser captures webcam frames, sends frames or landmarks to a Flask API, and returns real-time predictions. The backend uses **MediaPipe** for face/hand landmarks, **scikit-learn** pipelines for classification, and optional **Ultralytics YOLO** for phone detection through Socket.IO. **MySQL** stores identity profiles, Telegram owner bindings, and driving session logs.

![System architecture (illustration)](docs/images/dms-architecture.png)

```mermaid
flowchart LR
  subgraph Client["Browser (React + Vite)"]
    W[Webcam]
    UI[DMS Dashboard]
  end
  subgraph API["Flask :8000"]
    MP[MediaPipe]
    SK[scikit-learn models]
    YO[YOLO phone detector]
    DB[(MySQL)]
  end
  TG[Telegram Bot]

  W --> UI
  UI -->|REST + Socket.IO| API
  API --> DB
  API <-->|webhook / bind| TG
```

---

## Core Features

| Area | Description |
|------|-------------|
| **Face / expression state** | Landmark or base64 frame input, classified by `landmark_model.pkl`. |
| **Smoking detection** | Fail-closed/unavailable: the former landmark-only classifier cannot see cigarettes or smoke. |
| **Phone detection** | Landmark classifier and/or YOLO detection via `phone_frame` -> `phone_result`. |
| **Hand activity** | Hand landmark extraction + gesture/state classification. |
| **Driver identity** | Register/verify driver embeddings, owner binding, Telegram Accept/Reject decision flow. |
| **Driving sessions (fleet demo)** | Start/end session, increment per-alert counters (`phone`, `smoking`, `drowsy`, ...), query history by `driver_id`. |
| **ADAS road simulation** | Authenticated road-video lane/corridor, optional local object detection, image-space risk, and simulated path overlay. |

---

## Architecture and Data Flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant F as Flask + Socket.IO
  participant M as MediaPipe / Models
  participant Y as YOLO (optional)

  B->>F: POST /api/landmark/predict_from_frame
  F->>M: landmark extraction + sklearn inference
  M-->>F: label + probability
  F-->>B: JSON response

  B->>F: Socket emit phone_frame (base64)
  F->>Y: YOLO inference
  Y-->>F: boxes
  F-->>B: phone_result
```

---

## AI and ML Diagrams

This section summarizes the actual AI components in your codebase (`driver_training/train/*.py` and runtime API).

![DMS AI model stack](docs/images/dms-models-diagram.svg)

### MLP pipeline illustration

![MLP: StandardScaler + MLPClassifier](docs/images/ai-mlp-thesis.png)

### MLP training design used in code

All major training scripts (`train_landmarks.py`, `train_smoking.py`, `train_phone.py`, `train_hands.py`) use:

- `Pipeline(StandardScaler -> MLPClassifier)`
- Representative config: `hidden_layer_sizes=(256, 128)`, `activation="relu"`, `solver="adam"`

```mermaid
flowchart LR
  X[Feature vector<br/>face/hand landmarks] --> S[StandardScaler]
  S --> H1[Dense 256 ReLU]
  H1 --> H2[Dense 128 ReLU]
  H2 --> O[Class probabilities + label]
```

### Offline training to `.pkl`

```mermaid
flowchart TB
  CSV[CSV labeled landmarks] --> Split[Train/validation split]
  Split --> Fit[Pipeline.fit]
  Fit --> Eval[Classification report + confusion matrix]
  Fit --> PKL[Export model.pkl + label_to_idx]
```

### Real-time inference (landmark branch)

```mermaid
flowchart LR
  IMG[base64 frame] --> MP[MediaPipe face/hand mesh]
  MP --> VEC[Numeric feature vector]
  VEC --> MLP[Loaded sklearn pipeline]
  MLP --> OUT[Label + confidence]
```

### YOLO phone branch

```mermaid
flowchart TB
  FR[Frame] --> YO[Ultralytics YOLO<br/>phone_yolo.pt]
  YO --> BOX[Bounding boxes + confidence]
  BOX --> UI[Frontend overlays + warnings]
```

### Identity verification branch

```mermaid
flowchart LR
  E1[Current embedding] --> COS[Cosine similarity]
  E2[Registered embedding] --> COS
  COS --> T[Threshold check]
  T --> TG[Optional Telegram owner decision]
```

---

## Tech Stack

| Layer | Technologies |
|------|---------------|
| Frontend | React 19, Vite, React Router, Socket.IO client, Three.js |
| Backend DMS | Flask, Flask-CORS, PyMySQL, MediaPipe, OpenCV, NumPy, scikit-learn, joblib, Flask-SocketIO |
| ML / CV | scikit-learn (`.pkl`) and optional Ultralytics YOLO (`.pt`) |
| Database | MySQL (configured by `MYSQL_CONFIG` in `api.py`) |

---

## Project Structure (DMS)

```text
DiQuaMuaHaa/
├── backend/
│   ├── data/api/api.py              # DMS API + identity + Telegram + Socket.IO + sessions (:8000)
│   ├── requirements.txt
│   └── driver_training/
│       ├── collect/                 # data collection / conversion scripts
│       ├── train/                   # model training scripts
│       └── models/                  # .pkl and phone_yolo.pt (local assets)
└── frontend/demothuattoanpro/
    ├── src/
    │   ├── config/apiEndpoints.js
    │   ├── systeamdetectface/
    │   ├── testdata/thucmuctest.jsx # main DMS dashboard (/test3)
    │   ├── hand-dection/
    │   ├── utils/
    │   └── voice/
    └── vite.config.js

docs/
└── images/                          # README graphics
```

---

## Requirements

- Python **3.10+**
- Node.js **22 LTS** and npm
- MySQL
- Webcam device for live testing

---

## Quick Start

The complete Windows setup, environment, migration, model and troubleshooting instructions are in
[docs/RUN_PROJECT.md](docs/RUN_PROJECT.md). The minimal supported development path is:

### 1) Backend DMS (port 8000)

```powershell
cd DiQuaMuaHaa/backend
py -3.11 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
# Configure the local .env, then start from the repository root with the script below.
```

### 2) Frontend

```powershell
cd DiQuaMuaHaa/frontend/demothuattoanpro
npm ci
cd ..\..\..
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1
```

Open `https://127.0.0.1:5173` and accept the development certificate if prompted. Stop with
`powershell -ExecutionPolicy Bypass -File scripts\Stop-DmsDevelopment.ps1`.

---

## Environment Variables

### Frontend (`demothuattoanpro/.env`)

| Variable | Purpose |
|----------|---------|
| `VITE_API_BASE` | DMS API base URL, e.g. `http://192.168.1.10:8000` or ngrok URL |

### Backend (system env for `app.py` / `data/api/api.py`)

| Variable | Purpose |
|----------|---------|
| `TELEGRAM_BOT_TOKEN` | Telegram bot token |
| `TELEGRAM_WEBHOOK_SECRET` | Secret token for webhook verification |
| `TELEGRAM_UPDATE_MODE` | `polling` for one-process local development; `webhook` for hosted deployments |
| `TELEGRAM_POLLING_TIMEOUT_SECONDS` | Long-poll timeout in seconds (default `25`, max `50`) |
| `DMS_ADMIN_BOOTSTRAP_SECRET` | Out-of-band secret used only to create a short-lived admin session |
| `DMS_AUTH_SESSION_TTL_HOURS` | Driver session lifetime (default: 168 hours) |
| `DMS_ADMIN_SESSION_TTL_HOURS` | Admin session lifetime (default: 12 hours) |
| `DMS_ENROLLMENT_CODE_TTL_MINUTES` | One-time driver enrollment code lifetime (default: 15 minutes) |
| `DMS_TELEGRAM_BIND_CODE_TTL_MINUTES` | One-time Telegram binding code lifetime (default: 10 minutes) |
| `IDENTITY_SIM_THRESHOLD` | Face similarity threshold |
| `IDENTITY_MIN_REGISTER_SAMPLES` / `IDENTITY_MIN_VERIFY_SAMPLES` | Min samples for register/verify |
| `IDENTITY_DECISION_TIMEOUT_SEC` | Owner decision timeout |
| `DISABLE_SMOKING_DETECT` | Keep at `1`; landmark-only smoking inference is intentionally rejected |
| `ADAS_OBJECT_MODEL_PATH` | Optional local road-object YOLO model path |
| `DISABLE_ADAS_OBJECT_DETECTOR` | Set to `1` to run lane-only simulation |
| `ADAS_OBJECT_INTERVAL` | Object inference sampling interval (default: every 3 accepted frames) |
| `ADAS_OBJECT_CONFIDENCE` | Road-object confidence threshold (default: `0.35`) |

The separate medical API requires `MEDICAL_DATABASE_URL` and `JWT_SECRET_KEY`. Optional
first-admin creation uses both `MEDICAL_ADMIN_EMAIL` and `MEDICAL_ADMIN_PASSWORD`; no
default account or password is created. The unused legacy database helper likewise only
creates an account when `LEGACY_MEDICAL_ADMIN_USERNAME` and
`LEGACY_MEDICAL_ADMIN_PASSWORD` are explicitly configured.

---

## HTTP API (DMS)

| Method | Endpoint | Notes |
|--------|----------|-------|
| `GET` | `/health` | Health + model load state |
| `POST` | `/api/landmark/predict` | Predict from landmark vector |
| `POST` | `/api/landmark/predict_from_frame` | Predict from base64 frame |
| `POST` | `/api/smoking/predict_from_frame` | Returns unavailable until an image detector is integrated |
| `POST` | `/api/phone/predict_from_frame` | Phone classifier (landmark branch) |
| `POST` | `/api/phone/detect_from_frame` | Phone detection variant |
| `POST` | `/api/hand/predict` | Hand landmarks |
| `POST` | `/api/hand/predict_from_frame` | Hand prediction from frame |
| `POST` | `/api/auth/admin/session` | Exchange the configured bootstrap secret for an admin bearer session |
| `POST` | `/api/admin/enrollment-code` | Admin-only: create a one-time enrollment code for a driver |
| `POST` | `/api/auth/enroll` | Exchange a one-time enrollment code for a driver bearer session |
| `GET` | `/api/auth/me` | Inspect the current DMS principal |
| `POST` | `/api/auth/logout` | Revoke the current DMS session |
| `POST` | `/api/identity/register` | Register/update the authenticated driver's identity |
| `POST` | `/api/identity/verify` | Verify the authenticated driver's identity |
| `GET` | `/api/identity/driver_profile` | Get the authenticated driver's registered profile |
| `POST` | `/api/identity/telegram/bind-code` | Create a short-lived, one-time Telegram binding code |
| `POST` | `/api/identity/telegram/bind` | Admin-only direct binding for controlled migration/support |
| `POST` | `/api/identity/request_decision` | Request a decision for the authenticated driver |
| `GET` | `/api/identity/decision_status` | Poll an owned decision by `request_id` |
| `POST` | `/api/adas/process-frame` | Protected, visualization-only road frame analysis |
| `POST` | `/api/telegram/webhook` | Telegram webhook handler |

Identity and driving-session routes require `Authorization: Bearer <token>`. To bind
Telegram, create a code from the authenticated UI/API and send `/bind <binding_code>`
to the bot. Raw bearer tokens and one-time codes are never stored in the database.

The protected frontend routes validate the browser session with `/api/auth/me` on
load and when the tab regains focus; the presence of a local token alone is not an
authorization decision. Admins can create a short-lived session and issue a one-time
driver code at `/dms/admin/enrollment`. The bootstrap secret and admin bearer are kept
only in page memory and must never be placed in `.env` values exposed through `VITE_*`.

---

## Socket.IO (Real-time)

| Emit | Receive | Payload |
|------|---------|---------|
| `phone_frame` | `phone_result` | `{ image: base64 } -> { boxes: [...] }` |
| `smoking_frame` | `smoking_result` | Fail-closed; FaceMesh is not accepted as smoking evidence |

---

## Driving Sessions and Alert Logs

For fleet/demo reporting, the frontend can open a session when driving is active and increment alert counters by type.

| Method | Endpoint | Notes |
|--------|----------|-------|
| `POST` | `/api/driving/session/start` | Optional `driver_id`, `label`; returns `session_id` |
| `POST` | `/api/driving/session/end` | Ends active session |
| `POST` | `/api/driving/session/alert` | Increment per-alert counter |
| `GET` | `/api/driving/sessions` | List recent sessions (`limit`, `driver_id`) |
| `GET` | `/api/driving/session/<id>` | Session details + alert counts |

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Active: start session
  Active --> Active: increment alert counters
  Active --> Closed: end session
  Closed --> [*]
```

---

## Frontend Routes (DMS)

| Route | Purpose |
|------|---------|
| `/test3` | Protected main DMS Cockpit (Live camera, FaceMesh, 3D Head, Calibration, AI Test Center, Virtual Hand Controls, Mobile Automotive Display) |
| `/smart-driving` | Protected **Smart Driving Cockpit** (Live DMS + 3D Virtual Road / ADAS Video + Combined Risk Fusion + 13-Scenario Lab + Mobile Automotive Display) |
| `/adas-simulation` | Protected ADAS road-video simulation and canvas overlay (`SIMULATION ONLY`) |
| `/demo/road-driving` | Standalone deterministic 3D Road Driving Simulator (`S01`–`S20`, `SIMULATION ONLY`) |
| `/test4` | Protected hand detection screen with explicit camera consent |
| `/test5` | Protected enrollment and server-backed face identity screen |
| `/dms/admin/enrollment` | Admin authentication and one-time driver-code issuance |
| `/verifypro` | Verify flow testing |

---

## Model Training

1. Collect licensed/provenanced data with scripts in `backend/driver_training/collect/`.
2. Add subject/session manifests so adjacent frames cannot leak across train/validation/test.
3. Train candidate-only artifacts with scripts in `backend/driver_training/train/`.
4. Promote to runtime filenames only after an independent benchmark beats the baseline; the training scripts deliberately refuse to overwrite runtime artifacts.

---

## Model and Data Assets

The repository currently tracks the runtime artifacts `landmark_model.pkl`,
`hand_model.pkl`, and `phone_yolo.onnx`. The smoking landmark CSV remains useful
only for offline experiments; its derived classifier is deliberately excluded
because facial geometry cannot establish that a cigarette or smoke is present.
These files make a fresh clone
more reproducible, but they account for most of the repository size and should
be reviewed before publishing or changing the model supply chain.

Other generated model weights (`.pt`, additional `.pkl`/`.onnx` files), large
dataset directories, and ad-hoc training outputs remain excluded by
`.gitignore` unless explicitly allow-listed.

---

## Security Notes

- Do not commit Telegram tokens, webhook secrets, or DB credentials.
- Use environment variables for production secrets.
- Restrict CORS and secure webhook endpoints in deployment.
- Use non-default MySQL credentials with limited privileges.
- Face matching does not currently include validated liveness/PAD. It must not be
  described as spoof-resistant or used alone to authorize a protected driving session.
- Browser camera routes require an explicit Start action, never request microphone
  access, and release their tracks when stopped or unmounted.

---

## SafeDrive AI Platform Upgrades (V11 / V12)

- **Central AI Model Registry & Async Pipeline:** 14 models tracked via `GET /api/dms/models/registry` and `GET /api/dms/pipeline/metrics` (relative paths, SHA-256 pins, live inference telemetry, bounded capacity-1 latest-frame async worker).
- **AI Engineering Test Center:** Authenticated Engineering Mode workspace (`Trung tâm AI` / `POST /api/dms/test-center/probe`) for isolated testing of Eye State CNN, Yawning CNN, Gaze L2CS-Net, Head Pose SolvePnP, Hand Gesture Recognition, and Phone Detection side-by-side against baseline EAR/MAR/SolvePnP — strictly `alert_authorized: false`.
- **Hybrid Risk Fusion, Calibration Wizard, Virtual Hand Screen & 3D Head:** Single-pass multi-channel risk state machine (`hybrid_fusion.py`), quality-gated 5-step Adaptive Calibration with scalar-only session persistence, unified legacy + MediaPipe Virtual Hand Controls (`PARKED_DEMO` / `SIMULATION` only), and procedural Three.js 3D Driver Head with offscreen pause.
- **Startup & Verification Commands (Windows + XAMPP MySQL):**
  ```powershell
  # Read-only preflight (MySQL + Python environment)
  powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly

  # Start Backend (:8000) + Frontend (:5173)
  powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations

  # Run concurrent full-pipeline A-F benchmark (synthetic fixture replay)
  python scripts/Benchmark-FullPipelineV12.py --config-seconds 6 --soak-seconds 45

  # Compare Phone ONNX models on independent holdout hard negatives
  python scripts/Evaluate-PhoneModels.py --model DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx --negatives-dir <HOLDOUT_DIR> --dataset-role independent_holdout
  ```
- **Key Reports & Checklists:**
  - `docs/SAFEDRIVE_V12_FINALIZATION_REPORT.md`
  - `docs/reviews/V12_FULL_PIPELINE_BENCHMARK.md`
  - `docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`
  - `docs/SAFEDRIVE_FINAL_IMPLEMENTATION_REPORT.md`

---

## Limitations & Honest AI / Simulation Boundaries

- **Shadow / Candidate-Only Models:** `Eye State CNN`, `Yawning CNN`, `L2CS-Net Gaze`, `Phone V2 Stage 1/2 ONNX`, and `Phone-Gaze Target` association run in **shadow / candidate-only** mode (`alert_authorized: false`) until independent holdout evaluation and CPU latency gates are completed. Official alerts remain anchored to validated geometric/temporal baselines (`EAR`/`PERCLOS`, `MAR`, `SolvePnP` head pose).
- **Phone Visibility vs. Confirmed Distraction:** Detecting a phone bounding box in frame reports `PHONE_VISIBILITY_ONLY` (informational) and does **not** automatically assert confirmed phone distraction without validated gaze/attention evidence.
- **Smoking Detection:** Intentionally **fail-closed** (`UNAVAILABLE`) until a validated visual image classifier is provisioned.
- **Biometric Liveness / PAD:** Face registration and verification do not include benchmarked presentation-attack detection (PAD) and must not be claimed as spoof-resistant.
- **Simulation-Only Features:** `/smart-driving`, `/adas-simulation`, `/demo/road-driving`, and `PARKED_DEMO` Virtual Hand Controls are strictly for **academic demonstration and stationary testing**. Simulated braking, lane centering, and speed reductions operate only inside the virtual Three.js world and never connect to real vehicle actuators.
- **Test Scope Distinction:** Passing unit tests, synthetic replay benchmarks, and Chromium viewport QA does not substitute for live physical webcam or real-device iPhone/Android field validation.

---

## Contributors & AI Development Credits

SafeDrive AI was designed, directed, verified on real devices, and integrated by the project owner with transparent engineering assistance from AI development tools. All Git commits preserve authentic commit history (no fabricated emails, no spoofed bot accounts, no history rewriting).

| Contributor / Tool | Badge & Link | Role & Contribution | GitHub `Co-authored-by` Status |
|---|---|---|---|
| **CrissNguyenKhanh** | [![CrissNguyenKhanh](https://img.shields.io/badge/GitHub-CrissNguyenKhanh-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/CrissNguyenKhanh) | **Project Owner & Lead Developer** — system vision, dataset training, physical webcam/iPhone validation, architecture & release decisions | Primary Git author (`CrissNguyenKhanh`) |
| **Claude (Anthropic)** | [![Claude](https://img.shields.io/badge/Anthropic-Claude-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://claude.ai) | **AI Development Assistant** — architecture review, DMS planning, refactoring & technical documentation assistance | Official trailer supported for future Claude-assisted commits: `Co-Authored-By: Claude <noreply@anthropic.com>` |
| **Google Antigravity** | [![Google Antigravity](https://img.shields.io/badge/Google-Antigravity-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://deepmind.google) | **AI Development Assistant** — UI/UX redesign, AI Runtime Profiles, Mobile/iPhone Automotive Display, Smart Driving Cockpit, false-drowsiness fix & Browser QA | Credited in README (no official GitHub contributor email published; do not use personal-linked addresses) |
| **OpenAI Codex** | [![OpenAI Codex](https://img.shields.io/badge/OpenAI-Codex-412991?style=for-the-badge&logo=openai&logoColor=white)](https://openai.com/codex) | **AI Development Assistant** — backend stabilization, security hardening, regression test suites & engineering audits | Credited in README (no official CLI co-author contributor email; bot handle reserved for GitHub App only) |

> **GitHub Contributors Sidebar Note:** GitHub's repository Contributors sidebar indexes only Git commit author/committer emails and `Co-authored-by:` trailers mapped to verified GitHub accounts on `main`. Because SafeDrive preserves original commit history without rewriting past commits and avoids unverified or spoofed emails, AI tools without an official GitHub contributor identity are documented transparently above; future commits directly co-authored by Claude Code may include `Co-Authored-By: Claude <noreply@anthropic.com>`.

---

## Acknowledgments

Built with **MediaPipe**, **OpenCV**, **scikit-learn**, **ONNX Runtime**, **Three.js**, and optional **Ultralytics YOLO**. Identity decision flow integrates **Telegram Bot API** and **MySQL**.

---

<div align="center">

Made with focus on **driver safety** and **transparent operational logging**.

</div>
