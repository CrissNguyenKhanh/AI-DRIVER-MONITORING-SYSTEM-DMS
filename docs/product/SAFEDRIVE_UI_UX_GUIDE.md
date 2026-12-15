# SafeDrive AI — UI/UX Guide, User Guide & Manual Webcam Checklist

## 1. Design Language & Mode Separation

SafeDrive AI follows a restrained **Premium Dark Automotive HMI** design system (`src/design-system/tokens.css`, `components.css`, `src/cockpit/v7.css`):
- Deep graphite/navy surfaces (`#0a121d` / `#111c2a`), high-contrast legible text (`#eff5f9`), semantic status accents (cyan telemetry, emerald safe, amber caution/warning, restrained coral-red critical).
- Respects `prefers-reduced-motion` and avoids distracting glow/neon effects.

### User Mode (`driving`) vs. Engineering Mode (`engineering`)
- **User Mode (`driving`):** Calm, focused safety cockpit showing Driver Status, Camera preview, Gaze Windshield HUD, 3D Driver Head (single WebGL instance), Active Warnings & Evidence, Event Timeline, and Navigation to Driver Profile, Session History, Calibration, Reports, ADAS Sim, and Road Sim. All engineering panels and dense debug overlays are hidden.
- **Engineering Mode (`engineering`):** Adds camera overlay toggles (`FaceMesh`, `Phone boxes`, `Iris`, `L2CS gaze`, `Hand landmarks`, `3D head`, `Debug AI`, `Xe dừng yên (Demo)`, `Virtual controls`), **Central AI Model Registry & Async Pipeline Telemetry** (`ModelRegistryPanel`), Biometric Telemetry (EAR/MAR/PERCLOS/Pitch-Yaw-Roll/Nodding/Hybrid Risk Fusion), Eye State V1 & Yawning V1 Shadow Diagnostics, Phone + Gaze Diagnostics, Scenario Lab, What-If Replay, Phone Study, and Active Learning Studio.

## 2. Key Interactive Flows

### A. Adaptive Driver Calibration (`Calibration` view)
1. Enable camera and verify face detection.
2. Open **Calibration** in the left rail (`CalibrationWizard`).
3. Follow the 5 guided quality-gated steps: **Face Positioning → Neutral Pose → Natural Eyes & Blink → Mouth Baseline (optional) → Gaze Reference (optional)**.
4. Safety guard: calibration automatically blocks if the driver enters `DROWSY`, `DISTRACTED`, `YAWNING`, or `HIGH_RISK`. Each step has a bounded timeout with **Retry**, **Skip (optional)**, **Cancel**, and **Recalibrate**.

### B. Virtual Hand Control Panel (`PARKED_DEMO` / `SIMULATION` only)
1. Switch to **Engineering Mode** and explicitly confirm **Xe dừng yên (Demo)** (`stationaryDemo`).
2. Enable **Hand Tracking** and **Virtual controls**.
3. Hold **Open Palm** (`≥ 0.8s`) to open `VirtualHandScreen`; move index finger to hover a button (`≥ 0.6s`, live SVG progress ring), then **Pinch** thumb–index to select. **Swipe Left/Right** or use keyboard Arrow keys / mouse clicks to switch between **Dashboard, Diagnostics, Calibration, Reports, Simulation, Demo Display**. **Closed Fist** or `Escape` closes the panel.
4. Safety boundary: never controls real vehicle functions and never dismisses active required safety warnings via a single gesture.

### C. 3D Driver Head Visualization (`DriverHead3D`)
- Tracks Pitch, Yaw, Roll with exponential smoothing, renders eye openness, mouth opening/yawning, and live gaze vector arrow, and automatically displays `NO FACE` when face tracking drops.
- Includes **Đặt lại góc gốc** (reset orientation), Engineering Mode **Trục tọa độ XYZ** (`AxesHelper`), and pauses rendering via `IntersectionObserver` + `document.hidden` when offscreen.

### D. Integrated DMS + ADAS Navigation
- Left rail links directly to **ADAS Sim** (`/adas-simulation`) and **Road Sim** (`/demo/road-driving`), both prominently badged `SIMULATION ONLY — NO VEHICLE CONTROL`.

---

## 3. Manual Stationary Webcam Verification Checklist (`LIVE WEBCAM TEST: PENDING`)

Run only while stationary with explicit operator consent after starting MySQL + backend + frontend:

| # | Test Case | Expected Result | Status |
| --- | --- | --- | --- |
| 1 | Admin enrollment (`/dms/admin/enrollment`) → one-time code → `/test3` login | Authenticated session established; no secret in URL/logs | PENDING |
| 2 | Camera Start → Stop → Start → Cancel/Retry | Clean stream release, zero ghost tracks or stuck pending locks | PENDING |
| 3 | Normal open eyes & normal blinking (10–20 blinks/min) | Remains `NORMAL`; zero false `DROWSY` alerts | PENDING |
| 4 | Prolonged eye closure (`>= 2.0s`) & recovery (`>= 1.5s` open) | Transitions to `DROWSY` + audio/visual alert → `RECOVERING` → `NORMAL` | PENDING |
| 5 | Speaking casually for 15s, then genuine prolonged yawn (`>= 1.5s`) | Speaking does NOT trigger yawn; baseline stays capped (`<= 0.22`); prolonged yawn triggers `YAWNING` once (no duplicate alerts) and lights up HUD `Yawning` badge | PENDING |
| 6 | Repeated head nodding (2 drops `>= 15°` within 12s) & head tilt (`>= 20°`) | `head_nodding` / `head_tilt` candidates update in HUD & Telemetry | PENDING |
| 7 | Phone resting on desk while looking straight ahead | `PHONE_DETECTED_IDLE` (NO distraction warning) | PENDING |
| 8 | Holding wallet / mouse / remote in front of camera | Verify V1 FP behavior vs Stage 2 after Kaggle export; no unauthorized phone alert | PENDING |
| 9 | Adaptive Calibration Wizard (normal + drowsy interruption) | Completes cleanly when attentive; blocks immediately if eyes closed/drowsy | PENDING |
| 10 | Virtual Hand Screen (Open Palm → Hover → Pinch → Swipe → Closed Fist + two-hand pause) | Works ONLY when `Xe dừng yên (Demo)` checked; pauses on two hands; auto-closes on hand loss | PENDING |
| 11 | 3D Head smooth tracking, Reset orientation, XYZ axes toggle, no-face state | Tracks smoothly; resets cleanly; returns to `NO FACE` when face leaves frame | PENDING |
| 12 | Full concurrent laptop profile (FaceMesh + Hands + Phone + L2CS 2 Hz + 3D Head) | Measure live FPS, CPU %, RAM MiB, HTTP P95 latency on physical webcam | PENDING |
