# SafeDrive AI — Eye State V1 validation and integration

**Strategy update, 2026-12-12:** The owner deferred overall webcam and Hybrid AI validation until the selected AI components are ready. The five artifacts, OFF defaults, EAR/PERCLOS baseline and Engineering Diagnostics remain. The 246 backend PASS/1 SKIP and 304 frontend PASS below are the original integration checkpoint, not a new webcam test. Eye State V1 is **not production-ready**. See [model-first roadmap](docs/ai/NEXT_TASKS.md) and [registry proposal](docs/ai/AI_MODEL_REGISTRY_PROPOSAL.md).

Checkpoint: 2026-12-12 (Asia/Bangkok). Workspace and repository root are both `D:/mirofish/dms-master-v3`; Git metadata is shared with the original sibling worktree. Branch `feat/safedrive-ai-v9-evidence`, HEAD `dd3abe7b50d5a659c8d656cba45c2b56bbfb5c83`. Existing dirty work was preserved. No commit, push, merge, model training, checkpoint deserialization, database write, external message or webcam capture was performed.

## Gate status

| Gate | Status | Evidence and limit |
| --- | --- | --- |
| 1. Artifact verification | **PARTIAL** | Five files present/readable and hashed. ONNX hash matches metadata; ONNX checker, contract and actual CPU forward pass. No independent artifact provenance, source dataset or PyTorch agreement rerun. |
| 2. Repository audit | **PASS** | Targeted current-source trace of FaceMesh → EAR/PERCLOS/alerts and optional CNN path; existing modules retained. This is an integration audit, not a fresh whole-repository audit. |
| 3. Webcam validation | **BLOCKED** | Isolated viewer and `--validate-only` run. All physical test cases remain PENDING until a consented stationary operator session. |
| 4. Hybrid integration | **PARTIAL** | Flagged, bounded CNN/EAR diagnostic branch integrated through authenticated attention endpoint, with temporal candidate and fail-closed fallback. CNN never changes production DMS decision/PERCLOS or authorizes alerts. Promotion requires Gate 3 and independent evaluation. |
| 5. UI/UX | **PARTIAL** | Engineering-only AI Diagnostics card implemented; frontend build and tests pass. Real desktop/webcam visual acceptance PENDING. |
| 6. Performance and regression | **PARTIAL** | Synthetic-crop local CPU inference benchmark, full suites/lint/build and startup preflight pass. Real webcam, full pipeline/concurrent modules and matched labeled EAR-only comparison PENDING. |

## Artifact verification

The source directory remains `D:/mirofish/dms-master-v3/DiQuaMuaHaa/ai_artifacts/` (no intermediate `eye_state` directory). All five files were readable. Only the ONNX SHA-256 is recorded in metadata, so the other four hashes are inventory values, not verified against an independent manifest.

| Relative path under `ai_artifacts` | Bytes | SHA-256 |
| --- | ---: | --- |
| `checkpoints/best_model_v1.pth` | 6,215,347 | `acbbf6cce9b93edb61c30dbba96c957885ba04b790fb2945557784083817e2fe` |
| `evaluations/test_report.json` | 693 | `fd8f5c9f7c7f1e7b4fc8d2f0078dd382924b8a80e222f186533cd3a6ab147122` |
| `evaluations/training_history.json` | 1,702 | `74da221653b5e4f7eb43feaef01cb4a091ca084fcf4f5ee42b67366f34f68d12` |
| `models/eye_state_v1.onnx` | 6,089,253 | `94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9` |
| `models/metadata.json` | 1,453 | `6345036dff9cefe4d8dde26c6744539b3e1100edaf2bc473031f7d6abfd74978` |

ONNX checker **PASS**, opset 17. Actual graph input `image` is `[batch_size,3,96,96]` float32; output `logits` is `[batch_size,2]`. Loader now checks graph names/shapes against metadata before inference. Contract: RGB eye crop; preserve aspect ratio, LANCZOS resize, black pad to 96×96; divide by 255; ImageNet mean `[0.485,0.456,0.406]`, std `[0.229,0.224,0.225]`; NCHW float32; softmax logits; closed index 0, open index 1. The independent hash pin must match metadata and file.

The supplied report states 218 test images, accuracy `217/218 = 99.5413%`, macro precision `99.5455%`, recall `99.5413%`, F1 `99.5413%`, and confusion matrix `[[109,0],[1,108]]` in closed/open order. Closed recall on that test is `109/109`; one open eye was labeled closed. The 16-entry history has minimum validation loss at one-based epoch 11; the user-supplied train/validation sizes are 987/247. The JSON files do not contain participant/session IDs, consent/license provenance, exact split manifests, sample predictions, or evidence that a new-driver holdout was used. The supplied 100% PyTorch/ONNX agreement and Colab CPU latency were **not** independently reproduced; the `.pth` checkpoint was hashed but never deserialized.

Actual ONNX Runtime CPU forward pass on a generated gradient eye-sized image succeeded: `CLOSED`, softmax 0.54307/0.45693, one measured inference 7.125 ms. This image has no biological label; the result is an execution check only.

An authenticated in-process `/api/dms/attention` probe with a generated JPEG crop and the actual ONNX returned HTTP 200, CNN `ACTIVE`, version `1.0.0`, hybrid `UNKNOWN` for deliberately disagreeing EAR/CNN evidence, and unchanged legacy `NORMAL`/empty alert signals. Authentication and attention analysis were mocked; this validates the optional route adapter, not webcam accuracy.

## Repository audit and architecture

Before: Cockpit camera owns FaceMesh observation. Compact landmarks go through authenticated `/api/dms/attention` to `AttentionRegistry` / `AttentionAnalyzer`. Existing adaptive EAR determines eye state, blink and sustained closure; timestamp-weighted PERCLOS excludes missing intervals. Mouth MAR, head pose, phone/hand/gaze and alert/session ownership remain separate. Phone uses Socket.IO; attention is REST. Existing frontend consumes the attention result and alert policy. Simulation does not grant a driving session.

After: when *both* client and backend flags are explicitly enabled, the existing attention transport attaches ephemeral left/right JPEG eye crops for a fresh FaceMesh sample. Backend decodes/quality-gates crops, lazily loads the pinned ONNX, runs CPU inference, then reports bilateral CNN and calibrated EAR agreement plus a two-second sustained **candidate**. Invalid crop/model/inference, face loss, low confidence, eye disagreement, uncalibrated EAR and timestamp gaps produce UNKNOWN/FALLBACK/ERROR diagnostics. Production attention, blink, PERCLOS and alert decisions still come from the existing EAR path. The diagnostics card is inside Cockpit Engineering tools. No images, landmarks, predictions or biometric IDs are written to disk by this path.

The pre-existing Eye State work in `eye_state_cnn.py`, `eyeCrops.js`, attention transport, Cockpit and webcam script was reused. This pass corrected the real metadata nesting (`input`/`output`), default model path, metadata/graph contract enforcement, stale hybrid timestamps, fail-closed exceptions, flag examples and developer diagnostics. Existing FaceMesh, head model, gaze, hand, phone and ADAS code was not replaced.

## Changed files in this pass

- `.gitignore`: ignores training checkpoint/reports by default and allows the reviewed runtime ONNX plus metadata as the distribution pair. They remain untracked; no upload or promotion happened.
- `DiQuaMuaHaa/backend/.env.example`, `DiQuaMuaHaa/frontend/demothuattoanpro/.env.example`: disabled flag documentation.
- `DiQuaMuaHaa/backend/data/dms/eye_state_cnn.py`: metadata/ONNX contract and stale timestamp guard.
- `DiQuaMuaHaa/backend/data/api/api.py`: artifact path, diagnostic status/version, fail-closed optional loader/inference.
- `DiQuaMuaHaa/backend/tests/test_eye_state_cnn.py`, `DiQuaMuaHaa/backend/tests/test_dms_attention.py`: contract, temporal and API fallback checks.
- `DiQuaMuaHaa/frontend/demothuattoanpro/src/cockpit/CockpitView.jsx`: Engineering-only CNN diagnostics.
- `DiQuaMuaHaa/frontend/demothuattoanpro/tests/attentionTransport.test.js`: fresh-face crop transport and no-face omission regression.
- `scripts/Test-EyeStateWebcam.py`: on-screen EAR/CNN disagreement. The viewer was already present and was **not** run against the camera.
- This report and the AI/audit handoff documents.

The client crop module and opt-in transport wiring predated this pass in the dirty worktree. Their tests passed. No model copy was made.

## Performance and regression

Local Windows Python 3.10 / ONNX Runtime CPU on one generated RGB gradient crop: 10 warmups then 100 calls, inference mean **1.687 ms**, P50 **1.406 ms**, P95 **3.382 ms**; process RSS at measurement end **61.7 MiB**. These are per-eye inference timings, exclude camera, FaceMesh, transport, crop/decode, UI, simultaneous DMS modules and baseline process memory. No accuracy or FPS is inferred. The supplied Colab figures are not used as local measurements.

| Check | Observed result | Scope |
| --- | --- | --- |
| `python -B -m unittest tests.test_eye_state_cnn tests.test_dms_attention -q` | 36 PASS | Synthetic contract, temporal and authenticated fallback. |
| `python -B -m unittest discover -s tests -q` | 247 total, 246 PASS, 1 optional SKIP | Existing backend mock/in-process regression. |
| `node --test tests/*.test.js` | 304 PASS | Frontend unit/mock regression, including fresh-face crop transport and no-face omission. |
| `npm.cmd run lint` | Exit 0; 2 existing unrelated hook warnings | Static checks. |
| `VITE_API_BASE=/` + `npm.cmd run build` | Exit 0; existing >500 kB Three.js warning | Compile, not detection quality. |
| `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | PASS, MySQL read-only probe PASS | No service start, DB write or external message. |
| Webcam viewer `--validate-only` | PASS | Model load and contract; camera unopened. |
| Authenticated route + actual ONNX on generated JPEG | PASS | Auth/attention mocked; legacy alert result unchanged. |
| `git diff --check` | Exit 0 | Existing CRLF conversion notices only. |

Private command output is under ignored `.runtime/eye-state-v1/`. One focused test initially failed because its old fixture omitted the supplied metadata's `input`/`output` fields; the fixture was corrected and the 36-test focused suite passed. Full backend/frontend suites, lint and build were rerun after the final runtime and JSX edits with the same passing results.

## Webcam validation checklist — all PENDING

Run only while stationary, with explicit consent and the operator controlling camera permission. Do not test while driving. Inspect each of: normal open eyes, both eyes closed, one-eye wink, quick blink, sustained closure, glasses, low light, head turn, near/far camera, occlusion, no face, camera Stop/Start/retry, and concurrent DMS modules. Record left/right state and probabilities, EAR and disagreement, UNKNOWN recovery, false alerts, crop/full-pipeline P50/P95, CPU/RAM/FPS and UI responsiveness. The viewer shows FaceMesh points, eye boxes/crop previews, states, probabilities, EAR, disagreement, inference latency, FPS and UNKNOWN. Its fixed EAR preview is **uncalibrated**; its hybrid diagnostic therefore does not claim a calibrated decision or issue alerts.

```powershell
python scripts/Test-EyeStateWebcam.py --model DiQuaMuaHaa/ai_artifacts/models/eye_state_v1.onnx --metadata DiQuaMuaHaa/ai_artifacts/models/metadata.json --sha256 94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9 --validate-only
# After consent, remove --validate-only to open camera 0; press q to stop.
```

Set `EYE_STATE_CNN_ENABLED=1` and the independently reviewed `EYE_STATE_CNN_SHA256` in the backend local `.env`, and `VITE_EYE_STATE_CNN_ENABLED=1` in the frontend local `.env.local`, then restart backend and Vite. Both default to `0`; return either to `0` to disable the experiment. Optional model/metadata path overrides are in backend `.env.example`; defaults point directly to `DiQuaMuaHaa/ai_artifacts/models/`. The client flag is resolved at Vite build/start, so rebuild for deployed bundles. Keep face crops local to the authenticated session. ONNX Runtime is an optional dependency in `requirements-phone.txt`; missing runtime leaves CNN unavailable while EAR continues.

## Before enabling by default

Require a provenance/consent/license manifest and participant/session/recording-disjoint, independently annotated holdout. Preregister per-condition closed/open recall, false drowsiness alerts per hour, onset/recovery latency, UNKNOWN coverage and confidence calibration. Compare EAR-only and CNN+EAR on the **same** held-out recordings and review both safety failures and subgroup shifts (glasses, light, pose, distance). Complete the stationary webcam checklist and concurrent laptop CPU/RAM/FPS/crop/full-pipeline P50/P95. Review the ONNX/metadata distribution hash, rollback, privacy handling and production alert policy separately. Until then, flag stays OFF and CNN remains diagnostic candidate evidence.
