# SafeDrive AI V13 — Real Six-Model Concurrent Performance & 10-Minute Soak Report

- **Date:** 2026-12-15
- **Script:** `scripts/Benchmark-FullPipelineV13.py`
- **Raw Artifact:** `.runtime/v13_full_pipeline_benchmark.json`
- **Host Environment:** Windows 10 (`10.0.22631-SP0`), `D:/python/python.exe` (`Python 3.10.11`), **8 logical CPU cores**, ONNX Runtime `CPUExecutionProvider` (`intra_op_num_threads=2`, `inter_op_num_threads=1`).
- **Input Source Disclosure (Strict):** **`REAL_FACE_PHOTO_FIXTURE_REPLAY_NOT_LIVE_WEBCAM`** — uses real human-face photo `repo_photo:train_20261214_163719_263225_mouse_0001.jpg` for BlazeFace ROI detection, Yawning V1 ONNX, Gaze L2CS ONNX, Hand Gesture Task, and Phone ONNX + deterministic landmark/eye fixtures. **Not a physical live webcam capture benchmark and excludes browser WebGL/canvas UI rendering FPS.**

---

## 1. Critical Audit Correction Over V12 Benchmark

| Aspect | V12 Benchmark (Audited) | V13 Benchmark (Verified) |
|---|---|---|
| **Yawning BlazeFace ROI** | Skipped (`BLAZEFACE_ASSET_MISSING`) — only ONNX ran on synthetic crop | **REAL end-to-end `BlazeFaceRoi` (`blaze_face_short_range.tflite`) + `YawningModel` ONNX** executed on a real face photo (`26` real detections in 6s; **`2,376` real detections in 600s soak**). |
| **Phone V2 Model** | Only Phone V1 640 existed | Tested BOTH **Phone V1 640 (`E1`/`F1`)** AND **Phone V2 Stage 1 960 (`E2`/`F2`)**; Phone V2 Stage 2 honestly marked **BLOCKED (`stage1_duplicate_detected`)**. |
| **`record_direct()` Telemetry Honesty** | Mixed worker & inline telemetry | `LatestFrameWorker.metrics()` explicitly exposes `execution_mode: "async_worker"` vs `"inline_direct"`, `worker_completions`, and `direct_observations`. |
| **Soak Duration** | Short benchmark (<60s) | **Full 600.0-second (10-minute) continuous 6-model concurrent soak** with 60-second RSS timeline (`15,000` frames ingested, `90,000` submitted tasks, `25,561` completed inferences, `0` errors). |
| **Ingest FPS vs Effective Model Hz** | Risk of conflating ingest loop FPS with model FPS | Explicitly separates **frame ingest loop FPS (`24.76–25.00 FPS`)** from **each model's true effective inference Hz** (`0.33–25.33 Hz`). |

---

## 2. Configuration Matrix (A–F2, 6.0s Each, 25 FPS Ingest Loop)

| Config | Active Models (Real Inference) | Ingest Loop FPS | DMS Core P95 (ms) | BlazeFace Valid Detections | Norm CPU % (8-core) | RSS End (MiB) | Async Workers / Peak Threads | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **`A_baseline_dms`** | DMS Core + Head Pose (`inline_direct`) | `24.97` | `3.199` | `0` | `3.4%` | `470.54` | `0 / 2` | `0` |
| **`B_dms_eye_yawn_real_blazeface`** | A + Eye CNN + **Real BlazeFace + Yawning CNN** | `24.95` | `6.682` | **`26`** | `30.4%` | `477.93` | `2 / 3` | `0` |
| **`C_dms_gaze_headpose`** | A + L2CS Gaze ONNX (`448×448`) | `24.96` | `5.351` | `0` | `20.3%` | `481.95` | `1 / 2` | `0` |
| **`D_dms_hand_gesture`** | A + MediaPipe `gesture_recognizer.task` | `25.00` | `2.847` | `0` | `2.8%` | `555.86` | `1 / 2` | `0` |
| **`E1_dms_phone_v1_640`** | A + Phone V1 ONNX (`640×640`) | `24.94` | `3.129` | `0` | `4.1%` | `607.61` | `1 / 2` | `0` |
| **`E2_dms_phone_v2_stage1_960`** | A + Phone V2 Stage 1 ONNX (`960×960`) | `24.89` | `3.653` | `0` | `7.3%` | `785.99` | `1 / 2` | `0` |
| **`F1_all_six_real_with_phone_v1`** | **ALL 6 REAL:** DMS/HeadPose + Eye + BlazeFace/Yawn + Gaze + Hand + Phone V1 (640) | `24.76` | `5.362` | **`26`** | **`59.5%`** | `771.00` | `5 / 6` | **`0`** |
| **`F2_all_six_real_with_phone_v2_stage1_960`** | **ALL 6 REAL:** DMS/HeadPose + Eye + BlazeFace/Yawn + Gaze + Hand + **Phone Stage 1 (960)** | `24.95` | `4.624` | **`21`** | **`56.9%`** | `787.44` | `5 / 6` | **`0`** |

---

## 3. Per-Model Effective Frequency & Latency Breakdown

### 3.1 Isolated vs Concurrent (`F1` with Phone V1 640 vs `F2` with Phone Stage 1 960)

| Channel | Execution Mode | Target Interval | Isolated Mean / P95 (ms) & Hz | Concurrent `F1` (6s) Mean / P95 & Hz | Concurrent `F2` (6s, Stage 1 960) Mean / P95 & Hz | **600s Soak (`F1`) Mean / P95 & Hz** |
|---|---|---:|---|---|---|---|
| `head_pose` (DMS Core) | `inline_direct` | `50 ms` | `1.36 / 2.71 ms` (`25.0 Hz`) | `2.25 / 6.39 ms` (`24.33 Hz`) | `2.45 / 4.78 ms` (`25.33 Hz`) | **`2.89 / 8.11 ms` (`25.33 Hz`, 15,000 runs)** |
| `eye_state` (2 crops/frame) | `async_worker` | `100 ms` | `12.12 / 31.0 ms` (`8.0 Hz`) | `14.30 / 32.0 ms` (`7.0 Hz`) | `14.96 / 31.0 ms` (`7.33 Hz`) | **`14.07 / 47.0 ms` (`6.67 Hz`, 4,080 runs)** |
| `yawning` (BlazeFace + ONNX) | `async_worker` | `200 ms` | `23.04 / 47.0 ms` (`4.0 Hz`) | `17.96 / 32.0 ms` (`4.33 Hz`) | `23.71 / 32.0 ms` (`3.67 Hz`) | **`23.03 / 32.0 ms` (`4.00 Hz`, 2,376 runs)** |
| `hand_gesture` (MediaPipe Task) | `async_worker` | `66 ms` | `84.82 / 141.0 ms` (`7.0 Hz`) | `152.22 / 297.0 ms` (`3.67 Hz`) | `191.68 / 344.0 ms` (`3.67 Hz`) | **`145.72 / 250.0 ms` (`4.00 Hz`, 2,536 runs)** |
| `phone_v1` (`640×640`) | `async_worker` | `200 ms` | `134.18 / 203.0 ms` (`2.67 Hz`) | `276.33 / 453.0 ms` (`2.00 Hz`) | — | **`309.57 / 531.0 ms` (`1.67 Hz`, 1,032 runs)** |
| `phone_stage1_960` (`960×960`) | `async_worker` | `500 ms` | `824.25 / 906.0 ms` (`0.67 Hz`) | — | `1,344.33 / 1,610.0 ms` (`0.33 Hz`) | — |
| `gaze` (L2CS ResNet50 `448`) | `async_worker` | `400 ms` | `345.75 / 500.0 ms` (`1.33 Hz`) | `808.75 / 1,047.0 ms` (`0.67 Hz`) | `1,443.00 / 1,563.0 ms` (`0.67 Hz`) | **`704.91 / 1,141.0 ms` (`0.67 Hz`, 537 runs)** |

---

## 4. 10-Minute (600.0s) Continuous 6-Model Soak Test (`F1_all_six_real_soak`)

- **Duration:** `600.0 s` (10 full minutes)
- **Ingest loop:** `15,000` frames at **`25.00 FPS`** (`dms_core_mean = 2.727 ms`, `dms_core_p95 = 6.658 ms`) — camera/ingest thread NEVER blocked by heavy models!
- **Bounded Queue & Backpressure Proof:** `max_queue_depth = 1` on every worker; `90,000` submitted → `25,561` completed, `64,428` overwritten via latest-frame backpressure, **`1` stale drop**, **`0` session mismatches**, **`0` errors**.
- **CPU Utilization:** `64.4%` normalized across 8 logical cores (leaves ~35% CPU headroom for browser/OS/WebGL on laptop).
- **Thread Stability:** `peak_threads = 6` (`5` async workers + main thread) — zero worker leak.
- **Memory (RSS) Stability Curve (60-second samples):**

| Time (s) | 0 | 60 | 120.6 | 180.6 | 240.7 | 300.6 | 360.6 | 420.6 | 480.6 | 540.6 | 600.0 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **RSS (MiB)** | `762.10` | `767.91` | `769.80` | `774.56` | `770.53` | `777.98` | `779.25` | `779.52` | `778.58` | `772.80` | **`775.88`** |

- **Peak RSS:** `785.61 MiB` | **Net 10-minute Delta:** `+13.78 MiB` (`+1.8%`) | **Minute 3→10 Band:** oscillates stably between `770.5` and `779.5 MiB` (drops back down from `779.52` at min 7 to `772.80` at min 9 and `775.88` at min 10 — **no monotonic memory leak observed during the 10-minute replay soak**).

---

## 5. Honest CPU Bottlenecks & Laptop Tuning Guidance

1. **Phone V2 960×960 vs 640×640 on CPU:** Under full 6-model concurrency (`F2`), YOLO11s `960×960` averages **`1,344 ms` (`0.33 Hz`)** and pushes L2CS Gaze from `809 ms` to `1,443 ms` due to CPU cache/thread contention. For smooth CPU laptop deployment (`>= 2 Hz` phone detection), **keep Phone V1 640 (`276–310 ms`, `1.67–2.0 Hz`)** as baseline and require either `640×640` evaluation or GPU/OpenVINO acceleration before deploying any YOLO11s 960 model concurrently with L2CS ResNet50.
2. **L2CS-Net Gaze (`448×448` ResNet50):** Averages `346 ms` (`1.33 Hz`) isolated and `705 ms` (`0.67 Hz`) under full 6-model load on CPU. Using bounded async single-slot scheduling (`min_interval_ms >= 500–800 ms`, `max_age_ms = 2500 ms`) prevents stale-frame storms while preserving sub-7 ms DMS core responsiveness.
3. **Live Webcam Caveat:** Physical webcam capture (`MediaDevices.getUserMedia`), browser MediaPipe FaceMesh WASM, Socket.IO JPEG transport, and Three.js 3D head rendering add additional client-side CPU/GPU overhead not captured by this Python replay benchmark and remain **PENDING** physical laptop webcam verification.
