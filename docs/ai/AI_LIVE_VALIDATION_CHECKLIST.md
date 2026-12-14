# SafeDrive AI V12 — Physical Webcam & Live AI Validation Checklist

> **Current Status:** `LIVE WEBCAM TEST: PENDING` | `AUTHENTICATED BIOMETRIC E2E: PENDING`
> Complete every item below on a Windows laptop with a physical webcam and live MySQL before promoting any shadow AI model to `LIVE_VALIDATED` or `APPROVED_FOR_ACTIVATION`.

---

## 0. Startup & Preflight (Windows + XAMPP MySQL)

- [ ] Confirm XAMPP MySQL is listening on `127.0.0.1:3306` (`netstat -ano | findstr 3306`).
- [ ] Run preflight (no DB changes, no package installs):
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly
  ```
  Expected: `Database read-only probe: PASS (mysql)` and `Preflight passed.`
- [ ] Start backend + frontend:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations
  ```
- [ ] Confirm `GET /health` returns `"status": "ok"` and `"database": {"available": true, "backend": "mysql"}`.

---

## 1. Authentication, Enrollment & Face Identity (No Auth Bypass)

- [ ] Open `/dms/admin/enrollment`, authenticate with configured `DMS_ADMIN_BOOTSTRAP_SECRET`, and issue a one-time enrollment code for `Driver_001`.
- [ ] Open `/test3`, sign in with `Driver_001` + one-time code, verify session persists across browser refresh (`/api/auth/me`).
- [ ] Enable camera, confirm single-face enrollment / returning-driver verification works cleanly.
- [ ] Verify wrong face / no face / multiple faces fail closed (`UNKNOWN` / session paused — never `NORMAL`).
- [ ] Verify Logout revokes session and returns cleanly to login gate.

---

## 2. Adaptive Driver Calibration Wizard (`Calibration` view)

- [ ] Start Calibration while seated straight with good lighting; verify all 5 steps advance with real quality feedback.
- [ ] Verify calibration is **BLOCKED** if driver intentionally closes eyes (`DROWSY`) or looks away (`DISTRACTED`).
- [ ] Verify **Timeout**, **Retry**, **Cancel**, and **Recalibrate** buttons work as expected.
- [ ] Confirm scalar profile persists across tab navigation/reload within session (`sessionStorage`) and contains ZERO raw images or face embeddings.

---

## 3. Realtime Overlays & 3D Driver Head (User Mode vs Engineering Mode)

- [ ] In **User Mode (`driving`)**: verify clean cockpit without debug clutter or overlay checkboxes blocking the camera.
- [ ] Switch to **Engineering Mode (`engineering`)**: toggle each overlay individually — `Face box`, `Full Face Mesh / Eyes / Mouth / Pose`, `Phone boxes`, `Iris gaze`, `L2CS gaze`, `Hand landmarks`, `Hand boxes`, `Virtual pointer`, `3D head`.
- [ ] Verify mirrored preview alignment: turning head left/right and raising hand left/right align 1:1 with canvas overlays and 3D Head orientation (no inverted yaw/pitch/roll!).
- [ ] Resize window across `1366×768`, `1440×900`, `1920×1080` while camera runs — verify overlays do NOT drift or clip.
- [ ] Cover camera / step out of frame — verify 3D Head shows `NO FACE` / `UNKNOWN` and does NOT retain stale rotation.

---

## 4. AI Engineering Test Center (`Trung tâm AI` / `AI Test Center`)

- [ ] Open **Trung tâm AI** in Engineering Mode; click **Chạy kiểm thử toàn bộ (Fixture)** and confirm all 6 cards return `alert_authorized: false`.
- [ ] With camera ON, run **Test Live Frame** on each model:
  - [ ] **Eye State CNN**: compare open eyes vs closed eyes against EAR/PERCLOS.
  - [ ] **Yawning CNN**: confirm preprocessing pipeline stages report `224×224 RGB NCHW` and confirm whether BlazeFace asset is installed or still reporting `BLAZEFACE_ASSET_MISSING`.
  - [ ] **Gaze L2CS-Net**: look straight, left, right, down; confirm decoded `yaw_deg`/`pitch_deg` signs match camera geometry.
  - [ ] **Head Pose SolvePnP**: verify `Yaw/Pitch/Roll` and `reprojection_error_px`.
  - [ ] **Hand Gesture Recognition**: test `Open_Palm`, `Closed_Fist`, `Pointing_Up`, `Thumb_Up`, `Thumb_Down`, `Victory` on real hand.
  - [ ] **Phone Detection + Association**: test real phone AND hard-negative objects (wallet, mouse, remote) and inspect false positives.

---

## 5. Drowsiness & Yawning Live Behavioral Checks

- [ ] Normal blinks (< 0.4s): **0 false warnings**.
- [ ] Prolonged eye closure (>= 2.0s): triggers `DROWSY` warning + audio alert; opening eyes recovers cleanly after hysteresis hold.
- [ ] Normal talking / brief mouth opening: **0 false yawn warnings**.
- [ ] Prolonged genuine yawn (>= 1.5s): triggers `YAWNING` once (no duplicate spam during same yawn); repeated yawns increment `yawn_count_window`.
- [ ] Head nodding down repeatedly: increments `nod_count` and sets `head_nodding` candidate.

---

## 6. Phone + Gaze + Hand Intelligence (10 Scenarios)

- [ ] Phone resting on desk while looking straight -> `PHONE_DETECTED_IDLE` (NO warning!).
- [ ] Holding phone while looking straight -> `PHONE_POSSIBLY_HELD` (NO warning!).
- [ ] Looking down at phone continuously (>= 2.5s) -> `SUSTAINED_PHONE_DISTRACTION_CANDIDATE` (shadow diagnostic; verify reason codes).
- [ ] Wallet / mouse / TV remote held up -> check false positive rate and verify `EVIDENCE_INSUFFICIENT` guard.

---

## 7. Virtual Hand Control Screen (`PARKED_DEMO` / `SIMULATION` Only)

- [ ] Verify Virtual Controls remain **locked** in Driving mode and without `Xe dừng yên (Demo)` checked.
- [ ] In Engineering Mode + `Xe dừng yên (Demo)` + active verified session:
  - [ ] Hold `Open_Palm` -> panel opens (never opens on brief accidental wave).
  - [ ] Move index finger -> virtual pointer tracks smoothly both on Virtual Hand Screen and camera canvas reticle.
  - [ ] Hover + Pinch -> activates Maps/Music/Phone demo once, enforces cooldown and release-required before next click.
  - [ ] Swipe Left / Right & Keyboard `ArrowLeft`/`ArrowRight`/`Enter`/`Escape` -> navigates destinations cleanly.
  - [ ] Show two hands -> pauses safely (`TWO HANDS · CONTROL PAUSED`).
  - [ ] Remove hand -> transitions to `HAND LOST` and closes cleanly after timeout.
  - [ ] Trigger an active drowsiness alert -> verify single gesture CANNOT dismiss required safety alert.

---

## 8. Pending Blocker Recovery Procedures

### A. Yawning BlazeFace ROI Asset (`blaze_face_short_range.tflite`)
1. Export/download the exact `blaze_face_short_range.tflite` used in the Kaggle Yawning V1 training notebook (do NOT substitute MediaPipe's unverified bundled `face_detection_short_range.tflite` without proving preprocessing parity).
2. Place at `DiQuaMuaHaa/ai_artifacts/yawning/models/blaze_face_short_range.tflite`.
3. Compute SHA-256 (`Get-FileHash -Algorithm SHA256`) and set `YAWNING_CNN_DETECTOR_SHA256=<sha256>` + `YAWNING_CNN_ENABLED=1` in `DiQuaMuaHaa/backend/.env`.
4. Verify in `AI Test Center -> Yawning CNN` that `BLAZEFACE_ASSET_MISSING` clears and run multi-subject webcam validation (talking vs real yawns).

### B. Phone V2 Stage 2 Promotion Gate (`phone_v2_stage2.onnx`)
1. Copy finished Kaggle ONNX + `metadata.json` to `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/`.
2. Evaluate on an **independent holdout hard-negative dataset** (NEVER the 200 training hard negatives in `hard_negatives/train/`):
   ```powershell
   python scripts/Evaluate-PhoneModels.py `
     --model DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx `
             DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx `
     --negatives-dir <PATH_TO_INDEPENDENT_HOLDOUT_NEGATIVES> `
     --dataset-role independent_holdout
   ```
3. Promote to shadow (`PHONE_V2_STAGE2_ENABLED=1` + `PHONE_V2_STAGE2_SHA256=<sha256>`) only if Stage 2 beats V1 on independent holdout FP rate and recall within laptop latency budget.
