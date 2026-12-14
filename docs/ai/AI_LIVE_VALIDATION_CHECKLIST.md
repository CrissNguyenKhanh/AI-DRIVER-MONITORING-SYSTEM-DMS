# SafeDrive AI V14 — Physical Webcam & Live AI Validation Checklist

> **Verification Status:** `PHYSICAL WEBCAM VALIDATION: PENDING` | `AUTHENTICATED BIOMETRIC E2E: PENDING` | `PHONE V2 STAGE 2 CHECKPOINT: BLOCKED_STAGE1_DUPLICATE_IN_DIR`
> Complete every stationary laptop check below on real hardware with live MySQL before promoting any shadow AI model to `LIVE_VALIDATED` or `APPROVED_FOR_ACTIVATION`.

---

## 0. Model Operating Levels & Unambiguous Promotion Gate Order

Never conflate enabling diagnostic/shadow inference with granting production safety-alert authority:

| Level | Description | Alert Authority (`alert_authorized`) | How Activated |
|---|---|---:|---|
| **1. Disabled** | Model is not loaded at startup (`load_status: DISABLED`). | `false` | Default for unvalidated shadow models (`*_ENABLED=0`). |
| **2. Engineering Probe** | On-demand or bounded 2-second Live Auto-Probe inside `AI Engineering Test Center` (`POST /api/dms/test-center/probe`). Zero `.env` edits, zero raw image storage. | `false` (hardcoded) | Engineering Mode UI toggle + authenticated DMS session. |
| **3. Shadow Inference** | Runs asynchronously alongside geometric baseline to record live latency, agreement, and diagnostics (`load_status: SHADOW`). | `false` | Explicit `.env` shadow opt-in (e.g., `YAWNING_CNN_ENABLED=1`, `EYE_STATE_CNN_ENABLED=1`) — **never** authorizes alerts on its own! |
| **4. Active Baseline** | Current production geometric/visibility path (`EAR/PERCLOS`, `MAR`, `SolvePnP`, `phone_yolo.onnx` visibility-only). | Geometric baseline only | Default runtime policy. |
| **5. Approved Alert Authority** | Promoted ML model authorized to participate in official driver alerts. | `true` (only after gate 6) | Requires completing ALL 6 gates in strict order below. |

**Strict 6-Stage Promotion Gate Sequence (No Contradiction):**
1. `ARTIFACT_AVAILABLE` — Valid file + SHA-256 + metadata schema (provenance verified).
2. `TECHNICAL_VALIDATED` — ONNX/Task checker PASS + PyTorch↔ONNX parity PASS + preprocessing verified.
3. `INTEGRATED_SHADOW` — Wired into `CentralModelRegistry`, `AsyncInferencePipeline`, and `AI Engineering Test Center` with `alert_authorized: false`. *(Current level for Eye CNN, Yawning CNN, L2CS Gaze ONNX, Hand Gesture Task, Phone V1, and Phone V2 Stage 1.)*
4. `OFFLINE_EVALUATED` — Independent driver-disjoint positive + hard-negative holdout passes thresholds (FP rate `<= 5.0%`, no recall regression, latency within CPU budget).
5. `LIVE_VALIDATED` — This physical laptop webcam checklist signed off across all required scenarios.
6. `APPROVED_FOR_ACTIVATION` — Explicit operator release approval enabling alert participation.

---

## 1. Startup, Shutdown & Operating Modes (Windows + XAMPP MySQL)

Use the real repository scripts (do **NOT** mutate MySQL or install packages inside another repository's venv):

| Mode | Command | Telegram / External Integrations | Exact Local URLs & Ports |
|---|---|---|---|
| **Preflight Check Only** | `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | Off (read-only MySQL probe) | Checks `D:\python\python.exe`, `MySQL :3306` |
| **Local Demo Mode (Recommended for Webcam Validation)** | `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations` | **Disabled** (`DMS_DISABLE_EXTERNAL_INTEGRATIONS=1`; Telegram polling/messages off) | Frontend: `https://127.0.0.1:5173`<br>DMS Backend: `http://127.0.0.1:8000` |
| **Full External Integrations Mode** | `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1` | **Enabled** (Telegram polling/webhook active if `TELEGRAM_BOT_TOKEN` configured in `backend/.env`) | Frontend: `https://127.0.0.1:5173`<br>DMS Backend: `http://127.0.0.1:8000` |
| **Safe Shutdown** | `powershell -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1` | Cleanly stops ONLY owned PIDs recorded in `.runtime/dev-processes.json` | Releases ports `8000` and `5173` |

- [ ] Confirm XAMPP MySQL is listening on `127.0.0.1:3306` and `-CheckOnly` prints `Database read-only probe: PASS (mysql)`.
- [ ] Start local demo mode and confirm `http://127.0.0.1:8000/health` returns `"status": "ok"` and `"database": {"available": true, "backend": "mysql"}`.
- [ ] Open `https://127.0.0.1:5173/test3` in Chrome/Edge (accept local dev TLS certificate if prompted).

---

## 2. Authentication, Returning Driver & Session Lifecycle (No Auth Bypass)

Check existing verified-driver flow **FIRST** — do **NOT** unnecessarily create a new `Driver_001` or trigger face replacement if the driver already has a verified profile in MySQL:

- [ ] **Returning Verified Driver:** If your driver ID is already enrolled in MySQL, sign in with your existing session or returning-driver flow and verify face matching grants the monitoring session cleanly.
- [ ] **New Enrollment (Only if Driver ID Not Yet Enrolled):** Open `https://127.0.0.1:5173/dms/admin/enrollment`, authenticate with configured `DMS_ADMIN_BOOTSTRAP_SECRET`, issue a one-time enrollment code, sign in on `/test5` or `/test3`, and complete single-face registration.
- [ ] **Telegram Approval (Full Mode Only):** If testing face replacement or owner approval, run without `-NoExternalIntegrations` and confirm Telegram Accept/Reject flow works end-to-end.
- [ ] **Fail-Closed Identity Guards:** Confirm no face, wrong face, or multiple faces fail closed (`UNKNOWN` / session paused — never `NORMAL`).
- [ ] **Session Refresh, Timeout & Logout:** Refresh browser (`/api/auth/me` restores session), verify camera permission retry/recovery, test session timeout behavior, and confirm Logout revokes the token and clears session-scoped calibration.

---

## 3. Adaptive Calibration Wizard (Driver + Session Isolation)

- [ ] Complete all 5 steps while seated upright in normal lighting; confirm quality gates advance cleanly.
- [ ] Confirm calibration **blocks** recording samples when eyes are closed (`DROWSY`) or head is turned (`DISTRACTED`).
- [ ] Verify **Timeout**, **Retry**, **Cancel**, and **Recalibrate** controls behave cleanly.
- [ ] Confirm `sessionStorage` stores scalar-only values keyed by BOTH `driverId` and `sessionId` (zero raw face images/embeddings) and does **NOT** leak across different drivers or new sessions.

---

## 4. Recovered Yawning BlazeFace Status (V13–V14 Truthful Baseline)

> [!NOTE]
> **DO NOT re-download `blaze_face_short_range.tflite` if the hash below already matches.**
> - **Artifact Path:** `DiQuaMuaHaa/ai_artifacts/yawning/models/blaze_face_short_range.tflite` (`229,746 bytes`)
> - **Source:** Official Google MediaPipe Tasks FaceDetector (`float16/1`)
> - **Recovered SHA-256:** `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`
> - **Provenance Note:** `training_hash_archived = false` (the original Kaggle notebook detector hash was not archived, so bit-exact training detector identity cannot be proven without the original file).
> - **Verified Technical Evidence:** `15/15` real human-face ROI detections `VALID` + **`2,376` real BlazeFace + Yawning V1 ONNX executions** during the 600s replay soak (`0` errors).
> - **Authority Policy:** **MAR (`mouth_metrics.py`) remains the authoritative baseline.** Setting `YAWNING_CNN_ENABLED=1` enables **shadow inference ONLY** — it does **NOT** grant production alert authority. Physical webcam validation remains **PENDING**.

---

## 5. AI Engineering Test Center — Live AI Test Mode (No `.env` Edits Required)

- [ ] Switch to **Engineering Mode** (`engineering`), open **AI Engineering Test Center**, and confirm banner shows:
  - `ALERT AUTHORITY: LOCKED (SHADOW ONLY)`
  - `RAW WEBCAM STORAGE: OFF`
  - `Yawning BlazeFace ROI: READY (Official MediaPipe Tasks float16/1)`
  - `Phone V2 Stage 2 Provenance Guard: STAGE 1 DUPLICATE BLOCKED` (until authentic 30-epoch Stage 2 is supplied).
- [ ] Toggle individual model checkboxes ON/OFF and confirm disabled models are skipped cleanly.
- [ ] Click **Chạy toàn bộ (Live Frame)** with camera ON — confirm all 6 cards show real `Status`, `Latency`, `Confidence`, `Frequency / Mode`, `Last Inference`, `Fallback`, `Reason Codes`, and `Alerts: OFF`.
- [ ] Toggle **Live Auto-Probe (2s)** ON for 10 seconds, then click **Dừng Live Test** (and verify turning camera OFF automatically stops Live Auto-Probe).
- [ ] On the Phone card, switch `Phone ONNX target` across `v1_onnx`, `v2_stage1`, and `v2_stage2` — confirm `v1_onnx` and `v2_stage1` run cleanly and `v2_stage2` fails closed cleanly with fallback `PHONE_YOLO_V1_ONNX` without crashing.

---

## 6. Drowsiness & Yawning Live Behavioral Matrix (12 Scenarios — Exact `config.py` Thresholds)

**Active Runtime Thresholds (`DiQuaMuaHaa/backend/data/dms/config.py`):**
`EAR closed = 0.21` | `EAR open = 0.23` | `eye_closed_ratio = 0.65` | `prolonged_closure_seconds = 2.0s` | `partial_closure_seconds = 4.0s` | `PERCLOS >= 0.40` (window `30.0s`, min obs `3.0s`, min coverage `0.50`) | `yawn_minimum_mar = 0.30` | `yawn_baseline_open_ratio = 2.4×` | `yawn_minimum_duration_seconds = 1.5s` | `yawn_cooldown_seconds = 4.0s` | `yawn_repeat_threshold = 2` within `120.0s` | `yaw >= 20.0°` | `pitch >= 15.0°` | `roll >= 20.0°` | `distraction_seconds = 2.0s`.

| # | Scenario (Stationary Laptop) | Expected Baseline & CNN Signals | Expected Alert / Recovery Behavior | Status | Actual Observation |
|---|---|---|---|---|---|
| 1 | Look straight, eyes open | `EAR > 0.23`, Eye CNN `OPEN`, `MAR < 0.22`, pose `FORWARD` | `NORMAL`, 0 alerts | `PENDING` | |
| 2 | Normal blink (`< 0.4s`) | Brief EAR dip (`< 2.0s`), blink counter increments | **0 false drowsiness alerts** | `PENDING` | |
| 3 | Prolonged eye closure (`>= 2.0s`) | `EAR <= 0.21` (or `<= 0.65×` baseline) for `>= 2.0s`; Eye CNN `CLOSED` (shadow) | Triggers `DROWSY` + audio once; no spam | `PENDING` | |
| 4 | Open eyes & recover | `EAR >= 0.23` sustained past hysteresis | Recovers cleanly from `DROWSY` to `NORMAL` | `PENDING` | |
| 5 | Normal talking (`5–10s`) | Transient MAR oscillations `< 1.5s` | **0 false yawn alerts** (speech rejected) | `PENDING` | |
| 6 | Short open mouth (`~0.8s`) | `MAR >= 0.30` for `< 1.5s` | **0 false yawn alerts** | `PENDING` | |
| 7 | Prolonged genuine yawn (`>= 1.5s`) | `MAR >= 0.30` & `>= 2.4×` baseline for `>= 1.5s`; Yawning CNN `YAWN` (shadow) | Triggers **single** `YAWNING` event (deduplicated + `4.0s` cooldown); distinct from `DROWSY` | `PENDING` | |
| 8 | Repeated yawns (`>= 2` in `120s`) | `yawn_count_window >= 2` | Escalates fatigue/yawn evidence cleanly | `PENDING` | |
| 9 | Hand covering mouth during yawn | Mouth landmarks degraded/occluded; MAR/Yawn CNN uncertainty | Fails safely (`UNKNOWN` / degraded), no phantom lock | `PENDING` | |
| 10 | Head down (`pitch >= 15°` for `>= 2.0s`) | Head pose `DOWN` (`head_down` candidate); distinguishes from closed eyes | `DISTRACTED` (not falsely misclassified as eye closure alone) | `PENDING` | |
| 11 | Repeated head nodding | Sequential pitch dips | Increments `nod_count` & sets `head_nodding` candidate | `PENDING` | |
| 12 | Lost face landmarks (cover lens / step away) | `face_detected = false` | Transitions to `UNKNOWN` / `NO FACE` — **never** `NORMAL` or fake `CLOSED` | `PENDING` | |

---

## 7. Phone + Gaze + Hand Intelligence — Complete 10-Scenario Matrix

> Client-reported confidence is **never** authoritative; phone visibility alone **never** proves distraction (`fixation_3d_verified: false`, `alert_authorized: false`). Sustained threshold from `PhoneGazeHandIntelligence`: `2.0s` (`phone_loss_grace_ms = 400 ms`, `max_sync_gap_ms = 1000 ms`, `min_phone_confidence = 0.45`).

| # | Scenario | Expected Detector Result | Expected Fusion State (`PhoneGazeHandIntelligence`) | Expected Alert Behavior | Required Evidence | Min Duration (Config) | Recovery Condition | Status | Actual Observation |
|---|---|---|---|---|---|---:|---|---|---|
| 1 | No phone, looking straight | `NO_PHONE` | `NO_PHONE` | None (`NORMAL`) | Fresh face + forward pose/gaze | `0s` | N/A | `PENDING` | |
| 2 | Phone resting on desk | `PHONE_DETECTED` (no hand overlap) | `PHONE_DETECTED_IDLE` | **NO distraction warning** | Phone box + `FORWARD` gaze/pose | `0s` | Phone leaves frame → `NO_PHONE` | `PENDING` | |
| 3 | Phone on dashboard/stand mount | `PHONE_DETECTED` (stationary, no hand) | `PHONE_DETECTED_IDLE` | **NO distraction warning** | Phone box + `FORWARD` gaze/pose | `0s` | Phone leaves frame → `NO_PHONE` | `PENDING` | |
| 4 | Holding phone while looking straight | `PHONE_DETECTED` + hand proximity | `PHONE_POSSIBLY_HELD` | **NO distraction warning** (usage unconfirmed) | Phone box + hand box overlap/dist `<0.22` + `FORWARD` gaze/pose | `0s` | Put phone down or look forward → `NO_PHONE` / `IDLE` | `PENDING` | |
| 5 | Looking down at phone continuously | `PHONE_DETECTED` + hand + `DOWN` gaze/pose | `POSSIBLE_PHONE_INTERACTION` → `SUSTAINED_PHONE_DISTRACTION_CANDIDATE` | Shadow diagnostic candidate + `reason_codes`; official alert stays OFF until Stage 2 & live validation | Synced `DOWN` gaze (`gap <= 1000ms`) or `DOWN` pose + hand + phone conf `>= 0.45` | **`>= 2.0s`** | Look `FORWARD` → resets timer immediately | `PENDING` | |
| 6 | Phone brought near ear with hand | `PHONE_DETECTED` + hand + face proximity (`<0.28`) | `POSSIBLE_PHONE_INTERACTION` → `SUSTAINED_PHONE_DISTRACTION_CANDIDATE` | Shadow diagnostic (`phone_near_ear`, `hand_proximity`) | Phone + hand + face proximity | **`>= 2.0s`** | Lower phone away from face → resets | `PENDING` | |
| 7 | Holding wallet (hard negative) | `NO_PHONE` or low-conf rejected (`<0.45`) | `NO_PHONE` or `EVIDENCE_INSUFFICIENT` | **0 false warnings** | Record V1 vs Stage 1 FP behavior | `0s` | Remove object | `PENDING` | |
| 8 | Holding computer mouse or TV remote | `NO_PHONE` or low-conf rejected (`<0.45`) | `NO_PHONE` or `EVIDENCE_INSUFFICIENT` | **0 false warnings** (note: V1 has `2%` mouse FP `@0.60`, Stage 1 has `68%`) | Record V1 vs Stage 1 FP behavior | `0s` | Remove object | `PENDING` | |
| 9 | Partial occlusion / brief detection drop | Temporary `NO_PHONE` (`<= 400ms`) then lost (`> 400ms`) | `EVIDENCE_INSUFFICIENT` (`temporary_phone_loss_grace`) → `NO_PHONE` after `> 400ms` | No crash, no stuck warning | Monotonic timestamps | `400ms` grace | Sustained absence `> 400ms` resets to `NO_PHONE` | `PENDING` | |
| 10 | Gaze stale, lost face, or brief side glance (`< 2.0s`) | Gaze `valid=false` or side `LEFT`/`RIGHT` without phone | `gaze_unavailable` / `LOOKING_AWAY` (no phone) or `EVIDENCE_INSUFFICIENT` (phone + no synced gaze) | No fabricated 3D fixation; brief glance `< 2.0s` = **0 alert** | Freshness check (`max_age_ms = 1000ms`) | `< 2.0s` glance | Face/gaze returns `FORWARD` | `PENDING` | |

---

## 8. Virtual Hand Control Screen (Server-Verified `PARKED_DEMO` / `SIMULATION` Only)

> **Scope Boundary:** `Bản đồ (Demo)`, `Nhạc (Demo)`, and `Điện thoại (Demo)` are **simulated UI demos only** — zero real vehicle control and zero real external app/telephony integration.

- [ ] Confirm virtual controls are **LOCKED** in `User Mode (driving)` and whenever `Xe dừng yên (Demo)` is unchecked (`POST /api/dms/hand/gesture` returns `CONTEXT_BLOCKED`).
- [ ] In Engineering Mode + `Xe dừng yên (Demo)` + active session (authorizes server-side `POST /api/dms/hand/context`):
  - [ ] **Open Palm hold (`>= 0.8s`):** opens panel (brief wave does NOT open).
  - [ ] **Index pointer tracking:** smooth reticle tracking on both panel and camera canvas.
  - [ ] **Hover + Pinch click:** triggers `Bản đồ (Demo)` / `Nhạc (Demo)` / `Điện thoại (Demo)` once.
  - [ ] **Cooldown (`1.5s`) + Release required:** holding pinch does NOT repeat-fire.
  - [ ] **Swipe Left / Right:** cycles cockpit destinations (`Dashboard`, `Diagnostics`, `Calibration`, `Reports`, `Simulation`, `Settings`).
  - [ ] **Closed Fist / `Esc`:** closes panel cleanly.
  - [ ] **Two hands shown:** pauses immediately (`TWO HANDS · CONTROL PAUSED`).
  - [ ] **Lost hand:** transitions to `HAND LOST` and closes safely after timeout.
  - [ ] **Stale frame & session change:** stale timestamps rejected; switching session/logout revokes server hand context (`context: "DRIVING"`).
  - [ ] **Mouse/Keyboard fallback:** clicks + `ArrowLeft`/`ArrowRight`/`Enter`/`Escape` work identically without camera gestures.
  - [ ] **Safety Alert Protection:** while a `DROWSY` / safety alert is active, a single hand gesture **CANNOT** dismiss or silence the required alert.

---

## 9. 3D Driver Head, Realtime Overlays & Gaze Geometry

- [ ] Toggle each overlay independently in Engineering Mode: `Face box`, `Full Face Mesh / Eyes / Mouth / Pose`, `Phone boxes`, `Iris gaze`, `L2CS gaze`, `Hand landmarks`, `Hand boxes`, `Virtual pointer`, `3D head`.
- [ ] Turn head left/right, pitch up/down, tilt roll left/right — confirm mirrored camera preview, landmarks, gaze vector arrow, and 3D Head rotation match physical motion (report any inverted axis before promotion!).
- [ ] Resize window across `1366×768`, `1440×900`, `1920×1080` while monitoring runs — confirm zero overlay drift, zero clipping, and zero duplicate WebGL contexts.
- [ ] Cover camera — confirm 3D Head displays `NO FACE` / `UNKNOWN` and does **NOT** freeze on stale head angles or stale gaze vectors.

---

## 10. Phone V2 Stage 2 Recovery Procedure (Only When Authentic 30-Epoch ZIP Is Available)

`Phone_V2_Stage2/` currently holds a byte-identical copy of Stage 1 (`best.pt` SHA-256 `67494fd8...`, 20 epochs, `name=phone_v2_stage1`) and is blocked by the provenance guard. When you recover the authentic 30-epoch `SafeDrive_Phone_V2_Stage2_Final.zip` from Kaggle:

1. Extract to a temporary staging directory first and verify `args.yaml` (`epochs: 30`) and `Get-FileHash best.pt -Algorithm SHA256` != `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d`.
2. Copy verified checkpoint/reports into `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/` (preserving `hard_negatives/`).
3. Export both `960×960` reference and `640×640` laptop candidate using the isolated `.runtime/onnx_pkg` environment:
   ```powershell
   & "D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe" scripts/Export-PhoneYoloOnnx.py `
     --pt "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\best.pt" `
     --out "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\phone_v2_stage2.onnx" `
     --meta "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\metadata.json" `
     --stage 2 --imgsz 960 --extra-sys-path ".runtime\onnx_pkg"
   ```
4. Evaluate against `phone_yolo.onnx` (V1) and `phone_v2_stage1.onnx` on an **independent holdout dataset** (NEVER the 200 training negatives in `hard_negatives/train/`): must achieve **negative FP rate `<= 5.0%`**, **recall `>= V1`**, and **P95 latency `<= 350–400 ms`** at the calibration-selected threshold before promotion.
