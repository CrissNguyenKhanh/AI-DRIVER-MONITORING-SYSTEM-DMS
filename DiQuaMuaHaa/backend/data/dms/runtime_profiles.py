"""Thread-safe AI Runtime Profiles manager with bounded concurrency guard & live counters.

Allows authenticated users to switch between Eco, Standard, Advanced AI Demo,
and Custom Engineering Mode at runtime without manually editing `.env`.

Safety & honesty invariants:
- Shadow / candidate models NEVER gain official alert authority from any profile.
- Heavy-model concurrency budget prevents uncontrolled simultaneous execution of
  all heavy CPU models on a single laptop.
- Phone V2 Stage 1 / Stage 2 require verified ONNX artifacts passing provenance
  checks; missing or duplicate-provenance artifacts are refused honestly.
- Runtime execution counters come directly from CentralModelRegistry (never faked).
"""

from __future__ import annotations

import threading
import time
from typing import Any

from data.dms.model_registry import CentralModelRegistry, get_model_registry


MANAGED_MODELS: tuple[str, ...] = (
    "eye_state_v1",
    "yawning_v1",
    "gaze_v1_onnx",
    "hand_gesture_v1",
    "phone_yolo_v1_onnx",
    "phone_v2_stage1",
    "phone_v2_stage2",
)

PHONE_DETECTOR_TO_MODEL: dict[str, str | None] = {
    "off": None,
    "v1_onnx": "phone_yolo_v1_onnx",
    "v2_stage1": "phone_v2_stage1",
    "v2_stage2": "phone_v2_stage2",
}

MODEL_CPU_WEIGHTS: dict[str, int] = {
    "eye_state_v1": 1,
    "hand_gesture_v1": 1,
    "phone_yolo_v1_onnx": 1,
    "yawning_v1": 2,
    "gaze_v1_onnx": 3,
    "phone_v2_stage1": 3,
    "phone_v2_stage2": 3,
}

# Caps simultaneous heavy CPU models while allowing bounded Advanced AI Demo (weight 8).
MAX_CONCURRENCY_WEIGHT = 8

PROFILE_DEFINITIONS: dict[str, dict[str, Any]] = {
    "eco": {
        "id": "eco",
        "label": "Eco Mode",
        "label_vi": "Tiết kiệm tài nguyên (Eco)",
        "description_vi": "Chỉ chạy lõi DMS nhẹ (EAR/PERCLOS, MAR, Head Pose SolvePnP). Tắt toàn bộ model AI phụ để tối ưu CPU/pin.",
        "models": {
            "eye_state_v1": False,
            "yawning_v1": False,
            "gaze_v1_onnx": False,
            "hand_gesture_v1": False,
            "phone_yolo_v1_onnx": False,
            "phone_v2_stage1": False,
            "phone_v2_stage2": False,
        },
        "phone_detector": "off",
        "schedule": {
            "l2cs_max_fps": 0,
            "eye_interval_ms": 0,
            "yawning_interval_ms": 0,
            "hand_task_interval_ms": 0,
            "phone_max_fps": 0,
        },
    },
    "standard": {
        "id": "standard",
        "label": "Standard Mode",
        "label_vi": "Tiêu chuẩn ổn định (Standard)",
        "description_vi": "Lõi DMS chính thức + Phone YOLO V1 (chỉ hiển thị vật thể) + Hand Gesture V1 (khi bật Demo đứng yên).",
        "models": {
            "eye_state_v1": False,
            "yawning_v1": False,
            "gaze_v1_onnx": False,
            "hand_gesture_v1": True,
            "phone_yolo_v1_onnx": True,
            "phone_v2_stage1": False,
            "phone_v2_stage2": False,
        },
        "phone_detector": "v1_onnx",
        "schedule": {
            "l2cs_max_fps": 0,
            "eye_interval_ms": 0,
            "yawning_interval_ms": 0,
            "hand_task_interval_ms": 450,
            "phone_max_fps": 4,
        },
    },
    "advanced_demo": {
        "id": "advanced_demo",
        "label": "Advanced AI Demo",
        "label_vi": "Trình diễn AI đầy đủ (Shadow Demo)",
        "description_vi": "Chạy đồng thời có điều tiết: Eye CNN, Yawning CNN (BlazeFace), L2CS-Net Gaze (≤2 fps), Hand Gesture V1 và Phone V1. Tất cả model mở rộng giữ chế độ Shadow — không tự phát cảnh báo chính thức.",
        "models": {
            "eye_state_v1": True,
            "yawning_v1": True,
            "gaze_v1_onnx": True,
            "hand_gesture_v1": True,
            "phone_yolo_v1_onnx": True,
            "phone_v2_stage1": False,
            "phone_v2_stage2": False,
        },
        "phone_detector": "v1_onnx",
        "schedule": {
            "l2cs_max_fps": 2,
            "eye_interval_ms": 350,
            "yawning_interval_ms": 600,
            "hand_task_interval_ms": 450,
            "phone_max_fps": 3,
        },
    },
    "custom": {
        "id": "custom",
        "label": "Custom Engineering Mode",
        "label_vi": "Tùy chỉnh kỹ thuật (Custom)",
        "description_vi": "Bật/tắt từng model (bao gồm Phone V2 Stage 1 / Stage 2 ở chế độ Shadow) với bộ bảo vệ đồng thời CPU và kiểm tra provenance.",
        "models": {
            "eye_state_v1": False,
            "yawning_v1": False,
            "gaze_v1_onnx": False,
            "hand_gesture_v1": True,
            "phone_yolo_v1_onnx": True,
            "phone_v2_stage1": False,
            "phone_v2_stage2": False,
        },
        "phone_detector": "v1_onnx",
        "schedule": {
            "l2cs_max_fps": 2,
            "eye_interval_ms": 350,
            "yawning_interval_ms": 600,
            "hand_task_interval_ms": 450,
            "phone_max_fps": 3,
        },
    },
}


class RuntimeProfileError(ValueError):
    def __init__(self, code: str, message: str, *, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.details = details or {}


class RuntimeProfileManager:
    """Thread-safe runtime AI profile controller synced with CentralModelRegistry."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._profile_id: str = "standard"
        self._models: dict[str, bool] = dict(PROFILE_DEFINITIONS["standard"]["models"])
        self._phone_detector: str = "v1_onnx"
        self._schedule: dict[str, int] = dict(PROFILE_DEFINITIONS["standard"]["schedule"])
        self._updated_at_ms: int = int(time.time() * 1000)
        self._updated_by: str = "system_default"
        self._baseline_counts: dict[str, int] = {}

    def _capture_baselines(self, registry: CentralModelRegistry | None = None) -> None:
        reg = registry or get_model_registry()
        snap = reg.snapshot()
        models_map = snap.get("models") or {}
        self._baseline_counts = {
            mid: int((models_map.get(mid) or {}).get("inference_count") or 0)
            for mid in (*MANAGED_MODELS, "head_pose_pnp_v1")
        }

    def compute_weight(self, models: dict[str, bool]) -> int:
        return sum(MODEL_CPU_WEIGHTS.get(mid, 1) for mid, on in models.items() if on)

    def active_profile_id(self) -> str:
        with self._lock:
            return self._profile_id

    def active_phone_detector(self) -> str:
        with self._lock:
            return self._phone_detector

    def is_model_enabled(self, model_id: str, *, env_default: bool = False) -> bool:
        with self._lock:
            if model_id in self._models:
                # Preserve explicit env flag enablement when profile is still untouched default.
                if self._updated_by == "system_default" and env_default:
                    return True
                return bool(self._models[model_id])
            return bool(env_default)

    def apply(
        self,
        profile_id: str,
        *,
        models: dict[str, Any] | None = None,
        phone_detector: str | None = None,
        updated_by: str = "user",
        registry: CentralModelRegistry | None = None,
        phone_stage1_status: dict[str, Any] | None = None,
        phone_stage2_status: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        pid = str(profile_id or "").strip().lower()
        if pid not in PROFILE_DEFINITIONS:
            raise RuntimeProfileError(
                "invalid_profile",
                f"Unknown AI runtime profile: {profile_id}",
                details={"allowed": list(PROFILE_DEFINITIONS.keys())},
            )

        base = PROFILE_DEFINITIONS[pid]
        next_models = dict(base["models"])
        next_detector = str(base["phone_detector"])
        next_schedule = dict(base["schedule"])

        if pid == "custom":
            if isinstance(models, dict):
                for key in ("eye_state_v1", "yawning_v1", "gaze_v1_onnx", "hand_gesture_v1"):
                    if key in models:
                        next_models[key] = bool(models[key])
                # Allow either explicit phone_detector or phone_* boolean flags in custom mode.
                if phone_detector is None:
                    if models.get("phone_v2_stage2"):
                        next_detector = "v2_stage2"
                    elif models.get("phone_v2_stage1"):
                        next_detector = "v2_stage1"
                    elif "phone_yolo_v1_onnx" in models:
                        next_detector = "v1_onnx" if models["phone_yolo_v1_onnx"] else "off"
            if phone_detector is not None:
                det = str(phone_detector).strip().lower()
                if det not in PHONE_DETECTOR_TO_MODEL:
                    raise RuntimeProfileError(
                        "invalid_phone_detector",
                        f"Unsupported phone_detector: {phone_detector}",
                        details={"allowed": list(PHONE_DETECTOR_TO_MODEL.keys())},
                    )
                next_detector = det

            # Enforce single active phone detector (never run two YOLO detectors concurrently on CPU).
            next_models["phone_yolo_v1_onnx"] = next_detector == "v1_onnx"
            next_models["phone_v2_stage1"] = next_detector == "v2_stage1"
            next_models["phone_v2_stage2"] = next_detector == "v2_stage2"

            # Provenance / artifact checks for Phone V2 models
            if next_detector == "v2_stage1" and phone_stage1_status is not None:
                if not phone_stage1_status.get("artifact_present"):
                    raise RuntimeProfileError(
                        "phone_stage1_unavailable",
                        "Phone V2 Stage 1 ONNX artifact is not present or failed verification.",
                        details={"status": phone_stage1_status},
                    )
            if next_detector == "v2_stage2" and phone_stage2_status is not None:
                prov = phone_stage2_status.get("provenance") or {}
                if prov.get("stage1_duplicate_detected") or not phone_stage2_status.get("artifact_present"):
                    raise RuntimeProfileError(
                        "phone_stage2_provenance_blocked",
                        "Phone V2 Stage 2 artifact is unavailable or failed provenance verification.",
                        details={"status": phone_stage2_status},
                    )

            # Bounded CPU concurrency guard
            weight = self.compute_weight(next_models)
            if weight > MAX_CONCURRENCY_WEIGHT:
                raise RuntimeProfileError(
                    "concurrency_guard_exceeded",
                    (
                        f"Tổng tải CPU đồng thời ({weight}/{MAX_CONCURRENCY_WEIGHT}) vượt ngưỡng an toàn cho laptop. "
                        "Hãy tắt bớt L2CS-Net Gaze hoặc chuyển Phone sang V1 ONNX / tắt Yawning CNN."
                    ),
                    details={
                        "requested_weight": weight,
                        "max_weight": MAX_CONCURRENCY_WEIGHT,
                        "weights": {k: MODEL_CPU_WEIGHTS[k] for k, v in next_models.items() if v},
                    },
                )

            # Automatically tighten schedule when heavy phone V2 (960x960) is active with L2CS
            next_schedule = {
                "l2cs_max_fps": 1 if (next_models["gaze_v1_onnx"] and next_detector in {"v2_stage1", "v2_stage2"}) else (2 if next_models["gaze_v1_onnx"] else 0),
                "eye_interval_ms": 350 if next_models["eye_state_v1"] else 0,
                "yawning_interval_ms": 600 if next_models["yawning_v1"] else 0,
                "hand_task_interval_ms": 450 if next_models["hand_gesture_v1"] else 0,
                "phone_max_fps": 2 if next_detector in {"v2_stage1", "v2_stage2"} else (4 if next_detector == "v1_onnx" else 0),
            }

        reg = registry or get_model_registry()
        with self._lock:
            self._profile_id = pid
            self._models = next_models
            self._phone_detector = next_detector
            self._schedule = next_schedule
            self._updated_at_ms = int(time.time() * 1000)
            self._updated_by = updated_by
            self._capture_baselines(reg)

            # Sync ModelRegistry load_status honestly (never granting alert authority!)
            for mid, enabled in next_models.items():
                desc = reg.get_descriptor(mid)
                if desc is None:
                    continue
                if not enabled:
                    reg.update_status(mid, "DISABLED", reason=f"profile:{pid}")
                else:
                    target_status = "READY" if mid == "phone_yolo_v1_onnx" else "SHADOW"
                    reg.update_status(mid, target_status, reason=None)

        return self.snapshot(
            registry=reg,
            phone_stage1_status=phone_stage1_status,
            phone_stage2_status=phone_stage2_status,
        )

    def snapshot(
        self,
        *,
        registry: CentralModelRegistry | None = None,
        phone_stage1_status: dict[str, Any] | None = None,
        phone_stage2_status: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        reg = registry or get_model_registry()
        reg_snap = reg.snapshot()
        reg_models = reg_snap.get("models") or {}

        with self._lock:
            if not self._baseline_counts:
                self._capture_baselines(reg)
            models_copy = dict(self._models)
            weight = self.compute_weight(models_copy)
            evidence: dict[str, dict[str, Any]] = {}
            for mid in ("head_pose_pnp_v1", *MANAGED_MODELS):
                rec = reg_models.get(mid) or {}
                total_runs = int(rec.get("inference_count") or 0)
                base_runs = int(self._baseline_counts.get(mid, 0))
                evidence[mid] = {
                    "model_id": mid,
                    "enabled": True if mid == "head_pose_pnp_v1" else bool(models_copy.get(mid, False)),
                    "load_status": rec.get("load_status", "UNKNOWN"),
                    "health": rec.get("health", "UNKNOWN"),
                    "artifact_present": bool(rec.get("artifact_present", False)),
                    "sha256_verified": rec.get("sha256_verified"),
                    "authoritative_for_alerts": bool(rec.get("authoritative_for_alerts", False)),
                    "evaluation_status": rec.get("evaluation_status", "NOT_EVALUATED"),
                    "promotion_gate": rec.get("promotion_gate", "ARTIFACT_AVAILABLE"),
                    "inference_count": total_runs,
                    "runs_since_switch": max(0, total_runs - base_runs),
                    "error_count": int(rec.get("error_count") or 0),
                    "avg_latency_ms": rec.get("mean_latency_ms") if rec.get("mean_latency_ms") is not None else rec.get("avg_latency_ms"),
                    "p95_latency_ms": rec.get("p95_latency_ms"),
                    "last_inference_time_ms": rec.get("last_inference_time_ms"),
                    "last_error": rec.get("last_error"),
                    "cpu_weight": MODEL_CPU_WEIGHTS.get(mid, 0),
                }

            return {
                "schema_version": 1,
                "active_profile": self._profile_id,
                "models": models_copy,
                "phone_detector": self._phone_detector,
                "schedule": dict(self._schedule),
                "concurrency_guard": {
                    "active_weight": weight,
                    "max_weight": MAX_CONCURRENCY_WEIGHT,
                    "within_budget": weight <= MAX_CONCURRENCY_WEIGHT,
                    "heavy_models_enabled": [
                        mid for mid, on in models_copy.items() if on and MODEL_CPU_WEIGHTS.get(mid, 0) >= 2
                    ],
                },
                "alert_authority_policy": {
                    "authoritative_models": ["head_pose_pnp_v1", "ear_perclos_baseline", "mar_yawn_baseline"],
                    "shadow_only_models": list(MANAGED_MODELS),
                    "unvalidated_models_can_alert": False,
                },
                "model_evidence": evidence,
                "phone_v2_status": {
                    "stage1": phone_stage1_status,
                    "stage2": phone_stage2_status,
                },
                "profiles": [
                    {
                        "id": p["id"],
                        "label": p["label"],
                        "label_vi": p["label_vi"],
                        "description_vi": p["description_vi"],
                        "phone_detector": p["phone_detector"],
                        "models": dict(p["models"]),
                        "weight": self.compute_weight(p["models"]),
                    }
                    for p in PROFILE_DEFINITIONS.values()
                ],
                "updated_at_ms": self._updated_at_ms,
                "updated_by": self._updated_by,
            }


_DEFAULT_PROFILE_MANAGER: RuntimeProfileManager | None = None
_MANAGER_LOCK = threading.Lock()


def get_runtime_profile_manager() -> RuntimeProfileManager:
    global _DEFAULT_PROFILE_MANAGER
    if _DEFAULT_PROFILE_MANAGER is None:
        with _MANAGER_LOCK:
            if _DEFAULT_PROFILE_MANAGER is None:
                _DEFAULT_PROFILE_MANAGER = RuntimeProfileManager()
    return _DEFAULT_PROFILE_MANAGER


def reset_runtime_profile_manager() -> None:
    global _DEFAULT_PROFILE_MANAGER
    with _MANAGER_LOCK:
        _DEFAULT_PROFILE_MANAGER = RuntimeProfileManager()
