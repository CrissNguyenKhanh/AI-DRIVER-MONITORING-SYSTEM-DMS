# SafeDrive AI — Hybrid AI Fusion & Asynchronous Pipeline Architecture

## 1. End-to-End Architecture

```mermaid
flowchart LR
  Cam["Webcam (25-30 FPS, Browser)"] --> FM["MediaPipe FaceMesh + Hands"]
  FM --> Attn["POST /api/dms/attention"]
  Cam --> PhoneWS["Socket.IO phone_frame (5-8 Hz)"]
  Cam --> GazeAPI["POST /api/gaze/estimate (Async 2-3 Hz)"]

  subgraph Backend["Flask + Socket.IO Backend"]
    Reg["CentralModelRegistry (14 models, Promotion Gates)"]
    Async["AsyncInferencePipeline (Bounded Latest-Frame Workers)"]
    Base["Authoritative Baseline: EAR + PERCLOS + MAR + HeadPose/Nodding"]
    Shadow["Shadow Adapters: EyeCNN, YawnCNN, L2CS ONNX, PhoneYOLO, HandGestureV1"]
    Fuse["HybridRiskFusionEngine (EvidenceItem + State Machine)"]
    PhoneInt["PhoneGazeHandIntelligence (10 Scenarios, Shadow Only)"]
  end

  Attn --> Base
  Attn --> Shadow
  GazeAPI --> Async --> Shadow
  Base --> Fuse
  Shadow --> Fuse
  Shadow --> PhoneInt
  Fuse --> UI["SafeDrive V11 Cockpit (User Mode / Engineering Mode)"]
  Reg --> UI
```

## 2. Unified Evidence Schema (`backend/data/dms/hybrid_fusion.py`)

Every signal entering `HybridRiskFusionEngine` is normalized into an `EvidenceItem`:

- `source`, `timestamp_ms`, `frame_id`, `session_id`
- `confidence` (finite float or `null`)
- `validity`: `VALID` | `INVALID` | `UNKNOWN` | `STALE` | `UNAVAILABLE`
- `freshness_ms` (computed against current timestamp; `> max_age_ms` becomes `STALE`; future timestamps become `INVALID`)
- `reason_code`, `model_version`, `value`, `shadow_only`

## 3. Explainable Risk State Machine

| Risk State | Trigger Condition | Alert Authority |
| --- | --- | --- |
| `CRITICAL` | Authoritative `HIGH_RISK` (e.g. prolonged eye closure + distraction/nodding/yawning) | Authoritative baseline |
| `WARNING` | Authoritative `DROWSY`, `YAWNING`, `DISTRACTED`, or repeated yawns + head nodding | Authoritative baseline |
| `CAUTION` | `head_nodding`, `repeated_yawning`, `head_tilt`, or `PARTIAL` eye closure | Diagnostic / early cue |
| `OBSERVATION` | `SHORT_GLANCE`, `MOUTH_OPEN`, or active `RECOVERING` hysteresis hold | Non-alert observation |
| `NORMAL` | Fresh valid core eye + head pose evidence with zero active risk signals | Safe state |
| `UNKNOWN` | Missing face, invalid/stale eye or head pose, or invalid timestamp | Fail-closed (NEVER mapped to `NORMAL`) |

### Safety Guarantees
- **Recovery Hysteresis:** Transition from `WARNING`/`CRITICAL` back to `NORMAL` requires continuous valid `NORMAL` observations for `recovery_hold_seconds` (`1.5s`) without exceeding `max_sample_gap_seconds` (`1.0s`).
- **Event Deduplication:** Active `(state, reason_codes)` episodes emit once (`event_emitted=True`) and suppress repeats (`dedup_suppressed=True`) within `event_cooldown_seconds` (`4.0s`) until resolved.
- **Shadow Isolation:** `eye_state_cnn`, `yawning_cnn`, `l2cs_gaze`, `phone_detector`, and `hand_tracking` carry `shadow_only=True`. Divergences are logged in `shadow_notes` (e.g. `EYE_CNN_EAR_DIVERGENCE`), while `shadow_models_alert_authorized` remains strictly `False`.

## 4. Bounded Asynchronous Pipeline (`backend/data/dms/async_pipeline.py`)

- Each channel (`gaze`, etc.) runs on a dedicated `LatestFrameWorker` with a **capacity-1 latest-frame slot**.
- Submitting faster than inference rate overwrites the pending frame and increments `dropped_backpressure` — preventing unbounded queue memory growth and latency drift.
- Both pre-inference and post-inference checks enforce `max_age_ms` (`dropped_stale`) and active `(stream_id, session_id)` binding (`dropped_session_mismatch`).
- Clean `shutdown()` joins worker threads and clears session buffers.
