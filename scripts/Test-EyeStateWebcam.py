"""Stationary, consented Eye State candidate preview and local benchmark.

Examples:
  python scripts/Test-EyeStateWebcam.py --model PATH --metadata PATH --sha256 HASH --validate-only
  python scripts/Test-EyeStateWebcam.py --model PATH --metadata PATH --sha256 HASH --report .runtime/eye-benchmark.json
No frames, crops, landmarks or identities are written to disk.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "DiQuaMuaHaa" / "backend"))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from data.dms.eye_metrics import compute_eye_metrics  # noqa: E402
from data.dms.eye_state_cnn import (  # noqa: E402
    EyeStateModel, HybridEyeEvidence, eye_boxes,
)


def summary(values):
    if not values:
        return {"mean": None, "p95": None}
    ordered = sorted(values)
    return {"mean": round(statistics.mean(ordered), 3),
            "p95": round(ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))], 3)}


def render_prediction(frame, y, side, result, ear):
    closed = result.get("closed_probability")
    opened = result.get("open_probability")
    text = (f"{side}: {result['state']}  C:{closed:.2f} O:{opened:.2f}"
            if closed is not None and opened is not None else
            f"{side}: UNKNOWN ({result.get('reason', 'NO_FACE')})")
    text += f"  EAR:{ear:.3f}" if ear is not None else "  EAR:--"
    inference = result.get("inference_ms")
    text += f"  {inference:.1f}ms" if inference is not None else ""
    cv2.putText(frame, text, (10, y), cv2.FONT_HERSHEY_SIMPLEX, 0.48,
                (100, 240, 160), 1, cv2.LINE_AA)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--metadata", type=Path, required=True)
    parser.add_argument("--sha256", required=True, help="Independent trusted ONNX SHA-256 pin")
    parser.add_argument("--camera", type=int, default=0)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--max-frames", type=int, default=0)
    parser.add_argument("--headless", action="store_true")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()
    model = EyeStateModel.load(args.model, args.metadata, pinned_sha256=args.sha256)
    print(json.dumps({"contract": "PASS", "sha256": model.sha256,
                      "input": "RGB 96x96 float32 NCHW LANCZOS black-pad",
                      "output": "logits [1,2], Closed=0 Open=1", "provider": "CPUExecutionProvider"}))
    if args.validate_only:
        return 0

    print("Stationary webcam validation only. Do not test while driving.")
    import mediapipe as mp
    try:
        import psutil
    except ImportError:
        psutil = None
    process = psutil.Process() if psutil else None
    if process:
        process.cpu_percent(None)
    capture = cv2.VideoCapture(args.camera)
    if not capture.isOpened():
        print("Camera unavailable; no benchmark was measured.", file=sys.stderr)
        return 2
    tracker = HybridEyeEvidence()
    metrics = {name: [] for name in ("facemesh_ms", "crop_ms", "inference_ms",
                                      "pipeline_ms", "fps", "cpu_percent", "rss_mib")}
    previous = None
    frames = 0
    face = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1,
                                          refine_landmarks=True, min_detection_confidence=0.5,
                                          min_tracking_confidence=0.5)
    try:
        while True:
            started = time.perf_counter()
            ok, frame = capture.read()
            if not ok:
                break
            height, width = frame.shape[:2]
            source_frame = frame.copy()
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            mesh_started = time.perf_counter()
            detected = face.process(rgb)
            metrics["facemesh_ms"].append((time.perf_counter() - mesh_started) * 1000)
            unknown = {"state": "UNKNOWN", "reason": "NO_FACE", "closed_probability": None,
                       "open_probability": None, "inference_ms": None}
            results = {"left": unknown, "right": unknown}
            ears = {"left": None, "right": None}
            previews = {}
            hybrid_state = "UNKNOWN"
            disagreement = "UNKNOWN"
            if detected.multi_face_landmarks and len(detected.multi_face_landmarks) == 1:
                landmarks = detected.multi_face_landmarks[0].landmark
                points = {index: (point.x, point.y, point.z)
                          for index, point in enumerate(landmarks)}
                for point in landmarks:
                    x, y = int(point.x * width), int(point.y * height)
                    if 0 <= x < width and 0 <= y < height:
                        cv2.circle(frame, (x, y), 1, (75, 100, 130), -1)
                boxes = eye_boxes(points, width, height)
                eye = compute_eye_metrics({index: (x * width, y * height, z)
                                           for index, (x, y, z) in points.items()})
                if eye:
                    ears = {"left": eye.left_ear, "right": eye.right_ear}
                for side in ("left", "right"):
                    box = boxes[side]
                    if box is None:
                        continue
                    x0, y0, x1, y1 = box
                    cv2.rectangle(frame, (x0, y0), (x1, y1), (80, 220, 250), 1)
                    crop_started = time.perf_counter()
                    crop_bgr = source_frame[y0:y1, x0:x1].copy()
                    crop = Image.fromarray(cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB))
                    metrics["crop_ms"].append((time.perf_counter() - crop_started) * 1000)
                    previews[side] = crop_bgr
                    try:
                        results[side] = model.predict(crop)
                        if results[side]["inference_ms"] is not None:
                            metrics["inference_ms"].append(results[side]["inference_ms"])
                    except Exception:
                        results[side] = {**unknown, "reason": "INFERENCE_FAILED"}
                ear_state = ("CLOSED" if eye and eye.average_ear <= 0.21 else
                             "OPEN" if eye and eye.average_ear >= 0.23 else "UNKNOWN")
                cnn_states = (results["left"]["state"], results["right"]["state"])
                if all(state in {"OPEN", "CLOSED"} for state in cnn_states):
                    disagreement = ("LEFT/RIGHT" if cnn_states[0] != cnn_states[1]
                                    else "EAR/CNN" if ear_state in {"OPEN", "CLOSED"}
                                    and cnn_states[0] != ear_state else "NO")
                # No personal calibration in this isolated viewer: candidate only.
                hybrid = tracker.update(time.monotonic(), results["left"], results["right"],
                                        ear_state, calibrated=False)
                hybrid_state = hybrid["state"]
            else:
                tracker = HybridEyeEvidence()
            render_prediction(frame, 22, "Left", results["left"], ears["left"])
            render_prediction(frame, 42, "Right", results["right"], ears["right"])
            now = time.perf_counter()
            fps = 1 / (now - previous) if previous and now > previous else 0.0
            previous = now
            metrics["pipeline_ms"].append((now - started) * 1000)
            if fps:
                metrics["fps"].append(fps)
            if process and frames % 10 == 0:
                metrics["cpu_percent"].append(process.cpu_percent(None))
                metrics["rss_mib"].append(process.memory_info().rss / 1048576)
            cv2.putText(frame, f"FPS:{fps:.1f}  Hybrid:{hybrid_state}  NO ALERTS",
                        (10, 63), cv2.FONT_HERSHEY_SIMPLEX, 0.48,
                        (100, 240, 160), 1, cv2.LINE_AA)
            cv2.putText(frame, f"EAR/CNN disagreement: {disagreement}  (fixed EAR preview, uncalibrated)",
                        (10, 83), cv2.FONT_HERSHEY_SIMPLEX, 0.45,
                        (100, 240, 160), 1, cv2.LINE_AA)
            if not args.headless:
                for offset, side in enumerate(("left", "right")):
                    if side in previews:
                        preview = cv2.resize(previews[side], (96, 48))
                        y0, x0 = max(0, height - 58), 10 + offset * 106
                        if y0 + 48 <= height and x0 + 96 <= width:
                            frame[y0:y0 + 48, x0:x0 + 96] = preview
                cv2.imshow("SafeDrive Eye State V1 - stationary only (q to quit)", frame)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break
            frames += 1
            if args.max_frames and frames >= args.max_frames:
                break
    finally:
        face.close()
        capture.release()
        if not args.headless:
            cv2.destroyAllWindows()
    report = {"status": "MEASURED_LOCAL_WEBCAM" if frames else "NOT_VERIFIED",
              "frames": frames, "model_sha256": model.sha256,
              "metrics": {name: summary(values) for name, values in metrics.items()},
              "note": "No images retained; CNN diagnostic only; no independent accuracy labels."}
    print(json.dumps(report, indent=2))
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
