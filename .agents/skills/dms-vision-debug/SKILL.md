---
name: dms-vision-debug
description: "Trace and repair DMS yawning, drowsiness, head pose and phone-detection failures from camera observations through temporal state to alerts. Use for vision behavior debugging, not model training."
---

Follow root `AGENTS.md`. Reproduce a failure with controlled geometry/images or a captured, consented sample before changing behavior.

- Inspect capture startup/cleanup, timestamp/sequence, image orientation and dimensions, normalized landmarks, model input shape and label mapping, then backend decision and frontend consumption.
- Yawning: check MAR measurement, sustained-open duration, rearm/close hysteresis and speaking/smile rejection. Drowsiness: inspect EAR reliability, blink grace, prolonged closure, PERCLOS window and stale/no-face reset.
- Head pose: establish camera coordinates, solvePnP reference model/intrinsics, pitch/roll wrapping and mirror semantics. Use known projected rotations and occlusion/degenerate inputs; do not force valid direction from unreliable geometry.
- Phone: inspect ONNX metadata/output tensor layout, letterboxing/NMS, all confidence/size/position/motion filters, temporal tracking and matching REST/Socket.IO decisions. Stationary phones are valid observations. Model absence or exceptions must remain unavailable.
- Test malformed/no-face/low-confidence/out-of-order observations and recovery, not just positive detections. Keep diagnostics free of images/embeddings/tokens unless explicitly authorized local capture.
- Report what synthetic checks establish and what still needs real webcam/independent data in `docs/audit/VALIDATION_MATRIX.md`.
