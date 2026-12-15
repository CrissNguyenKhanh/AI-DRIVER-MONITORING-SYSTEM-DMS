# SafeDrive AI â€” Independent Final Quality Gate Report

- **Date:** 2026-12-15 (Asia/Bangkok)
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Audited Base HEAD:** `bd6b966` (26 local commits ahead of `origin/feat/safedrive-ai-v9-evidence`)
- **Quality Gate Remediation Fixes Applied:** `BUG-018` (alert dedup on `UNKNOWN`), `BUG-019` (periodic auth deferral cap + strict non-422 fail-closed + no impostor auto-retry), `BUG-020` (L2CS `1000 ms` smoother/request alignment while preserving `750 ms` safety/fusion boundary), `BUG-021` (`BlazeFaceRoi.close()` lifecycle).

---

## Executive Decision (GO / CONDITIONAL GO / NO-GO)

| Target Context | Decision | Rationale |
| --- | --- | --- |
| **Äá»“ Ã¡n / Demo trá»±c tiáº¿p trÃªn laptop (Academic Demo / Stationary Prototype)** | **CONDITIONAL GO** | Full authenticated stack, MySQL, 3D Head, Eye/MAR/Head-Pose/Phone/Gaze/Hand runtime, and UI/UX work cleanly with `0` console errors and `0` HTTP 500s. **Conditions before push/demo:** (1) Discard the unstaged local secret edit in `DiQuaMuaHaa/backend/.env.example` (keep secrets only in gitignored `.env`); (2) Explicitly demo Virtual Hand Panel (`Open_Palm` â†’ pointer â†’ `Pinch` â†’ `Closed_Fist`) live on screen once after the latest fixes, because prior logs proved backend `370` gesture calls and `PARKED_DEMO` API contracts, not automated DOM/screenshot proof of end-to-end physical hand clicks; (3) Present offline/fixture metrics honestly as shadow diagnostics, not real-world accuracy. |
| **Sá»­ dá»¥ng thá»±c táº¿ trÃªn phÆ°Æ¡ng tiá»‡n giao thÃ´ng (Real-World Road Deployment)** | **NO-GO** | Explicitly blocked by: (1) No multi-subject real-world accuracy/FAR/FRR/PAD benchmark for Face ID, Eye CNN, Yawning CNN, L2CS Gaze, or Hand Gesture; (2) `PhoneTargetAssociationAdapter` is unavailable by default (no validated gaze-to-phone fixation model); (3) Phone V2 Stage 2 has no independent holdout evaluation (`<=5%` negative-image FP gate unverified) and remains `DISABLED`; (4) Yawning BlazeFace `training_hash_archived=false`; (5) No automotive hardware-in-the-loop, low-light/IR camera, or regulatory safety certification. |

---

## 10-Point Independent Audit Findings

### 1. SolvePnP Review (`6f1d61d` â€” `backend/data/dms/head_pose.py`) â€” **PASS**
- **Coordinate System & Chirality:** `FACE_MODEL_POINTS` now uses right-handed OpenCV camera coordinates (`+X` right, `+Y` down, `+Z` away from camera: nose `(0,0,0)`, chin `(0,330,+65)`, eyes `(Â±225,-170,+135)`, mouth `(Â±150,150,+125)`).
- **Rotation Sign Conventions:** Verified mathematically against `classify_direction()` and `headPresentation.js`:
  - Pitch `+25Â°` â†’ nose drops relative to eyes â†’ `DOWN` (matches `HeadNodDetector` and 3D Head `positive pitch looks down`).
  - Pitch `-25Â°` â†’ `UP`.
  - Yaw `+30Â°` â†’ driver turns right (nose shifts left in unmirrored camera image) â†’ `RIGHT`; Yaw `-30Â°` â†’ `LEFT`.
  - Roll `+20Â°` â†’ clockwise camera tilt.
- **Invalid Pose Stress Test (12/12 PASS):**
  - `collinear_horizontal` â†’ `None (face_too_small)`
  - `tiny_face` â†’ `None (face_too_small)`
  - `upside_down_face` â†’ `None (implausible_rotation)`
  - `scrambled_garbage` â†’ `None (implausible_rotation)`
  - `mirrored_eyes_swapped` â†’ `None (reprojection_error_high)`
  - `exact_yaw = +105Â°` â†’ `None (implausible_rotation)`
  - `off_center_right_edge` â†’ valid (`yaw=7.5Â°`, `reproj=7.52 px`), `exact_yaw = 0/Â±25/+45/+75Â°` â†’ exact (`0.0 px` error).
- **Conclusion:** Positive-Z extrinsic seeding prevents DLT behind-camera flips (`tz < 0`) without weakening rejection of invalid, mirrored, or out-of-range faces.

### 2. MediaPipe `model_asset_buffer` Review (`40cac80`) â€” **PASS (with `BUG-021` lifecycle fix)**
- **Checksum Integrity:** Both `yawning_cnn.py:103` (`BlazeFaceRoi`) and `hand_gesture_v1.py:441` (`HandGestureRecognizer`) read `model_bytes` once, compute `hashlib.sha256(model_bytes).hexdigest()`, enforce exact match against pinned 64-hex SHA-256 **before** calling `mp.tasks.BaseOptions(model_asset_buffer=model_bytes)`.
- **Windows Stability & Singletons:** Bypasses MediaPipe Tasks' broken Windows `model_asset_path` prefixing (`site-packages/D:\... errno=22`). Loaded lazily once under `_yawning_cnn_lock` / `self._lock` (zero per-frame disk re-reads).
- **Fix Applied (`BUG-021`):** Added `BlazeFaceRoi.close()` in `yawning_cnn.py` to match `HandGesture` explicit C++ detector cleanup.
- **Gaze Degree Units (`vision.py:796-797`):** Verified `data/gaze/service.py` returns `yaw`/`pitch` directly in degrees (`decode_l2cs_logits_numpy`: `4 deg/bin - 180`), confirming removal of duplicate `math.degrees()` was correct.

### 3. L2CS Freshness & Deadline Review (`a170c40`) â€” **DEFECT FOUND & FIXED (`BUG-020`)**
- **Safety Boundary Verified:** Every downstream safety/fusion/rendering consumer (`PhoneGazeFusion` in `l2csGaze.js:91`, `PhoneTargetCandidate` in `phoneTargetCandidate.js:5`, `GazeCalibration` in `l2csGaze.js:57`, `projectGaze` in `gazeProjection.js:6`, and `headPresentation` in `headPresentation.js:3`) strictly enforces `<= 750 ms` freshness. Stale gaze (`> 750 ms`) **cannot** enter calibration, fusion, 3D gaze rendering, or alerts (and L2CS has `alertAuthorized: false`).
- **Defect Found (`BUG-020`):** `a170c40` set `createVisionRequest({ maxAge: 1500 })` and `useL2csGaze.js:75` hold to `1500 ms`, while `GazeSmoother.update()` still rejected `> 750 ms` â€” causing `750â€“1500 ms` responses to be misclassified as `stats.invalid++` instead of `stats.stale++` and creating a `750 ms` vs `1500 ms` text-vs-arrow split.
- **Fix Applied (`BUG-020`):** Added configurable `maxAgeMs` (default `750`) to `GazeSmoother`, aligned `useL2csGaze.js` (`createVisionRequest`, `GazeSmoother`, `deadlineMs`, display hold) tightly to **`1000 ms`** while keeping `PhoneGazeFusion`, `PhoneTargetCandidate`, `GazeCalibration`, `projectGaze`, and `headPresentation` strictly at **`750 ms`**.

### 4. Driver Re-Verification & Auth Security Review (`828594f`) â€” **DEFECTS FOUND & HARDENED (`BUG-019`)**
- **Verified Invariants:** Real server cryptographic challenge/verify (`/api/driving/entry/challenge`, `/api/driving/entry/verify`) with 3 fresh frames (`captureFreshFrames` liveness/freshness check) and `401/403` immediate session expiration remain intact. Explicit manual user pauses skip auto-retry.
- **3 Security Hardening Fixes Applied (`BUG-019`):**
  1. **Unbounded yaw-deferral closed:** `CockpitView.jsx` previously skipped periodic 15s `checkIdentity()` whenever `|yaw| > 25Â°`, which could allow an unauthorized person holding their head sideways to defer checks indefinitely. Added `skippedIdentityTicks` cap (at most **1 skipped tick** â†’ hard **`<= 30s`** ceiling).
  2. **Strict non-422 fail-closed:** `driverFlow.js` previously tolerated 1 failure inside `catch` for any error without `error.code` (risking silent tolerance of network errors/`5xx`). Removed the `catch` tolerance so **ONLY** explicit HTTP `422` server face-quality rejection gets 1 transient retry; network errors, `5xx`, `401/403`, and `is_owner === false` all fail closed immediately. Reset `transientIdentityFails = 0` on `cancel()`.
  3. **Zero auto-retry on explicit impostor mismatch:** `driverFlow.js` now emits `errorCode: "owner_mismatch"` when `is_owner === false`, and `CockpitView.jsx` blocks auto-reverify when `flow.errorCode` is `"face_not_recognized"` or `"owner_mismatch"` (no automated retry loops against an unrecognized face).

### 5. Forensic Analysis of Saved Webcam Alerts (MySQL + Logs) â€” **DEFECT FOUND & FIXED (`BUG-018`)**
- **Database Schema Reality:** `driving_session_alerts` stores `(session_id, alert_type, count)` aggregates only (no per-event timestamps in MySQL). Per-request timestamps were analyzed from `task-1887.log` (`89` `POST /api/driving/session/alert` calls).
- **Exact Observed Breakdown Across All 16 Webcam Sessions (`#230..#245`, `1,210s` = `20.2 min` active):**
  - Total: **`137` alerts** â†’ `distraction: 113`, `drowsy: 16`, `yawning: 6`, `high_risk: 2`, **`phone: 0`**, **`smoking: 0`**.
  - Phase 3 window (`#236..#245`, matching `89` POSTs in `task-1887.log`): **`distraction: 84`, `drowsy: 4`, `yawning: 1`**.
  - Peak burst sessions: `#238` (`43s`, `14` distraction), `#240` (`106s`, `25` distraction), `#241` (`76s`, `27` distraction).
  - Inter-alert spacing in `task-1887.log` (`88` gaps): `0s` (same-second) = **`17`**, `1â€“2s` = **`45`** (`62/88 = 70.5%` under 2s; median gap = **`1.0s`**, min `0s`, max `131s`).
- **Root Cause Found (`BUG-018` â€” Duplicate Splitting, Not a Ground-Truth Accuracy Claim):** Without labeled ground truth, we do **not** claim how many episodes were true vs false positives. However, code inspection proved a **deterministic duplicate-counting bug** in `src/dms/sessionAlerts.js`: when a single frame became `UNKNOWN` (stale/occluded during hand gestures), `thucmuctest.jsx` cleared `distractionAlert` to `null` (`false`), which caused `createSessionAlertTracker()` to delete `"distraction"` from its active set even though `attentionState === "UNKNOWN"` â€” splitting one sustained distraction episode into repeated rising edges every 1â€“2 seconds!
- **Fix Applied (`BUG-018`):** Extended `sessionAlerts.js`'s existing `UNKNOWN` protection (previously applied only to `high_risk`) to all attention-derived types (`drowsy`, `yawning`, `distraction`, `high_risk`) so a transient `UNKNOWN` observation cannot split an active episode; only genuine recovery (e.g. `NORMAL`) re-arms a new onset. Regression test added in `tests/cockpitContracts.test.js`.

### 6. Virtual Hand Panel (`Open_Palm` â†’ Pointer â†’ `Pinch` â†’ `Closed_Fist`) â€” **PARTIAL / HONEST CLASSIFICATION**
- **Verified PASS:**
  - Server-side `PARKED_DEMO` authorization gate & full state machine (`Open_Palm` dwell â†’ `OPEN_PANEL`, release-required, `Closed_Fist` â†’ `CLOSE_PANEL`, 2-hand pause, lost-hand recovery, safety-alert override): **API PASS**.
  - Backend MediaPipe `gesture_recognizer.task` Windows loading & Live-Frame probe (`57.2 ms`, `HAND_READY`): **Physical Webcam Probe PASS**.
  - Live webcam gesture pipeline traffic (`680` `/api/hand/predict`, `370` `/api/dms/hand/gesture`, `17` `/api/dms/hand/context` HTTP 200): **Live Stream Observed**.
- **NOT Claimed as Automated E2E PASS:** No automated browser DOM/screenshot capture recorded the visible `VirtualHandScreen` panel opening via physical `Open_Palm`, virtual pointer tracking, `Pinch` clicking a demo app, and `Closed_Fist` closing during the operator's Phase 3 run. Therefore classified honestly as **PARTIAL (API PASS + Live Gesture Stream Observed; Physical UI Command E2E Uncaptured)**.

### 7. Phone Detection, Phone + Gaze, Wallet, Mouse & Bare Hand â€” **HONEST CLASSIFICATION**
- **Verified PASS (Safety & Visibility Separation):**
  - `PhoneTracker` requires temporal confirmation (3 frames); visibility-only renders non-red `PhÃ¡t hiá»‡n trong khung` (`info`/warning visibility, never red confirmed alarm).
  - `PhoneTargetAssociationAdapter` is unavailable by default; `PhoneGazeFusion` & `PhoneTargetCandidate` always return `confirmed: false` / `warning: false` / `EXPERIMENTAL / NOT VALIDATED`.
  - Across all **16 live webcam sessions (`20.2 min`)**, saved `phone` alerts = **`0`** (zero false confirmed phone distraction alarms during phone visibility, bare-hand gestures, wallet/mouse presence).
- **NOT Verified:** No labeled holdout dataset with ground-truth counts for wallet/mouse/remote/bare-hand FP rate or occluded-phone recall; Phone V2 Stage 2 remains `DISABLED` / shadow-only.

### 8. Full 6-Group AI Runtime Integration vs Test-Center-Only Activation Matrix

| # | AI Group | Runtime in `/test3` Cockpit (Default Flags) | Test Center Live/Fixture Probe | Alert Authority |
| --- | --- | --- | --- | --- |
| 1 | **Eye State & Drowsiness** | **Baseline EAR/PERCLOS/Blink: ACTIVE continuously** (`POST /api/dms/attention`). **Eye State CNN (`eye_state_v1`): OFF by default** (`EYE_STATE_CNN_ENABLED=0`, `VITE_EYE_STATE_CNN_ENABLED=0`; wired in `thucmuctest.jsx:2339` when enabled). | **PASS** (Live `7.9 ms`, Fixture `12.4 ms`) | EAR/PERCLOS baseline ONLY (`eye_state_v1` shadow-only) |
| 2 | **Yawning Detection** | **Baseline MAR temporal tracker: ACTIVE continuously** (`POST /api/dms/attention`). **Yawning CNN + BlazeFace (`yawning_v1`): OFF by default** (`YAWNING_CNN_ENABLED=0`, `VITE_YAWNING_CNN_ENABLED=0`; wired in `thucmuctest.jsx:2340` when enabled). | **PASS** (Live `12.9 ms` `live_blazeface`, Fixture `5.7 ms`) | MAR temporal baseline ONLY (`yawning_v1` shadow-only) |
| 3 | **Gaze Tracking** | **Iris relative geometry: ACTIVE when calibrated**. **L2CS-Net ONNX (`gaze_v1_onnx`): OPT-IN runtime toggle** (`Lá»›p hiá»ƒn thá»‹` â†’ `L2CS-Net Gaze`, runs `POST /api/gaze/estimate` live at `0.7 Hz`). | **PASS** (Live `327 ms`, Fixture `498 ms`, degree units fixed) | **NONE** (`alert_activation_allowed: false`) |
| 4 | **Head Pose (SolvePnP)** | **`head_pose_pnp_v1`: ACTIVE continuously** (`POST /api/dms/attention` + `DriverHead3D` live tracking). | **PASS** (Live `1.4 ms`, Fixture `32.6 ms`) | Baseline head-away distraction timer ONLY |
| 5 | **Hand Gesture** | **MediaPipe client 21-landmarks + `/api/hand/predict`: ACTIVE when tracking ON**. **Server `PARKED_DEMO` state machine (`/api/dms/hand/gesture`): ACTIVE when Demo + stationary confirmed**. **Backend `gesture_recognizer.task` (`hand_gesture_v1`): DISABLED by default** (`HAND_GESTURE_V1_ENABLED=0`), runs in Test Center. | **PASS** (Live `57.2 ms`, Fixture `71.8 ms`) | **NONE** (Demo UI only in `PARKED_DEMO`) |
| 6 | **Phone Detection** | **`phone_yolo_v1_onnx`: ACTIVE in SHADOW continuously** via Socket.IO + `/api/dms/phone/intelligence`. **`phone_v2_stage1` & `phone_v2_stage2`: DISABLED by default**. | **PASS** (Live `424.7 ms`, Fixture `451.6 ms`) | **NONE** (visibility-only; `PhoneTargetAssociationAdapter` unavailable) |

### 9. Performance, Workers, Camera Lifecycle, WebGL & Memory Audit â€” **PASS**
- **No Duplicate Workers:** `async_pipeline.py` uses one bounded worker thread per model with latest-frame-wins overwrite; `thucmuctest.jsx:2212` runs FaceMesh and Hands sequentially on a single `requestAnimationFrame` loop (preventing WebGL contention); one shared `<video>` element stays mounted across `/test3` sidebar views (`CockpitView.jsx`).
- **Camera & WebGL Cleanup Verified:** `cameraSession.js` stops all `MediaStreamTrack`s on `stop()`/`dispose()` and guards generation/stream races; `DriverHead3D.jsx` and `VirtualRoadScene.jsx` dispose geometries, materials, `WebGLRenderer`, `forceContextLoss()`, `ResizeObserver`, and `cancelAnimationFrame`.
- **Observed 15-Min Live Memory & Throughput:** Backend RSS stabilized at `727.6 MiB` after `~4,600` concurrent AI requests; `FaceMesh 10.0 Hz`, `Hands 10.0 Hz`, `L2CS 0.7 Hz (245 ms)`. No proven bottleneck requiring speculative micro-optimization.

### 10. Audit of All 26 Local Unpushed Commits (`b671741..bd6b966`) â€” **CLEAN (1 Unstaged Local Warning)**
- **Committed Tree (`26` commits, 64 files):**
  - **Large files (>500 KB):** `0` (zero `.pt`, `.pth`, `.onnx`, `.tflite`, `.task`, `.zip`, or datasets added).
  - **Secrets / Credentials / Biometrics / Raw Webcam Images:** `0` matches across the entire 26-commit diff.
  - **Scope:** Strictly frontend/backend code, unit tests, and audit/design/QA docs.
- **ACTION REQUIRED â€” Unstaged Local File (`DiQuaMuaHaa/backend/.env.example`):**
  - `git status --short` shows an unstaged modification in tracked `DiQuaMuaHaa/backend/.env.example` containing a populated `DMS_ADMIN_BOOTSTRAP_SECRET` value. **Never commit this change** â€” restore `.env.example` to blank (`git checkout -- DiQuaMuaHaa/backend/.env.example`) and keep the secret exclusively in gitignored `DiQuaMuaHaa/backend/.env`.

---

## Final Post-Remediation Verification Gate

| Suite | Result |
| --- | --- |
| Backend unittest (`D:\python\python.exe -m unittest discover -s tests -q`) | **288 PASS, 1 SKIP (289 total)** |
| Frontend tests (`node --test tests/*.test.js`) | **332 / 332 PASS** (+1 new test for `BUG-018`, expanded `BUG-019` test) |
| ESLint (`npm run lint`) | **0 errors** (2 pre-existing legacy medical warnings) |
| Vite Production Build (`VITE_API_BASE=/ npm run build`) | **PASS** |
| Sensitive / Large-File Scan | **0 secrets / 0 binaries committed** (1 unstaged `.env.example` warning documented above) |
