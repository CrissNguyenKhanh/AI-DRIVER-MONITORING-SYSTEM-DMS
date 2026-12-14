"""SafeDrive AI V13 — Verified Full Concurrent Pipeline Benchmark (A–F + Real BlazeFace + Phone V2 Stage 1 ONNX).

Transparently distinguishes:
- Which models execute real ONNX / MediaPipe / OpenCV inference in dedicated async workers
  (`execution_mode: "async_worker"`) vs inline fast path (`execution_mode: "inline_direct"`).
- Real end-to-end Yawning V1 using recovered official Google MediaPipe Tasks
  `blaze_face_short_range.tflite` + `yawning_v1.onnx` on a real face photo (NOT skipped!).
- Phone V1 ONNX (640x640) vs Phone V2 Stage 1 ONNX (YOLO11s 960x960); Phone V2 Stage 2
  explicitly marked BLOCKED (`stage1_duplicate_detected`).
- Clearly labels input source as `REAL_FACE_PHOTO_FIXTURE_REPLAY_NOT_LIVE_WEBCAM`.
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
from data.dms.phone_stage2 import KNOWN_STAGE1_ONNX_SHA256, PhoneStage2Adapter  # noqa: E402
from data.dms.yawning_cnn import (  # noqa: E402
    BlazeFaceRoi,
    RECOVERED_BLAZEFACE_SHA256,
    YawningModel,
)
from data.gaze.service import GazeEstimationService  # noqa: E402


def _rss_mib() -> float:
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
    return 0.0


def _make_fixtures() -> dict[str, Any]:
    # Use a real human-face image already present in the repo so BlazeFace executes a real detection!
    hn_dir = REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage2" / "hard_negatives" / "train" / "images"
    real_face_path = next(iter(sorted(hn_dir.glob("*.jpg"))), None)
    if real_face_path and real_face_path.is_file():
        face_img = Image.open(real_face_path).convert("RGB")
        face_source = f"repo_photo:{real_face_path.name}"
    else:
        face_img = Image.new("RGB", (320, 240), (80, 90, 100))
        face_source = "synthetic_blank"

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
        "face_source": face_source,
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

    models["eye"] = EyeStateModel.load(
        artifacts / "models" / "eye_state_v1.onnx",
        artifacts / "models" / "metadata.json",
        pinned_sha256="94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9",
    )
    models["yawning"] = YawningModel.load(
        artifacts / "yawning" / "models" / "yawning_v1.onnx",
        artifacts / "yawning" / "models" / "metadata.json",
        pinned_sha256="ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6",
    )
    models["blazeface"] = BlazeFaceRoi(
        artifacts / "yawning" / "models" / "blaze_face_short_range.tflite",
        RECOVERED_BLAZEFACE_SHA256,
    )
    gaze = GazeEstimationService(backend="onnx", enabled=True)
    gaze.prepare(retry=True)
    models["gaze"] = gaze

    models["hand_task"] = MediaPipeGestureTaskAdapter(
        model_path=artifacts / "hand_gesture" / "models" / "gesture_recognizer.task",
        pinned_sha256=PINNED_TASK_SHA256,
        enabled=True,
    )
    phone_v1_onnx = REPO_ROOT / "DiQuaMuaHaa" / "backend" / "driver_training" / "models" / "phone_yolo.onnx"
    opts = ort.SessionOptions()
    opts.inter_op_num_threads = 1
    opts.intra_op_num_threads = ort_threads
    models["phone_v1_session"] = ort.InferenceSession(
        str(phone_v1_onnx), sess_options=opts, providers=["CPUExecutionProvider"]
    )
    stage1_adapter = PhoneStage2Adapter(
        stage2_dir=artifacts / "Phone_V2_Stage1",
        pinned_sha256=KNOWN_STAGE1_ONNX_SHA256,
        enabled=True,
        model_filename="phone_v2_stage1.onnx",
        model_id="phone_v2_stage1",
        expected_stage=1,
    )
    stage1_adapter.load(warmup=True)
    models["phone_stage1"] = stage1_adapter
    return models


def _run_phone_v1(session: Any, bgr: np.ndarray) -> dict[str, Any]:
    resized = cv2.resize(bgr, (640, 640))
    inp = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    inp = np.ascontiguousarray(np.transpose(inp, (2, 0, 1))[None], dtype=np.float32)
    out = session.run(None, {session.get_inputs()[0].name: inp})[0]
    return {"shape": list(out.shape)}


def run_config(
    name: str,
    channels: set[str],
    *,
    models: dict[str, Any],
    fixtures: dict[str, Any],
    duration_s: float = 5.0,
    camera_fps: float = 25.0,
) -> dict[str, Any]:
    gc.collect()
    analyzer = AttentionAnalyzer(load_dms_attention_config())
    hand_engine = HandGestureEngine()
    phone_intel = PhoneGazeHandIntelligence()
    pipeline = AsyncInferencePipeline()
    blazeface_valid = 0

    def _yawning_end_to_end(_t):
        nonlocal blazeface_valid
        face, status = models["blazeface"].detect(fixtures["face_img"])
        if face is not None:
            blazeface_valid += 1
            return models["yawning"].predict(face)
        return {"state": "UNKNOWN", "roi_status": status}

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
            _yawning_end_to_end,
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
    if "phone_v1" in channels:
        pipeline.register_channel(
            "phone_v1",
            lambda t: (
                _run_phone_v1(models["phone_v1_session"], fixtures["bgr_frame"]),
                phone_intel.update(now_ms=t.capture_ts_ms, session_id=t.session_id, phone_status="NO_PHONE", phone_boxes=[], phone_timestamp_ms=t.capture_ts_ms),
            ),
            min_interval_ms=200.0,
            max_age_ms=1500.0,
        )
    if "phone_stage1_960" in channels:
        pipeline.register_channel(
            "phone_stage1_960",
            lambda t: (
                models["phone_stage1"].infer_bgr(fixtures["bgr_frame"], conf_thres=0.50),
                phone_intel.update(now_ms=t.capture_ts_ms, session_id=t.session_id, phone_status="NO_PHONE", phone_boxes=[], phone_timestamp_ms=t.capture_ts_ms),
            ),
            min_interval_ms=500.0,
            max_age_ms=2500.0,
        )

    rss_start = _rss_mib()
    rss_peak = rss_start
    rss_timeline: list[dict[str, float]] = [{"t_s": 0.0, "rss_mib": rss_start}]
    next_timeline_s = 60.0
    cpu_start = time.process_time()
    wall_start = time.perf_counter()

    frame_interval = 1.0 / camera_fps
    frame_id = 0
    dms_latencies: list[float] = []
    max_threads = threading.active_count()
    session_id = f"bench13-{name}"
    stream_id = f"stream13-{name}"

    while True:
        elapsed = time.perf_counter() - wall_start
        if elapsed >= duration_s:
            break
        frame_id += 1
        ts_sec = elapsed + 0.001 * frame_id
        ts_ms = ts_sec * 1000.0

        t0 = time.perf_counter()
        analyzer.update(fixtures["landmarks"], ts_sec, 640, 480, face_detected=True, session_id=session_id, frame_id=frame_id)
        dms_ms = (time.perf_counter() - t0) * 1000.0
        dms_latencies.append(dms_ms)
        pipeline.record_direct("head_pose", latency_ms=dms_ms, ok=True, session_id=session_id, stream_id=stream_id)

        for chan in ("eye_state", "yawning", "gaze", "hand_gesture", "phone_v1", "phone_stage1_960"):
            if chan in channels:
                worker = pipeline.get_worker(chan)
                if worker is not None:
                    worker.submit(session_id=session_id, stream_id=stream_id, frame_id=frame_id, capture_ts_ms=ts_ms, payload=None, wait=False)

        if frame_id % 15 == 0:
            cur_rss = _rss_mib()
            rss_peak = max(rss_peak, cur_rss)
            max_threads = max(max_threads, threading.active_count())
            if elapsed >= next_timeline_s:
                rss_timeline.append({"t_s": round(elapsed, 1), "rss_mib": cur_rss})
                next_timeline_s += 60.0

        sleep_s = (wall_start + frame_id * frame_interval) - time.perf_counter()
        if sleep_s > 0:
            time.sleep(sleep_s)

    wall_elapsed = time.perf_counter() - wall_start
    cpu_elapsed = time.process_time() - cpu_start
    pipe_metrics = pipeline.metrics()
    rss_end = _rss_mib()
    rss_timeline.append({"t_s": round(wall_elapsed, 1), "rss_mib": rss_end})
    pipeline.shutdown()

    ordered = sorted(dms_latencies)
    return {
        "configuration": name,
        "channels_enabled": sorted(channels),
        "input_kind": "REAL_FACE_PHOTO_FIXTURE_REPLAY_NOT_LIVE_WEBCAM",
        "face_source": fixtures["face_source"],
        "real_blazeface_roi_detections": blazeface_valid,
        "duration_s": round(wall_elapsed, 2),
        "target_ingest_loop_fps": camera_fps,
        "achieved_ingest_loop_fps": round(frame_id / max(wall_elapsed, 1e-6), 2),
        "frames_ingested": frame_id,
        "dms_core_mean_ms": round(sum(ordered) / len(ordered), 3) if ordered else None,
        "dms_core_p95_ms": round(ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))], 3) if ordered else None,
        "process_cpu_pct_normalized": round((cpu_elapsed / max(wall_elapsed * (os.cpu_count() or 1), 1e-6)) * 100.0, 1),
        "rss_start_mib": rss_start,
        "rss_peak_mib": rss_peak,
        "rss_end_mib": rss_end,
        "rss_delta_mib": round(rss_end - rss_start, 2),
        "rss_timeline": rss_timeline,
        "peak_threads": max_threads,
        "async_worker_count": len(channels),
        "pipeline_metrics": pipe_metrics,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config-seconds", type=float, default=6.0)
    parser.add_argument("--soak-seconds", type=float, default=60.0, help="Use 600 for full 10-minute operator soak.")
    parser.add_argument("--camera-fps", type=float, default=25.0)
    parser.add_argument("--ort-threads", type=int, default=2)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    fixtures = _make_fixtures()
    models = _load_models(ort_threads=args.ort_threads)

    configs = [
        ("A_baseline_dms", set()),
        ("B_dms_eye_yawn_real_blazeface", {"eye_state", "yawning"}),
        ("C_dms_gaze_headpose", {"gaze"}),
        ("D_dms_hand_gesture", {"hand_gesture"}),
        ("E1_dms_phone_v1_640", {"phone_v1"}),
        ("E2_dms_phone_v2_stage1_960", {"phone_stage1_960"}),
        ("F1_all_six_real_with_phone_v1", {"eye_state", "yawning", "gaze", "hand_gesture", "phone_v1"}),
        ("F2_all_six_real_with_phone_v2_stage1_960", {"eye_state", "yawning", "gaze", "hand_gesture", "phone_stage1_960"}),
    ]

    results = []
    for name, chans in configs:
        print(f"[BENCH13] Running {name} for {args.config_seconds}s...", flush=True)
        res = run_config(name, chans, models=models, fixtures=fixtures, duration_s=args.config_seconds, camera_fps=args.camera_fps)
        results.append(res)
        print(
            f"  -> ingest_fps={res['achieved_ingest_loop_fps']} dms_p95={res['dms_core_p95_ms']}ms "
            f"cpu_norm={res['process_cpu_pct_normalized']}% rss={res['rss_end_mib']}MiB "
            f"blazeface_ok={res['real_blazeface_roi_detections']} errors={res['pipeline_metrics']['totals']['errors']}",
            flush=True,
        )

    soak = None
    if args.soak_seconds > 0:
        print(f"[SOAK13] Running F1_all_six_real_with_phone_v1 soak for {args.soak_seconds}s...", flush=True)
        soak = run_config(
            "F1_all_six_real_soak",
            {"eye_state", "yawning", "gaze", "hand_gesture", "phone_v1"},
            models=models,
            fixtures=fixtures,
            duration_s=args.soak_seconds,
            camera_fps=args.camera_fps,
        )
        print(
            f"  -> soak ingest_fps={soak['achieved_ingest_loop_fps']} cpu_norm={soak['process_cpu_pct_normalized']}% "
            f"rss={soak['rss_start_mib']}->{soak['rss_end_mib']}MiB (delta={soak['rss_delta_mib']}) "
            f"blazeface_ok={soak['real_blazeface_roi_detections']} errors={soak['pipeline_metrics']['totals']['errors']}",
            flush=True,
        )

    models["hand_task"].close()

    report = {
        "benchmark_scope": "V13_VERIFIED_SIX_MODEL_CONCURRENT_FIXTURE_REPLAY",
        "live_webcam_tested": False,
        "real_blazeface_yawning_active": True,
        "phone_stage1_960_active": True,
        "phone_stage2_active": False,
        "phone_stage2_reason": "stage2_checkpoint_matches_stage1_duplicate",
        "environment": {
            "platform": platform.platform(),
            "python": platform.python_version(),
            "cpu_count": os.cpu_count(),
            "ort_intra_threads": args.ort_threads,
        },
        "configurations": results,
        "soak": soak,
    }
    text = json.dumps(report, indent=2)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text, encoding="utf-8")
        print(f"[BENCH13] Saved {args.out}", flush=True)
    else:
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
