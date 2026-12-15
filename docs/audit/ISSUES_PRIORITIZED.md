# DMS stabilization issues — 2026-11-24

## V14 focused independent audit — 2026-12-15

| ID | Priority | Finding and concrete path | Status / remaining proof |
| --- | --- | --- | --- |
| V14-01 | P0 | `src/dms/handControl.js` compared raw gesture labels for dwell although `open` and `Open_Palm` both map to `open_menu`; `cockpit/handReadiness.js` recognized only `open`. | Fixed and committed as `b671741`; 26 focused and 317 full frontend synthetic tests PASS. Physical Hand panel NOT VERIFIED. |
| V14-02 | P0 | `thucmuctest.jsx` sent raw one-frame Phone `data.status` to cockpit telemetry while the live icon used `PhoneTracker`'s multi-frame confirmation. | Fixed display wiring to use tracker status. Independent phone false-positive rate remains UNKNOWN; no model threshold or artifact changed. |
| V14-03 | P1 | `cockpit/cockpit.css` overrode camera video `object-fit: contain` with `cover !important`, cropping live pixels and misaligning the expected contained overlay; body `overflow-x: hidden` could conceal overflow. | CSS uses contain and no hidden body overflow; visual browser test NOT VERIFIED because local browser control failed. |
| V14-04 | P1 | Main Gaze HUD lacked an accessible calibration action although iris geometry requires explicit forward calibration; L2CS defaults OFF. | Calibration action and state guidance added. Actual gaze/3D rendering needs physical/browser check. |
| V14-05 | P0 | Reported persistent Driver Status UNKNOWN and unstable Eye/Yawn have no captured observation, face/model reason, response age, EAR/MAR or pose values. The fail-closed source path can legitimately return UNKNOWN. | Root cause **NOT ESTABLISHED**; HUD now exposes the current reason. Stationary consented operator evidence required before altering geometry/thresholds. |
| V14-06 | P1 | Existing phone-only ONNX can make persistent false positives; historical blank-frame concern is DMS-009 below. Three-frame UI confirmation handles transient spikes only. | Real independent negative/positive boxes and provenance required. No retraining or arbitrary confidence change. |
| V14-07 | P0 | The vision pump accepts a new frame using `totalVideoFrames`, but the FaceMesh session previously skipped it when `video.currentTime` was unchanged. Reproduced with a controlled two-frame sequence: the second call returned `false` on the original code, leaving the face observation to expire. | Fixed in `4cc252d` by using the same decoded-frame gate in FaceMesh; focused and full synthetic regression PASS. Affected behavior on the operator's browser and resolution of reported UNKNOWN/Eye/Yawn/Gaze/3D symptoms remain NOT VERIFIED on a physical webcam. |


## Trạng thái hiện tại — V7, 28/11/2026

Không dùng bảng baseline2026-11-24 bên dưới như lỗi live chưa sửa. Xem [V7 quality report](../reviews/DMS-V7-FINAL-QUALITY-REPORT.md): MySQL/startup hiện PASS read-only; camera freeze/context/sync/auth có regression. P0 còn thiếu webcam/holdout labels và independently evaluated phone-target adapter; runtime giữ UNKNOWN. Hand sklearn1.6.1/1.7.2 mismatch cần đánh giá riêng. P1 còn legacy localization, privacy request/retention workflow, event timeline/coverage schema, auth/CDN/deployment hardening và offline local attention. Npm full audit0 tại lần kiểm tra V7; Python scanner/deployment/PAD chưa xác minh. Backlog chi tiết ở [roadmap](../product/DMS-V7-ROADMAP.md).

## Baseline và lịch sử

Baseline: 107 backend tests, 88 frontend tests, lint 0 errors/16 warnings, production build PASS. Existing local edits are preserved in ignored `.runtime/stabilization-20261124/backup`; this audit describes working files, not just HEAD.

| ID | Priority | Evidence and observed failure | Disposition |
|---|---|---|---|
| DMS-001 | P1 | `backend/data/dms/attention.py:AttentionAnalyzer.update`: only PERCLOS excludes long observation gaps; closure, mouth-open and away timers still bridge them. | Add discontinuity and out-of-order regressions, then repair continuity. |
| DMS-002 | P1 | `backend/data/dms/eye_metrics.py:EyeStateTracker.update`: all bootstrap samples, including closed eyes, become the open-eye baseline. Persistent closure can be reclassified after calibration. | Calibrate from plausible open samples; retain explicit bootstrap closure/partial states. |
| DMS-003 | P1 | `backend/data/dms/attention.py` feeds independently normalized x/y directly to EAR/MAR Euclidean distances. Ratios depend on frame aspect ratio. | Convert to pixel-consistent geometry before measuring; keep solvePnP input normalized. |
| DMS-004 | P1 | `frontend/src/utils/DriverMonitoringAdapter.js` accepts only `DMS_STATES`; `simulation/constants.js` omits backend `YAWNING`. | Add explicit state/event contract and retained simulation regression. |
| DMS-005 | P1 | `frontend/src/testdata/thucmuctest.jsx` repeatedly timestamps cached landmarks with `Date.now()` without checking last FaceMesh observation. | Extract a transport/freshness boundary; stale observations must become UNKNOWN. |
| DMS-006 | P1 | `frontend/src/utils/cameraSession.js` has no permission timeout; an ended track drops the stream reference before releasing remaining tracks. | Add timeout/late-result/cleanup checks without duplicate camera requests. |
| DMS-007 | P1 | `backend/data/api/api.py` has no Socket.IO connection authentication and duplicates phone decode/status handling across REST/socket. | Review exposed inference surfaces; preserve fail-closed results and repair with matching frontend handshake/tests. |
| DMS-008 | P1 | Previous and current local probes show unavailable MySQL; `Start-DmsDevelopment.ps1 -CheckOnly` only checks dependencies/config. | Add an explicit bounded DB probe and report external-service blocker; no migrations or account writes. |
| DMS-009 | P1 | Current phone ONNX metadata is genuinely single-class (`phone`, output `[1,5,8400]`), yet blank-frame inference can emit a box. No independent evaluation set/provenance exists. | Do not attribute this to COCO class indexing or hide with arbitrary thresholds; audit model outputs and record retraining/evaluation blockers. |
| DMS-010 | P2 | Windows entrypoint skips eventlet, but API module still attempts to import it to choose transport. | Use one platform-consistent transport selection. |
| DMS-011 | P2 | Large API/dashboard modules combine processing, transport and presentation; existing lint warnings concern hooks and render details. | Extract useful runtime boundaries incrementally; no cosmetic rewrite. |

No confirmed P0 vulnerability is claimed from the initial pass. Security ranking for public deployment remains subject to service-context confirmation. Authenticated enrollment/grants, biometric replacement and session ownership must remain intact. Live webcam, real Telegram and independent model accuracy are not established by these baseline tests.
