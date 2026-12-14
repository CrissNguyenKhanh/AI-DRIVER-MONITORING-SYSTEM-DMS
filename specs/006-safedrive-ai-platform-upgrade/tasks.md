# Tasks & Traceability — Spec 006

| Task | AC | Status | Verification |
| --- | --- | --- | --- |
| Baseline audit, artifact SHA-256 & L2CS parity proof, private snapshot | AC-03, AC-10 | [x] | `docs/audit/SAFEDRIVE_SYSTEM_BASELINE.md` |
| Central AI Model Registry (`model_registry.py`) + API routes | AC-01 | [x] | `test_safedrive_v11_platform.py` |
| Bounded Async Inference Pipeline (`async_pipeline.py`) + metrics route | AC-02 | [x] | `test_safedrive_v11_platform.py` |
| Unified L2CS Gaze ONNX + Safetensors pipeline (`gaze/service.py`) | AC-03 | [x] | `test_safedrive_v11_platform.py`, `test_dms_v62.py` |
| Head Pose tilt/nodding, Yawn drift fix, Hybrid Fusion (`hybrid_fusion.py`) | AC-04 | [x] | `test_dms_attention.py`, `test_safedrive_v11_platform.py` |
| Phone+Gaze+Hand state machine (`phone_intelligence.py`) & Stage 2 readiness (`phone_stage2.py`, `Evaluate-PhoneModels.py`) | AC-05 | [x] | `test_safedrive_v11_platform.py`, 200-image hard-negative eval |
| Reviewed Hand Gesture V1 (`hand_gesture_v1.py`) & frontend Virtual Hand Panel | AC-06 | [x] | `test_safedrive_v11_platform.py`, `virtualHand.test.js`, `safedriveV11.test.js` |
| 3D Driver Head smoothing, axes, reset, offscreen pause (`DriverHead3D.jsx`) | AC-07 | [x] | `cockpitRestoration.test.js`, `safedriveV11.test.js` |
| Adaptive Driver Calibration Wizard (`CalibrationWizard.jsx`) | AC-08 | [x] | `safedriveV11.test.js`, `npm run build` |
| Cockpit UI/UX redesign (User vs Engineering mode, HUD fixes, ADAS nav, CSS) | AC-09 | [x] | `npm run lint`, `npm run build`, Browser E2E screenshots (`1440×900`, `1366×768`) |
| Benchmarks, full regressions, 10 documentation deliverables & README | AC-10 | [x] | 275 backend + 308 frontend tests PASS, benchmark report, all 10 docs |
| **V12:** Runtime wiring (async gaze worker, single-pass full Hybrid Fusion, live CentralModelRegistry telemetry, frontend `/api/dms/hand/gesture` & `/api/dms/phone/intelligence` sync) | AC-01, AC-02, AC-04, AC-05, AC-06 | [x] | `test_safedrive_v12_integration.py` (279 backend PASS, 0 FAIL, 1 SKIP) |
| **V12:** AI Engineering Test Center (`POST /api/dms/test-center/probe` + `AIEngineeringTestCenter.jsx`), Yawning BlazeFace blocker diagnostics & preprocessing verifier | AC-01, AC-09, AC-10 | [x] | `test_safedrive_v12_integration.py`, ESLint 0 errors, Vite build PASS |
| **V12:** Granular realtime overlays (Face box, Hand boxes, Virtual Pointer reticle), unified hand label contract, scalar calibration persistence | AC-06, AC-08, AC-09 | [x] | `safedriveV12.test.js` (312 frontend PASS, 0 FAIL) |
| **V12:** Concurrent full-pipeline A–F + soak benchmarks, MySQL/startup verification, 3-resolution browser validation (`1366×768`, `1440×900`, `1920×1080`) & V12 docs | AC-02, AC-09, AC-10 | [x] | `docs/SAFEDRIVE_V12_FINALIZATION_REPORT.md`, `docs/reviews/V12_FULL_PIPELINE_BENCHMARK.md`, `docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md` |
| **V13:** Forensic Phone V2 audit & Stage 1 duplicate guard, isolated YOLO11s ONNX export (`phone_v2_stage1.onnx`, 100% NMS parity) & 200-image hard-negative multi-threshold comparison | AC-05, AC-10 | [x] | `scripts/Export-PhoneYoloOnnx.py`, `docs/ai/PHONE_V2_FINAL_EVALUATION.md`, `test_safedrive_v13_integration.py` |
| **V13:** Yawning BlazeFace recovery (`blaze_face_short_range.tflite`, `sha256 b4578f35...`), real-face ROI verification (`15/15` + `2,376` soak runs) & Test Center Phone selector | AC-01, AC-04, AC-09 | [x] | `test_safedrive_v13_integration.py`, `docs/ai/AI_MODEL_PROMOTION_MATRIX.md` |
| **V13:** Security & contract hardening (server-verified `POST /api/dms/hand/context`, calibration v2 `driverId`+`sessionId` isolation, `reason_codes` fix, honest `execution_mode`) | AC-02, AC-05, AC-06, AC-08 | [x] | `287` backend (`286 PASS / 1 SKIP`), `314` frontend PASS, ESLint `0` errors, Vite build PASS |
| **V13:** Real 6-model concurrent benchmark (`A`–`F2`) + **600s (10-min) soak**, `/demo/road-driving` CSS fix & 3-resolution live browser PASS (`1366×768`, `1440×900`, `1920×1080`) | AC-02, AC-09, AC-10 | [x] | `docs/reviews/V13_PERFORMANCE_REPORT.md`, `docs/reviews/V13_REGRESSION_REPORT.md`, `docs/SAFEDRIVE_V13_FINAL_INTEGRATION_REPORT.md` |
| **Pending Operator Hardware / External Asset:** Authentic 30-epoch Phone V2 Stage 2 checkpoint + independent holdout evaluation, authenticated browser E2E, and physical webcam sign-off | AC-05, AC-10 | [ ] | Tracked in `docs/ai/PHONE_V2_FINAL_EVALUATION.md` and `docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md` |
