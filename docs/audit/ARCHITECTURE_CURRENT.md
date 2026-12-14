# DMS live webcam path — V14 source trace

The browser's `cameraSession.js` owns camera start/stop. `faceTracking.js` produces timestamped FaceMesh observations. `attention.js` compacts 22 landmarks; `attentionTransport.js` sends only fresh observations to the authenticated `/api/dms/attention` route. `backend/data/dms/attention.py` computes EAR/PERCLOS, MAR/yawn, and solvePnP head pose. The backend response is the authority for behavioral alerts in `thucmuctest.jsx`; `CockpitView.jsx` and `InCabinHudPanels.jsx` display it. Missing/stale/model-failed evidence remains `UNKNOWN`/`UNAVAILABLE`.

| Existing AI group | Runtime path and display boundary | V14 evidence |
| --- | --- | --- |
| Eye | FaceMesh → `eye_metrics.py`/`perclos.py` → attention REST → Driver Status; Eye State ONNX is optional shadow telemetry. | Source and synthetic regression checked. Real blink/closure stability NOT VERIFIED. |
| Yawn | FaceMesh → `mouth_metrics.py` temporal MAR → attention REST; Yawning CNN remains opt-in shadow with missing exact detector. | Source and synthetic regression checked. Live mouth quality NOT VERIFIED. |
| Phone | Browser JPEG → `phone_frame` Socket.IO → phone-only ONNX → `PhoneTracker` → HUD; phone-target inference remains experimental. | Confirmed that HUD received raw status while legacy alert icon used confirmed status; V14 aligns the HUD with confirmed status. Persistent model false positives need labeled evidence. |
| Gaze | Browser iris geometry after explicit forward calibration; optional L2CS request defaults OFF. Target association has no validated predictor. | Main HUD now exposes iris calibration. Live gaze and phone fixation NOT VERIFIED. |
| Head | Six-point solvePnP from attention REST → procedural `DriverHead3D` view when enabled/WebGL ready. | Render inputs/gates traced. Live pose geometry and WebGL display NOT VERIFIED. |
| Hand | Browser MediaPipe Hands → authenticated 63-feature MLP → `GestureController` → gated Virtual Hand Panel. | V14 unifies `open`/`Open_Palm` dwell/readiness. Real classifier and panel activation NOT VERIFIED. |

Driving authorization is separate from camera preview. Hand demo actions require an authenticated active driving session, Engineering mode and stationary Demo opt-in. Simulation and experimental state fusion do not authorize alerts or physical vehicle control. Session persistence and REST/Socket.IO ownership paths were left unchanged in V14.
