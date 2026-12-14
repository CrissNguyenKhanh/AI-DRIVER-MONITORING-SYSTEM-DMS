"""SafeDrive AI V12 — Full Concurrent Pipeline Benchmark (Configurations A–F + Soak).

Runs deterministic synthetic/fixture frames (NOT live physical webcam) through the real
AsyncInferencePipeline, CentralModelRegistry, AttentionAnalyzer, HybridRiskFusionEngine,
PhoneGazeHandIntelligence, HandGestureEngine, and real CPU ONNX/MediaPipe/OpenCV models.

Measures:
- Replay camera FPS
- Per-model latency (mean & P95 ms), effective Hz, submitted/completed/dropped_backpressure/dropped_stale
- Process CPU% and RSS memory MiB (start, peak, end, growth)
- Active thread / worker count

Configurations:
  A: Baseline DMS (EAR/MAR/PERCLOS + HeadPose SolvePnP + HybridRiskFusion)
  B: DMS + Eye State CNN (L/R) + Yawning CNN (post-ROI ONNX; BlazeFace missing noted)
  C: DMS + Gaze L2CS-Net (gaze_v1.onnx) + HeadPose SolvePnP
  D: DMS + Hand Gesture (gesture_recognizer.task + HandGestureEngine)
  E: DMS + Phone Detection (phone_yolo.onnx + PhoneGazeHandIntelligence)
  F: All available models running concurrently
"""

from __future__ import annotations

import argparse
import ctypes
import gc
import json
import os
import platform
import sys
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "DiQuaMuaHaa" / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from data.dms.async_pipeline import AsyncInferencePipeline  # noqa: E402
from data.dms.attention import AttentionAnalyzer  # noqa: E402
from data.dms.config import load_dms_attention_config  # noqa: E402
from data.dms.eye_state_cnn import EyeStateModel  # noqa: E402
from data.dms.hand_gesture_v1 import (  # noqa: E402
    HandGestureEngine,
    MediaPipeGestureTaskAdapter,
    PINNED_TASK_SHA256,
)
from data.dms.phone_intelligence import PhoneGazeHandIntelligence  # noqa: E402
from data.dms.yawning_cnn import YawningModel  # noqa: E402
from data.gaze.service import GazeEstimationService  # noqa: E402


def _rss_mib() -> float:
    """Read current process Working Set / RSS in MiB on Windows or POSIX."""
    if os.name == "nt":
        class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("cb", ctypes.c_ulong),
                ("PageFaultCount", ctypes.c_ulong),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]
        counters = PROCESS_MEMORY_COUNTERS()
        counters.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        fn = getattr(k32, "K32GetProcessMemoryInfo", None) or ctypes.windll.psapi.GetProcessMemoryInfo
        fn.argtypes = [ctypes.c_void_p, ctypes.POINTER(PROCESS_MEMORY_COUNTERS), ctypes.c_ulong]
        fn.restype = ctypes.c_int
        handle = k32.GetCurrentProcess()
        if fn(handle, ctypes.byref(counters), counters.cb):
            return round(counters.WorkingSetSize / (1024.0 * 1024.0), 2)
    try:
        import resource
        return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)
    except Exception:
        return 0.0


def _make_fixtures() -> dict[str, Any]:
    # Synthetic deterministic fixtures (explicitly NOT live webcam)
    face_img = Image.new("RGB", (320, 240), (48, 56, 68))
    draw = ImageDraw.Draw(face_img)
    draw.ellipse((64, 34, 256, 206), fill=(190, 152, 130), outline=(90, 72, 62), width=2)
    draw.ellipse((102, 86, 140, 106), fill=(245, 245, 245), outline=(40, 40, 40), width=2)
    draw.ellipse((180, 86, 218, 106), fill=(245, 245, 245), outline=(40, 40, 40), width=2)
    draw.ellipse((116, 91, 128, 101), fill=(25, 25, 30))
    draw.ellipse((194, 91, 206, 101), fill=(25, 25, 30))
    draw.arc((122, 138, 198, 174), 10, 170, fill=(110, 50, 50), width=3)

    eye_img = Image.new("RGB", (64, 36), (175, 140, 120))
    ed = ImageDraw.Draw(eye_img)
    ed.ellipse((10, 8, 54, 28), fill=(240, 240, 242), outline=(40, 32, 28), width=2)
    ed.ellipse((24, 11, 40, 25), fill=(32, 36, 44))

    gaze_crop = face_img.resize((224, 224))
    rgb_frame = np.asarray(face_img, dtype=np.uint8)
    bgr_frame = cv2.cvtColor(rgb_frame, cv2.COLOR_RGB2BGR)

    landmarks = {
        1: (0.5000, 0.5000, 0.00),
        152: (0.5000, 0.7274, -0.03),
        33: (0.3794, 0.3785, -0.07),
        263: (0.6206, 0.3785, -0.07),
        61: (0.4200, 0.6067, -0.06),
        291: (0.5800, 0.6067, -0.06),
        160: (0.40, 0.36, -0.07),
        158: (0.43, 0.36, -0.07),
        133: (0.45, 0.3785, -0.07),
        153: (0.43, 0.40, -0.07),
        144: (0.40, 0.40, -0.07),
        362: (0.55, 0.3785, -0.07),
        385: (0.57, 0.36, -0.07),
        387: (0.60, 0.36, -0.07),
        373: (0.60, 0.40, -0.07),
        380: (0.57, 0.40, -0.07),
        13: (0.50, 0.60, -0.06),
        14: (0.50, 0.615, -0.06),
        78: (0.43, 0.6067, -0.06),
        308: (0.57, 0.6067, -0.06),
        82: (0.47, 0.60, -0.06),
        87: (0.47, 0.615, -0.06),
        312: (0.53, 0.60, -0.06),
        317: (0.53, 0.615, -0.06),
    }
    hand_landmarks = [[0.50, 0.78, 0.0]] + [
        [round(0.34 + ((i - 1) // 4) * 0.08, 4), round(0.68 - ((i - 1) % 4) * 0.11, 4), 0.0]
        for i in range(1, 21)
    ]
    return {
        "face_img": face_img,
        "eye_img": eye_img,
        "gaze_crop": gaze_crop,
        "rgb_frame": rgb_frame,
        "bgr_frame": bgr_frame,
        "landmarks": landmarks,
        "hand_landmarks": hand_landmarks,
    }


def _load_models(ort_threads: int = 2) -> dict[str, Any]:
    import onnxruntime as ort

    artifacts = REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts"
    models: dict[str, Any] = {}

    # Eye State V1
    models["eye"] = EyeStateModel.load(
        artifacts / "models" / "eye_state_v1.onnx",
        artifacts / "models" / "metadata.json",
        pinned_sha256="94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9",
    )

    # Yawning V1 (post-ROI ONNX; BlazeFace ROI asset missing is documented separately)
    models["yawning"] = YawningModel.load(
        artifacts / "yawning" / "models" / "yawning_v1.onnx",
        artifacts / "yawning" / "models" / "metadata.json",
        pinned_sha256="ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6",
    )

    # Gaze L2CS-Net ONNX
    gaze = GazeEstimationService(backend="onnx", enabled=True)
    gaze.prepare(retry=True)
    models["gaze"] = gaze

    # Hand Gesture V1 MediaPipe .task
    hand_adapter = MediaPipeGestureTaskAdapter(
        model_path=artifacts / "hand_gesture" / "models" / "gesture_recognizer.task",
        pinned_sha256=PINNED_TASK_SHA256,
        enabled=True,
    )
    models["hand_task"] = hand_adapter

    # Phone YOLO V1 ONNX
    phone_onnx = REPO_ROOT / "DiQuaMuaHaa" / "backend" / "driver_training" / "models" / "phone_yolo.onnx"
    opts = ort.SessionOptions()
    opts.inter_op_num_threads = 1
    opts.intra_op_num_threads = ort_threads
    models["phone_session"] = ort.InferenceSession(
        str(phone_onnx), sess_options=opts, providers=["CPUExecutionProvider"]
    )
    return models


def _run_phone_onnx(session: Any, bgr: np.ndarray) -> dict[str, Any]:
    resized = cv2.resize(bgr, (640, 640))
    inp = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    inp = np.ascontiguousarray(np.transpose(inp, (2, 0, 1))[None], dtype=np.float32)
    input_name = session.get_inputs()[0].name
    out = session.run(None, {input_name: inp})[0]
    return {"shape": list(out.shape), "boxes": []}


def run_configuration(
    name: str,
    channels: set[str],
    *,
    models: dict[str, Any],
    fixtures: dict[str, Any],
    duration_s: float = 8.0,
    camera_fps: float = 25.0,
) -> dict[str, Any]:
    gc.collect()
    analyzer = AttentionAnalyzer(load_dms_attention_config())
    hand_engine = HandGestureEngine()
    phone_intel = PhoneGazeHandIntelligence()
    pipeline = AsyncInferencePipeline()

    # Register active async channels with laptop-tuned intervals
    if "eye_state" in channels:
        pipeline.register_channel(
            "eye_state",
            lambda _t: (models["eye"].predict(fixtures["eye_img"]), models["eye"].predict(fixtures["eye_img"])),
            min_interval_ms=100.0,
            max_age_ms=800.0,
        )
    if "yawning" in channels:
        pipeline.register_channel(
            "yawning",
            lambda _t: models["yawning"].predict(fixtures["face_img"]),
            min_interval_ms=200.0,
            max_age_ms=1000.0,
        )
    if "gaze" in channels:
        pipeline.register_channel(
            "gaze",
            lambda _t: models["gaze"].infer(fixtures["gaze_crop"]),
            min_interval_ms=400.0,
            max_age_ms=2500.0,
        )
    if "hand_gesture" in channels:
        pipeline.register_channel(
            "hand_gesture",
            lambda t: (
                models["hand_task"].recognize_rgb(fixtures["rgb_frame"]),
                hand_engine.update(
                    session_id=t.session_id,
                    context="PARKED_DEMO",
                    timestamp_ms=t.capture_ts_ms,
                    hand_count=1,
                    gesture="Open_Palm",
                    confidence=0.9,
                    landmarks=fixtures["hand_landmarks"],
                    hand_id="Right",
                ),
            ),
            min_interval_ms=66.0,
            max_age_ms=800.0,
        )
    if "phone" in channels:
        pipeline.register_channel(
            "phone",
            lambda t: (
                _run_phone_onnx(models["phone_session"], fixtures["bgr_frame"]),
                phone_intel.update(
                    now_ms=t.capture_ts_ms,
                    session_id=t.session_id,
                    phone_status="NO_PHONE",
                    phone_boxes=[],
                    phone_timestamp_ms=t.capture_ts_ms,
                ),
            ),
            min_interval_ms=200.0,
            max_age_ms=1500.0,
        )

    rss_start = _rss_mib()
    rss_peak = rss_start
    cpu_start = time.process_time()
    wall_start = time.perf_counter()

    frame_interval = 1.0 / camera_fps
    frame_id = 0
    dms_latencies: list[float] = []
    max_threads = threading.active_count()
    session_id = f"bench-{name}"
    stream_id = f"stream-{name}"

    while True:
        now_wall = time.perf_counter()
        elapsed = now_wall - wall_start
        if elapsed >= duration_s:
            break
        frame_id += 1
        ts_sec = elapsed + 0.001 * frame_id
        ts_ms = ts_sec * 1000.0

        t0 = time.perf_counter()
        analyzer.update(
            fixtures["landmarks"],
            ts_sec,
            640,
            480,
            face_detected=True,
            session_id=session_id,
            frame_id=frame_id,
        )
        dms_ms = (time.perf_counter() - t0) * 1000.0
        dms_latencies.append(dms_ms)
        pipeline.record_direct("head_pose", latency_ms=dms_ms, ok=True, session_id=session_id, stream_id=stream_id)

        for chan in ("eye_state", "yawning", "gaze", "hand_gesture", "phone"):
            if chan in channels:
                worker = pipeline.get_worker(chan)
                if worker is not None:
                    worker.submit(
                        session_id=session_id,
                        stream_id=stream_id,
                        frame_id=frame_id,
                        capture_ts_ms=ts_ms,
                        payload=None,
                        wait=False,
                    )

        if frame_id % 15 == 0:
            rss_peak = max(rss_peak, _rss_mib())
            max_threads = max(max_threads, threading.active_count())

        next_tick = wall_start + frame_id * frame_interval
        sleep_s = next_tick - time.perf_counter()
        if sleep_s > 0:
            time.sleep(sleep_s)

    wall_elapsed = time.perf_counter() - wall_start
    cpu_elapsed = time.process_time() - cpu_start
    pipe_metrics = pipeline.metrics()
    rss_end = _rss_mib()
    pipeline.shutdown()

    dms_sorted = sorted(dms_latencies)
    dms_mean = round(sum(dms_sorted) / len(dms_sorted), 3) if dms_sorted else None
    dms_p95 = round(dms_sorted[min(len(dms_sorted) - 1, int(len(dms_sorted) * 0.95))], 3) if dms_sorted else None

    return {
        "configuration": name,
        "channels_enabled": sorted(channels),
        "input_kind": "SYNTHETIC_FIXTURE_REPLAY_NOT_LIVE_WEBCAM",
        "duration_s": round(wall_elapsed, 2),
        "target_camera_fps": camera_fps,
        "achieved_camera_loop_fps": round(frame_id / max(wall_elapsed, 1e-6), 2),
        "frames_processed": frame_id,
        "dms_core_mean_ms": dms_mean,
        "dms_core_p95_ms": dms_p95,
        "process_cpu_pct_total_cores": round((cpu_elapsed / max(wall_elapsed, 1e-6)) * 100.0, 1),
        "process_cpu_pct_normalized": round((cpu_elapsed / max(wall_elapsed * (os.cpu_count() or 1), 1e-6)) * 100.0, 1),
        "rss_start_mib": rss_start,
        "rss_peak_mib": rss_peak,
        "rss_end_mib": rss_end,
        "rss_delta_mib": round(rss_end - rss_start, 2),
        "peak_threads": max_threads,
        "worker_count": len(channels),
        "pipeline_metrics": pipe_metrics,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config-seconds", type=float, default=8.0, help="Duration per A-F configuration (default 8s).")
    parser.add_argument("--soak-seconds", type=float, default=60.0, help="Duration for Config F sustained soak test (default 60s; use 600 for 10 min).")
    parser.add_argument("--camera-fps", type=float, default=25.0)
    parser.add_argument("--ort-threads", type=int, default=2)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    fixtures = _make_fixtures()
    models = _load_models(ort_threads=args.ort_threads)

    configs = [
        ("A_baseline_dms", set()),
        ("B_dms_eye_yawn_shadow", {"eye_state", "yawning"}),
        ("C_dms_gaze_headpose", {"gaze"}),
        ("D_dms_hand_gesture", {"hand_gesture"}),
        ("E_dms_phone", {"phone"}),
        ("F_all_concurrent", {"eye_state", "yawning", "gaze", "hand_gesture", "phone"}),
    ]

    results = []
    for name, chans in configs:
        print(f"[BENCH] Running {name} for {args.config_seconds}s...", flush=True)
        res = run_configuration(
            name, chans, models=models, fixtures=fixtures,
            duration_s=args.config_seconds, camera_fps=args.camera_fps,
        )
        results.append(res)
        print(
            f"  -> loop_fps={res['achieved_camera_loop_fps']} dms_p95={res['dms_core_p95_ms']}ms "
            f"cpu_norm={res['process_cpu_pct_normalized']}% rss={res['rss_end_mib']}MiB "
            f"drops_bp={res['pipeline_metrics']['totals']['dropped_backpressure']}",
            flush=True,
        )

    soak_result = None
    if args.soak_seconds > 0:
        print(f"[SOAK] Running F_all_concurrent soak for {args.soak_seconds}s...", flush=True)
        soak_result = run_configuration(
            "F_all_concurrent_soak",
            {"eye_state", "yawning", "gaze", "hand_gesture", "phone"},
            models=models,
            fixtures=fixtures,
            duration_s=args.soak_seconds,
            camera_fps=args.camera_fps,
        )
        print(
            f"  -> soak loop_fps={soak_result['achieved_camera_loop_fps']} "
            f"rss_delta={soak_result['rss_delta_mib']}MiB cpu_norm={soak_result['process_cpu_pct_normalized']}%",
            flush=True,
        )

    models["hand_task"].close()

    report = {
        "benchmark_scope": "CONCURRENT_FULL_PIPELINE_FIXTURE_REPLAY",
        "live_webcam_tested": False,
        "environment": {
            "platform": platform.platform(),
            "python": platform.python_version(),
            "cpu_count": os.cpu_count(),
            "ort_intra_threads": args.ort_threads,
            "blazeface_yawning_roi_present": False,
        },
        "configurations": results,
        "soak": soak_result,
    }
    payload = json.dumps(report, indent=2)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding="utf-8")
        print(f"[BENCH] Saved report to {args.out}", flush=True)
    else:
        print(payload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
