# SafeDrive AI â€” Authenticated Cockpit QA & Real Functional Validation Report

- **Date:** 2026-12-15 (Asia/Bangkok)
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Starting HEAD:** `614b597`
- **Fix Commits Recorded:** `d147afa` (`fix(ui)`), `13dc9f6` (`fix(adas)`), `c89e2fa` (`fix(audio)`)
- **Validation Stack:** Real Flask Backend (`http://127.0.0.1:8000`, `DISABLE_EXTERNAL_INTEGRATIONS=1`) + XAMPP MySQL (`11/11` tables) + Real Production Frontend Bundle (`dist/` via preview+WS proxy `http://127.0.0.1:4175`) + Authenticated `Driver_001` Chromium Browser Session (real operator login via standard returning-driver flow; **no auth bypass, no secrets logged/committed, no MySQL reset**).

---

## 1. Evidence Classification Summary (Strict Honesty Matrix)

| Verification Class | Status | Exact Scope & Evidence |
| --- | --- | --- |
| **API PASS** | **PASS** | All 14 Model Registry entries audited live (`GET /api/dms/models/registry`); `PARKED_DEMO` allowed Virtual Hand Context + `Open_Palm` dwell â†’ `OPEN_PANEL` + release-required + `Closed_Fist` â†’ `CLOSE_PANEL` + multi-hand pause + lost-hand timeout + safety-alert override verified live; all 6 AI Test Center fixture probes (`Eye`, `Yawning`, `Gaze`, `Head Pose`, `Hand`, `Phone`) returned `HTTP 200`; backend regression **287 PASS, 1 SKIP** (288 total). |
| **Browser PASS** | **PASS** | Unauthenticated fail-closed gates, landing `/`, `/test5`, `/dms/admin/enrollment`, `/demo/road-driving`, and 404 route verified in prior pass (`614b597`); frontend unit suite **330/330 PASS**, ESLint **0 errors** (2 pre-existing legacy medical warnings), Vite build **PASS**. |
| **Authenticated Browser PASS** | **PASS** | Real authenticated `Driver_001` session walked all **10 `/test3` sidebar views** (`nav-monitor`, `nav-driver`, `nav-sessions`, `nav-analytics`, `nav-calibration`, `nav-testCenter`, `nav-handControl`, `nav-diagnostics`, `nav-privacy`, `nav-settings`) + authenticated **`/adas-simulation`** across **`1366Ã—768`**, **`1440Ã—900`**, and **`1920Ã—1080`**. All 4 bugs found inside the authenticated cockpit (`BUG-008`, `BUG-009`, `BUG-010`, `BUG-011`) were fixed, rebuilt, and **retested PASS inside the same authenticated session** with **0 console errors**, **0 page errors**, and **0 horizontal overflow**. |
| **Physical Webcam PASS** | **PASS (Live Runtime & 6-Model Pipeline)** | Completed 3-phase live physical webcam acceptance with the operator seated at the laptop (`Driver_001` real Face Verification, `1,791` attention frames, `1,079` phone intelligence frames, `680` hand frames, `663` L2CS gaze frames, `370` `PARKED_DEMO` hand gesture events, `89` saved alerts, `6/6` Live-Frame AI Test Center probes PASS, `0` console errors, `0` HTTP 500s). Fixed 6 live physical-webcam bugs (`BUG-012`..`BUG-017`). |
| **Model Accuracy NOT VERIFIED** | **NOT VERIFIED** | Live webcam confirms end-to-end runtime, overlays, calibration, alerts, and 6-model execution, not statistical benchmark accuracy. Multi-subject precision/recall/FAR/FRR, Phone V2 Stage 2 independent holdout (`<=5%` negative-image FP rate, recall parity with V1), and quantitative L2CS angular error remain **NOT VERIFIED**. |
| **Remaining Blockers** | **OPEN** | 1) Phone V2 Stage 2 independent holdout evaluation & CPU latency gate (remains `DISABLED`/shadow-only; V1 ONNX remains active shadow baseline). 2) Optional local road sample video (`public/samples/road_demo.mp4` not bundled in Git; operator selects any local MP4/WebM via `Select road video`). 3) Yawning BlazeFace `training_hash_archived=false` (official MediaPipe artifact verified on live webcam `12.9 ms` `roi_status=VALID`, MAR remains alert authority). |

---

## 2. Full 14-Model Activation Audit (`GET /api/dms/models/registry`)

Observed live from authenticated `GET /api/dms/models/registry` (`phone_selection.selected = v1_onnx`, `yawning_blazeface_ready = true`, **1 READY / 4 SHADOW / 8 DISABLED / 1 UNVERIFIED / 0 MISSING / 0 ERROR**, **0/14** with `alert_activation_allowed = true`):

| # | Model ID | Artifact / Backend | Feature Flag (Default) | Runtime Status | Camera Input | Inference Execution | UI Output | Alert Authority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `head_pose_pnp_v1` | OpenCV SolvePnP + MediaPipe 468 landmarks (`SYNTHETIC_ONLY`) | Always-on geometry | **READY** | Live FaceMesh landmarks (on `/test3`) | Continuous on fresh decoded FaceMesh frames + Test Center probe (`32.6 ms` fixture) | 3D Driver Head (`Yaw`/`Pitch`/`Roll`), `TÆ° tháº¿ Ä‘áº§u` tile, Head Distraction metric | Baseline distraction rules only (`alert_activation_allowed: false` on registry entry) |
| 2 | `phone_yolo_v1_onnx` | `phone_yolo.onnx` (`v1_onnx` active selection) | `PHONE_DETECTION_ENABLED` (shadow) | **SHADOW** | Downscaled JPEG frame via `/api/vision/phone` / WS | Async throttled loop during active camera + Test Center probe (`451.6 ms` fixture) | Phone bounding box, `Äiá»‡n thoáº¡i` tile (non-red visibility), Phone Comparison card | **NO** (`alert_activation_allowed: false`; visibility-only never triggers danger alert) |
| 3 | `gaze_v1_onnx` | `ai_artifacts/gaze/models/gaze_v1.onnx` (L2CS-Net ResNet50) | `L2CS_GAZE_ENABLED` (opt-in toggle) | **SHADOW** | Cropped face JPEG when user enables `L2CS-Net Gaze` | Async bounded HTTP/worker when toggled ON + Test Center probe (`498.6 ms` fixture) | Gaze arrow overlay, `GazeWindshieldHud`, `GazePanel`, Test Center logits/angles | **NO** (`alert_activation_allowed: false`) |
| 4 | `gaze_l2cs_safetensors` | Legacy L2CS `.safetensors` reference checkpoint | Shadow reference | **SHADOW** | Not sent by default (ONNX path preferred) | Reference / fallback metadata only | Registry table status | **NO** (`alert_activation_allowed: false`) |
| 5 | `hand_mlp_legacy` | Legacy MediaPipe landmark MLP pickle | Legacy shadow | **SHADOW** | Hand landmarks (when tracking enabled) | Legacy compatibility diagnostics | Registry table / diagnostics | **NO** (`alert_activation_allowed: false`) |
| 6 | `landmark_mlp_legacy` | Legacy face landmark `.pkl` classifier | Unverified (`ALLOW_UNVERIFIED` off) | **UNVERIFIED** | Blocked from production decisions | Fail-closed unverified | Registry table warning badge | **NO** (`alert_activation_allowed: false`) |
| 7 | `eye_state_v1` | `ai_artifacts/models/eye_state_v1.onnx` (MobileNetV3 Small) | `EYE_STATE_CNN_ENABLED=0` | **DISABLED** | Opt-in eye crop when flag ON or Test Center probe | On-demand Test Center probe (`12.4 ms` fixture); continuous only when flag ON | AI Test Center Eye card (compared vs EAR/PERCLOS) | **NO** (EAR/PERCLOS baseline remains authoritative) |
| 8 | `yawning_v1` | `ai_artifacts/yawning/models/yawning_v1.onnx` + `blaze_face_short_range.tflite` (`READY`) | `YAWNING_CNN_ENABLED=0` | **DISABLED** | Opt-in face ROI when flag ON or Test Center probe | On-demand Test Center probe (`5.7 ms` fixture); continuous only when flag ON | AI Test Center Yawning card (`BlazeFace ROI: READY`, compared vs MAR) | **NO** (MAR temporal baseline remains authoritative) |
| 9 | `hand_gesture_v1` | `ai_artifacts/hand_gesture/models/gesture_recognizer.task` | `HAND_GESTURE_V1_ENABLED=0` (UI toggle in `PARKED_DEMO`) | **DISABLED** | Hand crop / MediaPipe task in Test Center or Demo mode | On-demand Test Center probe (`71.8 ms` fixture); `PARKED_DEMO` state machine verified | `VirtualHandScreen`, `HandControlPanel`, `Cá»­ chá»‰` tile, 9-gesture Guide Modal | **NO** (Demo UI control only when server `PARKED_DEMO` authorized; never controls real vehicle) |
| 10 | `phone_v2_stage1` | `Phone_V2_Stage1` ONNX 960/640 | `DMS_PHONE_MODEL_SELECT` | **DISABLED** | Not active unless explicitly selected | On-demand evaluation / comparison | AI Test Center Phone Comparison card (`DISABLED`) | **NO** (`alert_activation_allowed: false`) |
| 11 | `phone_v2_stage2` | `Phone_V2_Stage2` ONNX 960 (640 exp) | `PHONE_V2_STAGE2_ENABLED=0` | **DISABLED** | Not active unless explicitly enabled in shadow | Shadow / evaluation candidate only (`Holdout Ä‘á»™c láº­p: PENDING`) | AI Test Center Phone Comparison card (`DISABLED`, honest train-only note) | **NO** (blocked until independent holdout + latency gates pass) |
| 12 | `smoking_detector` | No validated artifact | Off | **DISABLED** | None | Not executed | Registry table (`DISABLED`) | **NO** |
| 13 | `adas_road_object_detector` | ADAS road simulation detector | ADAS simulation route only | **DISABLED** (in DMS cockpit) | Uploaded road video frame on `/adas-simulation` | Runs on-demand per submitted ADAS frame | `/adas-simulation` bounding boxes (Simulation Only) | **NO** |
| 14 | `adas_depth_estimator` | ADAS relative depth estimator | ADAS simulation route only | **DISABLED** (in DMS cockpit) | Uploaded road video frame on `/adas-simulation` | Runs on-demand per submitted ADAS frame | `/adas-simulation` relative depth heatmap (no metric claim) | **NO** |

**Key Takeaways:**
- **Continuous default cockpit inference:** MediaPipe FaceMesh landmarks (client) + `head_pose_pnp_v1` (SolvePnP) + EAR/PERCLOS/MAR temporal baseline + `phone_yolo_v1_onnx` (shadow) when camera is active.
- **Test Center on-demand inference:** All 6 groups (`Eye CNN`, `Yawning CNN + BlazeFace`, `Gaze L2CS`, `Head Pose`, `Hand Gesture`, `Phone YOLO`) execute cleanly on demand via `Cháº¡y toÃ n bá»™ (Fixture)` and `Cháº¡y toÃ n bá»™ (Live Frame)` (when camera is on).
- **Zero unvalidated alert authority:** No model in `SHADOW`, `DISABLED`, or `UNVERIFIED` can trigger authoritative alerts.

---

## 3. Allowed `PARKED_DEMO` Virtual Hand Control Verification (API PASS)

Verified end-to-end against live Flask backend (`http://127.0.0.1:8000`) with a verified `Driver_001` session (`qa_authenticated_audit.py`):

| Step | Request / Gesture Sequence | Expected Server Behavior | Observed Result | Status |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/dms/hand/context` (`context="PARKED_DEMO"`, `stationary_demo_confirmed=True`) | Authorize stationary demo with TTL, never real vehicle control | `HTTP 200`, `authorized=true`, `allow_real_vehicle_control=false`, `ttl_seconds=300` | **API PASS** |
| 2 | `Open_Palm` dwell (`t = 0ms -> 300ms -> 650ms -> 1000ms`) | Accumulate hold progress, emit `OPEN_PANEL` on threshold | Emitted `command="OPEN_PANEL"`, state transitioned to `PANEL_ACTIVE` | **API PASS** |
| 3 | Sustained `Open_Palm` without release (`t = 2800ms`) | Release-required guard blocks repeated command | `command=null` (no duplicate open) | **API PASS** |
| 4 | Release (`None`) -> `Closed_Fist` | Emit `CLOSE_PANEL` and return to ready | Emitted `command="CLOSE_PANEL"`, state returned to `HAND_READY` | **API PASS** |
| 5 | `hand_count=2` | Pause control when multiple hands detected | State `MULTIPLE_HANDS_PAUSED` (`multiple_hands_detected`) | **API PASS** |
| 6 | `hand_count=0` (timeout) | Recover cleanly to lost-hand state | State `HAND_LOST` (`hand_lost_timeout`) | **API PASS** |
| 7 | `active_safety_alert=True` during gesture | Safety alert overrides hand control | `command=null` (strictly suppressed) | **API PASS** |

*(Note: Physical webcam hand gesture accuracy and live virtual pointer ergonomics require physical webcam operator testing â€” see Section 8.)*

---

## 4. Authenticated Cockpit Walkthrough (`/test3` â€” All 10 Views + `/adas-simulation`)

Verified inside an authenticated `Driver_001` Chromium browser session at **`1366Ã—768`**, **`1440Ã—900`**, and **`1920Ã—1080`**:

| Route / View | Interactive Actions Verified | Result |
| --- | --- | --- |
| `/test3` â†’ `nav-monitor` | Sidebar collapse/expand (`72px â†” 232px`), Mode switcher (`Demo / ká»¹ thuáº­t` â†” `Táº­p trung lÃ¡i xe` â†” `áº¨n hÃ¬nh áº£nh`), `Lá»›p hiá»ƒn thá»‹` popover open/toggle/close, `DriverHead3D` controls (`Äáº·t láº¡i`, `Gaze`, `LÆ°á»›i`, `Trá»¥c XYZ`, Expand/Collapse), `HÆ°á»›ng dáº«n cá»­ chá»‰` 9-gesture modal open/close, `CÃ´ng cá»¥ kiá»ƒm tra` (`ModelRegistryPanel` 14 models + `Scenario Lab` Replay `21 frames, 3.20ms, FP 0/FN 0`) | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-driver` | Current `Driver_001` profile card, enrollment status, Telegram bind entry point | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-sessions` | Loaded 45 real MySQL sessions, Search (`227` â†’ `1/45`), Status Filter (`ChÆ°a káº¿t thÃºc` â†’ `12/45`), `Chi tiáº¿t #229` drawer/panel open & close, `Xuáº¥t CSV` enabled, right-aligned `Chi tiáº¿t` column header | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-analytics` | Real MySQL aggregates (`45` sessions, `00:23:11`, `61` alerts), 7-day trend bar chart with single-line `<time>` dates (`2026-12-15`..`2026-11-20`) | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-calibration` | Calibration Wizard prerequisite strip, step state display, disabled start gate when camera is off | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-testCenter` | `Yawning BlazeFace ROI: READY`, Phone Comparison (`V1 SHADOW`, `Stage 1 DISABLED`, `Stage 2 DISABLED` â€” confirming `BUG-001` resolved), `Cháº¡y toÃ n bá»™ (Fixture)` ran all 6 AI models (`HTTP 200`, `0` errors), disabled `Cháº¡y toÃ n bá»™ (Live Frame)` properly dimmed | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-handControl` | `Äiá»u khiá»ƒn cá»­ chá»‰` prerequisites, `HÆ°á»›ng dáº«n cá»­ chá»‰` modal, mode guidance | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-diagnostics` | 4 system health cards, `ModelRegistryPanel`, `Export sanitized telemetry` JSON export (expanded with scalar `frame_id`, `evidence_timestamp_ms`, `evidence_age_ms`, `attention_state` â€” zero PII/images/tokens) | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-privacy` | Privacy table, `tá»‘i Ä‘a 10 phÃºt` spacing verified, data request checklist preparation | **Authenticated Browser PASS** |
| `/test3` â†’ `nav-settings` | `Thá»­ Ã¢m thanh` unlocked AudioContext (`RUNNING`), display/audio/low-power toggles | **Authenticated Browser PASS** |
| `/adas-simulation` (Authenticated) | Full ADAS simulation workspace with `MÃ” PHá»ŽNG` badge, `Depth heatmap`/`Debug` toggles, `Load local demo source` now probes `HEAD /samples/road_demo.mp4` cleanly and reports `DEMO VIDEO MISSING` with actionable Vietnamese guidance instead of crashing with `VIDEO ERROR` | **Authenticated Browser PASS** |
| Session Persistence on Reload | Hard-reloaded `/test3` â€” `Driver_001` remained authenticated with **0 console errors** and **0 page errors** | **Authenticated Browser PASS** |

---

## 5. Bugs Discovered Inside Authenticated Cockpit, Root Causes, Fixes & Retest Proof

| Bug ID | Severity | Screen / Component | Root Cause | Fix & Commit | Retest Result (Authenticated Browser) |
| --- | --- | --- | --- | --- | --- |
| **BUG-008** | **P0/P1** | `/test3` (`Lá»›p hiá»ƒn thá»‹` popover & `HÆ°á»›ng dáº«n cá»­ chá»‰` modal) | `Modal` rendered inline inside `.v7-cockpit` (`overflow-x: clip` + Three.js WebGL canvas) with `backdrop-filter: blur(4px)`, and `.camera-card-header` lacked an elevated stacking context above `.camera-stage` (`isolation: isolate`), causing both dialogs to mount/occlude hits while failing to paint visually in Chromium. | Rendered `Modal` & `Drawer` via `createPortal(..., document.body)` (`z-index: 9999`, solid backdrop without `backdrop-filter`) in `Primitives.jsx` & `components.css`; elevated `.camera-card-header` (`z-index: 60`) and `.sd-overlay-popover` (`z-index: 120`, opaque `#192431`, `display: grid !important`) in `cockpitRedesign.css`. Commit `d147afa`. | **PASS** â€” Both `#cockpit-overlay-popover` (`360Ã—328`) and `body > .sd-modal-backdrop` + 9-gesture `.sd-modal` (`780Ã—651`) visually verified crisp and unobstructed in rendered Chromium screenshots. |
| **BUG-009** | **P1** | `/adas-simulation` (`Load local demo source`) | `public/samples/road_demo.mp4` is not tracked in Git; clicking `Load local demo source` pointed `<video>` directly at `/samples/road_demo.mp4`, receiving SPA `index.html` (`text/html`) and throwing `VIDEO ERROR`. | Added `HEAD /samples/road_demo.mp4` check verifying `response.ok && /^video\//i.test(contentType)` in `ADASSimulation.jsx`, transitioning cleanly to `DEMO VIDEO MISSING` with Vietnamese instructions to use `Select road video`. Commit `13dc9f6`. | **PASS** â€” Clicking `Load local demo source` shows `DEMO VIDEO MISSING` and clear Vietnamese instructions with `0` console/page errors and no `VIDEO ERROR`. |
| **BUG-010** | **P2** | `/test3` (`cockpitRedesign.css`, `DriverHead3D.jsx`, `sessionReports.css`, `productMessages.js`) | Legacy `v7.css` selectors (`label { display: grid }`, `min-height: 44px`) collided with redesigned header selects, stacked icon-above-text buttons (`Lá»›p hiá»ƒn thá»‹`), cramped 4-column behavior tile headers wrapping at `1366px`/`1440px`, 2-row wrapping 3D Head toolbar, bright disabled `.button-primary:disabled`, left-aligned `Chi tiáº¿t` `th`, 2-line analytics `<time>` dates, and `tá»‘i Ä‘a10phÃºt` typo. | Scoped horizontal `inline-flex` rules on header selects and buttons, wrapped `.sd-behavior-tile-top` cleanly with `white-space: nowrap` titles, compacted 3D Head toolbar to 1 row (`Äáº·t láº¡i`, `Gaze`, `LÆ°á»›i`, `Trá»¥c XYZ`, expand), dimmed disabled buttons (`opacity: 0.38`), right-aligned `th:last-child`, widened `.report-trend li` date column (`11.5ch` + `nowrap`), and fixed typo to `tá»‘i Ä‘a 10 phÃºt`. Commit `d147afa`. | **PASS** â€” Verified at `1366Ã—768`, `1440Ã—900`, and `1920Ã—1080`: `0` horizontal overflow, 1-line header selects & buttons, 1-line behavior titles (`h=18.24px`), 1-row 3D Head controls, dimmed disabled primary button, right-aligned `Chi tiáº¿t` header, 1-line trend dates, clean spacing copy. |
| **BUG-011** | **P2** | `/test3` (`src/dms/audioAlerts.js`) + Section 4 diagnostics (`src/dms/diagnostics.js`) | `AudioAlertController.stop()` unconditionally invoked `navigator.vibrate(0)` on initial `/test3` mount/sync before any user tap, triggering Chromium console error `Blocked call to navigator.vibrate because user hasn't tapped on the frame yet`. | Tracked `this.vibrating` state and added `canVibrate()` checking `navigator.userActivation?.hasBeenActive === true` before invoking `vibrate`; also expanded `diagnosticSnapshot()` with strictly allowlisted scalar `frame_id`, `evidence_timestamp_ms`, `evidence_age_ms`, `attention_state`. Commit `c89e2fa`. | **PASS** â€” Hard-reloading authenticated `/test3` produces **0 console errors** (`navigator.vibrate` error completely eliminated). |

---

## 6. Driver Status `UNKNOWN` Diagnostic Verification (Section 4)

- **Code & Runtime Status:** Codex's FaceMesh decoded-frame gate fix (`4cc252d`) remains intact in `createFaceMeshSession` (verified via regression tests â€” `tests/attentionClient.test.js` & `tests/visionLoop.test.js` all PASS).
- **No Fake `NORMAL`:** When camera is off or face landmarks are missing/stale, Driver Status stays honestly `ChÆ°a báº¯t Ä‘áº§u` / `ChÆ°a Ä‘á»§ dá»¯ liá»‡u` (`UNKNOWN`) with explicit reason copy (`hud-status-reason`).
- **Sanitized Runtime Diagnostics Export:** Enhanced `Export sanitized telemetry` (`nav-diagnostics` â†’ `dms-diagnostics.json`) to include scalar `frame_id`, `evidence_timestamp_ms`, `evidence_age_ms`, `attention_state`, `face_state`, `face_reason`, `ear`, `ear_baseline`, `eye_calibration_ready`, `mar`, `perclos_ratio`, `pitch`/`yaw`/`roll`, `head_pose_reason`, `gaze_calibrated`, `socket_connected`, and `model_health` â€” strictly allowlisted scalars, zero images, zero biometric data, zero tokens.

---

## 7. Automated Regression & Build Gate (Post-Fix)

| Check | Result |
| --- | --- |
| Backend unittest (`D:\python\python.exe -m unittest discover -s tests -q`) | **287 PASS, 1 SKIP (288 total)** |
| Frontend tests (`node --test tests/*.test.js`) | **330 / 330 PASS** (+2 new regression tests for `BUG-008..BUG-011`) |
| ESLint (`npm run lint`) | **0 errors** (2 pre-existing legacy medical warnings) |
| Production Build (`VITE_API_BASE=/ npm run build`) | **PASS** (`6.11s`) |
| Host-verified Authenticated Browser Screenshot (`1440Ã—900`, `0` console errors) | `final_step_120.png` (clean authenticated `/test3` cockpit) |

---

## 8. Operator Physical Webcam Validation Checklist (Remaining Live Step)

To close the remaining **Physical Webcam PENDING** items on your laptop:

1. Start the local stack cleanly:
   `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations`
2. Open `https://127.0.0.1:5173/test3`, log in as `Driver_001`, click **Báº­t camera**, and verify your face so lifecycle transitions to `MONITORING`.
3. **Driver Status & FaceMesh (`Section 4`):** Confirm Driver Status transitions from `ChÆ°a Ä‘á»§ dá»¯ liá»‡u` â†’ `Äang chÃº Ã½` (`NORMAL`) once FaceMesh + EAR calibration settle. If `UNKNOWN` persists >5s while sitting still, open `Cháº©n Ä‘oÃ¡n` â†’ click **Export sanitized telemetry** (`dms-diagnostics.json`) and check `face_state`, `face_reason`, `frame_id`, and `evidence_age_ms`.
4. **Eye & Yawning (`Section 6`):** Test normal blinks (no alert), 2â€“3s eye closure (drowsy warning + recovery), speaking normally (no yawn false positive), and prolonged yawn (yawn detection + deduplication).
5. **Head Pose, Gaze & 3D Head (`Section 6 & 7`):** Turn head left/right/down and verify 3D Head orientation matches without inverted axes or jumps; test `Hiá»‡u chuáº©n` wizard and `L2CS-Net Gaze` toggle in `Lá»›p hiá»ƒn thá»‹`.
6. **Phone & False Positives (`Section 6`):** Hold a phone, then put it down; test wallet, computer mouse, and bare hand alone â€” confirm bare hand never triggers a false red `Phone` warning.
7. **Virtual Hand Control (`Section 5`):** Switch mode to `Demo / ká»¹ thuáº­t` â†’ tick **Xe dá»«ng yÃªn (Demo)** â†’ tick **Báº­t báº£ng áº£o** â†’ hold **Open Palm** steadily until the virtual panel opens â†’ move index finger pointer, pinch-click a demo card, and close with **Closed Fist** (or `Esc`).
---

## 9. Live Physical Webcam Acceptance Results & Fixes (`BUG-012`..`BUG-017`)

Conducted live interactive physical webcam acceptance with the operator seated directly in front of the laptop across all 6 AI groups, 3D Driver Head, Iris + L2CS Gaze Calibration, Virtual Hand Screen (`PARKED_DEMO`), alerts, and ~15 minutes of continuous concurrent execution (`0` console errors, `0` server 500s after fixes).

### 9.1 Live Physical Webcam Verification Table

| Feature / AI Group | Live Webcam Evidence | Status |
| --- | --- | --- |
| **Face Verification & Session Recovery** | Automatic returning-driver face verification (`Driver_001 Â· ÄÃ£ xÃ¡c minh khuÃ´n máº·t`), active MySQL session (`#234`, `#237`, etc.). Fixed `BUG-017` so transient `422` occlusion/head-turn frames no longer immediately drop the session and looking back at the camera auto-reverifies smoothly after `2.5s` (impostor `is_owner=false` still locks immediately). | **Physical Webcam PASS** |
| **Driver Status & 3D Driver Head (SolvePnP)** | After fixing `BUG-012` (left-handed `-Z` face model -> right-handed `+Z` + frontal extrinsic guess), Driver Status immediately transitioned from `UNKNOWN (translation_invalid)` to **`Äang chÃº Ã½` (`NORMAL`, `confidence=0.866`)** and 3D Head transitioned from `POSE UNKNOWN` to **`TRACKING`** (`Yaw 3.5Â°`, `Pitch 1.9Â°`, `Roll -1.0Â°`, `reprojection_error=8.6 px`, neutral calibration `6/6`). | **Physical Webcam PASS** |
| **Eye State CNN + EAR / PERCLOS** | Live EAR `0.28â€“0.31` (`OPEN`), `0.12` (`CLOSED`); normal blinks did not trigger drowsiness; prolonged eye closure triggered `PERCLOS cao` / drowsy warning and recovered cleanly. Live-Frame Test Center Eye CNN: **`7.9 ms`**, `baseline_ear: 0.2935`. | **Physical Webcam PASS** |
| **Yawning CNN + BlazeFace ROI + MAR** | Live MAR `0.00â€“0.14` (`KhÃ©p tá»± nhiÃªn`); prolonged yawn logged `NgÃ¡p` in timeline. After fixing `BUG-014` (`model_asset_buffer`), Live-Frame Test Center Yawning CNN + BlazeFace ROI ran in **`12.9 ms`**, `Source: live_blazeface`, `roi_status: VALID`, `cnn_vs_mar_agreement: true`. | **Physical Webcam PASS** |
| **Gaze Tracking (Iris Calibration + L2CS-Net ONNX)** | Iris calibration completed (`12/12` â€” `Iris Ä‘Ã£ hiá»‡u chuáº©n`). After fixing `BUG-015` (`1500ms` laptop CPU freshness window), live `L2CS-Net` achieved **`0.7 Hz` accepted (`46/47`, `Stale drops: 0.0`, `245 ms` inference, `117.5 ms` sync gap)** with live `Yaw/Pitch` updates and arrow projection. Fixed `BUG-016` double `math.degrees()` in Test Center gaze probe. | **Physical Webcam PASS** |
| **Phone Detection (YOLO V1 ONNX)** | Socket.IO connected live (`ÄÃ£ káº¿t ná»‘i`); `ChÆ°a phÃ¡t hiá»‡n` when absent, `PhÃ¡t hiá»‡n trong khung` (non-red visibility) when phone held up; Live-Frame Test Center latency **`424.7 ms`**. `1,079` live `/api/dms/phone/intelligence` calls (`HTTP 200`). | **Physical Webcam PASS** |
| **Hand Gesture & Virtual Hand Screen (`PARKED_DEMO`)** | After fixing `BUG-013` (`model_asset_buffer`), Live-Frame Test Center Hand Gesture ran in **`57.2 ms`** (`HAND_READY`). Live cockpit tracked `10.0 Hz` hands (`Open_Palm`, `Pointing_Up`), executing `370` live `/api/dms/hand/gesture` calls and `17` `/api/dms/hand/context` calls (`HTTP 200`). | **Physical Webcam PASS** |
| **Live Concurrent Performance (~15 min)** | `FaceMesh 10.0 Hz`, `Hands 10.0 Hz`, `L2CS 0.7 Hz (245 ms, 0 stale drops)`, `HTTP p95 844.3 ms`, `Sync gap 117.5 ms`, `1,791` attention frames, `89` saved alerts, backend RSS **`727.6 MiB`** (stable, zero OOM, zero HTTP 500). | **Physical Webcam PASS** |

### 9.2 Six Real Live-Webcam Bugs Discovered & Fixed (`BUG-012`..`BUG-017`)

| Bug ID | Severity | Component | Root Cause | Fix & Verification |
| --- | --- | --- | --- | --- |
| **BUG-012** | **P0** | `backend/data/dms/head_pose.py` | `FACE_MODEL_POINTS` flipped `Y` for OpenCV image-down but kept `Z` negative (`-65/-135/-125`), creating a left-handed inside-out 3D face; real webcam faces solved behind the camera (`tz < 0` â†’ `translation_invalid`), causing persistent `Driver Status UNKNOWN` and `3D Head POSE UNKNOWN`. | Corrected `FACE_MODEL_POINTS` to right-handed OpenCV camera coords (`+65/+135/+125`) and seeded `cv.solvePnP(..., useExtrinsicGuess=True)` along the nose ray at `+Z`. Verified live on real webcam (`NORMAL`, `TRACKING`, `reproj 8.6 px`) + regression test in `test_dms_attention.py`. |
| **BUG-013** | **P1** | `backend/data/dms/hand_gesture_v1.py` | MediaPipe Tasks `BaseOptions(model_asset_path=...)` on Windows prepended `site-packages/` to absolute `D:\...` path (`errno=22`). | Loaded already-SHA256-verified bytes via `BaseOptions(model_asset_buffer=model_bytes)`. Verified live in Test Center (`57.2 ms`, `HAND_READY`). |
| **BUG-014** | **P1** | `backend/data/dms/yawning_cnn.py` | Same Windows MediaPipe Tasks `model_asset_path` `errno=22` crash on `blaze_face_short_range.tflite`, causing HTTP 500 in Live-Frame Test Center. | Loaded already-SHA256-verified bytes via `BaseOptions(model_asset_buffer=model_bytes)`. Verified live in Test Center (`12.9 ms`, `roi_status=VALID`, `cnn_vs_mar_agreement=true`). |
| **BUG-015** | **P1** | `frontend/src/dms/useL2csGaze.js` | `750 ms` freshness deadline dropped all laptop CPU L2CS-Net responses (`366â€“873 ms` under concurrent load), leaving `L2CS accepted Hz = 0.0` (`Stale drops: 5.0`). | Adjusted L2CS freshness window to `1500 ms` (`deadlineMs: 1200`), preserving immediate clear on face loss/context switch. Verified live: `L2CS accepted Hz = 0.7`, `46/47` accepted, `Stale drops = 0.0`. |
| **BUG-016** | **P2** | `backend/data/api/vision.py` | `/api/dms/test-center/probe` (`gaze`) applied `math.degrees()` to `gaze_service.infer()` output which was already in degrees, producing `1114Â°` / `-1394Â°` readings. | Removed redundant `math.degrees()` conversion and aligned `test_safedrive_v12_integration.py` mock units with `service.py`'s degree contract. |
| **BUG-017** | **P1 (UX)** | `frontend/src/cockpit/{driverFlow.js,CockpitView.jsx}` | Periodic 15s `checkIdentity()` fired even during head turns/hand gestures, immediately pausing the session on a single `422` quality miss and forcing manual `"Nháº­n diá»‡n láº¡i"` clicks (`10` times in 15 min). | Tolerated 1 transient `422` capture quality miss before pausing (explicit `is_owner=false` impostor still locks immediately!), skipped periodic check when face is missing or yaw `>25Â°`, widened face-loss grace to `3.5s`, and added automatic re-verification (`2.5s` delay, max 5 retries, skipped on explicit user pause). Added regression test in `tests/driverFlow.test.js`. |
