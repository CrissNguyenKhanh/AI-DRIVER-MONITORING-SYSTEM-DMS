"""Evaluate Phone ONNX models on the same dataset and hard-negative suite.

Supports comparing Phone V1 ONNX (`phone_yolo.onnx`) against future Phone V2
Stage 2 ONNX (`phone_v2_stage2.onnx`) under identical letterboxing, NMS, and
confidence thresholds, with dedicated per-category Hard Negative false-positive
analysis (wallet, remote, mouse, power_bank, bottle, hand_near_face, normal).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import onnxruntime as ort


def _letterbox(img: np.ndarray, new_size: int) -> tuple[np.ndarray, float, tuple[float, float]]:
    h, w = img.shape[:2]
    scale = min(new_size / h, new_size / w)
    nw, nh = int(round(w * scale)), int(round(h * scale))
    resized = cv2.resize(img, (nw, nh))
    pad_w = (new_size - nw) / 2.0
    pad_h = (new_size - nh) / 2.0
    top, bottom = int(round(pad_h - 0.1)), int(round(pad_h + 0.1))
    left, right = int(round(pad_w - 0.1)), int(round(pad_w + 0.1))
    padded = cv2.copyMakeBorder(resized, top, bottom, left, right, cv2.BORDER_CONSTANT, value=(114, 114, 114))
    return padded, scale, (pad_w, pad_h)


def _infer_single_class_yolo(
    session: ort.InferenceSession,
    img_bgr: np.ndarray,
    imgsz: int,
    conf_thres: float,
    iou_thres: float,
) -> tuple[list[dict[str, float]], float]:
    padded, _scale, _pad = _letterbox(img_bgr, imgsz)
    inp = cv2.cvtColor(padded, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    inp = np.ascontiguousarray(np.transpose(inp, (2, 0, 1))[None], dtype=np.float32)
    input_name = session.get_inputs()[0].name
    t0 = time.perf_counter()
    output = session.run(None, {input_name: inp})[0]
    latency_ms = (time.perf_counter() - t0) * 1000.0
    if output.ndim != 3 or output.shape[0] != 1 or output.shape[1] < 5:
        raise ValueError(f"unsupported YOLO output shape: {output.shape}")
    preds = output[0].T
    scores = preds[:, 4] if preds.shape[1] == 5 else np.max(preds[:, 4:], axis=1)
    mask = np.isfinite(preds).all(axis=1) & (scores >= conf_thres) & (scores <= 1.0) & (preds[:, 2] > 0) & (preds[:, 3] > 0)
    preds = preds[mask]
    scores = scores[mask]
    if len(preds) == 0:
        return [], latency_ms
    x1 = preds[:, 0] - preds[:, 2] / 2.0
    y1 = preds[:, 1] - preds[:, 3] / 2.0
    boxes_cv = np.stack([x1, y1, preds[:, 2], preds[:, 3]], axis=1).tolist()
    indices = cv2.dnn.NMSBoxes(boxes_cv, scores.tolist(), conf_thres, iou_thres)
    if len(indices) == 0:
        return [], latency_ms
    flat = [int(i) for i in (indices.flatten() if hasattr(indices, "flatten") else indices)]
    return [{"conf": float(scores[i])} for i in flat], latency_ms


def _category_from_filename(name: str) -> str:
    lower = name.lower()
    for cat in ("wallet", "remote", "mouse", "power_bank", "bottle", "hand_near_face", "normal_no_phone"):
        if cat in lower:
            return cat
    return "uncategorized"


def evaluate_hard_negatives(
    model_path: Path,
    images_dir: Path,
    *,
    conf_thres: float = 0.40,
    iou_thres: float = 0.50,
    threads: int = 2,
    dataset_role: str = "auto",
) -> dict[str, Any]:
    resolved_dir = str(images_dir.resolve()).replace("\\", "/").lower()
    if dataset_role == "auto":
        effective_role = (
            "training_hard_negatives"
            if "phone_v2_stage2/hard_negatives/train" in resolved_dir
            else "independent_holdout"
        )
    else:
        effective_role = dataset_role
    generalization_allowed = effective_role == "independent_holdout"
    opts = ort.SessionOptions()
    opts.inter_op_num_threads = 1
    opts.intra_op_num_threads = threads
    session = ort.InferenceSession(str(model_path), sess_options=opts, providers=["CPUExecutionProvider"])
    in_shape = session.get_inputs()[0].shape
    imgsz = int(in_shape[2]) if len(in_shape) == 4 and isinstance(in_shape[2], int) else 640

    image_paths = sorted(p for p in images_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"})
    per_category: dict[str, dict[str, int]] = defaultdict(lambda: {"images": 0, "fp_images": 0, "fp_boxes": 0})
    latencies: list[float] = []
    fp_images = 0
    fp_boxes = 0

    for img_path in image_paths:
        img = cv2.imread(str(img_path))
        if img is None:
            continue
        cat = _category_from_filename(img_path.name)
        dets, lat_ms = _infer_single_class_yolo(session, img, imgsz, conf_thres, iou_thres)
        latencies.append(lat_ms)
        per_category[cat]["images"] += 1
        if dets:
            fp_images += 1
            fp_boxes += len(dets)
            per_category[cat]["fp_images"] += 1
            per_category[cat]["fp_boxes"] += len(dets)

    total = len(latencies)
    ordered = sorted(latencies)
    mean_ms = round(sum(ordered) / total, 2) if total else None
    p95_ms = round(ordered[min(total - 1, int(total * 0.95))], 2) if total else None
    return {
        "model": model_path.name,
        "dataset_role": effective_role,
        "generalization_claim_allowed": generalization_allowed,
        "warning": (
            "DO NOT use training hard-negative results to claim Stage 2 generalization; "
            "evaluate on an independent holdout negative set before promotion."
            if not generalization_allowed
            else None
        ),
        "input_size": imgsz,
        "conf_threshold": conf_thres,
        "iou_threshold": iou_thres,
        "total_negative_images": total,
        "false_positive_images": fp_images,
        "false_positive_rate": round(fp_images / total, 4) if total else None,
        "total_false_positive_boxes": fp_boxes,
        "mean_latency_ms": mean_ms,
        "p95_latency_ms": p95_ms,
        "by_category": {
            cat: {
                **stats,
                "fp_rate": round(stats["fp_images"] / stats["images"], 4) if stats["images"] else 0.0,
            }
            for cat, stats in sorted(per_category.items())
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, nargs="+", type=Path, help="One or more ONNX models to compare on identical negatives.")
    parser.add_argument("--negatives-dir", required=True, type=Path)
    parser.add_argument("--dataset-role", choices=("auto", "independent_holdout", "training_hard_negatives"), default="auto")
    parser.add_argument("--conf", type=float, default=0.40)
    parser.add_argument("--iou", type=float, default=0.50)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()
    if not args.negatives_dir.is_dir():
        print(json.dumps({"status": "MISSING_NEGATIVES_DIR", "dir": str(args.negatives_dir)}))
        return 2
    reports = []
    for model_path in args.model:
        if not model_path.is_file():
            reports.append({"status": "MISSING_MODEL", "model": str(model_path)})
            continue
        reports.append(
            evaluate_hard_negatives(
                model_path,
                args.negatives_dir,
                conf_thres=args.conf,
                iou_thres=args.iou,
                threads=args.threads,
                dataset_role=args.dataset_role,
            )
        )
    if len(reports) == 1:
        print(json.dumps(reports[0], indent=2))
        return 2 if reports[0].get("status") == "MISSING_MODEL" else 0
    print(json.dumps({"comparison": reports}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
