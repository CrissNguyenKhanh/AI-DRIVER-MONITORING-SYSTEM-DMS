# SafeDrive AI — E2E & Integration Test Matrix

Explicitly distinguishes **Automated Unit/Integration**, **Live Backend API**, **Live Browser Interactive QA**, **Authenticated Browser Cockpit**, and **Physical Webcam** evidence.

| Area / Route | Scenario | Evidence Type | Result | Notes |
|---|---|---|---|---|
| `/` (Landing) | Load, `Start` transition, `Register Now` -> `/test5`, collapsed Contact widget (`Gửi`) at `1366x768` | Live Browser QA | **PASS** | `BUG-004` fixed & retested PASS, 0 console errors |
| `/test5` (Driver Login) | Empty form validation, invalid code `HTTP 401` Vietnamese error banner, password reveal toggle, links | Live Browser QA + Live API | **PASS** | Real backend `401 invalid_enrollment_code` handled cleanly |
| `/dms/admin/enrollment` | Invalid bootstrap secret `HTTP 401`, layout at `1366x768` & `1920x1080` | Live Browser QA + Live API | **PASS** | Real backend `401 Invalid credentials` handled cleanly |
| Auth & Security Lifecycle | Unauth 401 on 6 endpoints, Admin bootstrap, one-time code issue, returning `Driver_001` enroll, replay blocked (`409`), `/api/auth/me`, cross-driver `403`, logout & revocation (`401`) | Live API (`:8000` + MySQL) | **PASS** | 13/13 auth/security live checks PASS; zero secrets logged |
| `/demo/road-driving` | Start/Pause/Resume/Reset/Replay seed, S01/S03/S05/S12 scenarios, CHASE/DRIVER/REAR/CINEMATIC cameras, timeline filter, JSON & CSV export, resize `1366->1440->1920` | Live Browser QA | **PASS** | `BUG-003` (WebGL resize) & `BUG-005` (`Nguồn DMS` clipping) fixed & retested PASS |
| `/test3`, `/adas-simulation`, `/test4` (Unauthenticated) | Fail-closed route guard blocks unauthenticated access without API leaks | Live Browser QA | **PASS** | Renders `Đăng nhập DMS` cleanly, 0 console errors |
| `/does-not-exist-qa` (404) | Vietnamese 404 screen + `Về cockpit DMS` link | Live Browser QA | **PASS** | Clean render, 0 console errors |
| All 6 AI Model Probes + Model Registry + Pipeline Metrics | `eye_state`, `yawning`, `gaze`, `head_pose`, `hand_gesture`, `phone_v1`, `phone_v2_stage1`, `phone_v2_stage2`, `phone_selection=v1_onnx` | Live API (`:8000`) | **PASS** | All 8 probes `HTTP 200`, `alert_authorized=false`, `error_reason=null`; `BUG-002` fixed |
| Hand Gesture Server Context Gate | `DRIVING` context blocks `Open_Palm` (`CONTEXT_BLOCKED`, `cmd=None`) | Live API (`:8000`) | **PASS** | Server-side authorization enforced |
| Authenticated `/test3` Cockpit (all 10 views) & `/adas-simulation` | Interactive browser click-through inside authenticated session | Authenticated Browser E2E | **NOT VERIFIED / PENDING** | Unit/contract tests (328 PASS) & backend APIs (29 PASS) verified; live browser session requires user login without auth bypass |
| Physical Webcam DMS Acceptance | Live FaceMesh, Eye/Blink/PERCLOS, Yawn, Phone lookalikes, Gaze arrow, 3D Head, Open Palm -> Virtual Panel | Physical Webcam | **NOT VERIFIED / PENDING** | Requires consented stationary operator session on laptop webcam |
