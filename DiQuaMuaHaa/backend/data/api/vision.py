"""Optional vision, model registry, async pipeline, hand gesture, phone intelligence & AI Test Center routes.

Enforces app authentication, driver binding and zero client-supplied permissions.
Shadow & test-center probes NEVER authorize official safety alerts.
"""
from __future__ import annotations

import base64
import io
import math
import os
from pathlib import Path
import threading
import time
from typing import Any

from flask import g, jsonify, request
import numpy as np
from PIL import Image, ImageDraw

from data.dms.async_pipeline import get_async_pipeline
from data.dms.eye_state_cnn import EyeStateModel, ModelContractError, decode_eye_crop
from data.dms.hand_gesture_v1 import (
    HandGestureEngine,
    MediaPipeGestureTaskAdapter,
    PINNED_TASK_SHA256,
    analyze_hand_landmarks,
)
from data.dms.head_pose import HeadPoseEstimator, HeadPoseTracker
from data.dms.model_registry import get_model_registry
from data.dms.runtime_profiles import RuntimeProfileError, get_runtime_profile_manager
from data.dms.phone_intelligence import PhoneGazeHandIntelligence
from data.dms.phone_stage2 import (
    KNOWN_STAGE1_ONNX_SHA256,
    KNOWN_STAGE2_ONNX_SHA256,
    PhoneStage2Adapter,
    PhoneStage2ContractError,
    select_active_phone_model,
)
from data.dms.yawning_cnn import (
    BlazeFaceRoi,
    YawningContractError,
    YawningModel,
    decode_yawning_frame,
    inspect_blazeface_blocker,
    verify_yawning_preprocessing_pipeline,
)
from data.gaze.service import GazeEstimationService, decode_crop, unknown as gaze_unknown

gaze_service = GazeEstimationService()
_REPO_ROOT = Path(__file__).resolve().parents[4]
_HAND_TASK_PATH = _REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "hand_gesture" / "models" / "gesture_recognizer.task"

phone_stage1_adapter = PhoneStage2Adapter(
    stage2_dir=_REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage1",
    pinned_sha256=os.getenv("PHONE_V2_STAGE1_SHA256", KNOWN_STAGE1_ONNX_SHA256).strip().lower() or KNOWN_STAGE1_ONNX_SHA256,
    enabled=os.getenv("PHONE_V2_STAGE1_ENABLED", "0").strip().lower() in {"1", "true", "yes", "on"},
    model_filename="phone_v2_stage1.onnx",
    model_id="phone_v2_stage1",
    expected_stage=1,
)
phone_stage2_adapter = PhoneStage2Adapter(
    stage2_dir=_REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage2",
    pinned_sha256=os.getenv("PHONE_V2_STAGE2_SHA256", KNOWN_STAGE2_ONNX_SHA256).strip().lower() or KNOWN_STAGE2_ONNX_SHA256,
    enabled=os.getenv("PHONE_V2_STAGE2_ENABLED", "0").strip().lower() in {"1", "true", "yes", "on"},
    model_filename="phone_v2_stage2.onnx",
    model_id="phone_v2_stage2",
    expected_stage=2,
)
gesture_task_adapter = MediaPipeGestureTaskAdapter(
    model_path=_HAND_TASK_PATH,
    pinned_sha256=os.getenv("HAND_GESTURE_TASK_SHA256", PINNED_TASK_SHA256).strip().lower() or PINNED_TASK_SHA256,
    enabled=os.getenv("HAND_GESTURE_TASK_ENABLED", "0").strip().lower() in {"1", "true", "yes", "on"},
)

_gesture_engines: dict[str, HandGestureEngine] = {}
_phone_intel_engines: dict[str, PhoneGazeHandIntelligence] = {}
# Server-side session-bound context grants for PARKED_DEMO / SIMULATION hand controls (never client-spoofable).
_hand_authorized_contexts: dict[str, dict[str, Any]] = {}
_HAND_CONTEXT_TTL_SECONDS = 300.0
_engine_lock = threading.Lock()

# Lazy, lock-guarded test-center model singletons (never reloaded per request; never alert-authorized).
_probe_lock = threading.Lock()
_probe_eye_model: EyeStateModel | None = None
_probe_yawning_model: YawningModel | None = None
_probe_blazeface_roi: BlazeFaceRoi | None = None
_probe_gesture_adapter: MediaPipeGestureTaskAdapter | None = None
_probe_pose_estimator: HeadPoseEstimator | None = None
_probe_phone_stage1_adapter: PhoneStage2Adapter | None = None
_probe_phone_stage2_adapter: PhoneStage2Adapter | None = None

# Canonical mapping normalizing legacy sklearn hand labels and MediaPipe GestureRecognizer labels.
LEGACY_TO_CANONICAL_GESTURE: dict[str, str] = {
    "open": "Open_Palm",
    "open_palm": "Open_Palm",
    "no_sign": "None",
    "none": "None",
    "closed_fist": "Closed_Fist",
    "fist": "Closed_Fist",
    "pointing_up": "Pointing_Up",
    "thumb_up": "Thumb_Up",
    "thumb_down": "Thumb_Down",
    "victory": "Victory",
    "map": "Pointing_Up",
    "music": "Victory",
    "phonecall": "Thumb_Up",
}


def normalize_gesture_label(raw: Any) -> str | None:
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None
    if text in {"Open_Palm", "Closed_Fist", "Pointing_Up", "Thumb_Up", "Thumb_Down", "Victory", "None"}:
        return text
    return LEGACY_TO_CANONICAL_GESTURE.get(text.lower(), text)


def _get_scoped_engine(store, key, factory, max_entries=128):
    with _engine_lock:
        engine = store.get(key)
        if engine is None:
            if len(store) >= max_entries:
                store.pop(next(iter(store)))
            engine = factory()
            store[key] = engine
        return engine


def _decode_rgb_image(raw: str, *, max_len: int = 1_500_000) -> Image.Image:
    if not isinstance(raw, str) or not 32 <= len(raw) <= max_len:
        raise ValueError("invalid_image")
    encoded = raw.split(",", 1)[1] if raw.startswith("data:image/") and "," in raw else raw
    data = base64.b64decode(encoded, validate=True)
    with Image.open(io.BytesIO(data)) as img:
        if img.format not in {"JPEG", "PNG"} or min(img.size) < 16 or max(img.size) > 1920:
            raise ValueError("unsupported_image_dimensions")
        return img.convert("RGB")


def _synthetic_face_fixture(size: tuple[int, int] = (240, 240)) -> Image.Image:
    """Deterministic geometric face-like verification fixture (non-biometric, synthetic)."""
    img = Image.new("RGB", size, (48, 56, 68))
    draw = ImageDraw.Draw(img)
    w, h = size
    draw.ellipse((int(w * 0.2), int(h * 0.14), int(w * 0.8), int(h * 0.86)), fill=(190, 152, 130), outline=(90, 72, 62), width=2)
    draw.ellipse((int(w * 0.32), int(h * 0.36), int(w * 0.44), int(h * 0.44)), fill=(245, 245, 245), outline=(40, 40, 40), width=2)
    draw.ellipse((int(w * 0.56), int(h * 0.36), int(w * 0.68), int(h * 0.44)), fill=(245, 245, 245), outline=(40, 40, 40), width=2)
    draw.ellipse((int(w * 0.36), int(h * 0.38), int(w * 0.40), int(h * 0.42)), fill=(25, 25, 30))
    draw.ellipse((int(w * 0.60), int(h * 0.38), int(w * 0.64), int(h * 0.42)), fill=(25, 25, 30))
    draw.arc((int(w * 0.38), int(h * 0.58), int(w * 0.62), int(h * 0.72)), 10, 170, fill=(110, 50, 50), width=3)
    return img


def _synthetic_eye_fixture() -> Image.Image:
    """Deterministic eye-like contrast fixture passing quality gates (synthetic)."""
    img = Image.new("RGB", (64, 36), (175, 140, 120))
    draw = ImageDraw.Draw(img)
    draw.ellipse((10, 8, 54, 28), fill=(240, 240, 242), outline=(40, 32, 28), width=2)
    draw.ellipse((24, 11, 40, 25), fill=(32, 36, 44))
    draw.ellipse((29, 14, 34, 19), fill=(255, 255, 255))
    return img


def _synthetic_pose_landmarks() -> dict[int, tuple[float, float, float]]:
    """Exact pinhole projection of FACE_MODEL_POINTS at neutral (0, 0, 0) on 640x480."""
    return {
        1: (0.5000, 0.5000, 0.00),
        152: (0.5000, 0.7274, -0.03),
        33: (0.3794, 0.3785, -0.07),
        263: (0.6206, 0.3785, -0.07),
        61: (0.4200, 0.6067, -0.06),
        291: (0.5800, 0.6067, -0.06),
    }


def _synthetic_hand_landmarks() -> list[list[float]]:
    """Deterministic 21-point open-hand fixture in [0,1] image space."""
    pts = [[0.50, 0.78, 0.0]]  # wrist 0
    for i in range(1, 21):
        finger = (i - 1) // 4
        joint = (i - 1) % 4
        x = 0.34 + finger * 0.08
        y = 0.68 - joint * 0.11
        pts.append([round(x, 4), round(y, 4), 0.0])
    return pts


def _load_probe_eye_model(api) -> EyeStateModel:
    global _probe_eye_model
    with _probe_lock:
        if _probe_eye_model is None:
            meta_sha = None
            reg_desc = get_model_registry().get_descriptor("eye_state_v1")
            if reg_desc and reg_desc.expected_sha256:
                meta_sha = reg_desc.expected_sha256
            _probe_eye_model = EyeStateModel.load(
                api.EYE_STATE_CNN_MODEL_PATH,
                api.EYE_STATE_CNN_METADATA_PATH,
                pinned_sha256=api.EYE_STATE_CNN_SHA256 or meta_sha,
            )
            get_model_registry().update_status(
                "eye_state_v1",
                "SHADOW",
                warmup_status="WARMED",
                provider="onnxruntime_cpu",
                sha256_verified=True,
            )
        return _probe_eye_model


def _load_probe_yawning_model(api) -> YawningModel:
    global _probe_yawning_model
    with _probe_lock:
        if _probe_yawning_model is None:
            _probe_yawning_model = YawningModel.load(
                api.YAWNING_CNN_MODEL_PATH,
                api.YAWNING_CNN_METADATA_PATH,
                pinned_sha256=api.YAWNING_CNN_SHA256,
            )
        return _probe_yawning_model


def _load_probe_blazeface_roi(api) -> BlazeFaceRoi | None:
    global _probe_blazeface_roi
    with _probe_lock:
        if _probe_blazeface_roi is None:
            blocker = inspect_blazeface_blocker(api.YAWNING_CNN_DETECTOR_PATH, api.YAWNING_CNN_DETECTOR_SHA256)
            if not blocker["ready"]:
                return None
            _probe_blazeface_roi = BlazeFaceRoi(
                api.YAWNING_CNN_DETECTOR_PATH,
                api.YAWNING_CNN_DETECTOR_SHA256,
            )
        return _probe_blazeface_roi


def _load_probe_phone_stage1_adapter() -> PhoneStage2Adapter:
    global _probe_phone_stage1_adapter
    with _probe_lock:
        if _probe_phone_stage1_adapter is None:
            _probe_phone_stage1_adapter = PhoneStage2Adapter(
                stage2_dir=_REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage1",
                pinned_sha256=KNOWN_STAGE1_ONNX_SHA256,
                enabled=True,
                model_filename="phone_v2_stage1.onnx",
                model_id="phone_v2_stage1",
                expected_stage=1,
            )
        return _probe_phone_stage1_adapter


def _load_probe_phone_stage2_adapter() -> PhoneStage2Adapter:
    global _probe_phone_stage2_adapter
    with _probe_lock:
        if _probe_phone_stage2_adapter is None:
            _probe_phone_stage2_adapter = PhoneStage2Adapter(
                stage2_dir=_REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage2",
                pinned_sha256=os.getenv("PHONE_V2_STAGE2_SHA256", KNOWN_STAGE2_ONNX_SHA256).strip().lower() or KNOWN_STAGE2_ONNX_SHA256,
                enabled=True,
                model_filename="phone_v2_stage2.onnx",
                model_id="phone_v2_stage2",
                expected_stage=2,
            )
        return _probe_phone_stage2_adapter


def run_profile_phone_detector(detector_key: str, bgr: np.ndarray) -> tuple[list[dict[str, Any]], float, str]:
    """Run verified Phone V2 Stage 1 or Stage 2 ONNX detector when selected in runtime profile."""
    if detector_key == "v2_stage2":
        adapter = _load_probe_phone_stage2_adapter()
        boxes, elapsed_ms = adapter.infer_bgr(bgr)
        return boxes, elapsed_ms, "phone_v2_stage2"
    if detector_key == "v2_stage1":
        adapter = _load_probe_phone_stage1_adapter()
        boxes, elapsed_ms = adapter.infer_bgr(bgr)
        return boxes, elapsed_ms, "phone_v2_stage1"
    raise PhoneStage2ContractError(f"unsupported_profile_phone_detector:{detector_key}")


def _resolve_server_hand_context(driver_id: str, session_id: str, requested_context: str) -> tuple[str, bool, str]:
    """Verify PARKED_DEMO / SIMULATION against server-side session grant (blocks client spoofing)."""
    if requested_context not in {"PARKED_DEMO", "SIMULATION"}:
        return "DRIVING", False, "driving_context"
    key = f"{driver_id}:{session_id}"
    now = time.monotonic()
    with _engine_lock:
        grant = _hand_authorized_contexts.get(key)
        if grant is None:
            return "DRIVING", False, "server_context_authorization_required"
        if grant.get("expires_monotonic", 0.0) <= now:
            _hand_authorized_contexts.pop(key, None)
            return "DRIVING", False, "server_context_authorization_expired"
        if grant.get("context") != requested_context:
            return "DRIVING", False, "server_context_mismatch"
        return requested_context, True, "ok"


def _load_probe_gesture_adapter() -> MediaPipeGestureTaskAdapter:
    global _probe_gesture_adapter
    with _probe_lock:
        if _probe_gesture_adapter is None:
            _probe_gesture_adapter = MediaPipeGestureTaskAdapter(
                model_path=_HAND_TASK_PATH,
                pinned_sha256=os.getenv("HAND_GESTURE_TASK_SHA256", PINNED_TASK_SHA256).strip().lower() or PINNED_TASK_SHA256,
                enabled=True,
            )
        return _probe_gesture_adapter


def _load_probe_pose_estimator() -> HeadPoseEstimator:
    global _probe_pose_estimator
    with _probe_lock:
        if _probe_pose_estimator is None:
            _probe_pose_estimator = HeadPoseEstimator()
        return _probe_pose_estimator


def _probe_response(
    *,
    model_id: str,
    model_key: str,
    input_source: str,
    input_summary: dict[str, Any],
    raw_prediction: Any,
    processed_prediction: Any,
    baseline_comparison: dict[str, Any],
    shadow_result: Any,
    confidence: float | None,
    latency_ms: float | None,
    fallback_status: str,
    error_reason: str | None = None,
) -> dict[str, Any]:
    reg = get_model_registry()
    snap = reg.snapshot(model_id) if reg.get_descriptor(model_id) else {}
    pipe_channels = get_async_pipeline().metrics().get("channels", {})
    chan_metrics = pipe_channels.get(model_key, {})
    reason_codes: list[str] = []
    if error_reason:
        reason_codes.append(str(error_reason))
    for container in (shadow_result, processed_prediction):
        if isinstance(container, dict):
            if isinstance(container.get("reason_codes"), list):
                reason_codes.extend(str(x) for x in container["reason_codes"] if x)
            elif container.get("reason") and str(container.get("reason")) != "ok":
                reason_codes.append(str(container["reason"]))
    if not reason_codes:
        reason_codes.append("ok")
    reason_codes.append("alert_authority_locked_shadow_only")
    return {
        "schema_version": 1,
        "model_id": model_id,
        "model_key": model_key,
        "version": snap.get("version", "1.0.0"),
        "runtime_status": snap.get("load_status", "UNKNOWN"),
        "validation_status": snap.get("evaluation_status", "UNVERIFIED"),
        "promotion_gate": snap.get("promotion_gate", "ARTIFACT_AVAILABLE"),
        "alert_authorized": False,
        "test_mode": True,
        "raw_frame_stored": False,
        "inference_timestamp_ms": int(time.time() * 1000),
        "effective_hz": chan_metrics.get("effective_hz"),
        "execution_mode": chan_metrics.get("execution_mode", "idle"),
        "input_source": input_source,
        "input_summary": input_summary,
        "raw_prediction": raw_prediction,
        "processed_prediction": processed_prediction,
        "baseline_comparison": baseline_comparison,
        "shadow_result": shadow_result,
        "confidence": round(float(confidence), 4) if isinstance(confidence, (int, float)) and math.isfinite(confidence) else None,
        "latency_ms": round(float(latency_ms), 3) if isinstance(latency_ms, (int, float)) and math.isfinite(latency_ms) else None,
        "fallback_status": fallback_status,
        "reason_codes": sorted(set(reason_codes)),
        "error_reason": error_reason,
    }


def register_vision_routes(api):
    pipeline = get_async_pipeline()
    if pipeline.get_worker("gaze") is None:
        pipeline.register_channel(
            "gaze",
            lambda task: gaze_service.infer(task.payload),
            min_interval_ms=0.0,
            max_age_ms=2500.0,
        )

    @api.app.get("/api/dms/models/registry")
    @api.require_auth()
    def dms_model_registry():
        registry = get_model_registry()
        snapshot = registry.snapshot()
        v1_artifact_ready = (
            not getattr(api, "DISABLE_PHONE_YOLO", False)
            and bool(getattr(api, "PHONE_YOLO_ONNX_PATH", None))
            and os.path.isfile(str(api.PHONE_YOLO_ONNX_PATH))
        )
        snapshot["phone_selection"] = select_active_phone_model(
            v1_available=api._yolo_available() or v1_artifact_ready,
            stage2_adapter=phone_stage2_adapter,
            stage1_adapter=phone_stage1_adapter,
        )
        snapshot["phone_stage1"] = phone_stage1_adapter.status()
        snapshot["phone_stage2"] = phone_stage2_adapter.status()
        snapshot["yawning_blazeface"] = inspect_blazeface_blocker(
            api.YAWNING_CNN_DETECTOR_PATH, api.YAWNING_CNN_DETECTOR_SHA256
        )
        snapshot["hand_gesture_task"] = gesture_task_adapter.status()
        return jsonify(snapshot)

    @api.app.get("/api/dms/pipeline/metrics")
    @api.require_auth()
    def dms_pipeline_metrics():
        return jsonify(get_async_pipeline().metrics())

    @api.app.post("/api/dms/hand/context")
    @api.require_auth()
    def dms_hand_context():
        """Server-side authorization gate for PARKED_DEMO / SIMULATION Virtual Hand Controls."""
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request"), 400
        principal = g.auth_principal
        if principal.role != "driver" or data.get("driver_id") != principal.driver_id:
            return jsonify(code="driver_mismatch"), 403
        session_id = str(data.get("session_id") or principal.session_id or "")
        if not session_id:
            return jsonify(code="session_required"), 400
        context = str(data.get("context") or "DRIVING").strip().upper()
        if context not in {"DRIVING", "PARKED_DEMO", "SIMULATION"}:
            return jsonify(code="invalid_context"), 400
        key = f"{principal.driver_id}:{session_id}"
        if context == "DRIVING":
            with _engine_lock:
                _hand_authorized_contexts.pop(key, None)
            return jsonify(authorized=False, context="DRIVING", session_id=session_id, allow_real_vehicle_control=False)
        if data.get("stationary_demo_confirmed") is not True:
            return jsonify(code="stationary_confirmation_required", error="Explicit stationary demo confirmation required"), 400
        now = time.monotonic()
        with _engine_lock:
            if len(_hand_authorized_contexts) >= 128 and key not in _hand_authorized_contexts:
                _hand_authorized_contexts.pop(next(iter(_hand_authorized_contexts)))
            _hand_authorized_contexts[key] = {
                "context": context,
                "expires_monotonic": now + _HAND_CONTEXT_TTL_SECONDS,
            }
        return jsonify(
            authorized=True,
            context=context,
            session_id=session_id,
            ttl_seconds=int(_HAND_CONTEXT_TTL_SECONDS),
            allow_real_vehicle_control=False,
        )

    @api.app.post("/api/dms/hand/gesture")
    @api.require_auth()
    def dms_hand_gesture():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request"), 400
        principal = g.auth_principal
        if principal.role != "driver" or data.get("driver_id") != principal.driver_id:
            return jsonify(code="driver_mismatch"), 403
        session_id = str(data.get("session_id") or principal.session_id or "")
        context = str(data.get("context") or "DRIVING")
        timestamp_ms = data.get("timestamp_ms")
        hand_count = data.get("hand_count", 0)
        if (
            not session_id
            or isinstance(timestamp_ms, bool)
            or not isinstance(timestamp_ms, (int, float))
            or not math.isfinite(timestamp_ms)
            or timestamp_ms < 0
            or isinstance(hand_count, bool)
            or not isinstance(hand_count, int)
            or not 0 <= hand_count <= 4
        ):
            return jsonify(code="invalid_gesture_payload"), 400

        started = time.perf_counter()
        raw_gesture = data.get("gesture")
        confidence = data.get("confidence")
        landmarks = data.get("landmarks")
        hand_id = data.get("hand_id")
        task_recognition = None

        # Server-side MediaPipe GestureRecognizer (.task) when env flag OR runtime profile enables hand_gesture_v1
        if isinstance(data.get("image"), str) and (
            gesture_task_adapter.enabled or get_runtime_profile_manager().is_model_enabled("hand_gesture_v1")
        ):
            try:
                rgb_img = _decode_rgb_image(data["image"])
                active_task_adapter = gesture_task_adapter if gesture_task_adapter.enabled else _load_probe_gesture_adapter()
                task_recognition = active_task_adapter.recognize_rgb(np.asarray(rgb_img, dtype=np.uint8))
                if task_recognition.get("available"):
                    get_model_registry().update_status(
                        "hand_gesture_v1", "SHADOW", warmup_status="WARMED", provider="mediapipe_tasks", sha256_verified=True
                    )
                    get_model_registry().record_inference(
                        "hand_gesture_v1", task_recognition.get("inference_ms"), ok=True
                    )
                    if task_recognition.get("hand_count", 0) > 0:
                        hand_count = int(task_recognition.get("hand_count", 0))
                        if task_recognition.get("gesture") and task_recognition.get("gesture") != "None":
                            raw_gesture = task_recognition.get("gesture")
                            confidence = task_recognition.get("confidence")
                        if task_recognition.get("landmarks"):
                            landmarks = task_recognition.get("landmarks")
                        if task_recognition.get("hand_id"):
                            hand_id = task_recognition.get("hand_id")
                else:
                    get_model_registry().record_inference(
                        "hand_gesture_v1", None, ok=False, error=task_recognition.get("reason")
                    )
            except ValueError:
                return jsonify(code="invalid_hand_frame"), 400

        canonical_gesture = normalize_gesture_label(raw_gesture)
        effective_context, server_verified, ctx_reason = _resolve_server_hand_context(
            str(principal.driver_id), session_id, context.strip().upper()
        )
        key = f"{principal.driver_id}:{session_id}"
        engine = _get_scoped_engine(_gesture_engines, key, HandGestureEngine)
        if data.get("reset") is True:
            engine.reset()
        result = engine.update(
            session_id=session_id,
            context=effective_context,
            timestamp_ms=float(timestamp_ms),
            hand_count=hand_count,
            gesture=canonical_gesture,
            confidence=confidence,
            landmarks=landmarks,
            hand_id=hand_id,
            active_safety_alert=bool(data.get("active_safety_alert", False)),
        )
        result["server_context_verified"] = server_verified
        if not server_verified and context.strip().upper() in {"PARKED_DEMO", "SIMULATION"}:
            result["reason"] = ctx_reason
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        get_async_pipeline().record_direct(
            "hand_gesture",
            latency_ms=elapsed_ms,
            ok=result.get("status") not in {"UNKNOWN"},
            session_id=session_id,
            stream_id=str(data.get("stream_id") or "hand-default"),
        )
        if task_recognition is not None:
            result["task_recognition"] = {
                "available": task_recognition.get("available"),
                "reason": task_recognition.get("reason"),
                "inference_ms": task_recognition.get("inference_ms"),
            }
        return jsonify(result)

    @api.app.post("/api/dms/phone/intelligence")
    @api.require_auth()
    def dms_phone_intelligence():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request"), 400
        principal = g.auth_principal
        if principal.role != "driver" or data.get("driver_id") != principal.driver_id:
            return jsonify(code="driver_mismatch"), 403
        now_ms = data.get("timestamp_ms")
        if isinstance(now_ms, bool) or not isinstance(now_ms, (int, float)) or not math.isfinite(now_ms) or now_ms < 0:
            return jsonify(code="invalid_timestamp"), 400
        started = time.perf_counter()
        session_id = str(data.get("session_id") or principal.session_id or "default")
        key = f"{principal.driver_id}:{session_id}"
        engine = _get_scoped_engine(
            _phone_intel_engines,
            key,
            lambda: PhoneGazeHandIntelligence(max_age_ms=1500.0, max_sync_gap_ms=900.0),
        )
        if data.get("reset") is True:
            engine.reset()
        hand_boxes = []
        for hb in data.get("hand_boxes") or []:
            if isinstance(hb, (list, tuple)) and len(hb) == 4 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in hb):
                hand_boxes.append(tuple(float(v) for v in hb))
        face_box = None
        raw_face = data.get("face_box")
        if isinstance(raw_face, (list, tuple)) and len(raw_face) == 4 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in raw_face):
            face_box = tuple(float(v) for v in raw_face)
        result = engine.update(
            now_ms=float(now_ms),
            session_id=session_id,
            phone_status=str(data.get("phone_status") or "UNKNOWN"),
            phone_boxes=data.get("phone_boxes") if isinstance(data.get("phone_boxes"), list) else [],
            phone_timestamp_ms=data.get("phone_timestamp_ms"),
            gaze=data.get("gaze") if isinstance(data.get("gaze"), dict) else None,
            head_pose=data.get("head_pose") if isinstance(data.get("head_pose"), dict) else None,
            hand_boxes=hand_boxes,
            face_box=face_box,
        )
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        get_async_pipeline().record_direct(
            "phone",
            latency_ms=elapsed_ms,
            ok=True,
            session_id=session_id,
            stream_id=str(data.get("stream_id") or "phone-intel"),
        )
        return jsonify(result)

    @api.app.post("/api/dms/test-center/probe")
    @api.require_auth()
    def dms_test_center_probe():
        """Authenticated Engineering Mode per-model diagnostic probe.

        Tests Eye State CNN, Yawning CNN, Gaze L2CS-Net, Head Pose SolvePnP,
        Hand Gesture Recognition, or Phone Detection individually without
        creating any auth bypass or granting official alert authority.
        """
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request"), 400
        principal = g.auth_principal
        if principal.role == "driver" and data.get("driver_id") not in (None, principal.driver_id):
            return jsonify(code="driver_mismatch"), 403
        model_key = str(data.get("model") or "").strip().lower()
        mode = str(data.get("mode") or "fixture").strip().lower()
        if mode not in {"live", "fixture"}:
            return jsonify(code="invalid_mode"), 400
        baseline = data.get("baseline") if isinstance(data.get("baseline"), dict) else {}

        # 1. Eye State CNN vs EAR/PERCLOS
        if model_key == "eye_state":
            try:
                model = _load_probe_eye_model(api)
            except Exception as exc:
                return jsonify(_probe_response(
                    model_id="eye_state_v1", model_key=model_key, input_source=mode,
                    input_summary={}, raw_prediction=None, processed_prediction=None,
                    baseline_comparison={"ear": baseline.get("ear"), "eye_state": baseline.get("eye_state"), "perclos": baseline.get("perclos")},
                    shadow_result=None, confidence=None, latency_ms=None,
                    fallback_status="EAR_PERCLOS_BASELINE", error_reason=str(exc),
                ))
            crops = data.get("eye_crops") if isinstance(data.get("eye_crops"), dict) else None
            used_source = "fixture"
            if mode == "live" and crops and crops.get("left") and crops.get("right"):
                try:
                    left_img = decode_eye_crop(crops["left"])
                    right_img = decode_eye_crop(crops["right"])
                    used_source = "live"
                except ModelContractError as exc:
                    return jsonify(_probe_response(
                        model_id="eye_state_v1", model_key=model_key, input_source="live",
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="EAR_PERCLOS_BASELINE", error_reason=str(exc),
                    ))
            else:
                left_img = _synthetic_eye_fixture()
                right_img = _synthetic_eye_fixture()
            left_pred = model.predict(left_img)
            right_pred = model.predict(right_img)
            latencies = [v for v in (left_pred.get("inference_ms"), right_pred.get("inference_ms")) if isinstance(v, (int, float))]
            total_ms = sum(latencies) if latencies else None
            get_model_registry().record_inference("eye_state_v1", total_ms, ok=True)
            get_async_pipeline().record_direct("eye_state", latency_ms=total_ms, ok=True)
            combined_state = (
                left_pred["state"] if left_pred.get("state") == right_pred.get("state") else "MIXED"
            )
            conf_vals = [
                max(p.get("open_probability") or 0.0, p.get("closed_probability") or 0.0)
                for p in (left_pred, right_pred)
                if p.get("open_probability") is not None
            ]
            baseline_eye = baseline.get("eye_state")
            agreement = (
                None if not baseline_eye or baseline_eye == "UNKNOWN" or combined_state not in {"OPEN", "CLOSED"}
                else (combined_state == baseline_eye)
            )
            return jsonify(_probe_response(
                model_id="eye_state_v1",
                model_key=model_key,
                input_source=used_source,
                input_summary={"left_size": list(left_img.size), "right_size": list(right_img.size), "contract": "RGB 96x96 NCHW"},
                raw_prediction={"left": left_pred, "right": right_pred},
                processed_prediction={"combined_state": combined_state, "alert_authorized": False},
                baseline_comparison={
                    "baseline_eye_state": baseline_eye or "UNKNOWN",
                    "baseline_ear": baseline.get("ear"),
                    "baseline_perclos": baseline.get("perclos"),
                    "cnn_vs_ear_agreement": agreement,
                },
                shadow_result={"state": combined_state, "left": left_pred.get("state"), "right": right_pred.get("state")},
                confidence=(sum(conf_vals) / len(conf_vals)) if conf_vals else None,
                latency_ms=total_ms,
                fallback_status="EAR_PERCLOS_BASELINE_AUTHORITATIVE",
            ))

        # 2. Yawning CNN vs MAR (with live BlazeFace Tasks ROI detector when available)
        if model_key == "yawning":
            blocker = inspect_blazeface_blocker(api.YAWNING_CNN_DETECTOR_PATH, api.YAWNING_CNN_DETECTOR_SHA256)
            try:
                model = _load_probe_yawning_model(api)
            except Exception as exc:
                return jsonify(_probe_response(
                    model_id="yawning_v1", model_key=model_key, input_source=mode,
                    input_summary={"blazeface": blocker}, raw_prediction=None, processed_prediction=None,
                    baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                    fallback_status="MAR_YAWN_TRACKER_AUTHORITATIVE", error_reason=str(exc),
                ))
            used_source = "fixture"
            if mode == "live" and isinstance(data.get("image"), str):
                try:
                    frame_img = decode_yawning_frame(data["image"])
                    used_source = "live_blazeface" if blocker["ready"] else "live_crop_without_blazeface"
                except YawningContractError as exc:
                    return jsonify(_probe_response(
                        model_id="yawning_v1", model_key=model_key, input_source="live",
                        input_summary={"blazeface": blocker}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="MAR_YAWN_TRACKER_AUTHORITATIVE", error_reason=str(exc),
                    ))
            else:
                frame_img = _synthetic_face_fixture((320, 240))
            roi_status = "FIXTURE_BOX"
            blazeface_roi = _load_probe_blazeface_roi(api) if blocker["ready"] else None
            if used_source == "live_blazeface" and blazeface_roi is not None:
                face_crop, roi_status = blazeface_roi.detect(frame_img)
                if face_crop is None:
                    return jsonify(_probe_response(
                        model_id="yawning_v1", model_key=model_key, input_source=used_source,
                        input_summary={"source_size": list(frame_img.size), "blazeface": blocker, "roi_status": roi_status},
                        raw_prediction={"state": "UNKNOWN", "roi_status": roi_status},
                        processed_prediction={"state": "UNKNOWN", "roi_status": roi_status, "live_shadow_ready": True, "alert_authorized": False},
                        baseline_comparison={"baseline_mouth_state": baseline.get("mouth_state") or "UNKNOWN", "baseline_mar": baseline.get("mar"), "cnn_vs_mar_agreement": None},
                        shadow_result={"state": "UNKNOWN", "roi_status": roi_status},
                        confidence=None, latency_ms=None,
                        fallback_status="MAR_YAWN_TRACKER_AUTHORITATIVE",
                        error_reason=roi_status,
                    ))
                pred = model.predict(face_crop)
                stages = {
                    "source_size": [frame_img.width, frame_img.height],
                    "detector": "MediaPipe BlazeFace Short Range (live)",
                    "roi_status": roi_status,
                    "expanded_crop_size": [face_crop.width, face_crop.height],
                    "letterbox_target": [224, 224],
                    "resampling": "LANCZOS",
                    "color_space": "RGB",
                }
            else:
                w, h = frame_img.size
                box = (int(w * 0.2), int(h * 0.14), int(w * 0.6), int(h * 0.72))
                verified = verify_yawning_preprocessing_pipeline(frame_img, box, model=model)
                pred = verified["prediction"]
                stages = {**verified["stages"], "roi_status": roi_status}
            get_model_registry().record_inference("yawning_v1", pred.get("inference_ms"), ok=True)
            get_async_pipeline().record_direct("yawning", latency_ms=pred.get("inference_ms"), ok=True)
            baseline_mouth = baseline.get("mouth_state") or "UNKNOWN"
            mar_val = baseline.get("mar")
            agreement = (
                None if baseline_mouth == "UNKNOWN"
                else ((pred["state"] == "YAWN") == (baseline_mouth in {"YAWNING", "MOUTH_OPEN"}))
            )
            return jsonify(_probe_response(
                model_id="yawning_v1",
                model_key=model_key,
                input_source=used_source,
                input_summary={**stages, "blazeface": blocker},
                raw_prediction=pred,
                processed_prediction={
                    "state": pred["state"],
                    "roi_status": roi_status,
                    "live_shadow_ready": blocker["ready"],
                    "blazeface_status": blocker["reason"],
                    "alert_authorized": False,
                },
                baseline_comparison={
                    "baseline_mouth_state": baseline_mouth,
                    "baseline_mar": mar_val,
                    "cnn_vs_mar_agreement": agreement,
                },
                shadow_result={"state": pred["state"], "yawn_probability": pred["yawn_probability"], "roi_status": roi_status},
                confidence=pred.get("confidence"),
                latency_ms=pred.get("inference_ms"),
                fallback_status="MAR_YAWN_TRACKER_AUTHORITATIVE",
                error_reason=None if blocker["ready"] else blocker["reason"],
            ))

        # 3. Gaze L2CS-Net (verified 90-bin Pitch/Yaw decoding)
        if model_key == "gaze":
            used_source = "fixture"
            if mode == "live" and isinstance(data.get("image"), str):
                try:
                    crop = decode_crop(data["image"])
                    used_source = "live"
                except ValueError as exc:
                    return jsonify(_probe_response(
                        model_id="gaze_v1_onnx", model_key=model_key, input_source="live",
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="HEAD_POSE_BASELINE", error_reason=str(exc),
                    ))
            else:
                crop = _synthetic_face_fixture((224, 224))
            worker = pipeline.get_worker("gaze")
            started = time.perf_counter()
            if worker is not None:
                task_res = worker.submit(
                    session_id=principal.session_id or f"probe:{principal.driver_id or principal.role}",
                    stream_id="test-center-gaze",
                    frame_id=int(time.time() * 1000) % 1_000_000,
                    capture_ts_ms=time.time() * 1000.0,
                    payload=crop,
                    wait=True,
                    timeout_s=5.0,
                )
                gaze_out = task_res.data if task_res and task_res.status == "OK" else gaze_unknown(task_res.error if task_res else "timeout")
            else:
                gaze_out = gaze_service.infer(crop)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            yaw_deg = round(float(gaze_out["yaw"]), 2) if isinstance(gaze_out.get("yaw"), (int, float)) else None
            pitch_deg = round(float(gaze_out["pitch"]), 2) if isinstance(gaze_out.get("pitch"), (int, float)) else None
            return jsonify(_probe_response(
                model_id="gaze_v1_onnx",
                model_key=model_key,
                input_source=used_source,
                input_summary={
                    "crop_size": list(crop.size),
                    "logits_mapping": {"gaze_logits_0": "yaw_deg", "gaze_logits_1": "pitch_deg", "bins": 90, "formula": "sum(softmax*bin)*4 - 180"},
                    "backend": gaze_out.get("backend"),
                },
                raw_prediction=gaze_out,
                processed_prediction={
                    "valid": bool(gaze_out.get("valid")),
                    "yaw_deg": yaw_deg,
                    "pitch_deg": pitch_deg,
                    "gaze_vector": gaze_out.get("gaze_vector"),
                    "target_association_validated": False,
                    "alert_authorized": False,
                },
                baseline_comparison={
                    "head_pose_direction": baseline.get("direction") or "UNKNOWN",
                    "head_pose_yaw": baseline.get("yaw"),
                    "head_pose_pitch": baseline.get("pitch"),
                },
                shadow_result={"status": gaze_out.get("status"), "yaw_deg": yaw_deg, "pitch_deg": pitch_deg},
                confidence=gaze_out.get("confidence"),
                latency_ms=gaze_out.get("inference_ms") or elapsed_ms,
                fallback_status="GAZE_UNKNOWN_HEAD_POSE_BASELINE",
                error_reason=None if gaze_out.get("valid") else gaze_out.get("reason"),
            ))

        # 4. Head Pose SolvePnP
        if model_key == "head_pose":
            estimator = _load_probe_pose_estimator()
            used_source = "fixture"
            pts = _synthetic_pose_landmarks()
            frame_w, frame_h = 640, 480
            if mode == "live" and isinstance(data.get("landmarks"), list) and data["landmarks"]:
                try:
                    pts = api.parse_landmark_payload(data["landmarks"])
                    frame_w = int(data.get("frame_width") or 640)
                    frame_h = int(data.get("frame_height") or 480)
                    used_source = "live"
                except Exception as exc:
                    return jsonify(_probe_response(
                        model_id="head_pose_pnp_v1", model_key=model_key, input_source="live",
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="POSE_UNKNOWN", error_reason=str(exc),
                    ))
            started = time.perf_counter()
            estimate = estimator.estimate(pts, frame_w, frame_h)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            tracker = HeadPoseTracker(
                api.DMS_ATTENTION_CONFIG.yaw_threshold_degrees,
                api.DMS_ATTENTION_CONFIG.pitch_threshold_degrees,
                api.DMS_ATTENTION_CONFIG.pose_exit_margin_degrees,
                api.DMS_ATTENTION_CONFIG.pose_smoothing_alpha,
                1,
                api.DMS_ATTENTION_CONFIG.roll_tilt_threshold_degrees,
            )
            smoothed, direction = tracker.update(estimate)
            candidates = tracker.pose_candidates(smoothed)
            get_model_registry().record_inference("head_pose_pnp_v1", elapsed_ms, ok=estimate is not None)
            get_async_pipeline().record_direct("head_pose", latency_ms=elapsed_ms, ok=estimate is not None)
            raw_pose = (
                {
                    "yaw": round(estimate.yaw, 2),
                    "pitch": round(estimate.pitch, 2),
                    "roll": round(estimate.roll, 2),
                    "reprojection_error_px": round(estimate.reprojection_error, 3) if estimate.reprojection_error is not None else None,
                    "confidence": round(estimate.confidence, 3),
                }
                if estimate is not None
                else None
            )
            return jsonify(_probe_response(
                model_id="head_pose_pnp_v1",
                model_key=model_key,
                input_source=used_source,
                input_summary={"frame_size": [frame_w, frame_h], "landmark_count": len(pts)},
                raw_prediction=raw_pose,
                processed_prediction={"direction": direction, "candidates": candidates, "reason": "ok" if estimate else estimator.last_reason},
                baseline_comparison={
                    "live_direction": baseline.get("direction") or direction,
                    "thresholds": {
                        "yaw_deg": api.DMS_ATTENTION_CONFIG.yaw_threshold_degrees,
                        "pitch_deg": api.DMS_ATTENTION_CONFIG.pitch_threshold_degrees,
                        "roll_deg": api.DMS_ATTENTION_CONFIG.roll_tilt_threshold_degrees,
                        "distraction_seconds": api.DMS_ATTENTION_CONFIG.distraction_seconds,
                    },
                },
                shadow_result={"direction": direction, "candidates": candidates},
                confidence=estimate.confidence if estimate is not None else None,
                latency_ms=elapsed_ms,
                fallback_status="POSE_UNKNOWN",
                error_reason=None if estimate is not None else estimator.last_reason,
            ))

        # 5. Hand Gesture Recognition (MediaPipe .task + temporal command engine)
        if model_key == "hand_gesture":
            used_source = "fixture"
            adapter = _load_probe_gesture_adapter()
            if mode == "live" and isinstance(data.get("image"), str):
                try:
                    rgb_img = _decode_rgb_image(data["image"])
                    used_source = "live"
                except ValueError as exc:
                    return jsonify(_probe_response(
                        model_id="hand_gesture_v1", model_key=model_key, input_source="live",
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="MOUSE_KEYBOARD_FALLBACK", error_reason=str(exc),
                    ))
            else:
                rgb_img = _synthetic_face_fixture((320, 240))
            rec = adapter.recognize_rgb(np.asarray(rgb_img, dtype=np.uint8))
            if rec.get("available"):
                get_model_registry().update_status(
                    "hand_gesture_v1", "SHADOW", warmup_status="WARMED", provider="mediapipe_tasks", sha256_verified=True
                )
                get_model_registry().record_inference("hand_gesture_v1", rec.get("inference_ms"), ok=True)
                get_async_pipeline().record_direct("hand_gesture", latency_ms=rec.get("inference_ms"), ok=True)
            landmarks = data.get("landmarks") if isinstance(data.get("landmarks"), list) else (rec.get("landmarks") or _synthetic_hand_landmarks())
            geom = analyze_hand_landmarks(landmarks)
            engine = HandGestureEngine()
            temporal = engine.update(
                session_id="test-center",
                context="PARKED_DEMO",
                timestamp_ms=1000.0,
                hand_count=1 if geom.get("status") == "VALID" else 0,
                gesture=normalize_gesture_label(data.get("gesture") or rec.get("gesture") or "Open_Palm"),
                confidence=rec.get("confidence") if rec.get("confidence") is not None else 0.9,
                landmarks=landmarks if geom.get("status") == "VALID" else None,
                hand_id=rec.get("hand_id") or "Right",
            )
            return jsonify(_probe_response(
                model_id="hand_gesture_v1",
                model_key=model_key,
                input_source=used_source,
                input_summary={"frame_size": list(rgb_img.size), "task_sha256_verified": bool(rec.get("available"))},
                raw_prediction=rec,
                processed_prediction={"landmark_geometry": geom, "temporal_command": temporal, "allowed_contexts": ["PARKED_DEMO", "SIMULATION"]},
                baseline_comparison={"legacy_hand_label": baseline.get("legacy_hand_label") or "no_sign"},
                shadow_result={"gesture": temporal.get("gesture"), "status": temporal.get("status"), "command": temporal.get("command")},
                confidence=rec.get("confidence"),
                latency_ms=rec.get("inference_ms"),
                fallback_status="HAND_CONTROL_DISABLED_MOUSE_KEYBOARD",
                error_reason=None if rec.get("available") else rec.get("reason"),
            ))

        # 6. Phone Detection + Hand/Gaze Association (supports v1_onnx, v2_stage1 ONNX, v2_stage2 ONNX)
        if model_key == "phone":
            requested_phone_model = str(data.get("phone_model") or "v1_onnx").strip().lower()
            used_source = "fixture"
            if mode == "live" and isinstance(data.get("image"), str):
                try:
                    rgb_img = _decode_rgb_image(data["image"])
                    used_source = "live"
                except ValueError as exc:
                    return jsonify(_probe_response(
                        model_id="phone_yolo_v1_onnx", model_key=model_key, input_source="live",
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="MODEL_UNAVAILABLE", error_reason=str(exc),
                    ))
            else:
                rgb_img = _synthetic_face_fixture((320, 240))
            bgr = np.asarray(rgb_img, dtype=np.uint8)[:, :, ::-1].copy()

            stage1_info = phone_stage1_adapter.status()
            stage2_info = phone_stage2_adapter.status()
            active_model_id = "phone_yolo_v1_onnx"
            fallback_reason = None

            if requested_phone_model == "v2_stage2":
                try:
                    s2 = _load_probe_phone_stage2_adapter()
                    boxes, elapsed_ms = s2.infer_bgr(bgr)
                    active_model_id = "phone_v2_stage2"
                    get_model_registry().update_status("phone_v2_stage2", "SHADOW", warmup_status="WARMED", provider="onnxruntime_cpu", sha256_verified=True)
                    get_model_registry().record_inference("phone_v2_stage2", elapsed_ms, ok=True)
                    get_async_pipeline().record_direct("phone", latency_ms=elapsed_ms, ok=True)
                except Exception as exc:
                    return jsonify(_probe_response(
                        model_id="phone_v2_stage2", model_key=model_key, input_source=used_source,
                        input_summary={"frame_size": list(rgb_img.size), "stage2": stage2_info},
                        raw_prediction=None, processed_prediction={"stage2_status": stage2_info["load_status"], "reason": stage2_info["reason"], "alert_authorized": False},
                        baseline_comparison={"visibility_only_policy": True, "stage1_duplicate_detected": stage2_info["provenance"]["stage1_duplicate_detected"]},
                        shadow_result={"phone_status": "UNAVAILABLE", "reason": stage2_info["reason"]},
                        confidence=None, latency_ms=None,
                        fallback_status="PHONE_YOLO_V1_ONNX", error_reason=str(exc) or stage2_info["reason"],
                    ))
            elif requested_phone_model == "v2_stage1":
                try:
                    s1 = _load_probe_phone_stage1_adapter()
                    boxes, elapsed_ms = s1.infer_bgr(bgr)
                    active_model_id = "phone_v2_stage1"
                    get_model_registry().update_status("phone_v2_stage1", "SHADOW", warmup_status="WARMED", provider="onnxruntime_cpu", sha256_verified=True)
                    get_model_registry().record_inference("phone_v2_stage1", elapsed_ms, ok=True)
                    get_async_pipeline().record_direct("phone", latency_ms=elapsed_ms, ok=True)
                except Exception as exc:
                    return jsonify(_probe_response(
                        model_id="phone_v2_stage1", model_key=model_key, input_source=used_source,
                        input_summary={"frame_size": list(rgb_img.size), "stage1": stage1_info},
                        raw_prediction=None, processed_prediction=None,
                        baseline_comparison={"visibility_only_policy": True}, shadow_result=None,
                        confidence=None, latency_ms=None,
                        fallback_status="PHONE_YOLO_V1_ONNX", error_reason=str(exc),
                    ))
            else:
                if api.DISABLE_PHONE_YOLO:
                    return jsonify(_probe_response(
                        model_id="phone_yolo_v1_onnx", model_key=model_key, input_source=mode,
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="MODEL_UNAVAILABLE", error_reason="disabled",
                    ))
                try:
                    api._ensure_yolo_loaded()
                except Exception as exc:
                    return jsonify(_probe_response(
                        model_id="phone_yolo_v1_onnx", model_key=model_key, input_source=mode,
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="MODEL_UNAVAILABLE", error_reason=str(exc),
                    ))
                if not api._yolo_available():
                    return jsonify(_probe_response(
                        model_id="phone_yolo_v1_onnx", model_key=model_key, input_source=mode,
                        input_summary={}, raw_prediction=None, processed_prediction=None,
                        baseline_comparison=baseline, shadow_result=None, confidence=None, latency_ms=None,
                        fallback_status="MODEL_UNAVAILABLE", error_reason=api.phone_yolo_error or "model_unavailable",
                    ))
                started = time.perf_counter()
                boxes = api._phone_detect_boxes(bgr)
                elapsed_ms = (time.perf_counter() - started) * 1000.0
                get_model_registry().record_inference("phone_yolo_v1_onnx", elapsed_ms, ok=True)
                get_async_pipeline().record_direct("phone", latency_ms=elapsed_ms, ok=True)

            best_prob = max((b["prob"] for b in boxes), default=0.0)
            p_status = "NO_PHONE" if not boxes else ("PHONE_DETECTED" if best_prob >= api.PHONE_YOLO_CONFIRM_CONFIDENCE else "LOW_CONFIDENCE")
            hand_boxes = [
                tuple(float(v) for v in hb)
                for hb in (data.get("hand_boxes") or [])
                if isinstance(hb, (list, tuple)) and len(hb) == 4 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in hb)
            ]
            intel = PhoneGazeHandIntelligence().update(
                now_ms=1000.0,
                session_id="test-center",
                phone_status=p_status,
                phone_boxes=boxes,
                phone_timestamp_ms=1000.0,
                gaze=data.get("gaze") if isinstance(data.get("gaze"), dict) else None,
                head_pose=data.get("head_pose") if isinstance(data.get("head_pose"), dict) else None,
                hand_boxes=hand_boxes,
            )
            return jsonify(_probe_response(
                model_id=active_model_id,
                model_key=model_key,
                input_source=used_source,
                input_summary={
                    "frame_size": list(rgb_img.size),
                    "active_phone_model": active_model_id,
                    "box_count": len(boxes),
                    "stage1_onnx_present": stage1_info["artifact_present"],
                    "stage2_status": stage2_info["load_status"],
                    "stage2_reason": stage2_info["reason"],
                },
                raw_prediction={"status": p_status, "boxes": boxes},
                processed_prediction=intel,
                baseline_comparison={
                    "visibility_only_policy": True,
                    "stage1_onnx_ready": stage1_info["artifact_present"],
                    "stage2_ready": bool(stage2_info["artifact_present"] and stage2_info["enabled"]),
                    "stage2_stage1_duplicate_blocked": stage2_info["provenance"]["stage1_duplicate_detected"],
                },
                shadow_result={"active_model": active_model_id, "phone_status": p_status, "intelligence_state": intel.get("state"), "reason_codes": intel.get("reason_codes")},
                confidence=best_prob if boxes else None,
                latency_ms=elapsed_ms,
                fallback_status="PHONE_VISIBILITY_ONLY",
                error_reason=fallback_reason,
            ))

        return jsonify(code="unknown_model", allowed=["eye_state", "yawning", "gaze", "head_pose", "hand_gesture", "phone"]), 400

    @api.app.post('/api/gaze/prepare')
    @api.require_auth()
    def prepare_gaze():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or g.auth_principal.role != 'driver' or data.get('driver_id') != g.auth_principal.driver_id:
            return jsonify(code='driver_mismatch'), 403
        if not isinstance(data.get('retry', False), bool):
            return jsonify(code='invalid_retry'), 400
        return jsonify(gaze_service.prepare(retry=data.get('retry') is True))

    @api.app.get("/api/dms/runtime-profile")
    @api.require_auth()
    def dms_get_runtime_profile():
        """Return active AI runtime profile, concurrency guard state, and real model execution counters."""
        return jsonify(
            get_runtime_profile_manager().snapshot(
                registry=get_model_registry(),
                phone_stage1_status=phone_stage1_adapter.status(),
                phone_stage2_status=phone_stage2_adapter.status(),
            )
        )

    @api.app.post("/api/dms/runtime-profile")
    @api.require_auth()
    def dms_set_runtime_profile():
        """Switch AI runtime profile (eco / standard / advanced_demo / custom) with safety & concurrency guards."""
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request", error="JSON body required"), 400
        principal = g.auth_principal
        profile_id = data.get("profile")
        if not isinstance(profile_id, str) or not profile_id.strip():
            return jsonify(code="missing_profile", error="Missing profile identifier"), 400
        models_override = data.get("models") if isinstance(data.get("models"), dict) else None
        phone_detector = data.get("phone_detector") if isinstance(data.get("phone_detector"), str) else None
        try:
            snap = get_runtime_profile_manager().apply(
                profile_id,
                models=models_override,
                phone_detector=phone_detector,
                updated_by=f"{principal.role}:{principal.driver_id or 'admin'}",
                registry=get_model_registry(),
                phone_stage1_status=phone_stage1_adapter.status(),
                phone_stage2_status=phone_stage2_adapter.status(),
            )
        except RuntimeProfileError as exc:
            return jsonify(code=exc.code, error=str(exc), details=exc.details), 400

        # Synchronize mutable runtime service flags (never altering alert authority).
        gaze_on = bool(snap["models"].get("gaze_v1_onnx"))
        if gaze_on and os.getenv("DMS_GAZE_ENABLED", "1") != "0":
            gaze_service.enabled = True
        return jsonify(snap)

    @api.app.get("/api/vision/status")
    @api.require_auth()
    def vision_status():
        return jsonify(
            gaze=gaze_service.status(),
            hand={"vector_length": api.hand_vec_len, "loaded": api.hand_model is not None},
            hand_gesture_task=gesture_task_adapter.status(),
            phone_stage1=phone_stage1_adapter.status(),
            phone_stage2=phone_stage2_adapter.status(),
            yawning_blazeface=inspect_blazeface_blocker(
                api.YAWNING_CNN_DETECTOR_PATH, api.YAWNING_CNN_DETECTOR_SHA256
            ),
            registry_summary=get_model_registry().snapshot()["summary"],
        )

    @api.app.post("/api/gaze/estimate")
    @api.require_auth()
    def estimate_gaze():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request"), 400
        principal = g.auth_principal
        if principal.role != "driver" or data.get("driver_id") != principal.driver_id:
            return jsonify(code="driver_mismatch"), 403
        frame_id, stream_id, timestamp = data.get("frame_id"), data.get("stream_id"), data.get("timestamp_ms")
        if (isinstance(frame_id, bool) or not isinstance(frame_id, int) or not 1 <= frame_id <= 2**53 - 1
                or not isinstance(stream_id, str) or not 8 <= len(stream_id) <= 96
                or isinstance(timestamp, bool) or not isinstance(timestamp, (int, float))
                or not math.isfinite(timestamp) or timestamp < 0):
            return jsonify(code="invalid_frame_context"), 400
        if isinstance(data.get("face_count"), bool) or data.get("face_count") != 1:
            return jsonify(valid=False, status="GAZE_UNKNOWN", reason="one_face_required", gaze_vector=None,
                           yaw=None, pitch=None, confidence=None, frame_id=frame_id, stream_id=stream_id, timestamp_ms=timestamp), 200
        try:
            crop = decode_crop(data.get("image"))
        except ValueError:
            return jsonify(code="invalid_face_crop"), 400
        worker = pipeline.get_worker("gaze")
        if worker is not None:
            session_key = principal.session_id or f"driver:{principal.driver_id}"
            task_result = worker.submit(
                session_id=session_key,
                stream_id=stream_id,
                frame_id=frame_id,
                capture_ts_ms=float(timestamp),
                payload=crop,
                wait=True,
                timeout_s=5.0,
            )
            if task_result is not None and task_result.status == "OK" and isinstance(task_result.data, dict):
                result = task_result.data
            else:
                reason = task_result.error if task_result is not None and task_result.error else "async_gaze_unavailable"
                result = gaze_unknown(reason)
        else:
            result = gaze_service.infer(crop)
        return jsonify(**result, frame_id=frame_id, stream_id=stream_id, timestamp_ms=timestamp)
