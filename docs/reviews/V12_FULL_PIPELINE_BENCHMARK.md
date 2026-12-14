# SafeDrive AI V12 — Full Concurrent Pipeline Benchmark Report

- **Date:** 2026-12-14
- **Workspace:** `D:/mirofish/dms-master-v3` (branch `feat/safedrive-ai-v9-evidence`)
- **Script:** `scripts/Benchmark-FullPipelineV12.py`
- **Raw Output Logs:** `.runtime/v12_full_pipeline_benchmark.json` (6s A–F + 45s soak) & `.runtime/v12_full_pipeline_benchmark_rss.json` (4s A–F + 25s soak with Windows `K32GetProcessMemoryInfo` Working Set RSS)
- **Hardware / Environment:** Windows 10/11 (`Windows-10-10.0.22631-SP0`), 8 logical CPU cores, Python `3.11.9`, ONNX Runtime CPU (`intra_op_num_threads=2`, `inter_op_num_threads=1`)

> [!IMPORTANT]
> **Input Scope Disclosure:** This benchmark replays deterministic synthetic/fixture frames (`SYNTHETIC_FIXTURE_REPLAY_NOT_LIVE_WEBCAM`) through the real `AsyncInferencePipeline`, `AttentionAnalyzer`, `HybridRiskFusionEngine`, `PhoneGazeHandIntelligence`, `HandGestureEngine`, and real CPU ONNX/MediaPipe/OpenCV models. It does **NOT** substitute for physical webcam lighting/motion/browser WebGL validation (`LIVE WEBCAM TEST: PENDING`). Yawning V1 runs post-detection crop/letterbox/ONNX because `blaze_face_short_range.tflite` is still missing.

---

## 1. Concurrent Configuration Matrix (A–F + Soak)

Target camera ingest loop: **25.0 FPS** (`40 ms` frame period).

| Config | Active Channels | Duration | Achieved Camera Loop FPS | DMS Core P95 (ms) | Normalized CPU % (8 cores) | RSS Working Set (MiB) | Worker Threads | Backpressure Drops | Stale Drops | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **A. Baseline DMS** | `head_pose` (EAR/MAR/PERCLOS/SolvePnP/Fusion) | 4.0s / 6.0s | **25.00** | 3.05 – 7.06 | 5.3% – 6.2% | 216.27 | 0 async (+main) | 0 | 0 | **0** |
| **B. DMS + Eye/Yawn CNN** | `A` + `eye_state_v1` (L/R) + `yawning_v1` | 4.0s / 6.0s | **24.76 – 25.00** | 4.46 – 9.06 | 23.0% – 28.2% | 217.99 | 2 | 140 – 232 | 0 | **0** |
| **C. DMS + Gaze + Pose** | `A` + `gaze_v1.onnx` (L2CS 448×448) | 4.0s / 6.0s | **25.00** | 4.70 – 14.67 | 16.2% – 16.9% | 251.72 | 1 | 93 – 145 | 0 | **0** |
| **D. DMS + Hand Gesture** | `A` + `gesture_recognizer.task` + `HandGestureEngine` | 4.0s / 6.0s | **24.98 – 25.00** | 2.23 – 17.71 | 1.6% – 5.9% | 372.77 | 1 | 71 – 143 | 0 – 1 | **0** |
| **E. DMS + Phone** | `A` + `phone_yolo.onnx` + `PhoneGazeHandIntelligence` | 4.0s / 6.0s | **24.99 – 25.00** | 2.59 – 7.51 | 4.9% – 9.9% | 426.22 | 1 | 86 – 137 | 0 | **0** |
| **F. All Concurrent** | `A` + `eye` + `yawn` + `gaze` + `hand` + `phone` | 4.0s / 6.0s | **24.99 – 25.00** | 4.31 – 5.40 | 53.5% – 55.6% | 432.88 | 5 (peak 6 threads) | 418 – 629 | 0 | **0** |
| **F. Soak (45s)** | All 6 models concurrent (1,125 frames, 6,750 submits) | 45.05s | **24.97** | 7.72 | 54.7% | — | 5 (peak 6 threads) | 4,811 | 3 | **0** |
| **F. Soak (25s RSS)** | All 6 models concurrent (625 frames, 3,750 submits) | 25.00s | **25.00** | 7.83 | 53.0% | 424.41 → 433.26 (**+8.85 MiB**, peak 434.43) | 5 (peak 6 threads) | 2,684 | 2 | **0** |

---

## 2. Per-Model Concurrent Latency & Throughput (Config F — 45s Soak)

| Channel / Model | Design Target Interval | Achieved Effective Hz (All Concurrent) | Mean Latency (ms) | P95 Latency (ms) | Queue Depth Cap | Completed | Stale Drops | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `head_pose` (EAR/MAR/SolvePnP/Fusion) | 50 ms (~20 Hz) | **24.67 Hz** | 2.40 | 5.27 | 1 | 1,125 | 0 | 0 |
| `eye_state` (`eye_state_v1.onnx`, L+R) | 100 ms (~10 Hz) | **6.33 Hz** | 19.70 | 47.00 | 1 | 300 | 0 | 0 |
| `yawning` (`yawning_v1.onnx`, post-ROI) | 200 ms (~5 Hz) | **4.00 Hz** | 27.38 | 62.00 | 1 | 178 | 0 | 0 |
| `hand_gesture` (`gesture_recognizer.task`) | 66 ms (~15 Hz) | **5.67 Hz** | 114.63 | 187.00 | 1 | 232 | 0 | 0 |
| `phone` (`phone_yolo.onnx`, 640×640) | 200 ms (~5 Hz) | **1.33 Hz** | 494.90 | 797.00 | 1 | 62 | 0 | 0 |
| `gaze` (`gaze_v1.onnx`, L2CS 448×448) | 400 ms (~2.5 Hz) | **0.67 Hz** | 875.14 | 1672.00 | 1 | 29 | 3 | 0 |

---

## 3. Key Architectural Observations & Laptop Tuning

1. **Zero Camera Blocking Under Full Load:** Even with all 5 heavy async model workers running concurrently on CPU, the capacity-1 latest-frame `AsyncInferencePipeline` held the camera/DMS loop at **24.97 – 25.00 FPS** with **0 errors** across 6,750 channel submissions and bounded queue depth (`max_queue_depth = 1`).
2. **Memory Stability:** Working Set RSS rose from `216.27 MiB` (baseline) to `432.88 MiB` when loading ONNX + MediaPipe XNNPACK + Phone YOLO simultaneously, and grew only `+8.85 MiB` during sustained 25s full-load soak (`424.41 → 433.26 MiB`, peaking at `434.43 MiB`).
3. **Realistic CPU-Laptop Scheduling Cadence:**
   - Single-model CPU latency increases under 5-worker CPU contention (e.g., `gaze_v1.onnx` climbs from ~260–400 ms isolated to `875 ms` mean / `1672 ms` P95 concurrent; `phone_yolo.onnx` climbs to `495 ms` mean).
   - **Recommendation:** On CPU-only laptops running multiple models simultaneously, keep `gaze` scheduled at `>= 1000 ms` (~0.7–1.0 Hz) and `phone` at `>= 500 ms` (~1.5–2.0 Hz), keep browser MediaPipe Hands on client WebGL/WASM (avoiding server `.task` contention unless testing in AI Engineering Test Center), and run the full 10-minute operator soak with:
     ```powershell
     python scripts/Benchmark-FullPipelineV12.py --config-seconds 10 --soak-seconds 600 --out .runtime/v12_soak_10min.json
     ```
