"""Opt-in Yawning V1 shadow inference. MAR remains the alert authority."""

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


class YawningContractError(ValueError):
    pass


def _validate_metadata(metadata: Mapping[str, Any], pin: str | None) -> tuple[np.ndarray, np.ndarray, str]:
    source, roi, output = (metadata.get(key) for key in ("input", "face_roi", "output"))
    if not all(isinstance(value, dict) for value in (source, roi, output)):
        raise YawningContractError("input, face_roi or output metadata missing")
    expected_input = {"name": "image", "width": 224, "height": 224, "channels": 3,
                      "color": "RGB", "layout": "NCHW", "dtype": "float32",
                      "scale": "0_to_1", "resize_mode": "aspect_ratio_pad",
                      "resampling": "LANCZOS", "padding_color": [0, 0, 0]}
    expected_roi = {"detector": "MediaPipe BlazeFace Short Range",
                    "detector_asset": "blaze_face_short_range.tflite",
                    "min_detection_confidence": 0.5, "margin": 0.2,
                    "multiple_faces_policy": "reject", "clip_to_image_bounds": True}
    if any(source.get(key) != value for key, value in expected_input.items()):
        raise YawningContractError("unsupported input preprocessing contract")
    if any(roi.get(key) != value for key, value in expected_roi.items()):
        raise YawningContractError("unsupported BlazeFace ROI contract")
    if (output.get("name") != "logits" or output.get("activation") != "softmax"
            or output.get("class_to_idx") != {"no_yawn": 0, "yawn": 1}):
        raise YawningContractError("expected no_yawn=0 and yawn=1 logits")
    mean, std = np.asarray(source.get("mean"), dtype=np.float32), np.asarray(source.get("std"), dtype=np.float32)
    if (mean.shape != (3,) or std.shape != (3,) or not np.isfinite(mean).all()
            or not np.isfinite(std).all() or np.any(std <= 0)):
        raise YawningContractError("invalid RGB normalization")
    expected = str(metadata.get("sha256") or "").strip().lower()
    if len(expected) != 64 or any(char not in "0123456789abcdef" for char in expected):
        raise YawningContractError("metadata ONNX SHA-256 missing")
    if pin and pin.strip().lower() != expected:
        raise YawningContractError("pinned ONNX SHA-256 disagrees with metadata")
    return mean, std, expected


def letterbox_rgb(image: Image.Image, mean: np.ndarray, std: np.ndarray) -> np.ndarray:
    image = image.convert("RGB")
    if min(image.size) < 16:
        raise YawningContractError("face ROI too small")
    scale = min(224 / image.width, 224 / image.height)
    size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
    resized = image.resize(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (224, 224), (0, 0, 0))
    canvas.paste(resized, ((224 - size[0]) // 2, (224 - size[1]) // 2))
    values = np.asarray(canvas, dtype=np.float32) / np.float32(255)
    return np.ascontiguousarray(((values - mean) / std).transpose(2, 0, 1)[None], dtype=np.float32)


def decode_yawning_frame(raw: str) -> Image.Image:
    if not isinstance(raw, str) or len(raw) > 1_000_000:
        raise YawningContractError("invalid yawning frame")
    encoded = raw.split(",", 1)[-1] if raw.startswith("data:image/") else raw
    try:
        data = base64.b64decode(encoded, validate=True)
        with Image.open(io.BytesIO(data)) as image:
            if image.format not in {"JPEG", "PNG"} or not 160 <= image.width <= 1280 or not 120 <= image.height <= 720:
                raise YawningContractError("unsupported yawning frame")
            return image.convert("RGB")
    except (ValueError, UnidentifiedImageError, OSError) as exc:
        raise YawningContractError("invalid yawning frame encoding") from exc


def crop_face(image: Image.Image, box: tuple[int, int, int, int], margin: float = 0.2) -> Image.Image:
    x, y, width, height = box
    if min(width, height) < 16:
        raise YawningContractError("face ROI too small")
    left = max(0, math.floor(x - width * margin))
    top = max(0, math.floor(y - height * margin))
    right = min(image.width, math.ceil(x + width * (1 + margin)))
    bottom = min(image.height, math.ceil(y + height * (1 + margin)))
    if right - left < 16 or bottom - top < 16:
        raise YawningContractError("invalid face ROI")
    return image.crop((left, top, right, bottom))


class BlazeFaceRoi:
    """Tasks FaceDetector uses the supplied asset; FaceMesh geometry is never substituted."""

    def __init__(self, asset_path: Path, pinned_sha256: str):
        if not asset_path.is_file():
            raise YawningContractError("BLAZEFACE_ASSET_MISSING")
        expected = pinned_sha256.strip().lower()
        if len(expected) != 64 or any(char not in "0123456789abcdef" for char in expected):
            raise YawningContractError("BLAZEFACE_SHA256_PIN_MISSING")
        model_bytes = asset_path.read_bytes()
        if hashlib.sha256(model_bytes).hexdigest() != expected:
            raise YawningContractError("BLAZEFACE_SHA256_MISMATCH")
        import mediapipe as mp
        options = mp.tasks.vision.FaceDetectorOptions(
            base_options=mp.tasks.BaseOptions(model_asset_buffer=model_bytes),
            min_detection_confidence=0.5,
        )
        self._mp = mp
        self._detector = mp.tasks.vision.FaceDetector.create_from_options(options)

    def detect(self, image: Image.Image) -> tuple[Image.Image | None, str]:
        frame = self._mp.Image(image_format=self._mp.ImageFormat.SRGB,
                               data=np.ascontiguousarray(np.asarray(image.convert("RGB"))))
        detections = self._detector.detect(frame).detections
        if len(detections) != 1:
            return None, "MULTIPLE_FACES" if len(detections) > 1 else "NO_FACE"
        box = detections[0].bounding_box
        try:
            return crop_face(image, (box.origin_x, box.origin_y, box.width, box.height)), "VALID"
        except YawningContractError:
            return None, "INVALID_FACE_ROI"

    def close(self) -> None:
        detector = getattr(self, "_detector", None)
        if detector is not None:
            try:
                detector.close()
            finally:
                self._detector = None


@dataclass
class YawningModel:
    session: Any
    input_name: str
    output_name: str
    mean: np.ndarray
    std: np.ndarray
    sha256: str
    version: str

    @classmethod
    def load(cls, model_path: Path, metadata_path: Path, *, pinned_sha256: str | None = None):
        if not model_path.is_file() or not metadata_path.is_file():
            raise YawningContractError("model or metadata missing")
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        if not isinstance(metadata, dict):
            raise YawningContractError("invalid metadata")
        mean, std, expected = _validate_metadata(metadata, pinned_sha256)
        actual = hashlib.sha256(model_path.read_bytes()).hexdigest()
        if actual != expected:
            raise YawningContractError("ONNX SHA-256 mismatch")
        import onnxruntime as ort
        session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
        inputs, outputs = session.get_inputs(), session.get_outputs()
        if len(inputs) != 1 or len(outputs) != 1:
            raise YawningContractError("expected one input and one output")
        source, target = inputs[0], outputs[0]
        if (source.name != "image" or source.type != "tensor(float)" or len(source.shape) != 4
                or source.shape[1:] != [3, 224, 224] or target.name != "logits"
                or target.type != "tensor(float)" or len(target.shape) != 2 or target.shape[1] != 2):
            raise YawningContractError("ONNX tensor contract mismatch")
        return cls(session, source.name, target.name, mean, std, actual,
                   str(metadata.get("version") or "unknown"))

    def predict(self, face: Image.Image) -> dict[str, Any]:
        tensor = letterbox_rgb(face, self.mean, self.std)
        started = time.perf_counter()
        logits = np.asarray(self.session.run([self.output_name], {self.input_name: tensor})[0])
        latency = (time.perf_counter() - started) * 1000
        if logits.shape != (1, 2) or not np.isfinite(logits).all():
            raise YawningContractError("invalid logits")
        scores = np.exp(logits[0] - np.max(logits[0]))
        scores /= scores.sum()
        no_yawn, yawn = map(float, scores)
        return {"state": "YAWN" if yawn >= no_yawn else "NO_YAWN",
                "yawn_probability": round(yawn, 5), "no_yawn_probability": round(no_yawn, 5),
                "confidence": round(max(yawn, no_yawn), 5), "inference_ms": round(latency, 3)}


class HybridYawningEvidence:
    """Session-scoped candidate lifecycle, isolated from production alerts."""

    def __init__(self, *, confidence: float = 0.8, duration: float = 1.5,
                 max_gap: float = 0.8, cooldown: float = 4.0):
        self.confidence = confidence
        self.duration = duration
        self.max_gap = max_gap
        self.cooldown = cooldown
        self.last_at: float | None = None
        self.open_since: float | None = None
        self.rearm_required = False
        self.cooldown_until = 0.0
        self.event_count = 0

    def _result(self, state: str, reason: str | None = None, duration: float = 0.0) -> dict[str, Any]:
        return {"state": state, "reason": reason, "duration_seconds": round(duration, 3),
                "event_count": self.event_count, "alert_authorized": False}

    def update(self, at: float, cnn: Mapping[str, Any] | None, mouth: Mapping[str, Any],
               pose: Mapping[str, Any], roi_status: str = "VALID") -> dict[str, Any]:
        if not math.isfinite(at) or at < 0:
            self.open_since = None
            return self._result("UNKNOWN", "INVALID_TIMESTAMP")
        if self.last_at is not None and at <= self.last_at:
            self.open_since = None
            return self._result("UNKNOWN", "STALE_TIMESTAMP")
        if self.last_at is not None and at - self.last_at > self.max_gap:
            self.open_since = None
        self.last_at = at
        if roi_status != "VALID" or cnn is None:
            if self.open_since is not None:
                self.rearm_required = True
            self.open_since = None
            return self._result("UNKNOWN", roi_status if roi_status != "VALID" else "MODEL_UNAVAILABLE")
        mar_duration = mouth.get("duration_seconds")
        if (mouth.get("state") == "UNKNOWN" or not isinstance(mouth.get("mar"), (int, float))
                or not math.isfinite(mouth["mar"])
                or not isinstance(mar_duration, (int, float)) or not math.isfinite(mar_duration)):
            self.open_since = None
            return self._result("UNKNOWN", "MAR_UNAVAILABLE")
        if (pose.get("reason") != "ok" or not isinstance(pose.get("confidence"), (int, float))
                or not math.isfinite(pose["confidence"]) or pose["confidence"] < 0.5):
            self.open_since = None
            return self._result("UNKNOWN", "HEAD_POSE_UNRELIABLE")
        yawn_p = cnn.get("yawn_probability")
        no_yawn_p = cnn.get("no_yawn_probability")
        if not all(isinstance(p, (int, float)) and math.isfinite(p) for p in (yawn_p, no_yawn_p)):
            self.open_since = None
            return self._result("UNKNOWN", "CNN_INVALID")
        closed = mouth["state"] == "CLOSED" and no_yawn_p >= self.confidence
        if closed:
            self.open_since = None
            self.rearm_required = False
            return self._result("CLOSED")
        if self.rearm_required or at < self.cooldown_until:
            self.open_since = None
            return self._result("COOLDOWN", "AWAIT_OBSERVED_CLOSE")
        opening = mouth["state"] in {"MOUTH_OPEN", "YAWNING"} and yawn_p >= self.confidence
        if not opening:
            self.open_since = None
            return self._result("UNKNOWN", "CNN_MAR_DISAGREE_OR_LOW_CONFIDENCE")
        if self.open_since is None:
            self.open_since = at
        elapsed = at - self.open_since
        if elapsed >= self.duration and mar_duration >= self.duration:
            self.event_count += 1
            self.rearm_required = True
            self.cooldown_until = at + self.cooldown
            self.open_since = None
            return self._result("YAWN_CANDIDATE", duration=elapsed)
        return self._result("OPENING", duration=elapsed)


RECOVERED_BLAZEFACE_SHA256 = (
    "b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f"
)
RECOVERED_BLAZEFACE_SOURCE = (
    "https://storage.googleapis.com/mediapipe-models/face_detector/"
    "blaze_face_short_range/float16/1/blaze_face_short_range.tflite"
)


def inspect_blazeface_blocker(
    detector_path: Path,
    pinned_sha256: str | None = None,
) -> dict[str, Any]:
    """Report honest BlazeFace ROI asset readiness without fabricating historical training hashes."""
    exists = detector_path.is_file()
    pin = (pinned_sha256 or "").strip().lower()
    pin_valid = len(pin) == 64 and all(ch in "0123456789abcdef" for ch in pin)
    actual_sha256: str | None = None
    size_bytes: int | None = None
    reason = "ok"
    ready = False
    provenance = "MISSING"
    if not exists:
        reason = "BLAZEFACE_ASSET_MISSING"
    else:
        raw = detector_path.read_bytes()
        size_bytes = len(raw)
        actual_sha256 = hashlib.sha256(raw).hexdigest()
        provenance = (
            "RECOVERED_OFFICIAL_MEDIAPIPE_TASKS_V1_FLOAT16"
            if actual_sha256 == RECOVERED_BLAZEFACE_SHA256
            else "CUSTOM_SUPPLIED_TFLITE"
        )
        if not pin_valid:
            reason = "BLAZEFACE_SHA256_PIN_MISSING"
        elif actual_sha256 != pin:
            reason = "BLAZEFACE_SHA256_MISMATCH"
        else:
            ready = True
    return {
        "ready": ready,
        "reason": reason,
        "expected_asset": "blaze_face_short_range.tflite",
        "asset_present": exists,
        "asset_bytes": size_bytes,
        "actual_sha256": actual_sha256,
        "pin_configured": pin_valid,
        "provenance": provenance,
        "official_source_url": RECOVERED_BLAZEFACE_SOURCE,
        "training_hash_archived": False,
        "substitution_policy": "NEVER_SUBSTITUTE_UNPROVEN_DETECTOR",
        "recovery_steps": (
            "Official Google MediaPipe Tasks blaze_face_short_range.tflite (float16/1) is verified for "
            "shadow testing. Keep YAWNING_CNN_ENABLED=0 for production alerts until multi-subject webcam "
            "and original training notebook parity checks pass."
            if ready
            else "Place official MediaPipe Tasks blaze_face_short_range.tflite at "
            "DiQuaMuaHaa/ai_artifacts/yawning/models/blaze_face_short_range.tflite and set "
            "YAWNING_CNN_DETECTOR_SHA256."
        ),
    }


def verify_yawning_preprocessing_pipeline(
    image: Image.Image,
    face_box: tuple[int, int, int, int],
    *,
    model: YawningModel,
    margin: float = 0.2,
) -> dict[str, Any]:
    """Validate every post-detection Yawning V1 preprocessing stage & ONNX forward pass.

    Explicitly separates verified crop/letterbox/ONNX parity from the BlazeFace detector
    dependency so Engineering Mode can inspect preprocessing without claiming live BlazeFace parity.
    """
    rgb = image.convert("RGB")
    expanded_crop = crop_face(rgb, face_box, margin=margin)
    tensor = letterbox_rgb(expanded_crop, model.mean, model.std)
    prediction = model.predict(expanded_crop)
    return {
        "stages": {
            "source_size": [rgb.width, rgb.height],
            "face_box_xywh": list(face_box),
            "crop_expansion_margin": margin,
            "expanded_crop_size": [expanded_crop.width, expanded_crop.height],
            "letterbox_target": [224, 224],
            "resampling": "LANCZOS",
            "padding_rgb": [0, 0, 0],
            "color_space": "RGB",
            "normalization": {"scale": "0_to_1", "mean": model.mean.tolist(), "std": model.std.tolist()},
            "tensor_shape": list(tensor.shape),
            "tensor_dtype": str(tensor.dtype),
            "tensor_finite": bool(np.isfinite(tensor).all()),
        },
        "prediction": prediction,
        "model_version": model.version,
        "onnx_sha256": model.sha256,
        "alert_authorized": False,
    }
