# SafeDrive AI V13 — Final Integration, Stability & Verification Report

- **Date:** 2026-12-15
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Overall Release Readiness Verdict:** **`CONDITIONAL GO (DEMO / STAGING READY; LIVE WEBCAM & TRUE STAGE 2 PROMOTION PENDING)`**

---

## 1. V12 Baseline Verification

Starting from V12 (`279` backend PASS / `1` SKIP, `312` frontend PASS, ESLint `0` errors, Vite build PASS, MySQL `11/11` tables, `D:/python/python.exe` preflight PASS), V13 preserved every V11–V12 module and uncommitted user change with zero destructive Git or database operations.

## 2. Independent Self-Review Findings

Auditing V12 runtime behavior surfaced four concrete defects — all resolved in V13:
1. **Stage 2 Provenance Mismatch (Critical):** Every checkpoint, backup, config, and training CSV extracted into `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/` at `2026-12-14 23:57` was byte-for-byte identical to **Phone V2 Stage 1** (20 epochs, `name=phone_v2_stage1`, SHA-256 `67494fd8...`). V13 refused to mislabel it and added a cryptographic duplicate guard.
2. **V12 Benchmark Honesty Gaps:** V12 skipped BlazeFace inside Yawning (`BLAZEFACE_ASSET_MISSING`), mixed `record_direct()` with async worker counts, and ran a short soak (<60s). V13 resolved BlazeFace, exposed `execution_mode` (`async_worker` vs `inline_direct`), and ran a full **600-second (10-minute)** 6-model concurrent soak.
3. **Security & Contract Hardening:** Fixed client-spoofable `PARKED_DEMO` hand gesture context (now server-verified via `POST /api/dms/hand/context`), isolated scalar calibration by BOTH `driverId` AND `sessionId`, and fixed the `reason_codes` vs `reasons` key drop in `vision.py` and `CockpitView.jsx`.
4. **Live Browser Visual Defect:** Live 3-resolution browser verification caught horizontal toolbar clipping (`Bật âm thanh`, `Test âm`, `Ghi demo`) and vertical sidebar clipping (`Thời gian`) on `/demo/road-driving` across `1366×768`, `1440×900`, and `1920×1080`. Fixed in `RoadDrivingDemo.css` and re-verified PASS on all 3 viewports.

## 3. Phone V2 Stage 2 Artifact Inventory

Full SHA-256 forensic breakdown is published in [`docs/ai/PHONE_V2_FINAL_EVALUATION.md`](ai/PHONE_V2_FINAL_EVALUATION.md):
- `Phone_V2_Stage1/models/best.pt` (`19,200,858 B`, optimizer stripped, epoch 20, `ultralytics 8.4.236`, `names={0: 'cell phone'}`) SHA-256 = `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d`.
- `Phone_V2_Stage2/models/best.pt` has the **exact same SHA-256 (`67494fd8...`)**, same `last.pt` (`8115e582...`), same full resume backups (`94,881,059 B`, `15114683...`, `has_optimizer=True`), and `"stage": 1, "epochs": 20` in `training_config_v2.json` / `args.yaml`.
- `Phone_V2_Stage2/hard_negatives/train/images/` contains `200` real negative JPEGs (`100` computer mouse + `100` wallet) used for Stage 2 training.
- No 30-epoch Stage 2 checkpoint (`mAP50=65.6%`) exists in `D:/mirofish/dms-master-v3/`. `PhoneStage2Adapter` now explicitly blocks Stage 1 hashes from passing as Stage 2 (`BLOCKED_STAGE1_DUPLICATE_IN_DIR`).

## 4. Phone ONNX Export

Using reusable `scripts/Export-PhoneYoloOnnx.py` with isolated `.runtime/onnx_pkg` (`onnx==1.17.0 protobuf==4.25.5`, zero backend dependency pollution):
- **Reference 960×960 FP32 ONNX:** `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/phone_v2_stage1.onnx` (`38,105,128 B`, SHA-256 `e90360d5cbb87bf592f33f3182ed9b25529abdb8c6a93928d3008a8907172f03`, opset 17, input `images [1,3,960,960]` RGB NCHW `[0..1]` letterbox pad `114`, output `output0 [1,5,18900]`, `{0: "cell phone"}`) + schema-compliant `metadata.json`.
- **Laptop 640×640 comparison variant:** `.runtime/phone_v2_stage1_640.onnx` (`37,895,124 B`, SHA-256 `dc2c83bbfb4e482f0124d62f88fcb436a1308805d62b228a9873779a2dd4e4b7`, output `[1,5,8400]`).

## 5. PyTorch / ONNX Parity

- **ONNX Checker:** PASS for both `960×960` and `640×640`.
- **Real-image PyTorch↔ONNX parity (8 real images):** `mean_abs_diff ≈ 2.7e-5`, `max_abs_diff = 0.00793`, **`0/8` post-NMS box-count differences (100% parity)**.

## 6. Phone Model Comparison

Controlled 200-image negative benchmark (100 computer mouse + 100 wallet — **unseen negatives for V1 & Stage 1**, CPU ORT 2 threads, `.runtime/v13_phone_model_comparison.json`):

| Model | Input | Mean / P95 Latency | FP @0.40 | FP @0.50 | FP @0.60 | FP @0.70 (Mouse / Wallet) |
|---|---:|---|---:|---:|---:|---|
| **`phone_yolo.onnx` (Baseline V1)** | `640` | **`149.1 / 245.3 ms`** | `37.0%` | **`19.5%`** | **`11.5%`** | **`5.5%`** (`2%` / `9%`) |
| **`phone_v2_stage1.onnx` (960 Ref)** | `960` | `1,113.4 / 1,856.3 ms` | `55.5%` | `52.5%` | `45.0%` | `44.0%` (`67%` / `21%`) |
| **`phone_v2_stage1_640.onnx` (640)** | `640` | `416.9 / 753.4 ms` | `69.5%` | `63.5%` | `52.0%` | `31.0%` (`17%` / `45%`) |

**Decision:** Retain `phone_yolo.onnx` (V1, 640) as active visibility baseline (`DMS_PHONE_MODEL_SELECT=v1_onnx`); keep Stage 1 in `INTEGRATED_SHADOW` / Test Center ONLY (`PHONE_V2_STAGE1_ENABLED=0`); keep Stage 2 `MISSING` until authentic 30-epoch checkpoint passes independent holdout gates.

## 7. Independent Hard-Negative Evaluation

No independent labeled positive+negative holdout set exists locally (the 200 mouse/wallet images are Stage 2 training negatives and cannot verify Stage 2 generalization). A complete independent holdout collection, pHash/SHA-256 deduplication, and promotion gate protocol is documented in [`docs/ai/PHONE_V2_FINAL_EVALUATION.md`](ai/PHONE_V2_FINAL_EVALUATION.md).

## 8. Yawning BlazeFace Recovery

- **Blocker Resolved:** Recovered official Google MediaPipe Tasks `blaze_face_short_range.tflite` (`float16/v1`, `229,746 B`, SHA-256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`) to `DiQuaMuaHaa/ai_artifacts/yawning/models/blaze_face_short_range.tflite`.
- **Transparency:** Original Kaggle training detector hash was not archived (`training_hash_archived: False`) and was NOT fabricated.
- **End-to-end verification:** Tested `BlazeFaceRoi` + `YawningModel` ONNX on **15/15 real human-face photos** (`15/15` `roi=VALID`, 20% expanded crop, `224×224` LANCZOS RGB ImageNet NCHW, `3.4–16.8 ms` forward) and executed **`2,376` real BlazeFace + Yawning ONNX runs** during the 10-minute soak with `0` errors.
- **Safety Gate:** Upgraded to `INTEGRATED_SHADOW` / `TECHNICAL_VALIDATED_REAL_IMAGES`; `YAWNING_CNN_ENABLED=0` default, MAR remains authoritative until live webcam yawn/talk/speech sign-off.

## 9. Complete AI Model Registry Status (14 Models)

Detailed table and all SHA-256 pins are in [`docs/ai/AI_MODEL_PROMOTION_MATRIX.md`](ai/AI_MODEL_PROMOTION_MATRIX.md). Default startup counts: `14` models (`1 READY` geometric `head_pose_pnp_v1`, `4 SHADOW`, `7 DISABLED`, `1 MISSING` `phone_v2_stage2`, `1 UNVERIFIED` legacy `landmark_mlp_legacy`, `0 DEGRADED/ERROR`). Zero unvalidated ML models hold official alert authority (`alert_activation_allowed: false`).

## 10. Hybrid Fusion Runtime

- Single-pass execution in `vision.py` with session isolation, monotonic frame timestamps, staleness rejection, hysteresis recovery, and deduplication.
- Fixed `PhoneGazeHandIntelligence` `reason_codes` contract across `vision.py` and `CockpitView.jsx`.
- All 10 Phone + Gaze + Hand behavioral scenarios verified in automated tests (`test_phone_gaze_hand_all_ten_behavioral_scenarios`); 2D gaze ray overlap is explicitly tagged `fixation_3d_verified: false` and `alert_authorized: false`.

## 11. Virtual Hand Control

- Restored & hardened end-to-end across `HandGestureEngine`, `MediaPipeGestureTaskAdapter`, `VirtualHandScreen.jsx`, and `virtualHand.js`.
- **V13 Security Upgrade:** Added server-side session-bound `POST /api/dms/hand/context`; `POST /api/dms/hand/gesture` now rejects client-spoofed `PARKED_DEMO`/`SIMULATION` strings unless the authenticated session explicitly confirmed stationary demo mode, and revokes automatically on unmount/disable. Mouse/keyboard parity preserved; zero real vehicle control; cannot dismiss safety alerts via single gesture.

## 12. 3D Driver Head

- Preserved single-context Three.js `DriverHead3D.jsx` inside main Cockpit with smoothed Pitch/Yaw/Roll, synchronized gaze vector, eye/mouth state indicators, `NO FACE` / stale-pose state, reset orientation, engineering XYZ axes toggle, and `IntersectionObserver` offscreen pause.

## 13. UI/UX Improvements

- Added Phone ONNX model selector (`v1_onnx`, `v2_stage1`, `v2_stage2`), BlazeFace READY banner, Stage 1 duplicate warning banner, and `execution_mode` telemetry to `AIEngineeringTestCenter.jsx`.
- Fixed `Phone+Gaze+Hand Engine (Shadow)` reason-code rendering in `CockpitView.jsx`.
- Fixed `/demo/road-driving` toolbar clipping and right-sidebar vertical clipping in `RoadDrivingDemo.css`, verified clean across `1366×768`, `1440×900`, and `1920×1080`.

## 14. Real Six-Model Concurrent Benchmark (A–F2)

Full metrics in [`docs/reviews/V13_PERFORMANCE_REPORT.md`](reviews/V13_PERFORMANCE_REPORT.md) (`REAL_FACE_PHOTO_FIXTURE_REPLAY_NOT_LIVE_WEBCAM`, `D:/python/python.exe`, 8 cores, 2 ORT threads):
- `A` (DMS Core + Head Pose inline): `24.97 FPS` ingest, DMS P95 `3.20 ms`, CPU `3.4%`.
- `B` (+ Eye CNN + **Real BlazeFace & Yawning CNN**): `24.95 FPS` ingest, `26` real BlazeFace detections in 6s (`4.0 Hz`), CPU `30.4%`.
- `F1` (**All 6 real models** with Phone V1 640): `24.76 FPS` ingest, DMS P95 `5.36 ms`, `26` BlazeFace detections, CPU `59.5%`, RSS `771.0 MiB`, `0` errors.
- `F2` (**All 6 real models** with Phone V2 Stage 1 960): `24.95 FPS` ingest, DMS P95 `4.62 ms`, `21` BlazeFace detections, CPU `56.9%`, RSS `787.4 MiB`, `0` errors; Phone Stage 1 960 drops to `1,344 ms` (`0.33 Hz`) and pushes L2CS Gaze to `1,443 ms` (`0.67 Hz`) under CPU contention.

## 15. 10-Minute (600.0s) Continuous Soak Test

- **Config:** `F1_all_six_real_soak` (Eye CNN + Real BlazeFace/Yawning CNN + L2CS Gaze ONNX + MediaPipe Hand Gesture Task + Phone V1 ONNX + DMS Core/Head Pose).
- **Duration:** `600.0 s` (`15,000` frames at `25.00 FPS` ingest loop; `90,000` submitted tasks → `25,561` completed inferences, `64,428` backpressure overwrites, `1` stale drop, `0` session mismatches, **`0` errors**).
- **Real BlazeFace + Yawning completions:** **`2,376`** (`4.00 Hz`, mean `23.03 ms`, P95 `32.0 ms`).
- **CPU / Threads / Memory:** `64.4%` normalized CPU, `6` peak threads (zero thread leak), RSS **`762.10 → 775.88 MiB`** (`+13.78 MiB`, peak `785.61 MiB`, steady oscillation `770.5–779.5 MiB` from minute 3 to minute 10 — zero monotonic leak).

## 16. Backend Regression

- **`287` tests run (`286 PASS`, `0 FAIL`, `1 SKIP`, `16.97s`)** via `D:/python/python.exe -m unittest discover -s tests -q`.

## 17. Frontend Regression

- **`314` tests PASS (`0 FAIL`, `3.45s`)**, **ESLint `0` errors** (`2` pre-existing warnings in legacy `src/User/`), **Vite production build PASS (`3.74s`)**, **`git diff --check` Exit `0`**.

## 18. Browser Testing (3 Resolutions)

Live Flask `:8000` + plain-HTTP `dist/` proxy (`http://127.0.0.1:4175`, host-verified via `BROWSER_HOST_FACTS`, `blocked_origins: none`):
- Verified `/`, `/test5`, `/dms/admin/enrollment`, `/adas-simulation`, `/demo/road-driving`, and `/test3` across **`1366×768`**, **`1440×900`**, and **`1920×1080`**.
- **Result:** All 6 routes × 3 viewports **PASS** (`0` horizontal overflow, `0` toolbar/sidebar clipping after CSS fix, `0` console/network errors, `/test3` and `/adas-simulation` auth gates strictly enforced).
- **Host-verified screenshots:**
  - `1920×1080` `/test5`: `C:/Users/duong/.gemini/antigravity/brain/669ce2be-08ca-42ed-8a00-080253a24123/browser_evidence/fb025f7e-01e7-4862-9d50-339edf76a42c/final_step_54.png`
  - `1920×1080` `/demo/road-driving` (post-fix): `C:/Users/duong/.gemini/antigravity/brain/669ce2be-08ca-42ed-8a00-080253a24123/browser_evidence/fb025f7e-01e7-4862-9d50-339edf76a42c/final_step_64.png`
- **Authenticated Browser E2E:** **`PENDING`** (authentication never bypassed).

## 19. Webcam Validation Status

- **`PENDING` (Requires Physical Laptop Webcam & Real Operator):** Execute [`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`](ai/AI_LIVE_VALIDATION_CHECKLIST.md) after signing in with a real enrollment code + face verification.

## 20. Remaining Blockers

1. **Authentic Phone V2 Stage 2 Checkpoint Missing (`BLOCKED_STAGE1_DUPLICATE_IN_DIR`):** User must download/extract the genuine 30-epoch Stage 2 `best.pt` (SHA-256 != `67494fd8...`) and export via `scripts/Export-PhoneYoloOnnx.py`.
2. **Independent Holdout Dataset Missing:** Required for unbiased positive recall + hard-negative FP evaluation of Phone Stage 2 before promotion.
3. **Physical Webcam & Authenticated E2E Sign-off:** Required before promoting any shadow AI model (`eye_state_v1`, `yawning_v1`, `gaze_v1_onnx`, `hand_gesture_v1`, `phone_v2_stage2`) to `APPROVED_FOR_ACTIVATION`.
4. **Smoking Visual ROI Model:** Intentionally fail-closed (`DISABLED_FAIL_CLOSED`) until a validated visual cigarette/smoke ROI model exists.

## 21. Verified Startup Commands (Windows / XAMPP MySQL)

```powershell
# 1. Preflight check (verifies D:\python\python.exe + MySQL 11/11 tables without modifying DB)
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly

# 2. Launch Backend + Frontend together
powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations

# 3. Export authentic Phone V2 Stage 2 once extracted to DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\best.pt
& "D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe" scripts/Export-PhoneYoloOnnx.py `
  --pt "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\best.pt" `
  --out "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\phone_v2_stage2.onnx" `
  --meta "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\metadata.json" `
  --stage 2 --imgsz 960 --extra-sys-path ".runtime\onnx_pkg"
```

## 22. Final Release Readiness

- **Codebase, Architecture, Security, MySQL, 10-Minute Six-Model Stability & Desktop UI (`1366×768` / `1440×900` / `1920×1080`):** **READY FOR LOCAL DEMO & OPERATOR WEBCAM VALIDATION.**
- **Production Safety-Alert Promotion for Shadow AI Models:** **HOLD (`CONDITIONAL GO`)** pending (a) authentic 30-epoch Phone V2 Stage 2 checkpoint + independent holdout evaluation and (b) operator sign-off of [`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`](ai/AI_LIVE_VALIDATION_CHECKLIST.md) on physical webcam hardware.
