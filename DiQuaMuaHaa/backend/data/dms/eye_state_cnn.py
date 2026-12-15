"""Optional, fail-closed Eye State ONNX evidence. Never owns DMS alerts."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

import numpy as np
from PIL import Image, UnidentifiedImageError

from .eye_metrics import LEFT_EYE_INDICES, RIGHT_EYE_INDICES, Point3D


class ModelContractError(ValueError):
    pass


def _mapping(metadata: Mapping[str, Any]) -> dict[str, int]:
    output = metadata.get("output", {})
    if not isinstance(output, dict):
        raise ModelContractError("output metadata missing")
    value = output.get("class_to_idx", metadata.get("class_to_idx", metadata.get("class_mapping")))
    if value is None and isinstance(metadata.get("classes"), list):
        value = {name: index for index, name in enumerate(metadata["classes"])}
    if not isinstance(value, dict):
        raise ModelContractError("metadata class mapping missing")
    try:
        result = {str(key).lower(): int(index) for key, index in value.items()}
    except (TypeError, ValueError) as exc:
        raise ModelContractError("invalid class mapping") from exc
    if result != {"closed": 0, "open": 1}:
        raise ModelContractError("expected Closed=0 and Open=1")
    return result


def _normalization(metadata: Mapping[str, Any]) -> tuple[np.ndarray, np.ndarray]:
    preprocess = metadata.get("input", metadata.get("preprocessing", metadata.get("preprocess", metadata)))
    if not isinstance(preprocess, dict):
        raise ModelContractError("preprocessing metadata missing")
    normalize = preprocess.get("normalize", preprocess.get("normalization", preprocess))
    if not isinstance(normalize, dict):
        raise ModelContractError("normalization metadata missing")
    mean, std = normalize.get("mean"), normalize.get("std")
    if not isinstance(mean, (list, tuple)) or not isinstance(std, (list, tuple)):
        raise ModelContractError("normalization mean/std missing")
    try:
        mean_array = np.asarray(mean, dtype=np.float32)
        std_array = np.asarray(std, dtype=np.float32)
    except (TypeError, ValueError) as exc:
        raise ModelContractError("invalid normalization") from exc
    if (mean_array.shape != (3,) or std_array.shape != (3,)
            or not np.isfinite(mean_array).all() or not np.isfinite(std_array).all()
            or np.any(std_array <= 0)):
        raise ModelContractError("normalization must have three finite RGB channels")
    return mean_array, std_array


def _validate_metadata_contract(metadata: Mapping[str, Any]) -> None:
    source = metadata.get("input")
    output = metadata.get("output")
    if not isinstance(source, dict) or not isinstance(output, dict):
        raise ModelContractError("input/output metadata missing")
    expected = {"name": "image", "width": 96, "height": 96, "channels": 3,
                "color": "RGB", "layout": "NCHW", "dtype": "float32",
                "resize_mode": "aspect_ratio_pad", "resampling": "LANCZOS",
                "padding_color": [0, 0, 0], "scale": "0_to_1"}
    if any(source.get(key) != value for key, value in expected.items()):
        raise ModelContractError("unsupported input preprocessing contract")
    if output.get("name") != "logits" or output.get("activation") != "softmax":
        raise ModelContractError("unsupported logits output contract")


def _expected_hash(metadata: Mapping[str, Any], pinned_sha256: str | None) -> str:
    hashes = metadata.get("sha256", metadata.get("onnx_sha256"))
    if isinstance(hashes, dict):
        hashes = hashes.get("eye_state_v1.onnx", hashes.get("onnx"))
    expected = (pinned_sha256 or hashes or "").lower().strip()
    if len(expected) != 64 or any(char not in "0123456789abcdef" for char in expected):
        raise ModelContractError("trusted ONNX SHA-256 pin is required")
    if hashes and str(hashes).lower().strip() != expected:
        raise ModelContractError("metadata and pinned ONNX SHA-256 disagree")
    return expected


def letterbox_rgb(image: Image.Image, mean: np.ndarray, std: np.ndarray) -> np.ndarray:
    """RGB, aspect-preserving LANCZOS resize, black pad, float32 NCHW."""
    image = image.convert("RGB")
    if min(image.size) < 2:
        raise ModelContractError("eye crop too small")
    scale = min(96 / image.width, 96 / image.height)
    size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
    resized = image.resize(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (96, 96), (0, 0, 0))
    canvas.paste(resized, ((96 - size[0]) // 2, (96 - size[1]) // 2))
    values = np.asarray(canvas, dtype=np.float32) / np.float32(255.0)
    normalized = (values - np.asarray(mean, dtype=np.float32)) / np.asarray(std, dtype=np.float32)
    return np.ascontiguousarray(normalized.transpose(2, 0, 1)[None], dtype=np.float32)


def eye_boxes(points: Mapping[int, Point3D], width: int, height: int) -> dict[str, tuple[int, int, int, int] | None]:
    """Return pixel boxes with margin around FaceMesh six-point eyes."""
    boxes = {}
    for side, indices in (("left", LEFT_EYE_INDICES), ("right", RIGHT_EYE_INDICES)):
        try:
            xy = [(float(points[index][0]) * width, float(points[index][1]) * height)
                  for index in indices]
            if not all(math.isfinite(v) for pair in xy for v in pair):
                raise ValueError
            xs, ys = zip(*xy)
            span_x, span_y = max(xs) - min(xs), max(ys) - min(ys)
            if span_x < 12 or span_y < 2 or span_x > width * 0.45:
                raise ValueError
            mx, my = span_x * 0.30, max(span_y * 0.8, span_x * 0.18)
            box = (max(0, math.floor(min(xs) - mx)), max(0, math.floor(min(ys) - my)),
                   min(width, math.ceil(max(xs) + mx)), min(height, math.ceil(max(ys) + my)))
            if box[2] - box[0] < 16 or box[3] - box[1] < 8:
                raise ValueError
            boxes[side] = box
        except (KeyError, TypeError, ValueError, OverflowError):
            boxes[side] = None
    return boxes


def decode_eye_crop(raw: str) -> Image.Image:
    if not isinstance(raw, str) or len(raw) > 100_000:
        raise ModelContractError("invalid eye crop")
    encoded = raw.split(",", 1)[-1] if raw.startswith("data:image/") else raw
    try:
        data = base64.b64decode(encoded, validate=True)
        with Image.open(io.BytesIO(data)) as source:
            if source.format not in {"PNG", "JPEG"} or source.width > 512 or source.height > 512:
                raise ModelContractError("unsupported eye crop")
            if source.width < 16 or source.height < 8:
                raise ModelContractError("eye crop too small")
            return source.convert("RGB")
    except (ValueError, UnidentifiedImageError, OSError) as exc:
        raise ModelContractError("invalid eye crop encoding") from exc


def crop_quality(image: Image.Image) -> str | None:
    gray = np.asarray(image.convert("L"), dtype=np.float32)
    if gray.mean() < 18:
        return "LOW_LIGHT"
    if gray.std() < 9:
        return "LOW_CONTRAST"
    if image.width < 24 or image.height < 12:
        return "LOW_RESOLUTION"
    return None


@dataclass
class EyeStateModel:
    session: Any
    input_name: str
    output_name: str
    mean: np.ndarray
    std: np.ndarray
    sha256: str
    version: str = "unknown"

    @classmethod
    def load(cls, model_path: Path, metadata_path: Path, *, pinned_sha256: str | None = None):
        if not model_path.is_file() or not metadata_path.is_file():
            raise ModelContractError("model or metadata missing")
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        if not isinstance(metadata, dict):
            raise ModelContractError("invalid metadata")
        _validate_metadata_contract(metadata)
        _mapping(metadata)
        mean, std = _normalization(metadata)
        expected = _expected_hash(metadata, pinned_sha256)
        actual = hashlib.sha256(model_path.read_bytes()).hexdigest()
        if actual != expected:
            raise ModelContractError("ONNX SHA-256 mismatch")
        import onnxruntime as ort  # optional dependency; never needed while disabled
        session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
        inputs, outputs = session.get_inputs(), session.get_outputs()
        if len(inputs) != 1 or len(outputs) != 1:
            raise ModelContractError("expected one input and one logits output")
        input_shape, output_shape = inputs[0].shape, outputs[0].shape
        if (inputs[0].name != metadata["input"]["name"]
                or outputs[0].name != metadata["output"]["name"]
                or inputs[0].type != "tensor(float)" or len(input_shape) != 4
                or input_shape[1:] != [3, 96, 96] or len(output_shape) != 2
                or output_shape[1] != 2):
            raise ModelContractError("ONNX tensor contract mismatch")
        return cls(session, inputs[0].name, outputs[0].name, mean, std, actual,
                   str(metadata.get("version") or "unknown"))

    def predict(self, image: Image.Image) -> dict[str, Any]:
        quality = crop_quality(image)
        if quality:
            return {"state": "UNKNOWN", "reason": quality, "closed_probability": None,
                    "open_probability": None, "inference_ms": None}
        tensor = letterbox_rgb(image, self.mean, self.std)
        started = time.perf_counter()
        logits = np.asarray(self.session.run([self.output_name], {self.input_name: tensor})[0])
        latency = (time.perf_counter() - started) * 1000
        if logits.shape != (1, 2) or not np.isfinite(logits).all():
            raise ModelContractError("invalid logits")
        scores = np.exp(logits[0] - np.max(logits[0]))
        scores /= scores.sum()
        closed, opened = map(float, scores)
        return {"state": "CLOSED" if closed >= opened else "OPEN",
                "reason": None, "closed_probability": round(closed, 5),
                "open_probability": round(opened, 5), "inference_ms": round(latency, 3)}


class HybridEyeEvidence:
    """Diagnostic bilateral CNN/EAR agreement; never changes the alert engine."""

    def __init__(self, min_confidence: float = 0.8, sustained_seconds: float = 2.0,
                 max_gap_seconds: float = 0.75):
        self.min_confidence = min_confidence
        self.sustained_seconds = sustained_seconds
        self.max_gap_seconds = max_gap_seconds
        self.last_at: float | None = None
        self.closed_since: float | None = None

    def update(self, at: float, left: Mapping[str, Any], right: Mapping[str, Any],
               ear_state: str, calibrated: bool) -> dict[str, Any]:
        if not math.isfinite(at):
            self.last_at = None
            self.closed_since = None
            return {"state": "UNKNOWN", "reason": "INVALID_TIMESTAMP",
                    "closed_duration_seconds": 0.0, "candidate_sustained": False,
                    "alert_authorized": False}
        if self.last_at is not None and at <= self.last_at:
            self.closed_since = None
            return {"state": "UNKNOWN", "reason": "STALE_TIMESTAMP",
                    "closed_duration_seconds": 0.0, "candidate_sustained": False,
                    "alert_authorized": False}
        if self.last_at is not None and at - self.last_at > self.max_gap_seconds:
            self.closed_since = None
        self.last_at = at if math.isfinite(at) else None
        states = []
        for result in (left, right):
            state = result.get("state")
            confidence = result.get("closed_probability" if state == "CLOSED" else "open_probability")
            states.append(state if state in {"OPEN", "CLOSED"} and isinstance(confidence, (int, float))
                          and math.isfinite(confidence) and confidence >= self.min_confidence else "UNKNOWN")
        if states[0] != states[1] or states[0] == "UNKNOWN":
            self.closed_since = None
            return {"state": "UNKNOWN", "reason": "EYE_DISAGREEMENT_OR_LOW_CONFIDENCE",
                    "closed_duration_seconds": 0.0, "candidate_sustained": False, "alert_authorized": False}
        if not calibrated or ear_state not in {"OPEN", "CLOSED"} or states[0] != ear_state:
            self.closed_since = None
            return {"state": "UNKNOWN", "reason": "EAR_UNCALIBRATED_OR_DISAGREES",
                    "closed_duration_seconds": 0.0, "candidate_sustained": False, "alert_authorized": False}
        if states[0] == "OPEN":
            self.closed_since = None
        elif self.closed_since is None:
            self.closed_since = at
        duration = max(0.0, at - self.closed_since) if self.closed_since is not None else 0.0
        return {"state": states[0], "reason": None,
                "closed_duration_seconds": round(duration, 3),
                "candidate_sustained": duration >= self.sustained_seconds,
                "alert_authorized": False}
