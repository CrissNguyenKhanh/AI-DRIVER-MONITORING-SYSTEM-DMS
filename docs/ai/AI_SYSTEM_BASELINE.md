# V9 focused baseline

Updated 2026-12-11. This is a focused continuation of existing audits, not a new claim of complete repository coverage. See `docs/audit/VALIDATION_MATRIX.md` for historical checks and `MODEL_REGISTRY.md` for current artifact presence/hash.

## Current flow

1. The React cockpit owns webcam capture and browser FaceMesh/Hands observations. `src/dms/phoneTracking.js` normalizes backend phone boxes; `phoneSynchronization.js` pairs phone capture with gaze time and stream context.
2. The Flask/Socket.IO runtime starts at `backend/app.py`. `backend/data/api/api.py` owns attention, phone, gesture, auth, identity, Socket.IO and ADAS routes. `backend/data/api/vision.py` and `cockpit.py` own narrower interfaces. Model loading is mostly lazy and local.
3. `backend/data/dms/` handles geometric eye/mouth/head and temporal attention. `backend/data/gaze/service.py` supplies optional hash-pinned L2CS angles. `src/dms/phoneAttention.js` requires a separately validated target adapter before phone distraction warnings.
4. `backend/data/adas/pipeline.py` combines lanes, optional objects/tracking/depth, risk and simulation. It reports `simulation_only=true`; missing object perception produces `UNCERTAIN` risk. No live vehicle control is implemented.
5. Enrollment, identity verification, one-time grants, owner approval, and driving-session persistence have separate server-side boundaries. This V9 checkpoint did not integration-test those flows.

## V9 findings and limits

- `health.json` was untracked before V9 and remains untouched. Source branch was created from V8 HEAD `52d8666`; local tracking ref matched HEAD, live GitHub verification failed because network access was unavailable.
- Existing Phone Study v2 lacked paired normalized box and eye-origin scalars. V9 adds them only to opt-in exports when context, age, synchronization, frame ID, and geometry pass validation. No target predictor or runtime warning is enabled.
- `TimestampPerclos.mark_missing()` previously accrued the last eye state up to the missing timestamp. V9 excludes that unobserved interval; valid-to-valid intervals remain time-weighted. This is a synthetic regression fix, not a measured fatigue-quality gain.
- The local road `.pt` artifact exists. Before V9, `RoadObjectDetector.ensure_loaded()` could invoke Ultralytics on it without an explicit digest/trust gate. V9 blocks that path by default and reports the reason; simulation risk remains uncertain.
- No independent labels, real webcam, face identity/PAD dataset, model licensing review, or current inference benchmarks were available in this checkpoint. No accuracy, false-alert, FAR/FRR, or physical-distance claim is made.
