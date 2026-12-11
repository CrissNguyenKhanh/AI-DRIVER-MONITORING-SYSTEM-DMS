# ADAS model status — V9 checkpoint

The repository contains `road_yolo.pt` (hash in `MODEL_REGISTRY.md`) and a local Depth Anything safetensors directory. Presence does not establish source trust, a running model, calibrated distance, or detection quality. ADAS remains visualization/simulation only.

V9 changes `RoadObjectDetector` so no `.pt` loader is invoked unless `ALLOW_TRUSTED_LOCAL_PT_MODELS=1` and `ADAS_OBJECT_MODEL_SHA256` is a 64-character hash matching the local bytes. Missing consent to load, missing hash, mismatch, unreadable artifact, and load failure have distinct reasons. On refusal, the pipeline reports object perception unavailable and risk `UNCERTAIN`. The hash is an integrity pin; a separate provenance/license review is still required before enabling the model. `ADAS_DEPTH_ENABLED` defaults off; uncalibrated distance and TTC remain unknown.

Compatibility/rollback: no model, DB, schema, or frontend contract was changed. A previously configured ADAS `.pt` installation must review its artifact and set both variables to restore object inference. To roll back only this code change, compare with the pre-edit copies in ignored `.runtime/v9-adas-trust-snapshot/`; do not reset unrelated work. The opt-in itself must never be added merely to make the display look complete.
