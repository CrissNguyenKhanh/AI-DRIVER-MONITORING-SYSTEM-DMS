# SafeDrive AI — Performance Benchmark & Optimization Report

**Date:** 2026-12-14 (Asia/Bangkok)
**Environment:** Windows Laptop CPU · Python `3.11.9` · ONNX Runtime `1.19.2` (`CPUExecutionProvider`) · OpenCV `4.11.0` · MediaPipe `0.10.9` · Vite `7.1.14` (Rolldown)

---

## 1. Local CPU Component Inference Benchmarks (Measured)

All numbers below were measured directly on this laptop on 2026-12-14 after warmup runs. These are **single-model inference timings**, not claimed full concurrent webcam FPS.

| Component / Model | Input | Runs (Warmup) | Mean (ms) | P50 (ms) | P95 (ms) | Design Async Cadence Target |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `eye_state_v1.onnx` | `1×3×96×96` RGB | 50 (5) | **1.876** | 1.692 | 3.066 | 10–15 Hz (100 ms) |
| `yawning_v1.onnx` | `1×3×224×224` RGB | 50 (5) | **3.766** | 3.478 | 5.843 | 5–10 Hz (200 ms) |
| `gaze_v1.onnx` (L2CS ResNet50) | `1×3×448×448` RGB | 12 (2) | **224.873** | 252.220 | 277.960 | **2–3 Hz (400 ms)** |
| `head_pose_pnp_v1` (SolvePnP) | 6 landmarks (`640×480`) | 200 (0) | **0.421** | 0.362 | 0.576 | 15–30 Hz (50 ms) |
| `hand_gesture_v1` (`.task`) | `640×480` RGB (no hand) | 20 (3) | **23.877** | 23.785 | 26.467 | 15–20 Hz (66 ms) |
| `phone_yolo.onnx` (blank) | `1×3×640×640` RGB | 15 (3) | **100.862** | 97.361 | 186.914 | 5–8 Hz (150 ms) |
| `phone_yolo.onnx` (200 real JPEGs) | Real webcam images | 200 (0) | **135.370** | — | 235.990 | 5–6 Hz (150–200 ms) |

> **Key Hardware Finding:** `gaze_v1.onnx` takes ~225–278 ms and `phone_yolo.onnx` takes ~101–236 ms on laptop CPU. Running either synchronously on every 30 FPS webcam frame would starve the UI. Our bounded latest-frame `AsyncInferencePipeline` + client deadline-aware scheduling (`DeadlineAwareInferenceController`) ensures camera preview stays unblocked and stale frames are dropped rather than queued.

---

## 2. Optimizations Implemented in V11

### Backend
- **Unified L2CS ONNX Runtime path (`gaze/service.py`):** Eliminates mandatory PyTorch runtime overhead (~200+ MB RAM) when `gaze_v1.onnx` is present, with bounded `intra_op_num_threads` (`DMS_GAZE_CPU_THREADS`, capped `<= 4`) and `inter_op_num_threads = 1`.
- **Bounded Latest-Frame Workers (`async_pipeline.py`):** Strict capacity-1 pending slot prevents queue bloat and CPU thrashing under slow laptop inference; stale frames (`> max_age_ms`) are skipped *before* running ONNX inference.
- **Singleton Central Model Registry (`model_registry.py`):** Prevents per-frame model reloads and redundant weight allocations; lazy SHA-256 verification avoids slow startup hashing on untouched archives.

### Frontend
- **Eliminated Duplicate Three.js WebGL Context (`CockpitView.jsx`):** Previously, opening `Inspection Tools` mounted a second simultaneous `DriverHead3D` WebGL renderer alongside the HUD card. Removed the duplicate mount so at most **one** Three.js WebGL context runs on `/test3`.
- **Viewport Visibility Pause (`DriverHead3D.jsx`):** Added `IntersectionObserver` alongside `document.hidden` so Three.js stops rendering whenever the 3D card is scrolled offscreen or tabbed away, while preserving frame signature deduplication (`previousSignature`).
- **Removed Duplicate Overlay Controls DOM (`CockpitView.jsx`):** Consolidated into a single overlay toolbar and avoided rendering Engineering-only panels (`ModelRegistryPanel`, `Scenario Lab`, `ActiveLearningStudio`, etc.) in User (`driving`) mode.
- **Lazy Code Splitting Preserved:** `SmartDriverCockpit`, `DriverHead3D`, `SessionReports`, `ADASSimulation`, `RoadDrivingDemo` remain lazy-loaded (`vite build` completes in `2.99s`).

## 3. Production Bundle Summary (`VITE_API_BASE=/ npm run build`)

- `dist/assets/index-*.js`: `257.94 kB` (gzip `83.24 kB`)
- `dist/assets/SmartDriverCockpit-*.js`: `385.42 kB` (gzip `119.61 kB`)
- `dist/assets/DriverHead3D-*.js`: `5.92 kB` (gzip `2.94 kB`)
- `dist/assets/three.module-*.js`: `517.28 kB` (gzip `129.52 kB`, lazy-loaded only on 3D routes)

## 4. Pending Live Profiling
- Full concurrent webcam FPS, process RSS, and laptop thermal/CPU% under simultaneous FaceMesh + Hands + Phone YOLO + L2CS Gaze + 3D Head remain `PENDING (physical webcam required)`. No claim of 30 FPS end-to-end is made before live measurement.
