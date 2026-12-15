# DMS AI Detection Overhaul — Audit and Validation

Date: 2026-11-20  
Branch: `fix/dms-ai-detection-overhaul`  
Base commit: `2fd5dda` (`chore/runtime-flow-repository-cleanup`)

## Scope and truthfulness

This pass audited and changed the live DMS attention, phone and alert paths. It did not
replace a model without independent data. No real webcam, glasses, phone orientation,
Telegram account or production database was available to the automated test runner.

**MANUAL WEBCAM TEST NOT VERIFIED.** Unit/source/integration tests below validate state
machines and failure behavior; they are not a claim of real-world detection accuracy.

The working tree already contained enrollment/auth/cockpit fixes when this branch was
created. They were preserved; no reset, force push or database mutation was performed.

## Root causes and fixes

| Area | Evidence-backed root cause | Implemented change |
|---|---|---|
| Yawning | Runtime `landmark_model.pkl` maps only `drowsy` and `safe`; it has no `yawning` output. The current training CSV has `yawning=371`, `drowsy=100`, and no `safe`, so it cannot produce the requested three-class replacement. | Added FaceMesh mouth geometry (MAR over three vertical lip pairs), adaptive baseline, sustained-duration confirmation, hysteresis, cooldown, explicit `YAWNING`, active signals, frontend warning/audio/session logging. |
| Drowsiness | Fixed EAR thresholds and closed/open-only logic under-detected person-specific partially closed eyes. A pose failure could make the whole attention result `UNKNOWN` even when valid eye evidence existed. | Added safe per-stream EAR calibration, `OPEN/PARTIAL/CLOSED`, sustained partial closure, blink telemetry, PERCLOS and closure-duration fusion. Valid eye/yawn evidence survives unavailable head pose. Missing face/eyes remains `UNKNOWN`. |
| Phone | Client sent low-detail 320×240 frames, used mismatched thresholds and a motion/jump gate that could permanently reject a stationary or relocated phone. A pending socket request could stick, and model/stream failure looked like `NO`. | Sends 640-wide JPEG at bounded 8 fps with one request in flight, response timeout and frame IDs; removes motion requirement; smooths accepted boxes; expires stale evidence; exposes confidence, inference latency and TX/RX rates. Server emits `PHONE_DETECTED`, `NO_PHONE`, `LOW_CONFIDENCE`, `MODEL_UNAVAILABLE` or `STREAM_ERROR`. |
| Head pose | The earlier 3-D/image Y convention allowed an equivalent ~180° solvePnP branch. A generic-face reprojection gate was brittle, and neutral calibration was lost on one invalid frame. | Uses image-space-consistent face anchors, rejects implausible geometry, reports failure reason/reprojection error/confidence, calibrates small neutral offsets, preserves completed neutral calibration over transient frame loss, and never converts invalid pose to `FORWARD`. |
| Alert priority | Frontend treated any `HIGH_RISK` as both drowsy and distracted, even when its actual signals were yawning plus distraction. | Alert state is now derived from `active_signals`; deterministic priority is combined high-risk, drowsy, yawning, phone, smoking, distraction. |
| Smoking false positive | The smoking experiment uses FaceMesh landmark vectors. Those vectors contain no cigarette/smoke pixels; its balanced binary CSV is derived rather than independent visual negative evidence. | Smoking runtime remains fail-closed/disabled. It is not reported as `NO SMOKING`; a real pixel/object detector and independently labeled data are required. |

## Runtime data flow after the fix

1. Browser FaceMesh sends only required eye, mouth and pose landmark indices to
   `POST /api/dms/attention` at a bounded interval.
2. The backend owns EAR calibration, PERCLOS, blink/partial closure, MAR/yawn,
   solvePnP, neutral pose, temporal timers and attention priority.
3. Phone frames use a separate Socket.IO request/result path. A failed or unavailable
   detector can no longer produce the semantic result `NO_PHONE`.
4. Frontend renders backend evidence and clears it on camera/session stop, timeout,
   disconnect or stale result. Authentication/identity remains backend-controlled.

## Model inventory

| Artifact | SHA-256 | Observed metadata/runtime decision |
|---|---|---|
| `landmark_model.pkl` | `1190dc2a0b22b75ec2e9780adf5a3427c6f1bf12158b4eb00c720f9fa1b8b6d5` | Labels `drowsy,safe`; no training metadata and no yawning. Kept for legacy frame classification, not used as yaw evidence. |
| `hand_model.pkl` | `f51b742ebef87cf6abba977ff8df98600300702a4852977c400d8f2ebcdd305d` | Five classes, 63 features. Stored random-split metrics are CV `0.9835`, test `0.9890`; these are not accepted as cross-driver metrics because the CSV has no subject/session groups. |
| `phone_yolo.onnx` | `09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d` | Input `1×3×640×640`, output `1×5×8400`, class `{0: phone}`, Ultralytics 8.0.196 metadata, AGPL-3.0 metadata. Runtime load succeeds. License suitability still needs project-owner review. |
| smoking model | none accepted | Landmark-only artifact is deliberately not enabled. |

The two sklearn artifacts were serialized with sklearn 1.6.1 and emit compatibility
warnings when audited under sklearn 1.7.2. Reproducible versioned candidates should
replace them only after group-exclusive validation.

### Offline phone timing observation

Eight CPU inferences on a synthetic black 640×480 frame completed in 171.7–208.9 ms,
median 188.8 ms. The model returned one 0.271-confidence, nearly full-frame candidate;
it remains `LOW_CONFIDENCE`, is rejected by the client size gate, and does not activate
the 0.45 confirmation state. This is a pipeline/latency check, **not** an accuracy metric.

## Dataset inventory and training decision

| Dataset | Rows/classes | Audit result |
|---|---|---|
| `collect/data/landmarks.csv` | 471: yawning 371, drowsy 100; 1,434 features; 0 exact duplicates | Missing `safe`, subject IDs, session IDs, provenance and independent test split. Candidate training blocked. |
| `collect/data/smoking_landmarks.csv` | 593: smoking only; 1,434 features | One class and no image evidence. Not valid for smoking/no-smoking production inference. |
| `collect/data/smoking_landmarks_binary.csv` | 1,186: 593/593; 1 exact duplicate | Synthetic/derived balance does not repair missing cigarette pixels. Runtime remains disabled. |
| `collect/hand_dataset.csv` | 1,212 data rows: open 300, no_sign 12, map/music/phonecall 300 each | Severe `no_sign` imbalance; no subject/session groups. Existing candidate metrics are not an independent-driver benchmark. |
| phone YOLO dataset | no images/labels present in repository | Existing ONNX cannot be re-benchmarked or fine-tuned. Training blocked. |

No landmark or phone model was trained or promoted during this pass. This is intentional:
the available data cannot support leakage-free precision/recall/F1, confusion matrix,
mAP50/mAP50-95, false-alerts/minute or alert-latency comparisons.

Training scripts now default to candidate filenames, refuse to overwrite runtime artifacts,
require `safe/drowsy/yawning`, require subject/session group manifests, oversample only the
training partition, and keep train/validation/test group-exclusive. Phone training additionally
requires image/label train-val-test splits plus source/license metadata. Starting the backend
never invokes training or downloads weights.

## Changed implementation and regression coverage

- `backend/data/dms/mouth_metrics.py`: MAR/yawn temporal tracker.
- `backend/data/dms/{eye_metrics,attention,head_pose,config}.py`: adaptive eye state,
  evidence fusion, pose diagnostics/calibration and bounded environment configuration.
- `backend/data/api/api.py`: validated/lazy phone model loading, serialized inference,
  explicit REST/socket states and yawning session alert type.
- `frontend/.../src/testdata/thucmuctest.jsx`: mouth transport, yaw alert, corrected risk
  priority, phone timeout/tracking/diagnostics, accurate webcam and phone rates.
- `driver_training/train/{train_landmarks,train_phone_yolo}.py`: leakage and promotion guards.
- Backend tests cover MAR, brief mouth opening vs sustained yawn, cooldown, normal blink,
  partial closure, prolonged closure with unavailable pose, pose recovery, phone status/failure
  contracts and training guards.
- Frontend source regressions cover fail-closed inference, yaw evidence/UI and phone timeout,
  detail, explicit state and absence of motion gating.

## Validation results

Final full-suite results are recorded after the implementation run:

| Check | Result |
|---|---|
| Backend unittest discovery | **PASS — 107/107** |
| Frontend Node tests | **PASS — 88/88** |
| ESLint | **PASS — 0 errors, 16 pre-existing hook warnings** |
| Production build | **PASS — 2,330 modules; chunk-size/data-age warnings only** |
| Start-script preflight | **PASS — Python 3.10.11, Node 22.16.0, npm 10.9.2, phone dependencies importable** |
| Service restart | **PASS — backend PID 11096, frontend PID 8032 started by managed script** |
| Frontend HTTP smoke | **PASS — HTTPS 200, `text/html`** |
| Phone REST smoke | **PASS — ONNX loaded; structured `LOW_CONFIDENCE`, frame ID 77, 131.8 ms** |
| Backend health | **DEGRADED — expected HTTP 503 because local MySQL/XAMPP is not running; phone model reports loaded** |
| Manual webcam/audio/glasses/phone orientation tests | **NOT VERIFIED — Windows UI helper unavailable after retry/reset** |

## Windows operation

From repository root:

```powershell
cd D:\mirofish\dms-master-v3

# Uses backend/.venv when present, otherwise the current python command.
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -CheckOnly
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1

# Stop only processes recorded by the start script.
powershell -ExecutionPolicy Bypass -File scripts\Stop-DmsDevelopment.ps1
```

If running manually, import `backend/.env` into the process first; Flask does not auto-load
it. Do not put Telegram/admin/database secrets in frontend variables or URLs.

## Safe rollback

There were uncommitted user changes before this overhaul, so a broad `git reset --hard` or
`git restore .` is unsafe. First preserve everything:

```powershell
git diff --binary > ..\dms-ai-overhaul-working-tree-backup.patch
git status --short
```

Then review/revert only selected hunks with `git restore -p <path>`. The runtime model files
were not replaced by this overhaul. Database and registered biometric data were not changed,
so no data rollback is required.

## Feature status

| Feature | Status | Meaning |
|---|---|---|
| Yawn MAR/state/alert integration | `PARTIALLY VERIFIED` | Unit and integration behavior verified; real webcam accuracy not measured. |
| Drowsy/partial closure/PERCLOS | `PARTIALLY VERIFIED` | Temporal logic verified; glasses/lighting/video benchmark missing. |
| Head pose/attention recovery | `PARTIALLY VERIFIED` | Geometry regressions pass; left/right/up/down webcam directions not manually checked. |
| Phone transport/state/tracking | `PARTIALLY VERIFIED` | Model load, status contracts, latency and fail states verified; labeled phone test set/manual orientations missing. |
| Smoking false-positive containment | `FIXED` | Invalid landmark inference is fail-closed; actual smoking detection is `BLOCKED`. |
| Landmark model retraining | `BLOCKED` | Missing safe class and subject/session/provenance manifest. |
| Phone model fine-tuning/benchmark | `BLOCKED` | No licensed labeled image dataset in the repository. |
| Manual end-to-end webcam acceptance | `NOT VERIFIED` | Requires approved real camera/video fixtures and the user's environment. |

## Remaining runtime blocker

At final runtime smoke time there was no `mysqld` process and nothing listening on TCP 3306.
Consequently `/health` correctly returned `503 degraded` with `database.available=false`;
the frontend still returned 200 and the phone ONNX endpoint executed successfully. Start MySQL
from XAMPP and re-run `/health` before testing authenticated identity/driving flows. No database
credentials were printed or changed by this audit.
