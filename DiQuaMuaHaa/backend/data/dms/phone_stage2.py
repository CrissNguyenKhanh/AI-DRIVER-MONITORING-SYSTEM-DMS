"""Phone V2 Stage 1 / Stage 2 ONNX adapter, manifest validation, provenance guard & model selection.

Guarantees:
- Never auto-loads raw PyTorch `.pt` checkpoints in runtime.
- Verifies manifest contract, class mapping, and pinned ONNX SHA-256 before loading.
- Detects and rejects Stage 1 checkpoint duplicates placed into Phone_V2_Stage2.
- Provides bounded CPU ONNX inference (letterbox + RGB + NMS + un-letterbox to [0, 1])
  with warmup, latency telemetry, and clean fallback to Phone YOLO V1 ONNX.
- Visibility-only: NEVER authorizes official safety alerts directly.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import threading
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np


KNOWN_STAGE1_CHECKPOINT_SHA256 = (
    "67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d"
)
KNOWN_STAGE1_ONNX_SHA256 = (
    "e90360d5cbb87bf592f33f3182ed9b25529abdb8c6a93928d3008a8907172f03"
)
KNOWN_STAGE2_CHECKPOINT_SHA256 = (
    "15af4440dd2cd307fd3e10a6eb5b442b5bb1663574df8d35e3ea78c5744ba5d7"
)
KNOWN_STAGE2_ONNX_SHA256 = (
    "7481aca36d0071b4e98913fa656b01326ba2b866434f7e91dd6f59a26f89f061"
)

PHONE_STAGE2_MANIFEST_SCHEMA = {
    "required_keys": (
        "name",
        "version",
        "stage",
        "architecture",
        "format",
        "input",
        "output",
        "onnx_sha256",
        "evaluation",
        "validation",
    ),
    "allowed_formats": ("ONNX",),
    "required_class_zero_labels": ("phone", "cell phone", "mobile phone"),
}


class PhoneStage2ContractError(ValueError):
    pass


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_stage2_manifest(
    manifest: dict[str, Any],
    pinned_sha256: str | None = None,
    *,
    expected_stage: int | None = 2,
) -> dict[str, Any]:
    if not isinstance(manifest, dict):
        raise PhoneStage2ContractError("manifest must be a JSON object")
    missing = [k for k in PHONE_STAGE2_MANIFEST_SCHEMA["required_keys"] if k not in manifest]
    if missing:
        raise PhoneStage2ContractError(f"manifest missing required keys: {', '.join(missing)}")
    if str(manifest.get("format", "")).upper() != "ONNX":
        raise PhoneStage2ContractError("Phone V2 runtime requires ONNX format; untrusted .pt is rejected")
    if expected_stage is not None and manifest.get("stage") != expected_stage:
        raise PhoneStage2ContractError(
            f"manifest stage mismatch: expected {expected_stage}, got {manifest.get('stage')}"
        )
    ckpt_sha = str(manifest.get("checkpoint_sha256") or "").strip().lower()
    if expected_stage == 2 and ckpt_sha == KNOWN_STAGE1_CHECKPOINT_SHA256:
        raise PhoneStage2ContractError("stage2_checkpoint_matches_stage1_duplicate")
    sha = str(manifest.get("onnx_sha256") or "").strip().lower()
    if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
        raise PhoneStage2ContractError("invalid onnx_sha256 in manifest")
    if pinned_sha256:
        pin = pinned_sha256.strip().lower()
        if pin != sha:
            raise PhoneStage2ContractError("pinned PHONE_V2 SHA-256 disagrees with manifest")
    inp = manifest.get("input") or {}
    out = manifest.get("output") or {}
    imgsz = inp.get("imgsz")
    if not isinstance(imgsz, int) or not 320 <= imgsz <= 1280:
        raise PhoneStage2ContractError("input.imgsz must be an integer between 320 and 1280")
    classes = out.get("classes")
    if (
        not isinstance(classes, list)
        or len(classes) != 1
        or str(classes[0]).strip().lower() not in PHONE_STAGE2_MANIFEST_SCHEMA["required_class_zero_labels"]
    ):
        raise PhoneStage2ContractError("output.classes must contain exactly one verified phone label")
    return {
        "name": str(manifest["name"]),
        "version": str(manifest["version"]),
        "stage": manifest["stage"],
        "architecture": str(manifest["architecture"]),
        "imgsz": imgsz,
        "onnx_sha256": sha,
        "checkpoint_sha256": ckpt_sha or None,
        "class_label": str(classes[0]),
        "hard_negatives_evaluated": bool((manifest.get("evaluation") or {}).get("hard_negatives_evaluated", False)),
        "production_ready": bool((manifest.get("validation") or {}).get("production_ready", False)),
    }


@dataclass
class PhoneStage2Adapter:
    """Drop-in ONNX adapter for Phone V2 (Stage 2 or Stage 1); fails closed on contract/provenance errors."""

    stage2_dir: Path
    pinned_sha256: str | None = None
    enabled: bool = False
    model_filename: str = "phone_v2_stage2.onnx"
    model_id: str = "phone_v2_stage2"
    expected_stage: int = 2

    def __post_init__(self) -> None:
        self._session: Any = None
        self._manifest: dict[str, Any] | None = None
        self._error: str | None = None
        self._warmed_up: bool = False
        self._lock = threading.Lock()
        self._latencies_ms: deque[float] = deque(maxlen=120)
        self._last_inference_ms: int | None = None
        self._inference_count: int = 0
        self._error_count: int = 0

    @property
    def model_path(self) -> Path:
        return self.stage2_dir / "models" / self.model_filename

    @property
    def metadata_path(self) -> Path:
        return self.stage2_dir / "models" / "metadata.json"

    @property
    def best_pt_path(self) -> Path:
        return self.stage2_dir / "models" / "best.pt"

    @property
    def hard_negatives_dir(self) -> Path:
        return self.stage2_dir / "hard_negatives" / "train"

    def provenance_check(self) -> dict[str, Any]:
        """Inspect local best.pt hash without deserializing to flag Stage 1 duplicates."""
        pt_exists = self.best_pt_path.is_file()
        pt_sha = _sha256(self.best_pt_path) if pt_exists else None
        duplicate = bool(
            self.expected_stage == 2 and pt_sha == KNOWN_STAGE1_CHECKPOINT_SHA256
        )
        return {
            "checkpoint_present": pt_exists,
            "checkpoint_sha256": pt_sha,
            "stage1_duplicate_detected": duplicate,
        }

    def status(self) -> dict[str, Any]:
        hn_images = self.hard_negatives_dir / "images"
        hn_count = len(list(hn_images.glob("*.*"))) if hn_images.is_dir() else 0
        artifact_present = self.model_path.is_file()
        metadata_present = self.metadata_path.is_file()
        prov = self.provenance_check()
        if not artifact_present:
            load_status = "MISSING"
            reason = (
                "stage2_checkpoint_matches_stage1_duplicate"
                if prov["stage1_duplicate_detected"]
                else "stage2_onnx_not_exported_yet"
            )
        elif not self.enabled:
            load_status = "DISABLED"
            reason = "feature_flag_off"
        elif self._error:
            load_status = "ERROR"
            reason = self._error
        elif self._session is not None:
            load_status = "SHADOW"
            reason = "ok"
        else:
            load_status = "UNVERIFIED"
            reason = "not_loaded"
        ordered = sorted(self._latencies_ms)
        mean_ms = round(sum(ordered) / len(ordered), 2) if ordered else None
        p95_ms = round(ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))], 2) if ordered else None
        return {
            "model_id": self.model_id,
            "stage": self.expected_stage,
            "enabled": self.enabled,
            "artifact_present": artifact_present,
            "metadata_present": metadata_present,
            "hard_negative_images_present": hn_count,
            "load_status": load_status,
            "reason": reason,
            "loaded": self._session is not None,
            "warmed_up": self._warmed_up,
            "inference_count": self._inference_count,
            "error_count": self._error_count,
            "last_inference_time_ms": self._last_inference_ms,
            "mean_latency_ms": mean_ms,
            "p95_latency_ms": p95_ms,
            "provenance": prov,
            "manifest": self._manifest,
            "fallback": "phone_yolo_v1_onnx",
            "alert_authorized": False,
        }

    def load(self, *, warmup: bool = False) -> Any:
        with self._lock:
            if self._session is not None:
                return self._session
            if not self.enabled:
                self._error = "feature_flag_off"
                raise PhoneStage2ContractError(f"{self.model_id} feature flag is off")
            if not self.model_path.is_file() or not self.metadata_path.is_file():
                self._error = "stage2_artifact_or_metadata_missing"
                raise PhoneStage2ContractError(self._error)
            try:
                raw_manifest = json.loads(self.metadata_path.read_text(encoding="utf-8"))
                parsed = validate_stage2_manifest(
                    raw_manifest,
                    self.pinned_sha256,
                    expected_stage=self.expected_stage,
                )
                actual = _sha256(self.model_path)
                if actual != parsed["onnx_sha256"]:
                    raise PhoneStage2ContractError("stage2_onnx_sha256_mismatch")
                import onnxruntime as ort

                opts = ort.SessionOptions()
                opts.inter_op_num_threads = 1
                opts.intra_op_num_threads = max(1, min(2, (os.cpu_count() or 1) // 2))
                session = ort.InferenceSession(
                    str(self.model_path),
                    sess_options=opts,
                    providers=["CPUExecutionProvider"],
                )
                inputs, outputs = session.get_inputs(), session.get_outputs()
                if len(inputs) != 1 or len(outputs) != 1:
                    raise PhoneStage2ContractError("ONNX expects single input and output")
                if inputs[0].type != "tensor(float)" or len(inputs[0].shape) != 4:
                    raise PhoneStage2ContractError("ONNX input shape mismatch")
                if int(inputs[0].shape[2]) != parsed["imgsz"] or int(inputs[0].shape[3]) != parsed["imgsz"]:
                    raise PhoneStage2ContractError("ONNX input spatial size disagrees with manifest imgsz")
                self._session = session
                self._manifest = parsed
                self._error = None
                if warmup:
                    sz = parsed["imgsz"]
                    dummy = np.zeros((1, 3, sz, sz), dtype=np.float32)
                    session.run([outputs[0].name], {inputs[0].name: dummy})
                    self._warmed_up = True
                return session
            except Exception as exc:
                self._session = None
                self._warmed_up = False
                self._error = str(exc)
                self._error_count += 1
                raise

    def infer_bgr(
        self,
        img_bgr: np.ndarray,
        *,
        conf_thres: float = 0.45,
        iou_thres: float = 0.50,
    ) -> tuple[list[dict[str, Any]], float]:
        """Run one bounded CPU ONNX phone detection and return normalized [0, 1] xywh boxes + latency ms."""
        import cv2

        if img_bgr is None or img_bgr.ndim != 3 or img_bgr.shape[0] < 16 or img_bgr.shape[1] < 16:
            raise PhoneStage2ContractError("invalid input frame")
        session = self.load(warmup=False)
        manifest = self._manifest or {}
        imgsz = int(manifest.get("imgsz") or session.get_inputs()[0].shape[2])
        h0, w0 = img_bgr.shape[:2]
        scale = min(imgsz / h0, imgsz / w0)
        nw, nh = int(round(w0 * scale)), int(round(h0 * scale))
        resized = cv2.resize(img_bgr, (nw, nh))
        pad_w = (imgsz - nw) / 2.0
        pad_h = (imgsz - nh) / 2.0
        top, bottom = int(round(pad_h - 0.1)), int(round(pad_h + 0.1))
        left, right = int(round(pad_w - 0.1)), int(round(pad_w + 0.1))
        padded = cv2.copyMakeBorder(resized, top, bottom, left, right, cv2.BORDER_CONSTANT, value=(114, 114, 114))
        rgb = cv2.cvtColor(padded, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        inp = np.ascontiguousarray(np.transpose(rgb, (2, 0, 1))[None], dtype=np.float32)

        in_name = session.get_inputs()[0].name
        out_name = session.get_outputs()[0].name
        with self._lock:
            started = time.perf_counter()
            raw_out = session.run([out_name], {in_name: inp})[0]
            latency_ms = (time.perf_counter() - started) * 1000.0
            self._warmed_up = True
            self._inference_count += 1
            self._last_inference_ms = int(time.time() * 1000)
            self._latencies_ms.append(latency_ms)

        if raw_out.ndim != 3 or raw_out.shape[0] != 1 or raw_out.shape[1] < 5:
            self._error_count += 1
            raise PhoneStage2ContractError(f"unsupported YOLO output shape: {raw_out.shape}")

        preds = raw_out[0].T
        scores = preds[:, 4] if preds.shape[1] == 5 else np.max(preds[:, 4:], axis=1)
        valid_mask = (
            np.isfinite(preds).all(axis=1)
            & (scores >= conf_thres)
            & (scores <= 1.0)
            & (preds[:, 2] > 0)
            & (preds[:, 3] > 0)
        )
        preds = preds[valid_mask]
        scores = scores[valid_mask]
        if len(preds) == 0:
            return [], round(latency_ms, 2)

        x1 = preds[:, 0] - preds[:, 2] / 2.0
        y1 = preds[:, 1] - preds[:, 3] / 2.0
        boxes_cv = np.stack([x1, y1, preds[:, 2], preds[:, 3]], axis=1).tolist()
        indices = cv2.dnn.NMSBoxes(boxes_cv, scores.tolist(), conf_thres, iou_thres)
        if len(indices) == 0:
            return [], round(latency_ms, 2)
        flat = [int(i) for i in (indices.flatten() if hasattr(indices, "flatten") else indices)]

        boxes_out: list[dict[str, Any]] = []
        for idx in flat:
            bx1 = max(0.0, min(w0, (float(x1[idx]) - pad_w) / scale)) / w0
            by1 = max(0.0, min(h0, (float(y1[idx]) - pad_h) / scale)) / h0
            bx2 = max(0.0, min(w0, (float(x1[idx] + preds[idx, 2]) - pad_w) / scale)) / w0
            by2 = max(0.0, min(h0, (float(y1[idx] + preds[idx, 3]) - pad_h) / scale)) / h0
            bw, bh = bx2 - bx1, by2 - by1
            if bw <= 0.0 or bh <= 0.0 or not all(math.isfinite(v) for v in (bx1, by1, bw, bh)):
                continue
            boxes_out.append({
                "label": "phone",
                "x": round(bx1 + bw * 0.5, 5),
                "y": round(by1 + bh * 0.5, 5),
                "w": round(bw, 5),
                "h": round(bh, 5),
                "prob": round(float(scores[idx]), 5),
            })
        return boxes_out, round(latency_ms, 2)


def select_active_phone_model(
    *,
    v1_available: bool,
    stage2_adapter: PhoneStage2Adapter | None = None,
    stage1_adapter: PhoneStage2Adapter | None = None,
    requested: str | None = None,
) -> dict[str, Any]:
    """Choose runtime phone model cleanly; raw Stage 1 .pt is never auto-selected."""
    choice = (requested or os.getenv("DMS_PHONE_MODEL_SELECT", "v1_onnx")).strip().lower()
    if choice == "v2_stage1":
        if stage1_adapter is not None:
            st1 = stage1_adapter.status()
            if st1["enabled"] and st1["artifact_present"] and st1["loaded"]:
                return {
                    "selected": "v2_stage1_onnx",
                    "requested": choice,
                    "fallback_used": False,
                    "reason": "stage1_onnx_shadow_active",
                }
        return {
            "selected": "v1_onnx" if v1_available else "UNAVAILABLE",
            "requested": choice,
            "fallback_used": True,
            "reason": "stage1_pt_not_authorized_for_runtime" if stage1_adapter is None else stage1_adapter.status()["reason"],
        }
    if choice in {"v2_stage2", "auto"} and stage2_adapter is not None:
        st = stage2_adapter.status()
        if st["enabled"] and st["artifact_present"] and st["loaded"]:
            return {
                "selected": "v2_stage2",
                "requested": choice,
                "fallback_used": False,
                "reason": "stage2_shadow_active",
            }
        if choice == "v2_stage2":
            return {
                "selected": "v1_onnx" if v1_available else "UNAVAILABLE",
                "requested": choice,
                "fallback_used": True,
                "reason": st["reason"],
            }
    return {
        "selected": "v1_onnx" if v1_available else "UNAVAILABLE",
        "requested": choice,
        "fallback_used": False,
        "reason": "ok" if v1_available else "v1_onnx_unavailable",
    }
