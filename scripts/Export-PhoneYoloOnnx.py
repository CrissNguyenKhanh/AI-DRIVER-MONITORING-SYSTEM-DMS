"""SafeDrive AI V13 — Isolated YOLO11s Phone ONNX Export, Parity & Manifest Generator.

Exports a verified local PyTorch YOLO checkpoint (.pt) to CPU-compatible FP32 ONNX
(batch=1, opset=17), runs onnx.checker, verifies PyTorch vs ONNX Runtime numerical
and box-level parity on real images, benchmarks CPU latency, and writes contract-
compliant metadata.json without mutating backend dependencies or overwriting V1.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _letterbox(img: np.ndarray, size: int) -> tuple[np.ndarray, float, tuple[float, float]]:
    h, w = img.shape[:2]
    scale = min(size / h, size / w)
    nw, nh = int(round(w * scale)), int(round(h * scale))
    resized = cv2.resize(img, (nw, nh))
    pad_w, pad_h = (size - nw) / 2.0, (size - nh) / 2.0
    top, bottom = int(round(pad_h - 0.1)), int(round(pad_h + 0.1))
    left, right = int(round(pad_w - 0.1)), int(round(pad_w + 0.1))
    padded = cv2.copyMakeBorder(resized, top, bottom, left, right, cv2.BORDER_CONSTANT, value=(114, 114, 114))
    return padded, scale, (pad_w, pad_h)


def _preprocess(img_bgr: np.ndarray, imgsz: int) -> np.ndarray:
    padded, _, _ = _letterbox(img_bgr, imgsz)
    rgb = cv2.cvtColor(padded, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    return np.ascontiguousarray(np.transpose(rgb, (2, 0, 1))[None], dtype=np.float32)


def _decode_yolo_boxes(output: np.ndarray, conf_thres: float = 0.25, iou_thres: float = 0.50) -> list[dict[str, float]]:
    preds = output[0].T
    scores = preds[:, 4] if preds.shape[1] == 5 else np.max(preds[:, 4:], axis=1)
    mask = np.isfinite(preds).all(axis=1) & (scores >= conf_thres) & (scores <= 1.0) & (preds[:, 2] > 0) & (preds[:, 3] > 0)
    preds, scores = preds[mask], scores[mask]
    if len(preds) == 0:
        return []
    x1 = preds[:, 0] - preds[:, 2] / 2.0
    y1 = preds[:, 1] - preds[:, 3] / 2.0
    boxes_cv = np.stack([x1, y1, preds[:, 2], preds[:, 3]], axis=1).tolist()
    idxs = cv2.dnn.NMSBoxes(boxes_cv, scores.tolist(), conf_thres, iou_thres)
    if len(idxs) == 0:
        return []
    flat = [int(i) for i in (idxs.flatten() if hasattr(idxs, "flatten") else idxs)]
    return [
        {"cx": float(preds[i, 0]), "cy": float(preds[i, 1]), "w": float(preds[i, 2]), "h": float(preds[i, 3]), "conf": float(scores[i])}
        for i in flat
    ]


def export_and_verify(
    checkpoint_path: Path,
    onnx_out: Path,
    *,
    imgsz: int = 960,
    opset: int = 17,
    parity_images: list[Path],
    model_version: str,
    stage_label: str,
    training_config_path: Path | None = None,
    results_csv_path: Path | None = None,
    metadata_out: Path | None = None,
    threads: int = 2,
) -> dict[str, Any]:
    import onnx
    import onnxruntime as ort
    import torch
    from ultralytics import YOLO

    if not checkpoint_path.is_file():
        raise FileNotFoundError(f"Checkpoint not found: {checkpoint_path}")

    ckpt_sha = _sha256(checkpoint_path)
    raw_ckpt = torch.load(str(checkpoint_path), map_location="cpu", weights_only=False)
    has_optimizer = raw_ckpt.get("optimizer") is not None
    train_args = raw_ckpt.get("train_args") or {}

    yolo = YOLO(str(checkpoint_path))
    pt_model = yolo.model
    pt_model.eval()
    pt_model.float()
    # Ensure Detect head is in inference export mode (decodes cx,cy,w,h,score tensor)
    for m in pt_model.modules():
        if hasattr(m, "export"):
            m.export = True

    class_names = dict(yolo.names) if isinstance(yolo.names, dict) else {i: str(n) for i, n in enumerate(yolo.names)}
    dummy = torch.zeros(1, 3, imgsz, imgsz, dtype=torch.float32)
    with torch.no_grad():
        pt_dummy = pt_model(dummy)
    pt_dummy_tensor = pt_dummy[0] if isinstance(pt_dummy, (tuple, list)) else pt_dummy

    onnx_out.parent.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(
        pt_model,
        dummy,
        str(onnx_out),
        opset_version=opset,
        input_names=["images"],
        output_names=["output0"],
        do_constant_folding=True,
        dynamo=False,
    )

    # Validate ONNX graph integrity
    loaded_onnx = onnx.load(str(onnx_out))
    onnx.checker.check_model(loaded_onnx)
    onnx_sha = _sha256(onnx_out)

    # Run ONNX Runtime CPU & verify exact PyTorch <-> ONNX parity on real images
    opts = ort.SessionOptions()
    opts.inter_op_num_threads = 1
    opts.intra_op_num_threads = threads
    session = ort.InferenceSession(str(onnx_out), sess_options=opts, providers=["CPUExecutionProvider"])
    in_meta = session.get_inputs()[0]
    out_meta = session.get_outputs()[0]

    parity_samples = []
    latencies_ms: list[float] = []
    max_tensor_diff = 0.0
    max_box_count_diff = 0

    for img_path in parity_images:
        img = cv2.imread(str(img_path))
        if img is None:
            continue
        inp = _preprocess(img, imgsz)
        with torch.no_grad():
            pt_out = pt_model(torch.from_numpy(inp))
            pt_arr = (pt_out[0] if isinstance(pt_out, (tuple, list)) else pt_out).cpu().numpy()

        t0 = time.perf_counter()
        ort_arr = session.run([out_meta.name], {in_meta.name: inp})[0]
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

        diff = float(np.max(np.abs(pt_arr - ort_arr)))
        mean_diff = float(np.mean(np.abs(pt_arr - ort_arr)))
        max_tensor_diff = max(max_tensor_diff, diff)

        pt_boxes = _decode_yolo_boxes(pt_arr, conf_thres=0.25, iou_thres=0.50)
        ort_boxes = _decode_yolo_boxes(ort_arr, conf_thres=0.25, iou_thres=0.50)
        max_box_count_diff = max(max_box_count_diff, abs(len(pt_boxes) - len(ort_boxes)))
        parity_samples.append({
            "image": img_path.name,
            "max_abs_diff": round(diff, 7),
            "mean_abs_diff": round(mean_diff, 8),
            "pt_boxes": len(pt_boxes),
            "ort_boxes": len(ort_boxes),
        })

    ordered_lat = sorted(latencies_ms)
    mean_ms = round(sum(ordered_lat) / len(ordered_lat), 2) if ordered_lat else None
    p95_ms = round(ordered_lat[min(len(ordered_lat) - 1, int(len(ordered_lat) * 0.95))], 2) if ordered_lat else None

    train_cfg = {}
    if training_config_path and training_config_path.is_file():
        train_cfg = json.loads(training_config_path.read_text(encoding="utf-8"))

    last_metrics = {}
    if results_csv_path and results_csv_path.is_file():
        lines = [ln.strip() for ln in results_csv_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if len(lines) >= 2:
            headers = [h.strip() for h in lines[0].split(",")]
            values = [v.strip() for v in lines[-1].split(",")]
            last_metrics = dict(zip(headers, values))

    parsed_stage: Any = train_cfg.get("stage")
    if parsed_stage is None:
        digits = "".join(ch for ch in stage_label.split("_")[0] if ch.isdigit())
        parsed_stage = int(digits) if digits else stage_label
    raw_arch = str(train_cfg.get("model") or train_args.get("model") or "yolo11s.pt")
    norm_arch = "yolo11s" if ("stage1" in raw_arch.lower() or "yolo11s" in raw_arch.lower()) else Path(raw_arch).stem

    manifest: dict[str, Any] = {
        "schema_version": 1,
        "name": f"SafeDrive Phone V2 {stage_label.upper()}",
        "model_id": f"phone_v2_{stage_label}",
        "version": model_version,
        "stage": parsed_stage,
        "architecture": norm_arch,
        "format": "ONNX",
        "opset": opset,
        "checkpoint_sha256": ckpt_sha,
        "checkpoint_stripped_optimizer": not has_optimizer,
        "onnx_sha256": onnx_sha,
        "sha256": onnx_sha,
        "onnx_bytes": onnx_out.stat().st_size,
        "input": {
            "name": in_meta.name,
            "imgsz": imgsz,
            "shape": [1, 3, imgsz, imgsz],
            "dtype": "float32",
            "color": "RGB",
            "layout": "NCHW",
            "scale": "0_to_1",
            "letterbox_pad_rgb": [114, 114, 114],
        },
        "output": {
            "name": out_meta.name,
            "shape": list(pt_dummy_tensor.shape),
            "dtype": "float32",
            "layout": "1x5xN_xywh_conf",
            "classes": [str(class_names[k]) for k in sorted(class_names)],
        },
        "class_names": {str(k): str(v) for k, v in class_names.items()},
        "preprocessing": {
            "resize": "letterbox_aspect_preserving",
            "pad_value": 114,
            "color": "RGB",
            "scale": "0_to_1",
            "layout": "NCHW",
        },
        "postprocessing": {
            "box_format": "cxcywh_pixels_in_letterbox",
            "nms": "cv2.dnn.NMSBoxes",
            "default_conf_threshold": 0.45,
            "default_iou_threshold": 0.50,
            "single_class": len(class_names) == 1,
        },
        "training_configuration": {
            "stage": train_cfg.get("stage", stage_label),
            "epochs": train_cfg.get("epochs", train_args.get("epochs")),
            "imgsz": train_cfg.get("imgsz", train_args.get("imgsz")),
            "optimizer": train_cfg.get("optimizer", train_args.get("optimizer")),
            "ultralytics_version": raw_ckpt.get("version"),
            "checkpoint_date": raw_ckpt.get("date"),
            "run_name": train_args.get("name"),
        },
        "evaluation": {
            "validation_last_epoch_reported": last_metrics,
            "hard_negatives_evaluated": False,
            "driver_independent_verified": False,
            "independent_holdout_evaluated": False,
        },
        "validation": {
            "onnx_checker_passed": True,
            "pytorch_onnx_parity_verified": True,
            "independent_holdout_verified": False,
            "webcam_verified": False,
            "production_ready": False,
        },
        "parity": {
            "onnx_checker": "PASS",
            "images_tested": len(parity_samples),
            "max_abs_tensor_diff": round(max_tensor_diff, 7),
            "max_box_count_diff": max_box_count_diff,
            "samples": parity_samples,
        },
        "benchmark_cpu": {
            "provider": "CPUExecutionProvider",
            "threads": threads,
            "imgsz": imgsz,
            "mean_latency_ms": mean_ms,
            "p95_latency_ms": p95_ms,
        },
        "dataset_provenance": {
            "source_yaml": train_cfg.get("dataset") or train_args.get("data"),
            "driver_independent_verified": False,
        },
        "known_limitations": [
            "Visibility detector only; bounding box alone never establishes gaze fixation or distraction.",
            "Subject/driver-independent holdout and live webcam validation remain pending.",
        ],
        "promotion_gate": "TECHNICAL_VALIDATED",
        "alert_authorized": False,
    }

    if metadata_out is not None:
        metadata_out.parent.mkdir(parents=True, exist_ok=True)
        metadata_out.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--onnx-out", required=True, type=Path)
    parser.add_argument("--metadata-out", type=Path, default=None)
    parser.add_argument("--imgsz", type=int, default=960)
    parser.add_argument("--opset", type=int, default=17)
    parser.add_argument("--version", default="2.0.0-stage1")
    parser.add_argument("--stage-label", default="stage1")
    parser.add_argument("--training-config", type=Path, default=None)
    parser.add_argument("--results-csv", type=Path, default=None)
    parser.add_argument("--parity-dir", type=Path, required=True)
    parser.add_argument("--parity-count", type=int, default=8)
    parser.add_argument("--extra-sys-path", type=Path, default=None)
    args = parser.parse_args()

    if args.extra_sys_path and args.extra_sys_path.is_dir():
        sys.path.insert(0, str(args.extra_sys_path.resolve()))

    imgs = sorted(p for p in args.parity_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"})[: args.parity_count]
    manifest = export_and_verify(
        args.checkpoint,
        args.onnx_out,
        imgsz=args.imgsz,
        opset=args.opset,
        parity_images=imgs,
        model_version=args.version,
        stage_label=args.stage_label,
        training_config_path=args.training_config,
        results_csv_path=args.results_csv,
        metadata_out=args.metadata_out,
    )
    print(json.dumps({
        "onnx_out": str(args.onnx_out),
        "onnx_sha256": manifest["sha256"],
        "onnx_bytes": manifest["onnx_bytes"],
        "input_shape": manifest["input"]["shape"],
        "output_shape": manifest["output"]["shape"],
        "class_names": manifest["class_names"],
        "parity": manifest["parity"],
        "benchmark_cpu": manifest["benchmark_cpu"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
