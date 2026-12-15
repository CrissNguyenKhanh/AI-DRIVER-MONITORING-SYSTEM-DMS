"""Central AI Model Registry with contract metadata, SHA-256 verification,
runtime health/latency telemetry, and strict promotion gates.

Never hardcodes absolute user paths, never auto-deserializes untrusted pickles
or checkpoints, and never grants alert authority to unvalidated shadow models.
"""

from __future__ import annotations

import hashlib
import math
import os
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


MODEL_STATES = frozenset({
    "MISSING",
    "DISABLED",
    "LOADING",
    "READY",
    "SHADOW",
    "DEGRADED",
    "ERROR",
    "UNVERIFIED",
})

PROMOTION_GATES = (
    "ARTIFACT_AVAILABLE",
    "TECHNICAL_VALIDATED",
    "INTEGRATED_SHADOW",
    "OFFLINE_EVALUATED",
    "LIVE_VALIDATED",
    "APPROVED_FOR_ACTIVATION",
)
PROMOTION_GATE_SET = frozenset(PROMOTION_GATES)

DEFAULT_REPO_ROOT = Path(__file__).resolve().parents[4]


def _env_flag(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


@dataclass(frozen=True)
class ModelDescriptor:
    """Source-controlled static manifest entry for one AI model or method."""

    model_id: str
    model_type: str
    version: str
    artifact_path: str | None
    metadata_path: str | None = None
    expected_sha256: str | None = None
    input_contract: dict[str, Any] = field(default_factory=dict)
    output_contract: dict[str, Any] = field(default_factory=dict)
    runtime_provider: str = "cpu"
    feature_flags: dict[str, Any] = field(default_factory=dict)
    confidence_config: dict[str, Any] = field(default_factory=dict)
    evaluation_status: str = "NOT_EVALUATED"
    promotion_gate: str = "ARTIFACT_AVAILABLE"
    fallback_strategy: str = "FAIL_CLOSED_UNKNOWN"
    authoritative_for_alerts: bool = False
    license_info: str | None = None
    notes: str = ""

    def __post_init__(self) -> None:
        if self.promotion_gate not in PROMOTION_GATE_SET:
            raise ValueError(f"invalid promotion_gate: {self.promotion_gate}")
        if self.artifact_path is not None and Path(self.artifact_path).is_absolute():
            raise ValueError(f"artifact_path must be relative: {self.model_id}")
        if self.metadata_path is not None and Path(self.metadata_path).is_absolute():
            raise ValueError(f"metadata_path must be relative: {self.model_id}")


@dataclass
class _ModelRuntimeRecord:
    descriptor: ModelDescriptor
    load_status: str = "DISABLED"
    warmup_status: str = "NOT_RUN"
    health: str = "DISABLED"
    artifact_present: bool = False
    sha256_verified: bool | None = None
    actual_sha256: str | None = None
    artifact_bytes: int | None = None
    last_inference_time_ms: int | None = None
    latencies_ms: deque[float] = field(default_factory=lambda: deque(maxlen=200))
    inference_count: int = 0
    error_count: int = 0
    consecutive_errors: int = 0
    last_error: str | None = None
    active_provider: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)


class CentralModelRegistry:
    """Thread-safe central registry separating static manifests from live health."""

    def __init__(self, repo_root: Path | None = None):
        self.repo_root = (repo_root or DEFAULT_REPO_ROOT).resolve()
        self._records: dict[str, _ModelRuntimeRecord] = {}
        self._lock = threading.RLock()

    def resolve_path(self, relative_path: str | None) -> Path | None:
        if not relative_path:
            return None
        candidate = (self.repo_root / relative_path).resolve()
        try:
            candidate.relative_to(self.repo_root)
        except ValueError as exc:
            raise ValueError("path escapes repository root") from exc
        return candidate

    def register(
        self,
        descriptor: ModelDescriptor,
        *,
        load_status: str | None = None,
        warmup_status: str = "NOT_RUN",
        reason: str | None = None,
    ) -> None:
        if load_status is not None and load_status not in MODEL_STATES:
            raise ValueError(f"invalid load_status: {load_status}")
        resolved = self.resolve_path(descriptor.artifact_path)
        present = bool(resolved and resolved.is_file())
        size_bytes = resolved.stat().st_size if present and resolved else None

        if load_status is None:
            if descriptor.artifact_path is not None and not present:
                inferred = "MISSING"
            elif descriptor.feature_flags.get("enabled") is False:
                inferred = "DISABLED"
            elif descriptor.promotion_gate in {"INTEGRATED_SHADOW", "TECHNICAL_VALIDATED"}:
                inferred = "SHADOW"
            elif descriptor.promotion_gate == "ARTIFACT_AVAILABLE":
                inferred = "UNVERIFIED"
            else:
                inferred = "DISABLED"
        else:
            inferred = load_status

        health = self._derive_health(inferred, 0)
        with self._lock:
            self._records[descriptor.model_id] = _ModelRuntimeRecord(
                descriptor=descriptor,
                load_status=inferred,
                warmup_status=warmup_status,
                health=health,
                artifact_present=present,
                artifact_bytes=size_bytes,
                last_error=reason,
                active_provider=descriptor.runtime_provider,
            )

    def verify_artifact(self, model_id: str, *, check_hash: bool = True) -> dict[str, Any]:
        """Verify file existence, repository containment, and pinned SHA-256 without loading."""
        with self._lock:
            record = self._records.get(model_id)
            if record is None:
                raise KeyError(f"unknown model_id: {model_id}")
            desc = record.descriptor

        resolved = self.resolve_path(desc.artifact_path)
        if desc.artifact_path is None:
            return {"model_id": model_id, "verified": True, "reason": "method_no_weight_artifact"}

        if resolved is None or not resolved.is_file():
            with self._lock:
                record.artifact_present = False
                record.sha256_verified = False
                record.artifact_bytes = None
                record.load_status = "MISSING"
                record.health = "UNAVAILABLE"
                record.last_error = "artifact_missing"
            return {"model_id": model_id, "verified": False, "reason": "artifact_missing"}

        size_bytes = resolved.stat().st_size
        actual_hash: str | None = None
        verified: bool | None = None
        reason = "ok"

        if check_hash:
            actual_hash = _sha256_file(resolved)
            expected = (desc.expected_sha256 or "").strip().lower()
            if expected:
                verified = actual_hash == expected
                if not verified:
                    reason = "sha256_mismatch"
            else:
                verified = None
                reason = "unpinned_sha256"

        with self._lock:
            record.artifact_present = True
            record.artifact_bytes = size_bytes
            record.actual_sha256 = actual_hash
            record.sha256_verified = verified
            if verified is False:
                record.load_status = "ERROR"
                record.health = "UNAVAILABLE"
                record.last_error = "sha256_mismatch"
                record.error_count += 1
            elif record.load_status == "MISSING":
                record.load_status = (
                    "DISABLED" if desc.feature_flags.get("enabled") is False else "UNVERIFIED"
                )
                record.health = self._derive_health(record.load_status, record.consecutive_errors)
                if record.last_error == "artifact_missing":
                    record.last_error = None

        return {
            "model_id": model_id,
            "verified": verified is not False,
            "sha256_verified": verified,
            "actual_sha256": actual_hash,
            "bytes": size_bytes,
            "reason": reason,
        }

    def update_status(
        self,
        model_id: str,
        load_status: str,
        *,
        warmup_status: str | None = None,
        provider: str | None = None,
        reason: str | None = None,
        sha256_verified: bool | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        if load_status not in MODEL_STATES:
            raise ValueError(f"invalid load_status: {load_status}")
        with self._lock:
            record = self._records.get(model_id)
            if record is None:
                return
            record.load_status = load_status
            if warmup_status is not None:
                record.warmup_status = warmup_status
            if provider is not None:
                record.active_provider = provider
            if sha256_verified is not None:
                record.sha256_verified = sha256_verified
            record.last_error = reason
            if load_status == "ERROR":
                record.error_count += 1
                record.consecutive_errors += 1
            elif load_status in {"READY", "SHADOW"}:
                record.consecutive_errors = 0
            record.health = self._derive_health(load_status, record.consecutive_errors)
            if extra:
                record.extra.update(extra)

    def record_inference(
        self,
        model_id: str,
        latency_ms: float | None,
        *,
        ok: bool = True,
        error: str | None = None,
    ) -> None:
        with self._lock:
            record = self._records.get(model_id)
            if record is None:
                return
            now_ms = int(time.time() * 1000)
            record.last_inference_time_ms = now_ms
            if ok:
                record.inference_count += 1
                record.consecutive_errors = 0
                record.last_error = None
                if latency_ms is not None and math.isfinite(latency_ms) and latency_ms >= 0.0:
                    record.latencies_ms.append(float(latency_ms))
                if record.load_status in {"LOADING", "DEGRADED"}:
                    record.load_status = (
                        "SHADOW"
                        if not record.descriptor.authoritative_for_alerts
                        and record.descriptor.promotion_gate != "APPROVED_FOR_ACTIVATION"
                        else "READY"
                    )
            else:
                record.error_count += 1
                record.consecutive_errors += 1
                record.last_error = error or "inference_failed"
                if record.consecutive_errors >= 3:
                    record.load_status = "DEGRADED"
            record.health = self._derive_health(record.load_status, record.consecutive_errors)

    def can_activate_for_alerts(self, model_id: str) -> tuple[bool, str]:
        """Enforce Phase 16 promotion gates before any model may own official alerts."""
        with self._lock:
            record = self._records.get(model_id)
            if record is None:
                return False, "unknown_model"
            desc = record.descriptor
            if desc.promotion_gate != "APPROVED_FOR_ACTIVATION":
                return False, f"promotion_gate_blocked:{desc.promotion_gate}"
            if not desc.authoritative_for_alerts:
                return False, "shadow_only_model"
            if record.sha256_verified is False:
                return False, "sha256_mismatch"
            if record.load_status != "READY":
                return False, f"model_not_ready:{record.load_status}"
            return True, "approved"

    def get_descriptor(self, model_id: str) -> ModelDescriptor | None:
        with self._lock:
            rec = self._records.get(model_id)
            return rec.descriptor if rec else None

    def model_ids(self) -> list[str]:
        with self._lock:
            return list(self._records.keys())

    def snapshot(self, model_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            if model_id is not None:
                record = self._records.get(model_id)
                if record is None:
                    raise KeyError(f"unknown model_id: {model_id}")
                return self._serialize(record)
            models = {mid: self._serialize(rec) for mid, rec in self._records.items()}
            summary = {
                "total": len(models),
                "ready": sum(1 for item in models.values() if item["load_status"] == "READY"),
                "shadow": sum(1 for item in models.values() if item["load_status"] == "SHADOW"),
                "disabled": sum(1 for item in models.values() if item["load_status"] == "DISABLED"),
                "missing": sum(1 for item in models.values() if item["load_status"] == "MISSING"),
                "degraded_or_error": sum(
                    1 for item in models.values() if item["load_status"] in {"DEGRADED", "ERROR"}
                ),
                "unverified": sum(1 for item in models.values() if item["load_status"] == "UNVERIFIED"),
            }
            return {
                "schema_version": 1,
                "generated_at_ms": int(time.time() * 1000),
                "summary": summary,
                "models": models,
            }

    @staticmethod
    def _derive_health(load_status: str, consecutive_errors: int) -> str:
        if load_status == "DISABLED":
            return "DISABLED"
        if load_status in {"MISSING", "ERROR"}:
            return "UNAVAILABLE"
        if load_status == "DEGRADED" or consecutive_errors > 0:
            return "DEGRADED"
        if load_status in {"READY", "SHADOW"}:
            return "HEALTHY"
        return "UNAVAILABLE"

    @staticmethod
    def _latency_stats(samples: deque[float]) -> tuple[float | None, float | None]:
        if not samples:
            return None, None
        ordered = sorted(samples)
        mean_ms = sum(ordered) / len(ordered)
        p95_idx = max(0, min(len(ordered) - 1, math.ceil(len(ordered) * 0.95) - 1))
        return round(mean_ms, 3), round(ordered[p95_idx], 3)

    def _serialize(self, rec: _ModelRuntimeRecord) -> dict[str, Any]:
        desc = rec.descriptor
        mean_ms, p95_ms = self._latency_stats(rec.latencies_ms)
        alert_ok, alert_reason = self.can_activate_for_alerts(desc.model_id)
        return {
            "model_id": desc.model_id,
            "model_type": desc.model_type,
            "version": desc.version,
            "artifact_path": desc.artifact_path,
            "metadata_path": desc.metadata_path,
            "artifact_present": rec.artifact_present,
            "artifact_bytes": rec.artifact_bytes,
            "expected_sha256": desc.expected_sha256,
            "sha256_verified": rec.sha256_verified,
            "input_contract": desc.input_contract,
            "output_contract": desc.output_contract,
            "runtime_provider": rec.active_provider or desc.runtime_provider,
            "load_status": rec.load_status,
            "warmup_status": rec.warmup_status,
            "feature_flags": desc.feature_flags,
            "health": rec.health,
            "last_inference_time_ms": rec.last_inference_time_ms,
            "inference_count": rec.inference_count,
            "mean_latency_ms": mean_ms,
            "p95_latency_ms": p95_ms,
            "error_count": rec.error_count,
            "last_error": rec.last_error,
            "confidence_config": desc.confidence_config,
            "evaluation_status": desc.evaluation_status,
            "promotion_gate": desc.promotion_gate,
            "authoritative_for_alerts": desc.authoritative_for_alerts,
            "alert_activation_allowed": alert_ok,
            "alert_activation_reason": alert_reason,
            "fallback_strategy": desc.fallback_strategy,
            "license": desc.license_info,
            "notes": desc.notes,
            "extra": dict(rec.extra),
        }


def build_default_registry(repo_root: Path | None = None) -> CentralModelRegistry:
    """Create the canonical SafeDrive AI model registry using relative paths only."""
    registry = CentralModelRegistry(repo_root=repo_root)

    eye_enabled = _env_flag("EYE_STATE_CNN_ENABLED", False)
    yawn_enabled = _env_flag("YAWNING_CNN_ENABLED", False)
    gaze_enabled = os.getenv("DMS_GAZE_ENABLED", "1").strip() != "0"
    hand_task_enabled = _env_flag("HAND_GESTURE_TASK_ENABLED", False)
    phone_disabled = _env_flag("DISABLE_PHONE_YOLO", False)
    hand_disabled = _env_flag("DISABLE_HAND_DETECT", False)
    stage1_enabled = _env_flag("PHONE_V2_STAGE1_ENABLED", False)
    stage2_enabled = _env_flag("PHONE_V2_STAGE2_ENABLED", False)
    adas_depth_enabled = _env_flag("ADAS_DEPTH_ENABLED", False)
    adas_pt_allowed = _env_flag("ALLOW_TRUSTED_LOCAL_PT_MODELS", False)

    descriptors: list[tuple[ModelDescriptor, str | None]] = [
        (
            ModelDescriptor(
                model_id="eye_state_v1",
                model_type="eye_state",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/ai_artifacts/models/eye_state_v1.onnx",
                metadata_path="DiQuaMuaHaa/ai_artifacts/models/metadata.json",
                expected_sha256="94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9",
                input_contract={
                    "name": "image",
                    "shape": [1, 3, 96, 96],
                    "dtype": "float32",
                    "color": "RGB",
                    "layout": "NCHW",
                },
                output_contract={"name": "logits", "shape": [1, 2], "labels": ["CLOSED", "OPEN"]},
                runtime_provider="onnxruntime_cpu",
                feature_flags={
                    "server": "EYE_STATE_CNN_ENABLED",
                    "client": "VITE_EYE_STATE_CNN_ENABLED",
                    "default": False,
                    "enabled": eye_enabled,
                },
                confidence_config={"min_confidence": 0.80, "sustained_seconds": 2.0},
                evaluation_status="OFFLINE_REPORTED",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="EAR_PERCLOS_BASELINE",
                authoritative_for_alerts=False,
                notes="Offline 217/218 (99.54%); subject-independent webcam validation pending.",
            ),
            "SHADOW" if eye_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="yawning_v1",
                model_type="yawning",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/ai_artifacts/yawning/models/yawning_v1.onnx",
                metadata_path="DiQuaMuaHaa/ai_artifacts/yawning/models/metadata.json",
                expected_sha256="ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6",
                input_contract={
                    "name": "image",
                    "shape": [1, 3, 224, 224],
                    "dtype": "float32",
                    "color": "RGB",
                    "layout": "NCHW",
                    "roi_detector_required": "blaze_face_short_range.tflite",
                },
                output_contract={"name": "logits", "shape": [1, 2], "labels": ["NO_YAWN", "YAWN"]},
                runtime_provider="onnxruntime_cpu",
                feature_flags={
                    "server": "YAWNING_CNN_ENABLED",
                    "client": "VITE_YAWNING_CNN_ENABLED",
                    "default": False,
                    "enabled": yawn_enabled,
                },
                confidence_config={"min_confidence": 0.80, "sustained_seconds": 1.5},
                evaluation_status="TECHNICAL_VALIDATED_REAL_IMAGES",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="MAR_YAWN_TRACKER",
                authoritative_for_alerts=False,
                notes=(
                    "Offline 342/346 (98.84%, yawn recall 99.45%). Official Google MediaPipe Tasks "
                    "blaze_face_short_range.tflite recovered (sha256 b4578f35...) and verified 15/15 on real faces; "
                    "original Kaggle detector hash unarchived, MAR remains authoritative."
                ),
            ),
            "SHADOW" if yawn_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="gaze_v1_onnx",
                model_type="gaze",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/ai_artifacts/gaze/models/gaze_v1.onnx",
                metadata_path="DiQuaMuaHaa/ai_artifacts/gaze/models/metadata.json",
                expected_sha256="4d057f1d4c635a7707dc2adc4963c60337027e6e5845414d015e92843a5a5862",
                input_contract={
                    "name": "face_image",
                    "shape": [1, 3, 448, 448],
                    "dtype": "float32",
                    "color": "RGB",
                    "layout": "NCHW",
                },
                output_contract={
                    "names": ["gaze_logits_0", "gaze_logits_1"],
                    "mapping_verified": {"gaze_logits_0": "yaw_deg", "gaze_logits_1": "pitch_deg"},
                    "num_bins": 90,
                    "bin_width_deg": 4,
                    "offset_deg": -180,
                    "parity_max_diff": 4.77e-6,
                },
                runtime_provider="onnxruntime_cpu",
                feature_flags={
                    "server": "DMS_GAZE_ENABLED",
                    "backend_selector": "DMS_GAZE_BACKEND",
                    "default": True,
                    "enabled": gaze_enabled,
                },
                confidence_config={"target_association_validated": False, "max_age_ms": 750},
                evaluation_status="TECHNICAL_PARITY_VERIFIED",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="GAZE_UNKNOWN_HEAD_POSE_BASELINE",
                authoritative_for_alerts=False,
                license_info="MIT (Ahmednull/L2CS-Net, 2022)",
                notes="Unified L2CS-Net ResNet50 ONNX; parity verified vs safetensors. Target mapping unvalidated.",
            ),
            "SHADOW" if gaze_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="gaze_l2cs_safetensors",
                model_type="gaze",
                version="1.0.0",
                artifact_path=".runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors",
                expected_sha256="75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e",
                input_contract={"shape": [1, 3, 448, 448], "dtype": "float32", "color": "RGB"},
                output_contract={"heads": ["fc_yaw_gaze", "fc_pitch_gaze"], "num_bins": 90},
                runtime_provider="pytorch_safetensors",
                feature_flags={"server": "DMS_GAZE_ENABLED", "default": True, "enabled": gaze_enabled},
                confidence_config={"max_age_ms": 750},
                evaluation_status="TECHNICAL_PARITY_VERIFIED",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="GAZE_V1_ONNX_OR_UNKNOWN",
                authoritative_for_alerts=False,
                license_info="MIT (Ahmednull/L2CS-Net, 2022)",
                notes="Fallback safetensors backend inside unified GazeEstimationService.",
            ),
            "SHADOW" if gaze_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="head_pose_pnp_v1",
                model_type="head_pose",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/ai_artifacts/head_pose/models/metadata.json",
                metadata_path="DiQuaMuaHaa/ai_artifacts/head_pose/calibration/default_config.json",
                input_contract={"source": "MediaPipe 6 facial landmarks [1,152,33,263,61,291]"},
                output_contract={"angles_deg": ["yaw", "pitch", "roll"], "direction": True, "candidates": True},
                runtime_provider="opencv_solvepnp",
                feature_flags={"default": True, "enabled": True},
                confidence_config={
                    "min_confidence": 0.20,
                    "yaw_side_deg": 20.0,
                    "pitch_down_deg": 15.0,
                    "roll_tilt_deg": 20.0,
                },
                evaluation_status="SYNTHETIC_ONLY",
                promotion_gate="TECHNICAL_VALIDATED",
                fallback_strategy="POSE_UNKNOWN",
                authoritative_for_alerts=True,
                notes="8/8 synthetic geometry tests PASS; webcam calibration thresholds provisional.",
            ),
            "READY",
        ),
        (
            ModelDescriptor(
                model_id="hand_gesture_v1",
                model_type="hand_gesture",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/ai_artifacts/hand_gesture/models/gesture_recognizer.task",
                metadata_path="DiQuaMuaHaa/ai_artifacts/hand_gesture/models/metadata.json",
                expected_sha256="97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482",
                input_contract={"source": "RGB frame + 21 hand landmarks", "max_hands": 2},
                output_contract={
                    "static_classes": [
                        "None", "Closed_Fist", "Open_Palm", "Pointing_Up",
                        "Thumb_Down", "Thumb_Up", "Victory", "ILoveYou",
                    ],
                    "dynamic_gestures": ["PINCH_CLICK", "PINCH_RELEASE", "SWIPE_LEFT", "SWIPE_RIGHT"],
                },
                runtime_provider="mediapipe_tasks",
                feature_flags={
                    "server": "HAND_GESTURE_TASK_ENABLED",
                    "default": False,
                    "enabled": hand_task_enabled,
                },
                confidence_config={
                    "minimum_confidence": 0.80,
                    "activation_hold_ms": 800,
                    "command_hold_ms": 500,
                    "command_cooldown_ms": 1500,
                    "allowed_contexts": ["PARKED_DEMO", "SIMULATION"],
                },
                evaluation_status="TECHNICAL_VALIDATED",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="HAND_CONTROL_DISABLED_MOUSE_KEYBOARD",
                authoritative_for_alerts=False,
                license_info="Apache-2.0 (Google MediaPipe Tasks)",
                notes="Demo/simulation UI control only; never controls real vehicle or dismisses safety alerts.",
            ),
            "SHADOW" if hand_task_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="phone_yolo_v1_onnx",
                model_type="phone_detection",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx",
                expected_sha256="09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d",
                input_contract={"name": "images", "shape": [1, 3, 640, 640], "dtype": "float32"},
                output_contract={"name": "output0", "shape": [1, 5, 8400], "classes": ["phone"]},
                runtime_provider="onnxruntime_cpu",
                feature_flags={"server": "DISABLE_PHONE_YOLO", "default": True, "enabled": not phone_disabled},
                confidence_config={"conf_threshold": 0.40, "iou_threshold": 0.50},
                evaluation_status="INDEPENDENT_PENDING",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="MODEL_UNAVAILABLE",
                authoritative_for_alerts=False,
                notes="Active phone visibility detector; visibility alone never triggers distraction alert.",
            ),
            "DISABLED" if phone_disabled else "SHADOW",
        ),
        (
            ModelDescriptor(
                model_id="phone_v2_stage1",
                model_type="phone_detection",
                version="2.0.0-stage1",
                artifact_path="DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/phone_v2_stage1.onnx",
                metadata_path="DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/metadata.json",
                expected_sha256="e90360d5cbb87bf592f33f3182ed9b25529abdb8c6a93928d3008a8907172f03",
                input_contract={"name": "images", "shape": [1, 3, 960, 960], "dtype": "float32", "architecture": "yolo11s"},
                output_contract={"name": "output0", "shape": [1, 5, 18900], "classes": ["cell phone"]},
                runtime_provider="onnxruntime_cpu",
                feature_flags={"server": "PHONE_V2_STAGE1_ENABLED", "enabled": stage1_enabled, "default": False},
                confidence_config={"conf_threshold": 0.45, "iou_threshold": 0.50},
                evaluation_status="TECHNICAL_PARITY_VERIFIED",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="PHONE_YOLO_V1_ONNX",
                authoritative_for_alerts=False,
                notes="YOLO11s 960x960 FP32 ONNX exported from verified Stage 1 checkpoint (67494fd8...); PyTorch/ONNX parity PASS. Shadow/Test Center only.",
            ),
            "SHADOW" if stage1_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="phone_v2_stage2",
                model_type="phone_detection",
                version="2.0.0-stage2",
                artifact_path="DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx",
                metadata_path="DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/metadata.json",
                expected_sha256=(
                    os.getenv("PHONE_V2_STAGE2_SHA256")
                    or "7481aca36d0071b4e98913fa656b01326ba2b866434f7e91dd6f59a26f89f061"
                ),
                input_contract={"name": "images", "shape": [1, 3, 960, 960], "dtype": "float32", "architecture": "yolo11s"},
                output_contract={"name": "output0", "shape": [1, 5, 18900], "classes": ["cell phone"], "hard_negatives_trained": 200},
                runtime_provider="onnxruntime_cpu",
                feature_flags={
                    "server": "PHONE_V2_STAGE2_ENABLED",
                    "default": False,
                    "enabled": stage2_enabled,
                },
                confidence_config={"conf_threshold": 0.45, "iou_threshold": 0.50},
                evaluation_status="TECHNICAL_PARITY_VERIFIED",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="PHONE_YOLO_V1_ONNX",
                authoritative_for_alerts=False,
                notes="Authentic 30-epoch Stage 2 YOLO11s 960x960 FP32 ONNX (ckpt 15af4440..., onnx 7481aca3...); PyTorch/ONNX parity PASS. Shadow/Test Center only until independent holdout & live webcam sign-off.",
            ),
            "SHADOW" if stage2_enabled else "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="hand_mlp_legacy",
                model_type="hand_gesture",
                version="0.9.0-legacy",
                artifact_path="DiQuaMuaHaa/backend/driver_training/models/hand_model.pkl",
                expected_sha256="f51b742ebef87cf6abba977ff8df98600300702a4852977c400d8f2ebcdd305d",
                input_contract={"features": 63, "source": "MediaPipe Hands normalized vector"},
                output_contract={"classes": ["open", "no_sign", "map", "music", "phonecall"]},
                runtime_provider="sklearn_pickle",
                feature_flags={"server": "DISABLE_HAND_DETECT", "default": True, "enabled": not hand_disabled},
                confidence_config={"min_confidence": 0.75},
                evaluation_status="INDEPENDENT_PENDING",
                promotion_gate="INTEGRATED_SHADOW",
                fallback_strategy="HAND_CONTROL_DISABLED",
                authoritative_for_alerts=False,
                notes="Legacy 63-feature sklearn classifier; treat pickle as trusted local artifact only.",
            ),
            "DISABLED" if hand_disabled else "SHADOW",
        ),
        (
            ModelDescriptor(
                model_id="landmark_mlp_legacy",
                model_type="landmark_legacy",
                version="0.9.0-legacy",
                artifact_path="DiQuaMuaHaa/backend/driver_training/models/landmark_model.pkl",
                expected_sha256="1190dc2a0b22b75ec2e9780adf5a3427c6f1bf12158b4eb00c720f9fa1b8b6d5",
                input_contract={"features": "MediaPipe FaceMesh landmark vector"},
                output_contract={"classes": ["safe", "drowsy", "yawning"]},
                runtime_provider="sklearn_pickle",
                feature_flags={"default": True, "enabled": True},
                confidence_config={"min_confidence": 0.60},
                evaluation_status="INDEPENDENT_PENDING",
                promotion_gate="ARTIFACT_AVAILABLE",
                fallback_strategy="EAR_MAR_PNP_ATTENTION",
                authoritative_for_alerts=False,
                notes="Legacy lazy classifier; not used by primary cockpit fatigue engine.",
            ),
            "UNVERIFIED",
        ),
        (
            ModelDescriptor(
                model_id="smoking_detector",
                model_type="smoking",
                version="0.0.0",
                artifact_path="DiQuaMuaHaa/backend/driver_training/models/smoking_model.pkl",
                input_contract={"required": "validated_image_roi_detector"},
                output_contract={"status": "DISABLED_FAIL_CLOSED"},
                runtime_provider="unavailable",
                feature_flags={"server": "DISABLE_SMOKING_DETECT", "default": False, "enabled": False},
                evaluation_status="NOT_EVALUATED",
                promotion_gate="ARTIFACT_AVAILABLE",
                fallback_strategy="DISABLED_FAIL_CLOSED",
                authoritative_for_alerts=False,
                notes="Intentionally disabled; landmark-only smoking causes false positives.",
            ),
            "DISABLED",
        ),
        (
            ModelDescriptor(
                model_id="adas_road_object_detector",
                model_type="adas_object",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/backend/driver_training/models/road_yolo.pt",
                expected_sha256=os.getenv("ADAS_OBJECT_MODEL_SHA256") or None,
                input_contract={"source": "road video frame"},
                output_contract={"classes": ["car", "truck", "bus", "motorcycle", "bicycle", "person"]},
                runtime_provider="ultralytics_pt",
                feature_flags={
                    "server": "ALLOW_TRUSTED_LOCAL_PT_MODELS",
                    "default": False,
                    "enabled": adas_pt_allowed,
                },
                evaluation_status="INDEPENDENT_PENDING",
                promotion_gate="ARTIFACT_AVAILABLE",
                fallback_strategy="ADAS_RISK_UNCERTAIN_LANE_ONLY",
                authoritative_for_alerts=False,
                notes="Requires explicit trust + SHA-256 pin. Simulation visualization only.",
            ),
            "DISABLED" if not adas_pt_allowed else "UNVERIFIED",
        ),
        (
            ModelDescriptor(
                model_id="adas_depth_estimator",
                model_type="adas_depth",
                version="1.0.0",
                artifact_path="DiQuaMuaHaa/backend/driver_training/models/depth_outdoor_small/model.safetensors",
                expected_sha256="ad065c77a7421ca55159a1f0db9433397a607690f2d76bb8a6fc54b1be7a3124",
                input_contract={"source": "road video frame"},
                output_contract={"relative_depth_map": True, "calibrated_metric_distance": False},
                runtime_provider="pytorch_safetensors",
                feature_flags={"server": "ADAS_DEPTH_ENABLED", "default": False, "enabled": adas_depth_enabled},
                evaluation_status="INDEPENDENT_PENDING",
                promotion_gate="ARTIFACT_AVAILABLE",
                fallback_strategy="DISTANCE_UNKNOWN",
                authoritative_for_alerts=False,
                notes="Relative depth only; never calibrated physical distance or TTC.",
            ),
            "SHADOW" if adas_depth_enabled else "DISABLED",
        ),
    ]

    for desc, status in descriptors:
        registry.register(desc, load_status=status)

    return registry


# Singleton process-wide registry (never re-instantiates models per frame).
_GLOBAL_REGISTRY: CentralModelRegistry | None = None
_REGISTRY_LOCK = threading.Lock()


def get_model_registry() -> CentralModelRegistry:
    global _GLOBAL_REGISTRY
    if _GLOBAL_REGISTRY is None:
        with _REGISTRY_LOCK:
            if _GLOBAL_REGISTRY is None:
                _GLOBAL_REGISTRY = build_default_registry()
    return _GLOBAL_REGISTRY
