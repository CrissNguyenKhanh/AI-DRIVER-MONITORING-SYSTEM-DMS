# SafeDrive AI — Full System QA Report

- **Date:** 2026-12-15 (Asia/Bangkok)
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Scope:** Live full-stack QA (preflight, real Flask backend `:8000` + MySQL XAMPP + Vite `:5173` / built preview `:4175`), Auth/Security/Isolation live probes, all 6 AI model runtime probes, interactive AI Browser Agent exploration, bug fix loop (`TEST -> DETECT -> ROOT CAUSE -> FIX -> RETEST -> COMMIT`), and full regression.

---

## 1. Executive Summary & Quantitative Totals

| Metric | Count / Status | Notes |
|---|---|---|
| Total Functional Areas Tested | 14 | Auth, Admin, Route Guards, 404, Landing, Model Registry, Pipeline, 6 AI Model Groups, Hand Context Auth, Sessions/Isolation, Road Driving Sim, ADAS Guard, Design System, 3-Res Visual QA |
| Live API & Security Scenarios | 29 | **29 PASS / 0 FAIL** on running Flask `:8000` + MySQL |
| Live Interactive Browser Scenarios | 18 | **18 PASS / 0 FAIL** after retesting `BUG-003`, `BUG-004`, `BUG-005` |
| Backend Regression (`unittest`) | 288 | **287 PASS, 1 SKIP, 0 FAIL** |
| Frontend Regression (`node --test`) | 328 | **328 PASS, 0 FAIL** |
| ESLint / Production Build / Preflight | PASS | ESLint `0 errors` (2 legacy warnings), Vite build PASS (`9.06s`), MySQL preflight PASS |
| Bugs Found (P0 / P1 / P2 / P3) | **5 total** (0 P0, 2 P1, 2 P2, 1 P3) | **5 FIXED & RETESTED PASS**, 0 unresolved code bugs in tested scope |
| Authenticated Live Browser Cockpit (`/test3`) | **NOT VERIFIED / PENDING** | Auth gate verified fail-closed; live authenticated browser walkthrough requires user-entered session without printing secrets |
| Physical Webcam Validation | **NOT VERIFIED / PENDING** | Requires consented stationary operator session on physical laptop camera |

---

## 2. Live Auth, Security & Isolation Verification (29/29 PASS)

Executed against live `http://127.0.0.1:8000` + XAMPP MySQL (`db=True`) using in-memory `DMS_ADMIN_BOOTSTRAP_SECRET` (zero secrets printed or stored):

- **Fail-Closed Unauthenticated Protection:** `GET /api/auth/me`, `GET /api/dms/models/registry`, `GET /api/dms/pipeline/metrics`, `GET /api/driving/sessions`, `POST /api/dms/test-center/probe`, `POST /api/dms/hand/context` all returned `HTTP 401` (`Authentication required`).
- **Invalid Credentials & Replay Protection:** Invalid enrollment code rejected with `HTTP 401` (`invalid_enrollment_code`); invalid admin bootstrap secret rejected with `HTTP 401` (`Invalid credentials`); replaying a consumed one-time enrollment code rejected with `HTTP 409` (`enrollment_code_used`).
- **Returning Driver (`Driver_001`) Flow:** Admin bootstrap (`200`) -> issue one-time enrollment code (`200`) -> `/api/auth/enroll` (`200`) -> `/api/auth/me` (`200`, `role=driver`) -> read-only `/api/driving/sessions` (`200`, 10 saved sessions) -> `/api/auth/logout` (`200`) -> revoked token immediately rejected (`401`).
- **Cross-Driver Isolation:** `Driver_001` requesting `Driver_002` sessions blocked with `HTTP 403` (`Access denied`).
- **Server-Side Hand Context Authorization:** `POST /api/dms/hand/context` (`DRIVING`) -> `POST /api/dms/hand/gesture` (`Open_Palm`, `conf=0.95`) returned `status=CONTEXT_BLOCKED`, `command=None`, `reason=context_not_authorized`.

---

## 3. Interactive Browser Visual QA & Bug Fix Verification

- **Host-Verified Visual Evidence Artifacts:**
  - Auth Gate & Graphite/Midnight Login (`1920x1080`): `C:/Users/duong/.gemini/antigravity/brain/669ce2be-08ca-42ed-8a00-080253a24123/browser_evidence/e0d23d01-295c-4dc7-b714-3900f5a6f54f/final_step_39.png`
  - Road Driving 3D Scene post-resize retest (`1920x1080`): `C:/Users/duong/.gemini/antigravity/brain/669ce2be-08ca-42ed-8a00-080253a24123/browser_evidence/d710a96d-7cde-4f48-b2bf-21e71b727d1e/final_step_20.png`
- **Resolutions Verified:** `1366x768`, `1440x900`, `1920x1080` with **0 console errors** and **0 horizontal overflow**.
- **All 5 Bugs Discovered & Fixed:** See [SAFEDRIVE_BUG_INVENTORY.md](SAFEDRIVE_BUG_INVENTORY.md).

---

## 4. Remaining Blockers & Pending Live Operator Checks

1. **Physical Webcam & Live Operator Acceptance (PENDING):** Eye/Blink/PERCLOS accuracy, Yawning MAR vs CNN live agreement, Phone V1/V2 false-positive behavior on real objects (wallet/mouse/remote/hand), Gaze L2CS arrow alignment under real lighting, 3D Head live feel, and Open Palm -> Virtual Hand Screen dwell must be validated by the operator sitting in front of the laptop camera.
2. **Phone V2 Stage 2 Independent Holdout (PENDING):** Stage 2 remains `SHADOW_ONLY` (`alert_authorized=false`) until evaluated on an independent holdout dataset separate from the 200 training hard negatives.
3. **Authenticated Browser E2E on `/test3` & `/adas-simulation` (PENDING):** All backend APIs and frontend unit contracts passed, while interactive browser clicks inside authenticated `/test3` and `/adas-simulation` remain pending user-entered session login in the visible browser pane (no auth bypass used).

---

## 5. Git Commits (QA Fix Loop)

- `3b039a5` — `fix(phone): align Model Registry V1 cold-start selection and Test Center Stage 1/2 keys`
- `c4e688c` — `fix(ui): fix WebGL road resize blanking, 1366px telemetry clipping, landing CTA overlap, and hand-mode shortcut`
- Docs commit (this delivery) — `docs(qa): record full system QA report, bug inventory, E2E matrix, and AI runtime validation`
