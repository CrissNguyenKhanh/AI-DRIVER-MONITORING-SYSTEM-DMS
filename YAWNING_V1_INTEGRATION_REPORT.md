# SafeDrive AI — Yawning Classification V1 integration

Date: 2026-12-13 (Asia/Bangkok). Worktree: `D:/mirofish/dms-master-v3`.

## Result and authority

**Technical shadow integration implemented; live BlazeFace ROI is UNAVAILABLE; production-ready: NO.** `YAWNING_CNN_ENABLED` and `VITE_YAWNING_CNN_ENABLED` default to `0`. The supplied `models/blaze_face_short_range.tflite` is absent, and no detector SHA-256 was supplied. The runtime explicitly returns `BLAZEFACE_ASSET_MISSING`; after an asset arrives it also requires `YAWNING_CNN_DETECTOR_SHA256`. It never substitutes the FaceMesh box for the training ROI. The MAR `YawnTracker` remains the sole yawning input to production attention/alerts. No model, checkpoint, Eye State artifact, threshold, database or biometric record was replaced.

## Artifact intake

Paths below are relative to `DiQuaMuaHaa/ai_artifacts/yawning/`. SHA-256 was computed from the local bytes. The checkpoint and evaluation files are Git-ignored; the `.pth` was **not** deserialized.

| File | Bytes | SHA-256 / status |
| --- | ---: | --- |
| `models/yawning_v1.onnx` | 6,089,255 | `ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6` |
| `models/metadata.json` | 2,173 | `e8f99fbe83474803299fc88e6ca81cdb52b0e132367bdf0bee041adc91e8a7d` |
| `models/blaze_face_short_range.tflite` | — | **MISSING**; detector hash unavailable |
| `checkpoints/best_model_v1.pth` | 6,215,539 | `3dc54d17a2dd35b1d1f617b5b5cbca195591494bca57eaa49fca50671a514` |
| `evaluations/test_report.json` | 579 | `fb73cefaf6c2a934ab24acd8d6fe578a776d8313d1153ddd71b63ae7ffa5f0b99` |
| `evaluations/training_history.json` | 2,262 | `5e3005e503d74943df5bc4e69617ba5bfb65871c732a56d4c8dcd5337ea4fc69` |
| `evaluations/preprocessing_report.json` | 391,310 | `e010bd9d9c2c73927b56d53d07fe1b4f197f06a9aeb8c92649b1422083f96122` |
| `evaluations/confusion_matrix.png` | 36,429 | `b2d213665fe7eda9a0f7b4901049d78b27ed388a31d74f59df68bf8c835d19a5` |
| `evaluations/training_curves.png` | 91,425 | `b864a67e17fc1ada66389c291d1da1a3951ef80c7b59a87ca9c9115098f03464` |

The ONNX hash matches metadata and the runtime pin. ONNX checker **PASS**. ONNX Runtime CPU forward on a generated zero tensor **PASS**: `image` float32 `[batch,3,224,224]` → `logits` float32 `[batch,2]`, finite output. A generated RGB crop through the complete preprocessing and softmax path also **PASS**. The class contract is `no_yawn=0`, `yawn=1`; outputs are logits, not probabilities. Metadata requires RGB, preserved aspect ratio, LANCZOS, black padding, `[0,1]` scale, ImageNet mean/std, float32 NCHW, and BlazeFace Short Range with confidence 0.5, 20% per-side margin, clipped box and multiple-face rejection. The loader rejects contract/hash mismatches. FaceMesh ROI parity is **NOT VERIFIED** and is not assumed.

The supplied report says 342/346 correct (98.8439%), macro F1 98.8392%, yawn recall 182/183 (99.4535%), PyTorch/ONNX agreement 100%, and Kaggle CPU mean/P95 1.66/1.89 ms. Local checks independently confirmed the report's confusion-matrix total, accuracy calculation, 1,447 manifest entries, 882/219/346 split counts and disjoint pHash group IDs (175/49/58 groups). The pHash separation is bounded by its reported threshold 4 and is **not** person/session/recording independence. Dataset provenance, license, consent, actual PyTorch agreement and new-driver accuracy were not independently verified. The training checkpoint was not loaded.

## Runtime implementation

- The existing FaceMesh observation and camera remain the source for MAR. An opt-in client captures a fresh JPEG from the same video element at most every 500 ms, bounded to 640×480, and sends it only through the authenticated attention route. No frame is stored or logged. One in-flight attention request provides backpressure.
- The server lazily loads one pinned ONNX Runtime CPU session. It only constructs a MediaPipe Tasks FaceDetector from the exact supplied, hash-pinned BlazeFace asset. It rejects no face, multiple faces, invalid ROI/frame and stale observations as `UNKNOWN`/`UNAVAILABLE`; missing/failed model never becomes `NO_YAWN`.
- Diagnostic hybrid evidence requires CNN probability at least 0.8, a valid MAR opening, reliable head pose and at least 1.5 seconds of continuous concordant evidence plus MAR dwell. Gaps over 0.8 seconds break continuity. It counts one candidate event, enforces a four-second cooldown and requires an observed close before rearming. These are provisional **shadow** thresholds, not validated discrimination from speaking, smiling, singing or eating. Every result has `alert_authorized:false`.
- Engineering Mode shows model/ROI status, version, class probabilities, CNN/MAR/hybrid states, MAR, duration, count, inference latency, confidence and reason. The normal cockpit alert path is untouched. Eye State eye crops are now connected to the actual attention transport when its separate flag is enabled; Eye State remains shadow-only.
- The shared registry's proposed status/contract ideas are followed for this adapter: pin, metadata/schema, input/output, lazy load, bounded per-stream state, fail-closed status and OFF flags. The shared registry itself is still a proposal, not an implemented central loader.

## Verification

| Check | Actual result | Limit |
| --- | --- | --- |
| Focused backend Yawning/Eye/MAR | 42 PASS initially; Yawning 9 PASS after final flag/failure tests | Synthetic geometry, generated image, mocked route auth/ROI where specified |
| Full backend `python -B -m unittest discover -s tests -v` | 256 total: 255 PASS, 1 optional SKIP | Mock/synthetic; final rerun after all backend changes |
| Full frontend `node --test tests/*.test.js` | 306 PASS | Node transport/capture tests; no browser/webcam |
| Frontend `npm.cmd run lint` | exit 0, 0 errors, 2 existing unrelated hook warnings | Static checks |
| `VITE_API_BASE=/` + `npm.cmd run build` | PASS; existing Three.js >500 kB chunk warning | Build is not detection accuracy |
| Local Windows CPU ONNX crop inference | 10 warmups, 100 generated-crop calls: mean 3.897 ms, P50 3.460 ms, P95 6.568 ms | Python 3.10.11, ORT 1.23.2; excludes BlazeFace, transport, webcam and concurrent models |
| `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | **FAILED** at read-only MySQL probe, OperationalError 2003 | Runtime/dependency checks before DB probe ran; database service unavailable, no data changed |
| Real BlazeFace ROI, real webcam, simultaneous CPU/RAM/FPS and independent quality | **NOT VERIFIED** | Detector artifact absent; deferred stationary/operator and independent cohort gates |

MediaPipe Tasks adapter initialization was also smoke tested with the **library-bundled** short-range asset in the project Python environment (0.10.9), returning `NO_FACE` on a generated blank frame. That asset was not copied or used as a substitute for the missing training asset.

Detailed command output is ignored under `.runtime/yawning-v1/`. The existing Eye State ONNX still has 6,089,253 bytes and SHA-256 `94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9`.

## Files and next gates

Implementation: `backend/data/dms/yawning_cnn.py`, `backend/data/api/api.py`, backend/frontend `.env.example`, `frontend/src/dms/{yawningFrame,attentionTransport}.js`, `frontend/src/testdata/thucmuctest.jsx`, `frontend/src/cockpit/CockpitView.jsx`, focused backend/frontend tests, and `.gitignore`. This report and AI/audit handoff documents record the evidence. Existing dirty work was preserved; no commit, push or merge.

1. Obtain the exact `blaze_face_short_range.tflite` used for training and its reviewed SHA-256/provenance. Place it at the metadata path; then validate real detector ROI on generated/consented samples and compare crop semantics with the training pipeline before enabling both flags for stationary shadow observation.
2. Restore the existing local MySQL service and rerun `-NoExternalIntegrations -CheckOnly`. Do not infer application startup PASS from the current build.
3. Later, with consented independent person/session/recording-disjoint labels, compare MAR-only with CNN+MAR temporal evidence, including speech/smile/singing/eating/occlusion false events, onset/recovery, calibration and per-condition metrics. Profile full concurrent laptop CPU/RAM/FPS. Keep alert authority with MAR until explicit promotion and rollback review.
4. Leave this worktree intact for the next Phone Detection Model integration.
