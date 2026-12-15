# SafeDrive AI — next tasks

## Owner feature freeze and stable checkpoint — 2026-12-15

- New feature development is paused. Preserve the current UI/UX, AI Runtime Profiles, runtime fixes, local AI artifacts, and existing behavior.
- DONE: The authorized GitHub checkpoint gate on `feat/safedrive-ai-v9-evidence` reviewed the 31 prior unpushed commits and current source changes, ran full regression, committed valid changes by group, pushed without merge/force, and confirmed local/remote HEAD equality. Keep future feature work paused until the owner starts a separate task.
- Local ignored models, training datasets, webcam/biometric records, secrets, and `.env` remain outside GitHub. Future model promotion or physical-road readiness work requires a separate owner decision and evidence gate.

## V14 live webcam audit — 2026-12-15

| Priority | Status | Next task | Evidence needed |
| --- | --- | --- | --- |
| P0 | SYNTHETIC FIX | Hand `open`/`Open_Palm` dwell and readiness consistency; retain session and stationary gates. | 26 focused and 317 full frontend tests PASS; real webcam gesture/panel behavior NOT VERIFIED. |
| P0 | SYNTHETIC FIX | Phone raw versus confirmed presentation, UNKNOWN fallback, iris calibration action and camera framing. | Frontend 317 PASS, backend 287 PASS/1 optional SKIP, lint/build/preflight PASS. Browser visual and physical webcam NOT VERIFIED. |
| P0 | SYNTHETIC FIX | FaceMesh now accepts a newly presented frame even when `video.currentTime` is static, matching the pump's decoded-frame identity. | Controlled regression failed before and passed after `4cc252d`; final frontend 318 PASS, backend 287 PASS/1 optional SKIP, lint/build/preflight PASS. Physical camera behavior NOT VERIFIED. |
| P0 | PENDING | Run an authorized stationary `/test3` walkthrough: camera Start/Stop/Retry, Hand open, Phone positive/negative, gaze calibration, 3D pose, responsive cockpit. | Operator consent, authenticated/granted session, local browser with camera/WebGL; record scalar status/reason/latency/FPS, no biometric images in reports. |
| P0 | BLOCKED | Determine whether the frame-gate fix resolves persistent Driver Status UNKNOWN and unstable eye/yawn on the reported camera, or identify any remaining cause. | Consented live observation with face/model/transport reason, frame age, EAR/MAR/PnP values and a local authenticated session; do not force NORMAL. |
| P1 | BLOCKED | Evaluate phone false positives, eye/yawn accuracy and gaze/head reliability on independently labeled participant/session-disjoint recordings. | Provenance, consent, labels and prespecified false-alert criteria; no retraining in V14. |

## Artifact audit follow-up (2026-12-13)

| Priority | Status | Task | Dependency |
| --- | --- | --- | --- |
| P0 | DONE | Re-inventory all 14 artifact files and hashes; rerun both ONNX checker/CPU forward; locate local detector candidates and repeat read-only DB preflight. | [Artifact audit](../audit/AI_ARTIFACT_AUDIT_2026-12-13.md); preflight now PASS. |
| P0 | BLOCKED | Recover exact Yawning training detector and its trusted SHA-256/package/source evidence; compare ROI/crop parity before any shadow use. | Original Colab/Kaggle training notebook/output or equivalent provenance and consented frozen samples. |
| P1 | PENDING | Operator-run stationary webcam acceptance on the existing app, then independent grouped model comparison. | Existing authorized session and physical camera; keep CNN flags OFF until detector and evaluation gates pass. |

The older Yawning checkpoint below records the MySQL 2003 result at that time; the read-only preflight passed during this follow-up. General app startup and webcam remain NOT VERIFIED.


## Yawning V1 checkpoint and next model (2026-12-13)

| Priority | Status | Task | Dependency |
| --- | --- | --- | --- |
| P0 | DONE | Verify supplied ONNX/report, add pinned opt-in shadow inference, MAR/CNN temporal candidate and Engineering Diagnostics without changing MAR alerts. | Synthetic/full regression; [report](../../YAWNING_V1_INTEGRATION_REPORT.md). |
| P0 | BLOCKED | Run actual BlazeFace ROI and preprocessing parity check. | Missing `models/blaze_face_short_range.tflite`, reviewed detector SHA-256 and provenance. |
| P0 | BLOCKED | Repeat startup `-NoExternalIntegrations -CheckOnly`. | Existing MySQL service unavailable (read-only probe code 2003). |
| P1 | PENDING | Stationary consented webcam and concurrent Eye/Yawn/Phone/Hand/Gaze CPU, RAM, FPS and full latency profile. | Exact detector asset, local operator and deferred overall-system window. |
| P1 | BLOCKED | Independent new-driver MAR-only versus CNN+MAR temporal evaluation and false-event review. | Person/session/recording-disjoint labels including speech/smile/singing/eating/occlusion, provenance, consent and license. |
| P0 | NEXT | Continue Phone Detection Model integration from this dirty worktree; preserve Eye State and Yawning OFF flags. | Supplied phone artifacts and exact preprocessing/evaluation contract. |

The older model-first roadmap below is historical where it lists Yawning as TODO; its MAR evaluation and real-data gates remain open.

## Model-first roadmap (owner decision, 2026-12-12)

| Order | Status | Deliverable | Gate / next input |
| --- | --- | --- | --- |
| 0 | DONE | Preserve Eye State V1 five artifacts, OFF flags, EAR/PERCLOS alerts, Engineering Diagnostics and historical 246 backend PASS/1 SKIP + 304 frontend PASS. | Webcam and Hybrid AI validation PENDING; no production claim. |
| 1 | PROPOSED | Adopt the [shared registry contract](AI_MODEL_REGISTRY_PROPOSAL.md): version, metadata, checksum, tensor/label contract, flags, runtime health, fail-closed fallback and rollback. Wrap existing loaders incrementally only as each model is integrated. | Review interface and migration sequence; no new loader or flag enabled by the proposal. |
| 2 | TODO | Yawning: evaluate MAR/dwell/occlusion and speech/eating confounders; improve algorithm if evidenced. | Independent labeled yawn/non-yawn intervals; new training only if baseline fails. |
| 3 | TODO | Phone: reuse phone-only ONNX; assess static/occluded phone and target association separately. | Trusted model provenance and independent box/target labels; no multiclass/target model yet. |
| 4 | TODO | Gaze: reuse pinned L2CS; evaluate angular/zone calibration, synchronization and target UNKNOWN. | Independent target/angle labels, license and hardware profile before fine-tuning. |
| 5 | TODO | Head Pose: evaluate solvePnP/reprojection, intrinsics and turn/occlusion recovery; improve geometry first. | Independent angle/head-turn labels; train only on proven residual failure. |
| 6 | TODO | Hand: reuse MediaPipe Hands, review legacy classifier trust/compatibility, handedness and false actions; prepare replacement candidate only if justified. | Independent grouped gesture/action labels and trusted Colab artifact. |
| 7 | PENDING | Integrate each supplied Colab artifact in isolated candidate storage, shadow mode and regression, then compare on person/session/recording-disjoint holdout. | Artifact, SHA-256, metadata, preprocessing/class mapping, provenance/license/consent and split manifest from owner. |
| 8 | DEFERRED | Overall stationary webcam and full-system acceptance, including Eye State hybrid comparison and laptop CPU/RAM/FPS. | All selected AI components ready for review; operator consent/physical webcam access. |

Run unit, smoke and regression after every technical change. No model without trained bytes and independent evidence is marked complete. The earlier immediate webcam tasks below are superseded in schedule and retain their unmet evidence status.

This strategy checkpoint re-ran backend 246 PASS/1 SKIP, frontend 304 PASS, lint/build and read-only startup preflight PASS. It did not run webcam or a real-user trial.

## Eye State V1 follow-up (2026-12-12)

| Priority | Status | Task | Dependency | Owner |
| --- | --- | --- | --- | --- |
| P0 | DONE | Verify five artifacts, ONNX graph/CPU forward, repair opt-in CNN contract and add Engineering diagnostics without changing EAR/PERCLOS alerts. | Supplied `ai_artifacts`; synthetic tests and full regression. | Codex |
| P0 | BLOCKED | Run stationary consented webcam Eye State checklist, Stop/Start, no-face/occlusion recovery and simultaneous-module CPU/RAM/FPS/crop/full-pipeline P50/P95. | Physical operator/camera permission; local authenticated session. | Local operator with Codex |
| P1 | BLOCKED | Compare EAR-only versus CNN+EAR on the same independently annotated participant/session/recording-disjoint recordings; review false alerts and confidence calibration. | Consent/provenance/license, independent labels and prespecified acceptance thresholds. | Research/owner, then Codex |
| P1 | BLOCKED | Decide whether to promote the candidate and distribute pinned ONNX/metadata with rollback; keep flags OFF meanwhile. | Webcam/performance and independent quality gates above. | Owner |


| Priority | Status | Task | Dependency | Owner |
| --- | --- | --- | --- | --- |
| P0 | DONE | Tighten Hand/Phone/Face action v2 geometry and motion; keep every label a non-alert candidate. | Existing synchronized Phone YOLO/Hands/FaceMesh streams; 301 frontend tests. | Codex |
| P0 | DONE | Add bounded masked 2/10/30-second scalar sequence and engineering-only opt-in action study with RAM review/export/delete. | Existing temporal features/action v2; explicit stationary consent. | Codex |
| P0 | DONE | Final V10.5 build/lint, contract review and handoff. | Full 301 frontend, 240 backend, final build/lint and diff check. | Codex |
| P0 | BLOCKED | Validate Hand–Object, sequence coverage, UI and performance on a stationary Windows webcam. | User-operated camera consent, local models and laptop CPU/RAM/FPS capture. | Local operator with Codex |
| P1 | DONE | Add phone-only object adapter, guarded multiclass offline training pipeline, camera-reference dwell/UNKNOWN heatmap and session-reference shift heuristic. | Existing phone model and gaze calibration; no multiclass weights loaded. | Codex |
| P1 | BLOCKED | Train/evaluate multiclass detector, action RF/HGB and temporal candidates with real held-out performance and trusted ONNX artifact review. | Consented independent labels, license, reviewed base weights, disjoint groups, hardware baseline. | Research/Cloud, then Codex |
| P2 | DONE | Add isolated rule-based what-if replay on feature copies. | DriverStateFusion v2; no production alert connection. | Codex |
| P2 | BLOCKED | Profile/optimize model concurrency, quantization or distillation without degrading accuracy. | Real CPU/RAM/FPS/latency and independent quality baseline. | Local/Research, then Codex |
| P2 | TODO | Visually refine Object, Hand–Object, Temporal, Gaze, Uncertainty, Study, What-if and Performance technical adapters. | V10.5 Cockpit contracts; retain unavailable/experimental labels. | Antigravity |
| P0 | DONE | Add session anomaly candidate, observed PERCLOS trend, evidence-quality and bounded VI/EN event reasoning without new production alert gates. | V9.5 scalar/fusion/baseline contract; synthetic regression. | Codex |
| P0 | DONE | Expand isolated Scenario Lab to 16 cases, expose supplied truth, model unavailable, transition reasons and replay-only timing in Cockpit. | Existing Scenario Lab, action/gaze candidates; 288 frontend tests and build. | Codex; Antigravity visual polish |
| P0 | DONE | Add guarded offline V10 insight evaluator for grouped labels and future-feature leakage; no accuracy or future prediction claimed. | Synthetic evaluator contract tests; no real cohort. | Codex |
| P0 | BLOCKED | Capture stationary Windows webcam acceptance and real camera/model CPU, RAM, FPS, latency, initialization and UI responsiveness. | User-operated consent, local backend/models and hardware; no biometric capture by Codex. | Local operator with Codex |
| P1 | BLOCKED | Measure anomaly, action, gaze, fatigue trend and state performance on independent real groups; review provenance, license and candidate promotion. | Consented adjudicated participant/session/recording-disjoint labels and trusted artifact review. | Research/owner, then Codex |
| P1 | TODO | Define preregistered fatigue-future horizon/lead-time protocol and compare observed baseline versus statistical/ML candidates. | Longitudinal independent labels; leakage-safe feature cutoff. | Research/owner |
| P2 | TODO | Polish V10 quality, anomaly, trend, transition and Scenario Lab views in Premium Dark Automotive desktop UI. | New `driverIntelligence.insights`/`driver-scenario-lab-v2` contract. | Antigravity |
| P0 | DONE | Add V9.5 feature/state v2, 2/10/30-second scalar summaries and structured explainability without changing production alert gates. | Existing V9 fusion/context contract; 280 frontend regression tests. | Codex |
| P0 | DONE | Add synchronized temporal action candidates, camera-relative gaze zones, manual session baseline, model-health adapter and technical-panel wiring. | Existing Hand/Phone/Face/L2CS observations; synthetic tests/build. | Codex; Antigravity visual polish |
| P0 | DONE | Add ten synthetic Scenario Lab fixtures and isolated lifecycle simulator with recovery, cooldown, dedup and no audio/vehicle control. | V9.5 schema and candidate modules; deterministic replay tests. | Codex |
| P0 | BLOCKED | Verify action/gaze/baseline false triggers, scenario UI and model-health latency on stationary real hardware. | User-operated consented webcam, authenticated session, available models; no real capture performed. | Local operator with Codex |
| P1 | DONE | Prepare grouped action RF/HGB trainer and state RF/HGB comparison on feature v2 with confusion matrix. | Independent train/validation/test and consent guards; no training data supplied. | Codex |
| P1 | BLOCKED | Train/evaluate action and state candidates, calibrate probabilities only if reliable, profile CPU latency and review promotion. | Consented independent labels, participant/session/recording-disjoint groups, trusted artifacts and hardware profile. | Research/owner, then Codex |
| P2 | TODO | Style seven V9.5 panels and improve Scenario Lab timeline presentation within the V8 visual system. | Current adapters and `DRIVER_STATE_CONTRACT.md`; preserve UNKNOWN/EXPERIMENTAL and safety boundaries. | Antigravity |
| P0 | DONE | Fix camera Stop/Start generation, pending timeout, late release, playback/track failure, same-origin tab lease and cancel/retry UI. | Camera mock regression and frontend build; real webcam still pending. | Codex |
| P0 | DONE | Restore visible Hand readiness and one-hand landmark pointer/pinch after qualified open; retain session and stationary Engineering gates. | Camera stream, authenticated session, Hand models; synthetic gesture tests. | Codex |
| P0 | DONE | Add unvalidated synchronized Phone + L2CS candidate telemetry with visible unknown reason and evidence timer; keep production warning unavailable. | Existing V9 Phone Study/target adapter and independent evaluation gate. | Codex |
| P0 | BLOCKED | Verify Stop/Start, two tabs, unplug, hand open/pinch and Phone/Gaze on a real stationary webcam. | User-operated camera consent, running backend, stable MySQL and models; browser automation was unavailable in this sandbox. | Local operator with Codex |
| P0 | DONE | Add bounded scalar TemporalFeatureEngine, context isolation, freshness/coverage checks and explainable DriverStateFusion without changing alert gates. | Existing backend attention and Phone/L2CS/Hand telemetry; synthetic frontend tests and build. | Codex |
| P0 | DONE | Expose three-part AI state contract in Cockpit technical tools and handoff to Antigravity. | Fusion output with UNKNOWN/EXPERIMENTAL/UNAVAILABLE; `DRIVER_STATE_CONTRACT.md`. | Codex; Antigravity visual polish |
| P0 | BLOCKED | Validate fused driver states, false-alert rate, onset/recovery and global-versus-personalized baseline on real recordings. | Consent, independent interval labels, participant/recording-disjoint train/test, local hardware checks. | Research/Local, then Codex |
| P1 | DONE | Add EAR calibration quality, sustained high-side drift invalidation and recovery without counting invalid eye intervals as open PERCLOS exposure. | Existing tracker and attention contracts; targeted backend synthetic regression. | Codex |
| P1 | DONE | Prepare grouped driver-state evaluator and offline Temporal Random Forest training/export script; no candidate loaded. | Feature-sequence schema, independent observer and split guards; synthetic evaluator tests. | Codex |
| P0 | DONE | Add synchronized, bounded geometry to opt-in Phone Study while retaining unavailable production target association. | Existing observation and attention contracts; 28 focused Node tests. | Codex |
| P0 | BLOCKED | Independently evaluate phone target association and authorize promotion. | Consented, independently labeled, participant/recording-disjoint recordings and preregistered criteria. | Research/owner, then Codex |
| P0 | DONE | Prepare Phone + Gaze candidate evaluation protocol, scalar study export and grouped evaluator; keep target association unavailable. | Existing Phone Study v2 protocol/evaluator and V9 geometry; no new predictor. | Codex |
| P0 | DONE | Record focused V9 model paths, roles, artifact hashes and known load gates without repeating the historical full audit. | `MODEL_REGISTRY.md` and existing evaluation evidence. | Codex |
| P0 | BLOCKED | Validate unverified model runtime quality and candidate promotion. | Trusted artifact provenance, consented grouped labels, real hardware profile and reviewed acceptance gate. | Research/Local, then Codex |
| P1 | DONE | Gate PERCLOS on observed-window coverage; prevent duplicate yawn alerts after occlusion/face loss; add focused eye/head fixtures and independent-label attention evaluator. | 34 attention/evaluator and 19 V5 tests; synthetic contract evidence only. | Codex |
| P1 | BLOCKED | Validate real eye/yawn/head accuracy, alert latency, PERCLOS coverage threshold and model upgrade need. | Consented adjudicated video, person/session-disjoint holdout, preregistered gate and Windows webcam profiling. | Research/Local, then Codex |
| P1 | BLOCKED | Compare dedicated face embeddings and PAD against current geometry. | Trusted licensed weights, consented data, and independent FAR/FRR/PAD protocol. | Research/owner, then Codex |
| P1 | DONE | Gate local ADAS `.pt` load behind explicit trust and matching SHA-256; retain `UNCERTAIN` risk on refusal. | Artifact review remains required before enabling. | Codex |
| P1 | DONE | Document M2 attention, Phone Study, model trust and ADAS fail-closed seams and narrow rollback in existing architecture/migration reports. | Focused source/contract inspection and 221 backend tests. | Codex |
| P2 | TODO | Profile Windows CPU end-to-end latency. | Working local camera and consented stationary test. | Local operator with Codex |
| P2 | TODO | Polish Hand readiness and experimental Phone diagnostics within the V8 visual system. | Current functional labels and reviewed telemetry contract; no safety gate changes. | Antigravity |
