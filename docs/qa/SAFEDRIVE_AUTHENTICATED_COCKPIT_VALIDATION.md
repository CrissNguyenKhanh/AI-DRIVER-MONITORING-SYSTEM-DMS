# SafeDrive AI — Authenticated Cockpit QA & Real Functional Validation Report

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
| **API PASS** | **PASS** | All 14 Model Registry entries audited live (`GET /api/dms/models/registry`); `PARKED_DEMO` allowed Virtual Hand Context + `Open_Palm` dwell → `OPEN_PANEL` + release-required + `Closed_Fist` → `CLOSE_PANEL` + multi-hand pause + lost-hand timeout + safety-alert override verified live; all 6 AI Test Center fixture probes (`Eye`, `Yawning`, `Gaze`, `Head Pose`, `Hand`, `Phone`) returned `HTTP 200`; backend regression **287 PASS, 1 SKIP** (288 total). |
| **Browser PASS** | **PASS** | Unauthenticated fail-closed gates, landing `/`, `/test5`, `/dms/admin/enrollment`, `/demo/road-driving`, and 404 route verified in prior pass (`614b597`); frontend unit suite **330/330 PASS**, ESLint **0 errors** (2 pre-existing legacy medical warnings), Vite build **PASS**. |
| **Authenticated Browser PASS** | **PASS** | Real authenticated `Driver_001` session walked all **10 `/test3` sidebar views** (`nav-monitor`, `nav-driver`, `nav-sessions`, `nav-analytics`, `nav-calibration`, `nav-testCenter`, `nav-handControl`, `nav-diagnostics`, `nav-privacy`, `nav-settings`) + authenticated **`/adas-simulation`** across **`1366×768`**, **`1440×900`**, and **`1920×1080`**. All 4 bugs found inside the authenticated cockpit (`BUG-008`, `BUG-009`, `BUG-010`, `BUG-011`) were fixed, rebuilt, and **retested PASS inside the same authenticated session** with **0 console errors**, **0 page errors**, and **0 horizontal overflow**. |
| **Physical Webcam PASS** | **PENDING (Operator Required)** | Not claimed as PASS. Live physical webcam interaction (eye blink/closure, talking vs prolonged yawn, head turn/gaze shift, phone vs wallet/mouse/bare-hand, physical `Open_Palm` hold in `PARKED_DEMO`, live camera FPS/CPU/RAM/evidence age) requires the operator seated in front of the physical camera. See Section 8 for the operator acceptance checklist. |
| **Model Accuracy NOT VERIFIED** | **NOT VERIFIED** | Offline/Kaggle metrics and synthetic fixture probes prove runtime wiring and latency only. Real-world driver precision/recall/FAR/FRR, Eye CNN vs EAR agreement, Yawning CNN vs MAR agreement, Phone V2 Stage 2 independent holdout (<=5% negative-image FP rate, recall parity with V1), and L2CS real gaze angular error remain **NOT VERIFIED**. |
| **Remaining Blockers** | **OPEN** | 1) Physical webcam acceptance run (operator live session). 2) Phone V2 Stage 2 independent holdout evaluation & CPU latency gate (currently `DISABLED`/shadow-only; V1 ONNX remains active shadow baseline). 3) Optional local road sample video (`public/samples/road_demo.mp4` not bundled in Git; operator selects any local MP4/WebM via `Select road video`). 4) Yawning BlazeFace `training_hash_archived=false` (official MediaPipe artifact verified for ROI runtime, MAR remains alert authority). |

---

## 2. Full 14-Model Activation Audit (`GET /api/dms/models/registry`)

Observed live from authenticated `GET /api/dms/models/registry` (`phone_selection.selected = v1_onnx`, `yawning_blazeface_ready = true`, **1 READY / 4 SHADOW / 8 DISABLED / 1 UNVERIFIED / 0 MISSING / 0 ERROR**, **0/14** with `alert_activation_allowed = true`):

| # | Model ID | Artifact / Backend | Feature Flag (Default) | Runtime Status | Camera Input | Inference Execution | UI Output | Alert Authority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `head_pose_pnp_v1` | OpenCV SolvePnP + MediaPipe 468 landmarks (`SYNTHETIC_ONLY`) | Always-on geometry | **READY** | Live FaceMesh landmarks (on `/test3`) | Continuous on fresh decoded FaceMesh frames + Test Center probe (`32.6 ms` fixture) | 3D Driver Head (`Yaw`/`Pitch`/`Roll`), `Tư thế đầu` tile, Head Distraction metric | Baseline distraction rules only (`alert_activation_allowed: false` on registry entry) |
| 2 | `phone_yolo_v1_onnx` | `phone_yolo.onnx` (`v1_onnx` active selection) | `PHONE_DETECTION_ENABLED` (shadow) | **SHADOW** | Downscaled JPEG frame via `/api/vision/phone` / WS | Async throttled loop during active camera + Test Center probe (`451.6 ms` fixture) | Phone bounding box, `Điện thoại` tile (non-red visibility), Phone Comparison card | **NO** (`alert_activation_allowed: false`; visibility-only never triggers danger alert) |
| 3 | `gaze_v1_onnx` | `ai_artifacts/gaze/models/gaze_v1.onnx` (L2CS-Net ResNet50) | `L2CS_GAZE_ENABLED` (opt-in toggle) | **SHADOW** | Cropped face JPEG when user enables `L2CS-Net Gaze` | Async bounded HTTP/worker when toggled ON + Test Center probe (`498.6 ms` fixture) | Gaze arrow overlay, `GazeWindshieldHud`, `GazePanel`, Test Center logits/angles | **NO** (`alert_activation_allowed: false`) |
| 4 | `gaze_l2cs_safetensors` | Legacy L2CS `.safetensors` reference checkpoint | Shadow reference | **SHADOW** | Not sent by default (ONNX path preferred) | Reference / fallback metadata only | Registry table status | **NO** (`alert_activation_allowed: false`) |
| 5 | `hand_mlp_legacy` | Legacy MediaPipe landmark MLP pickle | Legacy shadow | **SHADOW** | Hand landmarks (when tracking enabled) | Legacy compatibility diagnostics | Registry table / diagnostics | **NO** (`alert_activation_allowed: false`) |
| 6 | `landmark_mlp_legacy` | Legacy face landmark `.pkl` classifier | Unverified (`ALLOW_UNVERIFIED` off) | **UNVERIFIED** | Blocked from production decisions | Fail-closed unverified | Registry table warning badge | **NO** (`alert_activation_allowed: false`) |
| 7 | `eye_state_v1` | `ai_artifacts/models/eye_state_v1.onnx` (MobileNetV3 Small) | `EYE_STATE_CNN_ENABLED=0` | **DISABLED** | Opt-in eye crop when flag ON or Test Center probe | On-demand Test Center probe (`12.4 ms` fixture); continuous only when flag ON | AI Test Center Eye card (compared vs EAR/PERCLOS) | **NO** (EAR/PERCLOS baseline remains authoritative) |
| 8 | `yawning_v1` | `ai_artifacts/yawning/models/yawning_v1.onnx` + `blaze_face_short_range.tflite` (`READY`) | `YAWNING_CNN_ENABLED=0` | **DISABLED** | Opt-in face ROI when flag ON or Test Center probe | On-demand Test Center probe (`5.7 ms` fixture); continuous only when flag ON | AI Test Center Yawning card (`BlazeFace ROI: READY`, compared vs MAR) | **NO** (MAR temporal baseline remains authoritative) |
| 9 | `hand_gesture_v1` | `ai_artifacts/hand_gesture/models/gesture_recognizer.task` | `HAND_GESTURE_V1_ENABLED=0` (UI toggle in `PARKED_DEMO`) | **DISABLED** | Hand crop / MediaPipe task in Test Center or Demo mode | On-demand Test Center probe (`71.8 ms` fixture); `PARKED_DEMO` state machine verified | `VirtualHandScreen`, `HandControlPanel`, `Cử chỉ` tile, 9-gesture Guide Modal | **NO** (Demo UI control only when server `PARKED_DEMO` authorized; never controls real vehicle) |
| 10 | `phone_v2_stage1` | `Phone_V2_Stage1` ONNX 960/640 | `DMS_PHONE_MODEL_SELECT` | **DISABLED** | Not active unless explicitly selected | On-demand evaluation / comparison | AI Test Center Phone Comparison card (`DISABLED`) | **NO** (`alert_activation_allowed: false`) |
| 11 | `phone_v2_stage2` | `Phone_V2_Stage2` ONNX 960 (640 exp) | `PHONE_V2_STAGE2_ENABLED=0` | **DISABLED** | Not active unless explicitly enabled in shadow | Shadow / evaluation candidate only (`Holdout độc lập: PENDING`) | AI Test Center Phone Comparison card (`DISABLED`, honest train-only note) | **NO** (blocked until independent holdout + latency gates pass) |
| 12 | `smoking_detector` | No validated artifact | Off | **DISABLED** | None | Not executed | Registry table (`DISABLED`) | **NO** |
| 13 | `adas_road_object_detector` | ADAS road simulation detector | ADAS simulation route only | **DISABLED** (in DMS cockpit) | Uploaded road video frame on `/adas-simulation` | Runs on-demand per submitted ADAS frame | `/adas-simulation` bounding boxes (Simulation Only) | **NO** |
| 14 | `adas_depth_estimator` | ADAS relative depth estimator | ADAS simulation route only | **DISABLED** (in DMS cockpit) | Uploaded road video frame on `/adas-simulation` | Runs on-demand per submitted ADAS frame | `/adas-simulation` relative depth heatmap (no metric claim) | **NO** |

**Key Takeaways:**
- **Continuous default cockpit inference:** MediaPipe FaceMesh landmarks (client) + `head_pose_pnp_v1` (SolvePnP) + EAR/PERCLOS/MAR temporal baseline + `phone_yolo_v1_onnx` (shadow) when camera is active.
- **Test Center on-demand inference:** All 6 groups (`Eye CNN`, `Yawning CNN + BlazeFace`, `Gaze L2CS`, `Head Pose`, `Hand Gesture`, `Phone YOLO`) execute cleanly on demand via `Chạy toàn bộ (Fixture)` and `Chạy toàn bộ (Live Frame)` (when camera is on).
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

*(Note: Physical webcam hand gesture accuracy and live virtual pointer ergonomics require physical webcam operator testing — see Section 8.)*

---

## 4. Authenticated Cockpit Walkthrough (`/test3` — All 10 Views + `/adas-simulation`)

Verified inside an authenticated `Driver_001` Chromium browser session at **`1366×768`**, **`1440×900`**, and **`1920×1080`**:

| Route / View | Interactive Actions Verified | Result |
| --- | --- | --- |
| `/test3` → `nav-monitor` | Sidebar collapse/expand (`72px ↔ 232px`), Mode switcher (`Demo / kỹ thuật` ↔ `Tập trung lái xe` ↔ `Ẩn hình ảnh`), `Lớp hiển thị` popover open/toggle/close, `DriverHead3D` controls (`Đặt lại`, `Gaze`, `Lưới`, `Trục XYZ`, Expand/Collapse), `Hướng dẫn cử chỉ` 9-gesture modal open/close, `Công cụ kiểm tra` (`ModelRegistryPanel` 14 models + `Scenario Lab` Replay `21 frames, 3.20ms, FP 0/FN 0`) | **Authenticated Browser PASS** |
| `/test3` → `nav-driver` | Current `Driver_001` profile card, enrollment status, Telegram bind entry point | **Authenticated Browser PASS** |
| `/test3` → `nav-sessions` | Loaded 45 real MySQL sessions, Search (`227` → `1/45`), Status Filter (`Chưa kết thúc` → `12/45`), `Chi tiết #229` drawer/panel open & close, `Xuất CSV` enabled, right-aligned `Chi tiết` column header | **Authenticated Browser PASS** |
| `/test3` → `nav-analytics` | Real MySQL aggregates (`45` sessions, `00:23:11`, `61` alerts), 7-day trend bar chart with single-line `<time>` dates (`2026-12-15`..`2026-11-20`) | **Authenticated Browser PASS** |
| `/test3` → `nav-calibration` | Calibration Wizard prerequisite strip, step state display, disabled start gate when camera is off | **Authenticated Browser PASS** |
| `/test3` → `nav-testCenter` | `Yawning BlazeFace ROI: READY`, Phone Comparison (`V1 SHADOW`, `Stage 1 DISABLED`, `Stage 2 DISABLED` — confirming `BUG-001` resolved), `Chạy toàn bộ (Fixture)` ran all 6 AI models (`HTTP 200`, `0` errors), disabled `Chạy toàn bộ (Live Frame)` properly dimmed | **Authenticated Browser PASS** |
| `/test3` → `nav-handControl` | `Điều khiển cử chỉ` prerequisites, `Hướng dẫn cử chỉ` modal, mode guidance | **Authenticated Browser PASS** |
| `/test3` → `nav-diagnostics` | 4 system health cards, `ModelRegistryPanel`, `Export sanitized telemetry` JSON export (expanded with scalar `frame_id`, `evidence_timestamp_ms`, `evidence_age_ms`, `attention_state` — zero PII/images/tokens) | **Authenticated Browser PASS** |
| `/test3` → `nav-privacy` | Privacy table, `tối đa 10 phút` spacing verified, data request checklist preparation | **Authenticated Browser PASS** |
| `/test3` → `nav-settings` | `Thử âm thanh` unlocked AudioContext (`RUNNING`), display/audio/low-power toggles | **Authenticated Browser PASS** |
| `/adas-simulation` (Authenticated) | Full ADAS simulation workspace with `MÔ PHỎNG` badge, `Depth heatmap`/`Debug` toggles, `Load local demo source` now probes `HEAD /samples/road_demo.mp4` cleanly and reports `DEMO VIDEO MISSING` with actionable Vietnamese guidance instead of crashing with `VIDEO ERROR` | **Authenticated Browser PASS** |
| Session Persistence on Reload | Hard-reloaded `/test3` — `Driver_001` remained authenticated with **0 console errors** and **0 page errors** | **Authenticated Browser PASS** |

---

## 5. Bugs Discovered Inside Authenticated Cockpit, Root Causes, Fixes & Retest Proof

| Bug ID | Severity | Screen / Component | Root Cause | Fix & Commit | Retest Result (Authenticated Browser) |
| --- | --- | --- | --- | --- | --- |
| **BUG-008** | **P0/P1** | `/test3` (`Lớp hiển thị` popover & `Hướng dẫn cử chỉ` modal) | `Modal` rendered inline inside `.v7-cockpit` (`overflow-x: clip` + Three.js WebGL canvas) with `backdrop-filter: blur(4px)`, and `.camera-card-header` lacked an elevated stacking context above `.camera-stage` (`isolation: isolate`), causing both dialogs to mount/occlude hits while failing to paint visually in Chromium. | Rendered `Modal` & `Drawer` via `createPortal(..., document.body)` (`z-index: 9999`, solid backdrop without `backdrop-filter`) in `Primitives.jsx` & `components.css`; elevated `.camera-card-header` (`z-index: 60`) and `.sd-overlay-popover` (`z-index: 120`, opaque `#192431`, `display: grid !important`) in `cockpitRedesign.css`. Commit `d147afa`. | **PASS** — Both `#cockpit-overlay-popover` (`360×328`) and `body > .sd-modal-backdrop` + 9-gesture `.sd-modal` (`780×651`) visually verified crisp and unobstructed in rendered Chromium screenshots. |
| **BUG-009** | **P1** | `/adas-simulation` (`Load local demo source`) | `public/samples/road_demo.mp4` is not tracked in Git; clicking `Load local demo source` pointed `<video>` directly at `/samples/road_demo.mp4`, receiving SPA `index.html` (`text/html`) and throwing `VIDEO ERROR`. | Added `HEAD /samples/road_demo.mp4` check verifying `response.ok && /^video\//i.test(contentType)` in `ADASSimulation.jsx`, transitioning cleanly to `DEMO VIDEO MISSING` with Vietnamese instructions to use `Select road video`. Commit `13dc9f6`. | **PASS** — Clicking `Load local demo source` shows `DEMO VIDEO MISSING` and clear Vietnamese instructions with `0` console/page errors and no `VIDEO ERROR`. |
| **BUG-010** | **P2** | `/test3` (`cockpitRedesign.css`, `DriverHead3D.jsx`, `sessionReports.css`, `productMessages.js`) | Legacy `v7.css` selectors (`label { display: grid }`, `min-height: 44px`) collided with redesigned header selects, stacked icon-above-text buttons (`Lớp hiển thị`), cramped 4-column behavior tile headers wrapping at `1366px`/`1440px`, 2-row wrapping 3D Head toolbar, bright disabled `.button-primary:disabled`, left-aligned `Chi tiết` `th`, 2-line analytics `<time>` dates, and `tối đa10phút` typo. | Scoped horizontal `inline-flex` rules on header selects and buttons, wrapped `.sd-behavior-tile-top` cleanly with `white-space: nowrap` titles, compacted 3D Head toolbar to 1 row (`Đặt lại`, `Gaze`, `Lưới`, `Trục XYZ`, expand), dimmed disabled buttons (`opacity: 0.38`), right-aligned `th:last-child`, widened `.report-trend li` date column (`11.5ch` + `nowrap`), and fixed typo to `tối đa 10 phút`. Commit `d147afa`. | **PASS** — Verified at `1366×768`, `1440×900`, and `1920×1080`: `0` horizontal overflow, 1-line header selects & buttons, 1-line behavior titles (`h=18.24px`), 1-row 3D Head controls, dimmed disabled primary button, right-aligned `Chi tiết` header, 1-line trend dates, clean spacing copy. |
| **BUG-011** | **P2** | `/test3` (`src/dms/audioAlerts.js`) + Section 4 diagnostics (`src/dms/diagnostics.js`) | `AudioAlertController.stop()` unconditionally invoked `navigator.vibrate(0)` on initial `/test3` mount/sync before any user tap, triggering Chromium console error `Blocked call to navigator.vibrate because user hasn't tapped on the frame yet`. | Tracked `this.vibrating` state and added `canVibrate()` checking `navigator.userActivation?.hasBeenActive === true` before invoking `vibrate`; also expanded `diagnosticSnapshot()` with strictly allowlisted scalar `frame_id`, `evidence_timestamp_ms`, `evidence_age_ms`, `attention_state`. Commit `c89e2fa`. | **PASS** — Hard-reloading authenticated `/test3` produces **0 console errors** (`navigator.vibrate` error completely eliminated). |

---

## 6. Driver Status `UNKNOWN` Diagnostic Verification (Section 4)

- **Code & Runtime Status:** Codex's FaceMesh decoded-frame gate fix (`4cc252d`) remains intact in `createFaceMeshSession` (verified via regression tests — `tests/attentionClient.test.js` & `tests/visionLoop.test.js` all PASS).
- **No Fake `NORMAL`:** When camera is off or face landmarks are missing/stale, Driver Status stays honestly `Chưa bắt đầu` / `Chưa đủ dữ liệu` (`UNKNOWN`) with explicit reason copy (`hud-status-reason`).
- **Sanitized Runtime Diagnostics Export:** Enhanced `Export sanitized telemetry` (`nav-diagnostics` → `dms-diagnostics.json`) to include scalar `frame_id`, `evidence_timestamp_ms`, `evidence_age_ms`, `attention_state`, `face_state`, `face_reason`, `ear`, `ear_baseline`, `eye_calibration_ready`, `mar`, `perclos_ratio`, `pitch`/`yaw`/`roll`, `head_pose_reason`, `gaze_calibrated`, `socket_connected`, and `model_health` — strictly allowlisted scalars, zero images, zero biometric data, zero tokens.

---

## 7. Automated Regression & Build Gate (Post-Fix)

| Check | Result |
| --- | --- |
| Backend unittest (`D:\python\python.exe -m unittest discover -s tests -q`) | **287 PASS, 1 SKIP (288 total)** |
| Frontend tests (`node --test tests/*.test.js`) | **330 / 330 PASS** (+2 new regression tests for `BUG-008..BUG-011`) |
| ESLint (`npm run lint`) | **0 errors** (2 pre-existing legacy medical warnings) |
| Production Build (`VITE_API_BASE=/ npm run build`) | **PASS** (`6.11s`) |
| Host-verified Authenticated Browser Screenshot (`1440×900`, `0` console errors) | `final_step_120.png` (clean authenticated `/test3` cockpit) |

---

## 8. Operator Physical Webcam Validation Checklist (Remaining Live Step)

To close the remaining **Physical Webcam PENDING** items on your laptop:

1. Start the local stack cleanly:
   `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations`
2. Open `https://127.0.0.1:5173/test3`, log in as `Driver_001`, click **Bật camera**, and verify your face so lifecycle transitions to `MONITORING`.
3. **Driver Status & FaceMesh (`Section 4`):** Confirm Driver Status transitions from `Chưa đủ dữ liệu` → `Đang chú ý` (`NORMAL`) once FaceMesh + EAR calibration settle. If `UNKNOWN` persists >5s while sitting still, open `Chẩn đoán` → click **Export sanitized telemetry** (`dms-diagnostics.json`) and check `face_state`, `face_reason`, `frame_id`, and `evidence_age_ms`.
4. **Eye & Yawning (`Section 6`):** Test normal blinks (no alert), 2–3s eye closure (drowsy warning + recovery), speaking normally (no yawn false positive), and prolonged yawn (yawn detection + deduplication).
5. **Head Pose, Gaze & 3D Head (`Section 6 & 7`):** Turn head left/right/down and verify 3D Head orientation matches without inverted axes or jumps; test `Hiệu chuẩn` wizard and `L2CS-Net Gaze` toggle in `Lớp hiển thị`.
6. **Phone & False Positives (`Section 6`):** Hold a phone, then put it down; test wallet, computer mouse, and bare hand alone — confirm bare hand never triggers a false red `Phone` warning.
7. **Virtual Hand Control (`Section 5`):** Switch mode to `Demo / kỹ thuật` → tick **Xe dừng yên (Demo)** → tick **Bật bảng ảo** → hold **Open Palm** steadily until the virtual panel opens → move index finger pointer, pinch-click a demo card, and close with **Closed Fist** (or `Esc`).
8. **Live Performance (`Section 8`):** Open `Chẩn đoán` (`nav-diagnostics`) and `Trung tâm AI` (`nav-testCenter`) while camera is active to observe live FaceMesh Hz, Hands Hz, L2CS Hz, YOLO latency, and evidence age before enabling `Live Auto-Probe`.
