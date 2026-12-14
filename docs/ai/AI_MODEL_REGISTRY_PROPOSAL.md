# SafeDrive AI — unified AI Model Registry proposal

Decision date: 2026-12-12. This is an architecture contract for incremental integration, not a loader implementation or a model promotion. No weights are created, trained, replaced or enabled by this document. The existing Eye State V1, EAR/PERCLOS alerts and Engineering Diagnostics remain as recorded in [the integration report](../../EYE_STATE_V1_INTEGRATION_REPORT.md).

## Current-source triage

| Component | Existing source and runtime | Next path | Training decision |
| --- | --- | --- | --- |
| Eye State V1 | `backend/data/dms/eye_state_cnn.py`, opt-in ONNX `ai_artifacts/models/eye_state_v1.onnx`; EAR/PERCLOS remains in `backend/data/dms/{attention,eye_metrics,perclos}.py` | Preserve five supplied artifacts and both flags OFF. Add any future model through a shadow adapter, never change alert authority implicitly. | Existing candidate already trained offline. **No new training authorized**; independent person/session/recording-disjoint evaluation, webcam and hybrid validation PENDING. Not production-ready. |
| Yawning | `backend/data/dms/mouth_metrics.py` computes MAR and adaptive `YawnTracker` hysteresis/dwell/cooldown from FaceMesh | Improve quality, calibration, occlusion and timing tests first; compare candidate mouth image model only if labeled false positives/negatives justify it. | **Algorithm first**. New training conditional on independent yawn/speech/eating labels and demonstrated baseline error. |
| Phone Detection | `backend/data/api/api.py` loads existing phone-only `driver_training/models/phone_yolo.onnx` with ONNX contract validation; `phoneAttention.js` and `phoneTargetCandidate.js` keep target association separate | Reuse existing phone ONNX for visibility; measure low light, static phone, occlusion, false alerts and CPU before choosing new weights. Multiclass object and phone-gaze target remain unavailable/unvalidated. | **Reuse pretrained/existing** for phone visibility. Retrain/fine-tune only if labeled held-out failures warrant it. Phone target association needs distinct independent labels; a detected phone is not proof of looking at it. |
| Gaze Tracking | `backend/data/gaze/service.py` hash-pins reviewed L2CS safetensors and outputs camera-relative yaw/pitch; `useL2csGaze.js` handles freshness/calibration | Reuse L2CS with calibration/quality/temporal and target-zone evaluation. Keep target `UNKNOWN` without validated target mapping. | **Reuse pretrained** first. Fine-tuning conditional on independently measured angular/target error, consent/license and domain gap. |
| Head Pose Estimation | `backend/data/dms/head_pose.py` uses FaceMesh six-point OpenCV solvePnP, reprojection and range checks | Improve geometry, intrinsics assumptions, confidence, smoothing and occlusion handling; evaluate against independent angle/head-turn labels. | **Algorithm first**; no new classifier required by current design. Train only after measured failure that geometry cannot resolve. |
| Hand Gesture Recognition | MediaPipe Hands plus legacy 63/126-feature `hand_model.pkl` in `backend/data/api/api.py`; frontend `handReadiness.js` and virtual controls gate use | Reuse landmark estimator; audit trusted provenance of pickle, label mapping, handedness, sync and false-action rate. Keep current controls gated. | **Reuse pretrained landmarks**, existing legacy classifier only under its trust gate. A replacement ONNX candidate may need new grouped gesture training and independent action labels; none exists now. |

This classification identifies a development route, not measured quality. Existing `MODEL_REGISTRY.md` is the byte inventory; status there does not imply real-world validation. No face, hand or gaze images were inspected or exported for this review.

## Registry contract

Keep a **reviewed manifest** separate from **live health**. A manifest is source-controlled metadata for a known artifact; runtime telemetry is ephemeral and never writes back into the manifest. Example schema (illustrative values only; no new model entry is active):

```json
{
  "schema_version": 1,
  "id": "eye_state_v1",
  "version": "1.0.0",
  "role": "diagnostic_candidate",
  "artifact": {"format": "onnx", "relative_path": "ai_artifacts/models/eye_state_v1.onnx", "sha256": "<reviewed 64-hex digest>"},
  "metadata_path": "ai_artifacts/models/metadata.json",
  "input_contract": {"source": "fresh FaceMesh eye ROI", "shape": [1, 3, 96, 96], "dtype": "float32", "color": "RGB", "preprocessing_version": "metadata-defined"},
  "output_contract": {"labels": ["CLOSED", "OPEN"], "unknown_policy": "fail_closed", "calibration_version": null},
  "runtime": {"loader": "eye_state_cnn", "device": "cpu", "max_observation_age_ms": 750},
  "feature_flags": {"server": "EYE_STATE_CNN_ENABLED", "client": "VITE_EYE_STATE_CNN_ENABLED", "default": false},
  "fallback": {"state": "UNKNOWN", "authoritative_source": "EAR_PERCLOS_BASELINE"},
  "validation": {"artifact_contract": "verified", "independent_quality": "pending", "webcam": "pending", "production_ready": false}
}
```

The actual Eye State hash and detailed preprocessing are in its supplied metadata and integration report. The registry must validate format, path containment, checksum, metadata schema, input/output tensor names/shapes/dtypes, labels and preprocessing before a loader is allowed to become `READY`. Do not deserialize arbitrary pickle/PT because a file exists. A rejected or missing manifest must not enable a detector.

Live status per model: `DISABLED`, `MISSING`, `VERIFYING`, `READY`, `DEGRADED`, `UNAVAILABLE`, `ERROR`. Include `reason`, `loaded_version`, `artifact_digest`, `last_success_at`, `last_observation_at`, `inference_ms` and `source_context` where available; never expose local secrets, face crops, embeddings or bearer tokens. `READY` means contract and runtime execution passed, **not** validated accuracy. Observation output uses `UNKNOWN` on stale/missing/failed inputs; `DISABLED` does not imply normal or no phone. A requested model version must be pinned per process/session; cache entries are bounded and invalidated on camera/session/context changes.

The loader interface should be `verify(manifest) → load_verified() → infer(fresh_input) → observation/status`, with each adapter preserving its own input/output contract. Existing backend paths can wrap this interface incrementally; frontend receives status through existing diagnostics/health paths. Registry health cannot authorize alerts, enrollment, driving-session ownership or simulation control. Feature flags are independent from artifact presence. A candidate promotion needs reviewed provenance/license/consent, independent split and metrics, laptop latency/RAM/FPS, rollback artifact and explicit alert-policy review. Rollback restores the prior manifest/version and disables only the affected candidate.

## Google Colab artifact intake, one model at a time

1. Owner supplies artifact plus metadata, SHA-256, class mapping, exact preprocessing, framework/opset, training code revision, dataset/provenance/license/consent manifest and group-disjoint train/validation/test definition. Never accept a score JSON as proof of independence.
2. Place the new bytes in an isolated ignored candidate directory. Verify checksum, safe format and graph/shape/label contract without overwriting production artifacts or loading untrusted pickle/PT.
3. Add a shadow adapter and synthetic/unit/route failure tests. Flags remain OFF. Verify missing model, malformed input, stale observations and cross-session resets return `UNKNOWN`/`UNAVAILABLE`.
4. Compare the candidate against the existing method on the **same** independent labeled holdout, including per-condition recall, precision, false alerts per time, UNKNOWN, onset/recovery and CPU/RAM/FPS/latency. Only the owner can decide promotion after evidence review.
5. Run focused and full regression after technical changes. Defer real webcam/system testing under the current strategy until all selected AI components are ready; later perform only stationary, consented operator tests.

No new model was trained, exported, loaded or marked complete during this strategy update.
