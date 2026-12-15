from __future__ import annotations
from flask_socketio import SocketIO, emit
import base64
import ast
import hashlib
import hmac
import os
import time
import warnings
from functools import wraps
from pathlib import Path
from threading import Event, Lock, Thread
from typing import Any, Dict, List

import numpy as np

# cv2 và joblib được import lazy trong _ensure_models_loaded() để giảm RAM startup
cv2 = None  # type: ignore[assignment]
joblib = None  # type: ignore[assignment]
try:
    import pymysql

    MYSQL_AVAILABLE = True
except ImportError:
    MYSQL_AVAILABLE = False
try:
    import psycopg2
    import psycopg2.extras
    POSTGRES_AVAILABLE = True
except ImportError:
    POSTGRES_AVAILABLE = False
import json
from datetime import datetime, timedelta
from urllib import parse, request as urlrequest
from flask import Flask, g, jsonify, request
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

try:
    from ultralytics import YOLO  # type: ignore

    YOLO_AVAILABLE = True
except Exception:  # ImportError, RuntimeError, ...
    YOLO_AVAILABLE = False


app = Flask(__name__)
from data.security import cors_origins
from data.db_sql import upsert_row, insert_id
from data.auth import (
    Principal,
    ensure_auth_tables,
    extract_bearer_token,
    generate_secret,
    hash_secret,
    parse_database_datetime,
)
from data.adas import ADASPipeline, load_adas_config
from data.adas.frame_codec import decode_frame as decode_adas_frame
from data.dms import AttentionRegistry, load_dms_attention_config
from data.dms.async_pipeline import get_async_pipeline
from data.dms.attention import parse_landmark_payload
from data.dms.model_registry import get_model_registry
from data.dms.runtime_profiles import get_runtime_profile_manager
from data.dms.eye_state_cnn import (
    EyeStateModel, HybridEyeEvidence, ModelContractError, decode_eye_crop,
)
from data.dms.yawning_cnn import (
    BlazeFaceRoi, HybridYawningEvidence, RECOVERED_BLAZEFACE_SHA256,
    YawningContractError, YawningModel, decode_yawning_frame,
)
from data.verification import (
    IDENTITY_INITIAL_ENROLL,
    IDENTITY_REPLACE,
    START_DRIVING_SESSION,
    challenge_expired,
    validate_grant_row,
)
from data.identity_policy import FaceQualityError, LegacyFaceGeometryAdapter, validate_sample_consistency

CORS_ORIGINS = cors_origins()
CORS(app, origins=CORS_ORIGINS, supports_credentials=True)

# Tránh lỗi server khi client gửi base64 ảnh quá lớn
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024  # 25MB



def _api_error(status=500):
    app.logger.exception("Request failed: %s", request.path)
    return jsonify({"error": "Service unavailable" if status == 503 else "Internal server error"}), status


@app.errorhandler(Exception)
def unexpected_error(error):
    if isinstance(error, HTTPException):
        return jsonify({"error": error.name}), error.code
    return _api_error()


@app.errorhandler(413)
def too_large(_err):
    return jsonify({"error": "Request payload too large"}), 413


BASE_DIR = Path(__file__).resolve().parents[2]  # .../backend
MODEL_PATH = BASE_DIR / "driver_training" / "models" / "landmark_model.pkl"
_model_compatibility: Dict[str, Any] = {}
HAND_MODEL_PATH = BASE_DIR / "driver_training" / "models" / "hand_model.pkl"
SMOKING_MODEL_PATH = BASE_DIR / "driver_training" / "models" / "smoking_model.pkl"
SMOKING_MODEL_MANIFEST_PATH = SMOKING_MODEL_PATH.with_suffix(".json")
PHONE_MODEL_PATH = BASE_DIR / "driver_training" / "models" / "phone_model.pkl"
PHONE_YOLO_MODEL_PATH = BASE_DIR / "driver_training" / "models" / "phone_yolo.pt"
PHONE_YOLO_ONNX_PATH  = BASE_DIR / "driver_training" / "models" / "phone_yolo.onnx"

# MySQL config — đọc từ biến môi trường để tương thích Render / Cloud
# Trên Render: vào Environment → thêm MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE
MYSQL_CONFIG = {
    "host":     os.getenv("MYSQL_HOST", "localhost"),
    "port":     int(os.getenv("MYSQL_PORT", "3306")),
    "user":     os.getenv("MYSQL_USER", "root"),
    "password": os.getenv("MYSQL_PASSWORD", ""),
    "database": os.getenv("MYSQL_DATABASE", "diquamuaha"),
    "charset": "utf8mb4",
    "cursorclass": pymysql.cursors.DictCursor if MYSQL_AVAILABLE else None,
    "connect_timeout": 5,
    "read_timeout": 10,
    "write_timeout": 10,
}

# Model landmark: độ tin cậy thấp hoặc biên top-2 nhỏ phải là UNKNOWN, không phải SAFE.
LANDMARK_AMBIGUOUS_MARGIN = float(os.getenv("LANDMARK_AMBIGUOUS_MARGIN", "0.05"))
LANDMARK_MIN_CONFIDENCE = float(os.getenv("LANDMARK_MIN_CONFIDENCE", "0.52"))
LANDMARK_FLIP_INPUT = os.getenv("LANDMARK_FLIP_INPUT", "0") == "1"

# Trên Render 512MB: set DISABLE_HAND_DETECT=1 để bỏ qua MediaPipe Hands + hand_model (~80MB)
DISABLE_HAND_DETECT = os.getenv("DISABLE_HAND_DETECT", "0") == "1"
DISABLE_SMOKING_DETECT = os.getenv("DISABLE_SMOKING_DETECT", "1") == "1"

# Phone YOLO/ONNX tốn ~80–100MB RAM — trên Render mặc định tắt (RENDER=true).
# Local: cài thêm `pip install onnxruntime` (xem requirements-phone.txt) rồi set DISABLE_PHONE_YOLO=0
_ON_RENDER = os.getenv("RENDER", "").lower() in ("true", "1", "yes")
DISABLE_PHONE_YOLO = os.getenv("DISABLE_PHONE_YOLO", "1" if _ON_RENDER else "0") == "1"
ALLOW_TRUSTED_LOCAL_PT_MODELS = os.getenv("ALLOW_TRUSTED_LOCAL_PT_MODELS", "0") == "1"
PHONE_YOLO_MODEL_SHA256 = os.getenv("PHONE_YOLO_MODEL_SHA256", "").strip().lower()
PHONE_YOLO_CANDIDATE_CONFIDENCE = max(
    0.05, min(float(os.getenv("PHONE_YOLO_CANDIDATE_CONFIDENCE", "0.25")), 0.95)
)
PHONE_YOLO_CONFIRM_CONFIDENCE = max(
    PHONE_YOLO_CANDIDATE_CONFIDENCE,
    min(float(os.getenv("PHONE_YOLO_CONFIRM_CONFIDENCE", "0.45")), 0.99),
)
_TORCH_LOAD_PATCH_LOCK = Lock()
_PHONE_LOAD_LOCK = Lock()
_PHONE_INFERENCE_LOCK = Lock()
_FACE_LOAD_LOCK = Lock()
_HAND_CLASSIFIER_LOAD_LOCK = Lock()
_FACE_INFERENCE_LOCK = Lock()

IDENTITY_SIM_THRESHOLD = float(os.getenv("IDENTITY_SIM_THRESHOLD", "0.975"))
IDENTITY_MIN_REGISTER_SAMPLES = int(os.getenv("IDENTITY_MIN_REGISTER_SAMPLES", "3"))
IDENTITY_MIN_VERIFY_SAMPLES = int(os.getenv("IDENTITY_MIN_VERIFY_SAMPLES", "2"))
IDENTITY_DECISION_TIMEOUT_SEC = int(os.getenv("IDENTITY_DECISION_TIMEOUT_SEC", "30"))
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
TELEGRAM_WEBHOOK_SECRET = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
TELEGRAM_UPDATE_MODE = os.getenv("TELEGRAM_UPDATE_MODE", "webhook").strip().lower() or "webhook"
if TELEGRAM_UPDATE_MODE not in {"webhook", "polling"}:
    raise ValueError("TELEGRAM_UPDATE_MODE must be webhook or polling")
TELEGRAM_POLLING_TIMEOUT_SECONDS = max(
    1, min(int(os.getenv("TELEGRAM_POLLING_TIMEOUT_SECONDS", "25")), 50)
)
AUTH_SESSION_TTL_HOURS = int(os.getenv("DMS_AUTH_SESSION_TTL_HOURS", "168"))
ADMIN_SESSION_TTL_HOURS = int(os.getenv("DMS_ADMIN_SESSION_TTL_HOURS", "12"))
ENROLLMENT_CODE_TTL_MINUTES = int(os.getenv("DMS_ENROLLMENT_CODE_TTL_MINUTES", "15"))
TELEGRAM_BIND_CODE_TTL_MINUTES = int(os.getenv("DMS_TELEGRAM_BIND_CODE_TTL_MINUTES", "10"))
DRIVING_CHALLENGE_TTL_SECONDS = max(
    30, min(int(os.getenv("DMS_DRIVING_CHALLENGE_TTL_SECONDS", "180")), 600)
)
DRIVING_GRANT_TTL_SECONDS = max(
    30, min(int(os.getenv("DMS_DRIVING_GRANT_TTL_SECONDS", "120")), 300)
)
ADAS_CONFIG = load_adas_config(BASE_DIR)
adas_pipeline = ADASPipeline(ADAS_CONFIG)
_adas_processing_lock = Lock()
DMS_ATTENTION_CONFIG = load_dms_attention_config()
dms_attention_registry = AttentionRegistry(DMS_ATTENTION_CONFIG)
EYE_STATE_CNN_ENABLED = os.getenv("EYE_STATE_CNN_ENABLED", "0") == "1"
_eye_artifacts = BASE_DIR.parent / "ai_artifacts" / "models"
EYE_STATE_CNN_MODEL_PATH = Path(os.getenv(
    "EYE_STATE_CNN_MODEL_PATH", str(_eye_artifacts / "eye_state_v1.onnx")
))
EYE_STATE_CNN_METADATA_PATH = Path(os.getenv(
    "EYE_STATE_CNN_METADATA_PATH", str(EYE_STATE_CNN_MODEL_PATH.with_name("metadata.json"))
))
EYE_STATE_CNN_SHA256 = os.getenv(
    "EYE_STATE_CNN_SHA256",
    "94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9",
).strip().lower()
_eye_cnn_lock = Lock()
_eye_cnn_model = None
_eye_cnn_load_failed = False
_eye_cnn_trackers: dict[str, tuple[HybridEyeEvidence, float]] = {}
YAWNING_CNN_ENABLED = os.getenv("YAWNING_CNN_ENABLED", "0") == "1"
_yawning_artifacts = BASE_DIR.parent / "ai_artifacts" / "yawning" / "models"
YAWNING_CNN_MODEL_PATH = _yawning_artifacts / "yawning_v1.onnx"
YAWNING_CNN_METADATA_PATH = _yawning_artifacts / "metadata.json"
YAWNING_CNN_DETECTOR_PATH = _yawning_artifacts / "blaze_face_short_range.tflite"
YAWNING_CNN_SHA256 = "ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6"
YAWNING_CNN_DETECTOR_SHA256 = os.getenv("YAWNING_CNN_DETECTOR_SHA256", RECOVERED_BLAZEFACE_SHA256).strip().lower()
_yawning_cnn_lock = Lock()
_yawning_cnn_model = None
_yawning_cnn_detector = None
_yawning_cnn_load_failed = False
_yawning_cnn_trackers: dict[str, tuple[HybridYawningEvidence, float, float, dict]] = {}


def _yawning_cnn_evidence(key: str, payload: dict, attention: dict, timestamp_seconds: float) -> dict:
    """Bounded shadow evidence. Never modifies MAR attention or alert signals."""
    global _yawning_cnn_model, _yawning_cnn_detector, _yawning_cnn_load_failed
    unknown = {"state": "UNKNOWN", "yawn_probability": None,
               "no_yawn_probability": None, "confidence": None, "inference_ms": None}
    with _yawning_cnn_lock:
        now = time.monotonic()
        for old_key, (_, touched, _, _) in list(_yawning_cnn_trackers.items()):
            if now - touched > 90:
                _yawning_cnn_trackers.pop(old_key, None)
        if payload.get("reset") or not payload.get("face_detected"):
            _yawning_cnn_trackers.pop(key, None)
        if not payload.get("face_detected"):
            return {"status": "UNAVAILABLE", "reason": "FACE_NOT_DETECTED", "roi_status": "NO_FACE",
                    "cnn": unknown, "hybrid": None, "alert_authorized": False}
        if not YAWNING_CNN_DETECTOR_PATH.is_file():
            _yawning_cnn_trackers.pop(key, None)
            get_model_registry().update_status(
                "yawning_v1", "DEGRADED", reason="BLAZEFACE_ASSET_MISSING"
            )
            return {"status": "UNAVAILABLE", "reason": "BLAZEFACE_ASSET_MISSING",
                    "roi_status": "UNAVAILABLE", "cnn": unknown, "hybrid": None,
                    "alert_authorized": False}
        if not YAWNING_CNN_DETECTOR_SHA256:
            _yawning_cnn_trackers.pop(key, None)
            get_model_registry().update_status(
                "yawning_v1", "DEGRADED", reason="BLAZEFACE_SHA256_PIN_MISSING"
            )
            return {"status": "UNAVAILABLE", "reason": "BLAZEFACE_SHA256_PIN_MISSING",
                    "roi_status": "UNAVAILABLE", "cnn": unknown, "hybrid": None,
                    "alert_authorized": False}
        raw = payload.get("yawning_frame")
        if raw is None:
            previous = _yawning_cnn_trackers.get(key)
            if previous and 0 <= timestamp_seconds - previous[2] <= 0.75:
                return {**previous[3], "status": "HELD",
                        "observation_age_ms": round((timestamp_seconds - previous[2]) * 1000)}
            return {"status": "UNAVAILABLE", "reason": "FRAME_NOT_SCHEDULED",
                    "roi_status": "UNKNOWN", "cnn": unknown, "hybrid": None,
                    "alert_authorized": False}
        try:
            frame = decode_yawning_frame(raw)
        except YawningContractError:
            _yawning_cnn_trackers.pop(key, None)
            return {"status": "UNAVAILABLE", "reason": "INVALID_FRAME",
                    "roi_status": "INVALID", "cnn": unknown, "hybrid": None,
                    "alert_authorized": False}
        if _yawning_cnn_model is None and not _yawning_cnn_load_failed:
            try:
                _yawning_cnn_model = YawningModel.load(
                    YAWNING_CNN_MODEL_PATH, YAWNING_CNN_METADATA_PATH,
                    pinned_sha256=YAWNING_CNN_SHA256)
                _yawning_cnn_detector = BlazeFaceRoi(
                    YAWNING_CNN_DETECTOR_PATH, YAWNING_CNN_DETECTOR_SHA256)
                get_model_registry().update_status(
                    "yawning_v1",
                    "SHADOW",
                    warmup_status="WARMED",
                    provider="onnxruntime_cpu",
                    sha256_verified=True,
                )
            except Exception as exc:
                _yawning_cnn_load_failed = True
                get_model_registry().update_status(
                    "yawning_v1", "ERROR", reason=type(exc).__name__
                )
        if _yawning_cnn_model is None or _yawning_cnn_detector is None:
            _yawning_cnn_trackers.pop(key, None)
            return {"status": "UNAVAILABLE", "reason": "MODEL_UNAVAILABLE",
                    "roi_status": "UNAVAILABLE", "cnn": unknown, "hybrid": None,
                    "alert_authorized": False}
        try:
            face, roi_status = _yawning_cnn_detector.detect(frame)
            cnn = _yawning_cnn_model.predict(face) if face is not None else unknown
            if face is not None:
                get_model_registry().record_inference(
                    "yawning_v1", cnn.get("inference_ms"), ok=True
                )
                get_async_pipeline().record_direct(
                    "yawning", latency_ms=cnn.get("inference_ms"), ok=True
                )
            previous = _yawning_cnn_trackers.get(key)
            tracker = previous[0] if previous else HybridYawningEvidence()
            hybrid = tracker.update(timestamp_seconds, cnn if face is not None else None,
                                    attention["mouth"], attention["head_pose"], roi_status)
            result = {"status": "ACTIVE" if face is not None else "UNAVAILABLE",
                      "version": _yawning_cnn_model.version,
                      "reason": hybrid["reason"], "roi_status": roi_status,
                      "cnn": cnn, "mar_state": attention["mouth"]["state"],
                      "mar": attention["mouth"]["mar"], "hybrid": hybrid,
                      "alert_authorized": False}
            if len(_yawning_cnn_trackers) >= 128 and key not in _yawning_cnn_trackers:
                _yawning_cnn_trackers.pop(next(iter(_yawning_cnn_trackers)))
            _yawning_cnn_trackers[key] = (tracker, now, timestamp_seconds, result)
            return result
        except Exception as exc:
            _yawning_cnn_trackers.pop(key, None)
            get_model_registry().record_inference(
                "yawning_v1", None, ok=False, error=type(exc).__name__
            )
            get_async_pipeline().record_direct("yawning", latency_ms=None, ok=False)
            return {"status": "ERROR", "reason": "INFERENCE_FAILED",
                    "roi_status": "UNKNOWN", "cnn": unknown, "hybrid": None,
                    "alert_authorized": False}


def _clear_eye_cnn_tracker(key: str) -> None:
    with _eye_cnn_lock:
        _eye_cnn_trackers.pop(key, None)


def _eye_cnn_evidence(key: str, payload: dict, attention: dict, timestamp_seconds: float) -> dict:
    """Optional diagnostic branch; all failures remain UNKNOWN and never alter attention."""
    global _eye_cnn_model, _eye_cnn_load_failed
    unknown = {"state": "UNKNOWN", "closed_probability": None,
               "open_probability": None, "inference_ms": None}
    crops = payload.get("eye_crops")
    if not payload.get("face_detected") or not isinstance(crops, dict):
        _clear_eye_cnn_tracker(key)
        return {"status": "FALLBACK", "reason": "EYE_CROPS_MISSING",
                "left": unknown, "right": unknown, "hybrid": None}
    if not EYE_STATE_CNN_SHA256:
        _clear_eye_cnn_tracker(key)
        return {"status": "FALLBACK", "reason": "SHA256_PIN_MISSING",
                "left": unknown, "right": unknown, "hybrid": None}
    try:
        left_image = decode_eye_crop(crops.get("left"))
        right_image = decode_eye_crop(crops.get("right"))
    except ModelContractError:
        _clear_eye_cnn_tracker(key)
        return {"status": "FALLBACK", "reason": "EYE_CROPS_INVALID",
                "left": unknown, "right": unknown, "hybrid": None}
    with _eye_cnn_lock:
        if _eye_cnn_model is None and not _eye_cnn_load_failed:
            try:
                _eye_cnn_model = EyeStateModel.load(
                    EYE_STATE_CNN_MODEL_PATH, EYE_STATE_CNN_METADATA_PATH,
                    pinned_sha256=EYE_STATE_CNN_SHA256,
                )
                get_model_registry().update_status(
                    "eye_state_v1",
                    "SHADOW",
                    warmup_status="WARMED",
                    provider="onnxruntime_cpu",
                    sha256_verified=True,
                )
            except Exception as exc:
                # Optional diagnostic inference must not turn attention into HTTP 500.
                _eye_cnn_load_failed = True
                get_model_registry().update_status(
                    "eye_state_v1", "ERROR", reason=type(exc).__name__
                )
        model = _eye_cnn_model
    if model is None:
        _clear_eye_cnn_tracker(key)
        return {"status": "FALLBACK", "reason": "MODEL_UNAVAILABLE",
                "left": unknown, "right": unknown, "hybrid": None}
    try:
        left = model.predict(left_image)
        right = model.predict(right_image)
        eye_ms = [v for v in (left.get("inference_ms"), right.get("inference_ms")) if isinstance(v, (int, float))]
        total_eye_ms = float(sum(eye_ms)) if eye_ms else None
        get_model_registry().record_inference("eye_state_v1", total_eye_ms, ok=True)
        get_async_pipeline().record_direct("eye_state", latency_ms=total_eye_ms, ok=True)
        with _eye_cnn_lock:
            if payload.get("reset"):
                _eye_cnn_trackers.pop(key, None)
            for old_key, (_, touched) in list(_eye_cnn_trackers.items()):
                if time.monotonic() - touched > 90:
                    _eye_cnn_trackers.pop(old_key, None)
            if key not in _eye_cnn_trackers:
                if len(_eye_cnn_trackers) >= 128:
                    _eye_cnn_trackers.pop(next(iter(_eye_cnn_trackers)))
                _eye_cnn_trackers[key] = (HybridEyeEvidence(), time.monotonic())
            tracker, _ = _eye_cnn_trackers[key]
            hybrid = tracker.update(timestamp_seconds, left, right,
                                    attention["eye_state"],
                                    attention["eye_calibration_ready"])
            _eye_cnn_trackers[key] = (tracker, time.monotonic())
        return {"status": "ACTIVE", "version": model.version, "reason": None, "left": left,
                "right": right, "hybrid": hybrid}
    except Exception as exc:
        _clear_eye_cnn_tracker(key)
        get_model_registry().record_inference("eye_state_v1", None, ok=False, error=type(exc).__name__)
        get_async_pipeline().record_direct("eye_state", latency_ms=None, ok=False)
        return {"status": "ERROR", "reason": "INFERENCE_FAILED",
                "left": unknown, "right": unknown, "hybrid": None}


artifact: Dict[str, Any] | None = None
model = None
idx_to_label: Dict[int, str] = {}

hand_artifact: Dict[str, Any] | None = None
hand_model = None
hand_idx_to_label: Dict[int, str] = {}
hand_vec_len: int = 126  # khớp artifact vec_len (63 = collect_hands normalize + dominant hand)

smoking_artifact: Dict[str, Any] | None = None
smoking_model = None
smoking_idx_to_label: Dict[int, str] = {}
smoking_vec_len: int = 1434
smoking_model_error = "not_loaded"
_smoking_load_attempted = False
_smoking_load_lock = Lock()
_smoking_inference_lock = Lock()

phone_artifact: Dict[str, Any] | None = None
phone_model = None
phone_idx_to_label: Dict[int, str] = {}
phone_image_size: int | None = None

phone_yolo_model = None          # ultralytics YOLO (fallback, cần PyTorch)
phone_yolo_onnx  = None          # onnxruntime InferenceSession (ưu tiên, nhẹ ~40MB)
phone_yolo_error = "not_loaded"


DATABASE_URL = os.getenv("DATABASE_URL", "")  # Render PostgreSQL internal URL
DB_BACKEND = os.getenv("DB_BACKEND", "mysql").strip().lower()
if DB_BACKEND not in ("mysql", "postgres"):
    raise ValueError("DB_BACKEND must be mysql or postgres")
POSTGRES_ACTIVE = DB_BACKEND == "postgres"


def get_mysql_conn():
    """Kết nối database:
    - Render: set DB_BACKEND=postgres (+ DATABASE_URL) để dùng PostgreSQL
    - Local: mặc định DB_BACKEND=mysql để dùng MariaDB/MySQL
    """
    if POSTGRES_ACTIVE:
        if not DATABASE_URL or not POSTGRES_AVAILABLE:
            raise RuntimeError("PostgreSQL requires DATABASE_URL and psycopg2")
        conn = psycopg2.connect(DATABASE_URL, cursor_factory=psycopg2.extras.DictCursor,
                                connect_timeout=5, options="-c statement_timeout=10000")
        return conn
    if not MYSQL_AVAILABLE:
        raise RuntimeError(
            "DB_BACKEND=mysql nhưng thiếu PyMySQL. Cài PyMySQL hoặc đặt DB_BACKEND=postgres trên Render."
        )
    return pymysql.connect(**MYSQL_CONFIG)


def _utc_string(value: datetime | None = None) -> str:
    return (value or datetime.utcnow()).strftime("%Y-%m-%d %H:%M:%S")


def _valid_driver_id(value: str) -> bool:
    """Keep identifiers URL/DB friendly without silently rewriting user input."""
    return bool(
        value
        and len(value) <= 64
        and value[0].isalnum()
        and all(char.isalnum() or char in "._-" for char in value)
    )


def _insert_session(cur, principal: Principal, ttl_hours: int) -> tuple[str, str]:
    token = generate_secret()
    now_dt = datetime.utcnow()
    expires_dt = now_dt + timedelta(hours=max(1, ttl_hours))
    cur.execute(
        """
        INSERT INTO dms_auth_sessions
            (token_hash, driver_id, role, created_at, expires_at, revoked_at)
        VALUES (%s, %s, %s, %s, %s, NULL)
        """,
        (
            hash_secret(token),
            principal.driver_id,
            principal.role,
            _utc_string(now_dt),
            _utc_string(expires_dt),
        ),
    )
    return token, _utc_string(expires_dt)


def _insert_one_time_code(cur, driver_id: str, purpose: str, ttl_minutes: int) -> tuple[str, str]:
    code = generate_secret()
    now_dt = datetime.utcnow()
    expires_dt = now_dt + timedelta(minutes=max(1, ttl_minutes))
    cur.execute(
        """
        UPDATE dms_one_time_codes
        SET used_at = %s
        WHERE driver_id = %s AND purpose = %s AND used_at IS NULL
        """,
        (_utc_string(now_dt), driver_id, purpose),
    )
    cur.execute(
        """
        INSERT INTO dms_one_time_codes
            (code_hash, driver_id, purpose, created_at, expires_at, used_at)
        VALUES (%s, %s, %s, %s, %s, NULL)
        """,
        (
            hash_secret(code),
            driver_id,
            purpose,
            _utc_string(now_dt),
            _utc_string(expires_dt),
        ),
    )
    return code, _utc_string(expires_dt)


def _authenticate_request() -> Principal | None:
    token = extract_bearer_token(request.headers.get("Authorization"))
    if token is None:
        return None
    # Token validation is read-only. Auth issuance initializes its schema explicitly.
    return _principal_for_session_hash(hash_secret(token), ensure_schema=False)


def _principal_for_session_hash(token_hash: str, *, ensure_schema: bool = True) -> Principal | None:

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            if ensure_schema:
                ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
            cur.execute(
                """
                SELECT driver_id, role, expires_at, revoked_at
                FROM dms_auth_sessions
                WHERE token_hash = %s
                LIMIT 1
                """,
                (token_hash,),
            )
            row = cur.fetchone()
    finally:
        conn.close()

    if not row or row.get("revoked_at") is not None:
        return None
    try:
        expires_at = parse_database_datetime(row["expires_at"])
        if expires_at <= datetime.utcnow():
            return None
    except (KeyError, TypeError, ValueError):
        return None

    role = str(row.get("role") or "")
    driver_id = str(row.get("driver_id") or "").strip() or None
    if role not in ("admin", "driver") or (role == "driver" and not driver_id):
        return None
    return Principal(
        role=role,
        driver_id=driver_id,
        session_id=token_hash,
        expires_at=_utc_string(expires_at),
    )


def require_auth(*, admin: bool = False):
    def decorate(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            principal = _authenticate_request()
            if principal is None:
                return jsonify({"error": "Authentication required"}), 401
            if admin and not principal.is_admin:
                return jsonify({"error": "Admin access required"}), 403
            g.auth_principal = principal
            return view(*args, **kwargs)

        return wrapped

    return decorate


def _authorize_driver(driver_id: str) -> Any | None:
    principal: Principal = g.auth_principal
    if principal.is_admin or principal.driver_id == driver_id:
        return None
    return jsonify({"error": "Access denied"}), 403


def _authorize_session_row(cur, session_id: int, *, lock: bool = False) -> tuple[Dict[str, Any] | None, Any | None]:
    cur.execute(
        "SELECT id, driver_id, started_at, ended_at FROM driving_sessions WHERE id = %s LIMIT 1" + (" FOR UPDATE" if lock else ""),
        (session_id,),
    )
    row = cur.fetchone()
    if not row:
        return None, (jsonify({"error": "session_id khong ton tai."}), 404)
    denied = _authorize_driver(str(row.get("driver_id") or ""))
    return row, denied


@app.post("/api/auth/admin/session")
def create_admin_session() -> Any:
    configured_secret = os.getenv("DMS_ADMIN_BOOTSTRAP_SECRET", "").strip()
    if not configured_secret:
        return jsonify({
            "code": "admin_auth_unavailable",
            "error": "Admin authentication unavailable",
        }), 503
    payload = request.get_json(silent=True) or {}
    supplied_secret = str(payload.get("bootstrap_secret") or "")
    if not supplied_secret or not hmac.compare_digest(supplied_secret, configured_secret):
        return jsonify({
            "code": "invalid_admin_credentials",
            "error": "Invalid credentials",
        }), 401

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
            token, expires_at = _insert_session(
                cur, Principal(role="admin"), ADMIN_SESSION_TTL_HOURS
            )
        conn.commit()
    finally:
        conn.close()
    return jsonify({"access_token": token, "token_type": "Bearer", "expires_at": expires_at})


@app.post("/api/admin/enrollment-code")
@require_auth(admin=True)
def create_enrollment_code() -> Any:
    payload = request.get_json(silent=True) or {}
    driver_id = str(payload.get("driver_id") or "").strip()
    if not _valid_driver_id(driver_id):
        return jsonify({
            "code": "invalid_driver_id",
            "error": "driver_id must be 1-64 letters, numbers, dots, underscores or hyphens",
        }), 400

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
            code, expires_at = _insert_one_time_code(
                cur, driver_id, "driver_enrollment", ENROLLMENT_CODE_TTL_MINUTES
            )
        conn.commit()
    finally:
        conn.close()
    return jsonify({"driver_id": driver_id, "enrollment_code": code, "expires_at": expires_at})


@app.post("/api/auth/enroll")
def enroll_driver_session() -> Any:
    payload = request.get_json(silent=True) or {}
    driver_id = str(payload.get("driver_id") or "").strip()
    code = str(payload.get("enrollment_code") or "").strip()
    if not _valid_driver_id(driver_id) or not code:
        return jsonify({
            "code": "invalid_enrollment_input",
            "error": "driver_id and enrollment_code are required",
        }), 400
    if len(code) > 512:
        return jsonify({
            "code": "invalid_enrollment_code",
            "error": "Invalid enrollment code",
        }), 401

    now_dt = datetime.utcnow()
    now = _utc_string(now_dt)
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
            cur.execute(
                """
                SELECT driver_id, purpose, expires_at, used_at
                FROM dms_one_time_codes
                WHERE code_hash = %s
                LIMIT 1
                """,
                (hash_secret(code),),
            )
            row = cur.fetchone()
            if not row or str(row.get("purpose")) != "driver_enrollment":
                return jsonify({
                    "code": "invalid_enrollment_code",
                    "error": "Invalid enrollment code",
                }), 401
            if str(row.get("driver_id")) != driver_id:
                return jsonify({
                    "code": "driver_id_mismatch",
                    "error": "Enrollment code does not match driver_id",
                }), 403
            if row.get("used_at") is not None:
                return jsonify({
                    "code": "enrollment_code_used",
                    "error": "Enrollment code has already been used",
                }), 409
            try:
                code_expired = parse_database_datetime(row.get("expires_at")) <= now_dt
            except (TypeError, ValueError):
                code_expired = True
            if code_expired:
                return jsonify({
                    "code": "enrollment_code_expired",
                    "error": "Enrollment code has expired",
                }), 410
            cur.execute(
                """
                UPDATE dms_one_time_codes
                SET used_at = %s
                WHERE code_hash = %s AND used_at IS NULL AND expires_at > %s
                """,
                (now, hash_secret(code), now),
            )
            if cur.rowcount != 1:
                return jsonify({
                    "code": "enrollment_code_replayed",
                    "error": "Enrollment code was already used or expired",
                }), 409
            token, expires_at = _insert_session(
                cur, Principal(role="driver", driver_id=driver_id), AUTH_SESSION_TTL_HOURS
            )
        conn.commit()
    finally:
        conn.close()
    return jsonify(
        {
            "access_token": token,
            "token_type": "Bearer",
            "expires_at": expires_at,
            "driver_id": driver_id,
        }
    )


@app.get("/api/auth/me")
@require_auth()
def auth_me() -> Any:
    principal: Principal = g.auth_principal
    return jsonify({
        "role": principal.role,
        "driver_id": principal.driver_id,
        "expires_at": principal.expires_at,
    })


@app.post("/api/auth/logout")
@require_auth()
def auth_logout() -> Any:
    token = extract_bearer_token(request.headers.get("Authorization"))
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
            cur.execute(
                "UPDATE dms_auth_sessions SET revoked_at = %s WHERE token_hash = %s",
                (_utc_string(), hash_secret(token or "")),
            )
        conn.commit()
    finally:
        conn.close()
    return jsonify({"ok": True})


def _ensure_identity_tables(cur) -> None:
    if POSTGRES_ACTIVE:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driver_identity (
                driver_id      VARCHAR(64) PRIMARY KEY,
                name           VARCHAR(255),
                embedding_json TEXT NOT NULL,
                image_base64   TEXT,
                created_at     TIMESTAMP NOT NULL
            )
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driver_telegram_owner (
                driver_id         VARCHAR(64) PRIMARY KEY,
                telegram_chat_id  BIGINT NOT NULL,
                telegram_user_id  BIGINT NULL,
                created_at        TIMESTAMP NOT NULL,
                updated_at        TIMESTAMP NOT NULL
            )
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS identity_decision_requests (
                request_id           BIGSERIAL PRIMARY KEY,
                driver_id            VARCHAR(64) NOT NULL,
                status               VARCHAR(16) NOT NULL,
                reason               VARCHAR(64) NULL,
                similarity           DOUBLE PRECISION NULL,
                threshold            DOUBLE PRECISION NULL,
                requested_at         TIMESTAMP NOT NULL,
                expires_at           TIMESTAMP NOT NULL,
                decided_at           TIMESTAMP NULL,
                decided_by_chat_id   BIGINT NULL,
                telegram_chat_id     BIGINT NULL,
                telegram_message_id  BIGINT NULL
            )
            """
        )
        cur.execute(
            "CREATE INDEX IF NOT EXISTS idx_identity_driver ON identity_decision_requests (driver_id)"
        )
        cur.execute(
            "CREATE INDEX IF NOT EXISTS idx_identity_status ON identity_decision_requests (status)"
        )
        cur.execute(
            "CREATE INDEX IF NOT EXISTS idx_identity_expires ON identity_decision_requests (expires_at)"
        )
    else:
        # MariaDB/MySQL schema
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driver_identity (
                driver_id      VARCHAR(64) PRIMARY KEY,
                name           VARCHAR(255),
                embedding_json LONGTEXT NOT NULL,
                image_base64   LONGTEXT,
                created_at     DATETIME NOT NULL
            ) ENGINE=InnoDB
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driver_telegram_owner (
                driver_id         VARCHAR(64) PRIMARY KEY,
                telegram_chat_id  BIGINT NOT NULL,
                telegram_user_id  BIGINT NULL,
                created_at        DATETIME NOT NULL,
                updated_at        DATETIME NOT NULL
            ) ENGINE=InnoDB
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS identity_decision_requests (
                request_id           BIGINT AUTO_INCREMENT PRIMARY KEY,
                driver_id            VARCHAR(64) NOT NULL,
                status               VARCHAR(16) NOT NULL,
                reason               VARCHAR(64) NULL,
                similarity           DOUBLE NULL,
                threshold            DOUBLE NULL,
                requested_at         DATETIME NOT NULL,
                expires_at           DATETIME NOT NULL,
                decided_at           DATETIME NULL,
                decided_by_chat_id   BIGINT NULL,
                telegram_chat_id     BIGINT NULL,
                telegram_message_id  BIGINT NULL,
                INDEX idx_identity_driver (driver_id),
                INDEX idx_identity_status (status),
                INDEX idx_identity_expires (expires_at)
            ) ENGINE=InnoDB
            """
        )

    # Persist lazy schema creation also on read-only/early-return requests.
    cur.connection.commit()


def _ensure_driving_session_tables(cur) -> None:
    if POSTGRES_ACTIVE:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driving_sessions (
                id         BIGSERIAL PRIMARY KEY,
                driver_id  VARCHAR(64) NULL,
                label      VARCHAR(128) NULL,
                started_at TIMESTAMP NOT NULL,
                ended_at   TIMESTAMP NULL
            )
            """
        )
        cur.execute(
            "CREATE INDEX IF NOT EXISTS idx_driving_driver ON driving_sessions (driver_id)"
        )
        cur.execute(
            "CREATE INDEX IF NOT EXISTS idx_driving_started ON driving_sessions (started_at)"
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driving_session_alerts (
                session_id BIGINT NOT NULL,
                alert_type VARCHAR(32) NOT NULL,
                count      INT NOT NULL DEFAULT 0,
                PRIMARY KEY (session_id, alert_type)
            )
            """
        )
        cur.execute(
            "CREATE INDEX IF NOT EXISTS idx_dsa_session ON driving_session_alerts (session_id)"
        )
    else:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driving_sessions (
                id         BIGINT AUTO_INCREMENT PRIMARY KEY,
                driver_id  VARCHAR(64) NULL,
                label      VARCHAR(128) NULL,
                started_at DATETIME NOT NULL,
                ended_at   DATETIME NULL,
                INDEX idx_driving_driver (driver_id),
                INDEX idx_driving_started (started_at)
            ) ENGINE=InnoDB
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driving_session_alerts (
                session_id BIGINT NOT NULL,
                alert_type VARCHAR(32) NOT NULL,
                count      INT NOT NULL DEFAULT 0,
                PRIMARY KEY (session_id, alert_type),
                INDEX idx_dsa_session (session_id)
            ) ENGINE=InnoDB
            """
        )

    cur.connection.commit()


DRIVING_ALERT_TYPES = frozenset(
    {
        "phone",
        "smoking",
        "drowsy",
        "yawning",
        "distraction",
        "high_risk",
        "identity_lock",
        "landmark_risk",
        "other",
    }
)


def _telegram_call(
    method: str,
    payload: Dict[str, Any],
    *,
    request_timeout: int = 10,
) -> Dict[str, Any]:
    if os.getenv('DMS_DISABLE_EXTERNAL_INTEGRATIONS') == '1':
        raise RuntimeError('External integrations disabled for this process')
    if not TELEGRAM_BOT_TOKEN:
        raise RuntimeError("Missing TELEGRAM_BOT_TOKEN")
    api_url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/{method}"
    body = parse.urlencode(payload).encode("utf-8")
    req = urlrequest.Request(api_url, data=body, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        with urlrequest.urlopen(req, timeout=request_timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if not data.get("ok"):
                raise RuntimeError("Telegram rejected the request")
            return data
    except Exception as error:
        # URL includes the token: never propagate an HTTP exception's URL/body.
        app.logger.error(
            "Telegram request failed method=%s type=%s status=%s",
            method,
            type(error).__name__,
            getattr(error, "code", None),
        )
        raise RuntimeError("Telegram request failed") from None


def _telegram_send_decision_message(
    chat_id: int,
    driver_id: str,
    request_id: int,
    similarity: float | None,
    threshold: float | None,
    timeout_sec: int,
) -> int:
    sim_txt = f"{(similarity or 0) * 100:.2f}%" if similarity is not None else "--"
    thr_txt = f"{(threshold or 0) * 100:.2f}%" if threshold is not None else "--"
    text = (
        "CANH BAO XE KHONG CHINH CHU\n"
        f"Driver ID: {driver_id}\n"
        f"Similarity: {sim_txt}\n"
        f"Threshold: {thr_txt}\n"
        f"Thoi gian cho phep phan hoi: {timeout_sec}s\n\n"
        "Chon Accept de cho phep xe di chuyen, Reject de khoa may."
    )
    keyboard = {
        "inline_keyboard": [
            [
                {"text": "Accept", "callback_data": f"idr:accept:{request_id}"},
                {"text": "Reject", "callback_data": f"idr:reject:{request_id}"},
            ]
        ]
    }
    data = _telegram_call(
        "sendMessage",
        {
            "chat_id": str(chat_id),
            "text": text,
            "reply_markup": json.dumps(keyboard, ensure_ascii=True),
        },
    )
    msg = data.get("result") or {}
    msg_id = msg.get("message_id")
    if not isinstance(msg_id, int):
        raise RuntimeError("Telegram response missing message_id")
    return msg_id


def _telegram_send_verification_challenge(
    chat_id: int,
    driver_id: str,
    challenge_id: str,
    purpose: str,
    timeout_sec: int,
) -> int:
    purpose_text = {
        START_DRIVING_SESSION: "BAT DAU PHIEN LAI XE",
        IDENTITY_INITIAL_ENROLL: "DANG KY SINH TRAC HOC LAN DAU",
        IDENTITY_REPLACE: "THAY THE SINH TRAC HOC",
    }.get(purpose, purpose)
    text = (
        f"YEU CAU {purpose_text}\n"
        f"Driver ID: {driver_id}\n"
        f"Challenge: {challenge_id}\n"
        f"Het han sau: {timeout_sec}s\n\n"
        "Chi chap nhan neu ban dang cho phep tai xe bat dau phien."
    )
    keyboard = {
        "inline_keyboard": [
            [
                {"text": "Approve", "callback_data": f"dvg:approve:{challenge_id}"},
                {"text": "Reject", "callback_data": f"dvg:reject:{challenge_id}"},
            ]
        ]
    }
    data = _telegram_call(
        "sendMessage",
        {
            "chat_id": str(chat_id),
            "text": text,
            "reply_markup": json.dumps(keyboard, ensure_ascii=True),
        },
    )
    msg = data.get("result") or {}
    msg_id = msg.get("message_id")
    if not isinstance(msg_id, int):
        raise RuntimeError("Telegram response missing message_id")
    return msg_id


def _telegram_answer_callback(callback_query_id: str, text: str) -> bool:
    try:
        _telegram_call(
            "answerCallbackQuery",
            {"callback_query_id": callback_query_id, "text": text, "show_alert": "false"},
        )
    except RuntimeError:
        # Telegram rejects acknowledgements for old callback queries. The
        # database decision must remain authoritative and the update must not
        # become a poison message in long-polling mode.
        app.logger.warning("Telegram callback acknowledgement was not accepted")
        return False
    return True


def _telegram_send_text(chat_id: int, text: str) -> None:
    _telegram_call("sendMessage", {"chat_id": str(chat_id), "text": text})


def _compat_joblib_load(path: Path) -> Any:
    """Load a trusted local artifact without training or rewriting it."""
    key = path.stem.replace("_model", "")
    try:
        with warnings.catch_warnings(record=True) as captured:
            warnings.simplefilter("always")
            value = joblib.load(path)
        mismatches = [warning.message for warning in captured
                      if type(warning.message).__name__ == "InconsistentVersionWarning"]
        _model_compatibility[key] = {
            "status": "VERSION_MISMATCH" if mismatches else "LOADED",
            "trained_versions": sorted({str(w.original_sklearn_version) for w in mismatches}),
            "runtime_versions": sorted({str(w.current_sklearn_version) for w in mismatches}),
        }
        return value
    except Exception:
        _model_compatibility[key] = {"status": "LOAD_FAILED"}
        raise


def load_model() -> None:
    global artifact, model, idx_to_label
    artifact = None
    model = None
    idx_to_label = {}

    if not MODEL_PATH.exists():
        return

    try:
        artifact = _compat_joblib_load(MODEL_PATH)
    except Exception:
        app.logger.exception("Landmark model artifact is incompatible or invalid")
        return

    if artifact is None:
        return

    model = artifact.get("model")
    label_to_idx = artifact.get("label_to_idx", {})
    idx_to_label = {v: k for k, v in label_to_idx.items()}


def load_hand_model() -> None:
    global hand_artifact, hand_model, hand_idx_to_label, hand_vec_len
    hand_artifact = None
    hand_model = None
    hand_idx_to_label = {}
    hand_vec_len = 126

    if not HAND_MODEL_PATH.exists():
        return

    try:
        hand_artifact = _compat_joblib_load(HAND_MODEL_PATH)
    except Exception:
        app.logger.exception("Hand model artifact is incompatible or invalid")
        return

    if hand_artifact is None:
        return

    hand_model = hand_artifact.get("model")
    label_to_idx = hand_artifact.get("label_to_idx", {})
    hand_idx_to_label = {v: k for k, v in label_to_idx.items()}
    try:
        hand_vec_len = int(hand_artifact.get("vec_len", 126))
    except (TypeError, ValueError):
        hand_vec_len = 126


def _smoking_manifest_status() -> tuple[bool, str, Dict[str, Any] | None]:
    """Validate the manifest without trusting landmark-only smoking evidence."""

    if DISABLE_SMOKING_DETECT:
        return False, "disabled", None
    if not SMOKING_MODEL_PATH.is_file():
        return False, "model_missing", None
    if not SMOKING_MODEL_MANIFEST_PATH.is_file():
        return False, "manifest_missing", None
    try:
        manifest = json.loads(SMOKING_MODEL_MANIFEST_PATH.read_text(encoding="utf-8"))
        if not isinstance(manifest, dict) or int(manifest.get("schema_version", 0)) != 1:
            return False, "manifest_invalid", None
        # A FaceMesh vector describes facial geometry only. It contains no pixels
        # for a cigarette, smoke, or hand-to-mouth object. A high random-split
        # validation score can therefore be a dataset/session shortcut, not proof.
        if manifest.get("input_type", "face_mesh_landmarks") == "face_mesh_landmarks":
            return False, "visual_evidence_required", None
        # The current endpoint only implements landmark-vector preprocessing.
        # A visual model needs a separately reviewed image inference pipeline.
        return False, "visual_smoking_runtime_not_implemented", None
    except (OSError, TypeError, ValueError, json.JSONDecodeError):
        return False, "manifest_invalid", None


def load_smoking_model() -> None:
    """Load only a hash-bound, independently validated smoking artifact."""

    global joblib, smoking_artifact, smoking_model, smoking_idx_to_label
    global smoking_vec_len, smoking_model_error
    smoking_artifact = None
    smoking_model = None
    smoking_idx_to_label = {}
    smoking_vec_len = 1434

    valid, reason, manifest = _smoking_manifest_status()
    smoking_model_error = reason
    if not valid or manifest is None:
        return
    try:
        if joblib is None:
            import joblib as _joblib  # noqa: PLC0415

            joblib = _joblib
        loaded = _compat_joblib_load(SMOKING_MODEL_PATH)
        if not isinstance(loaded, dict):
            raise ValueError("artifact must be a mapping")
        model_candidate = loaded.get("model")
        label_to_idx = loaded.get("label_to_idx")
        if model_candidate is None or label_to_idx != {"no_smoking": 0, "smoking": 1}:
            raise ValueError("artifact labels are invalid")
        if int(loaded.get("vec_len", 0)) != int(manifest["vec_len"]):
            raise ValueError("artifact feature shape does not match manifest")
        if abs(
            float(loaded.get("validation_accuracy", 0.0))
            - float(manifest["validation_accuracy"])
        ) > 1e-9:
            raise ValueError("artifact validation metric does not match manifest")
    except Exception:
        smoking_model_error = "model_load_failed"
        app.logger.exception("Smoking model artifact is incompatible or invalid")
        return

    smoking_artifact = loaded
    smoking_model = model_candidate
    smoking_idx_to_label = {int(value): str(key) for key, value in label_to_idx.items()}
    smoking_vec_len = int(manifest["vec_len"])
    smoking_model_error = ""


def _ensure_smoking_model_loaded() -> None:
    global _smoking_load_attempted

    if _smoking_load_attempted:
        return
    with _smoking_load_lock:
        if _smoking_load_attempted:
            return
        load_smoking_model()
        _smoking_load_attempted = True


def load_phone_model() -> None:
    global phone_artifact, phone_model, phone_idx_to_label, phone_image_size
    if not PHONE_MODEL_PATH.exists():
        phone_artifact = None
        phone_model = None
        phone_idx_to_label = {}
        phone_image_size = None
        return

    phone_artifact = _compat_joblib_load(PHONE_MODEL_PATH)
    phone_model = phone_artifact.get("model")
    label_to_idx = phone_artifact.get("label_to_idx", {})
    phone_idx_to_label = {v: k for k, v in label_to_idx.items()}
    img_sz = phone_artifact.get("image_size")
    try:
        phone_image_size = int(img_sz) if img_sz is not None else None
    except (TypeError, ValueError):
        phone_image_size = None


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as model_file:
        for chunk in iter(lambda: model_file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _load_hash_pinned_yolo_pt(path: Path) -> Any:
    """Load only an explicitly trusted, hash-pinned local PyTorch artifact.

    Older Ultralytics checkpoints require ``weights_only=False``. That setting
    is never enabled for an unpinned artifact, and the process-global loader is
    restored even when YOLO construction raises.
    """
    if not ALLOW_TRUSTED_LOCAL_PT_MODELS:
        raise RuntimeError("local PyTorch model loading is disabled")
    expected = PHONE_YOLO_MODEL_SHA256
    if len(expected) != 64 or any(char not in "0123456789abcdef" for char in expected):
        raise RuntimeError("PHONE_YOLO_MODEL_SHA256 is required")
    if not hmac.compare_digest(_sha256_file(path), expected):
        raise RuntimeError("phone YOLO artifact hash mismatch")

    import torch as _torch  # noqa: PLC0415

    with _TORCH_LOAD_PATCH_LOCK:
        original_load = _torch.load

        def trusted_local_load(file, *args, **kwargs):
            kwargs.setdefault("weights_only", False)
            return original_load(file, *args, **kwargs)

        try:
            _torch.load = trusted_local_load
            return YOLO(str(path))
        finally:
            _torch.load = original_load


def _validate_phone_onnx_contract(session) -> None:
    """Only a verified one-class YOLOv8 phone schema can use the five-channel decoder."""
    inputs, outputs = session.get_inputs(), session.get_outputs()
    if len(inputs) != 1 or list(inputs[0].shape) != [1, 3, 640, 640] or inputs[0].type != "tensor(float)":
        raise ValueError("unsupported phone ONNX input")
    shape = list(outputs[0].shape) if len(outputs) == 1 else []
    if len(shape) != 3 or shape[:2] != [1, 5] or not isinstance(shape[2], int) or shape[2] <= 0:
        raise ValueError("unsupported single-class phone output")
    raw = session.get_modelmeta().custom_metadata_map.get("names")
    if not isinstance(raw, str) or len(raw) > 4096:
        raise ValueError("phone class mapping unavailable")
    try:
        names = ast.literal_eval(raw)
    except (ValueError, SyntaxError, TypeError, RecursionError) as exc:
        raise ValueError("invalid phone class mapping") from exc
    if isinstance(names, list):
        names = dict(enumerate(names))
    if not isinstance(names, dict) or len(names) != 1 or set(names) not in ({0}, {"0"}):
        raise ValueError("phone decoder requires exactly class zero")
    label = next(iter(names.values()))
    if not isinstance(label, str) or label.strip().lower() not in {"phone", "cell phone", "mobile phone"}:
        raise ValueError("class zero is not a verified phone label")


def load_phone_yolo_model() -> None:
    """Ưu tiên ONNX (onnxruntime). Fallback sang .pt nếu không có .onnx."""
    global phone_yolo_model, phone_yolo_onnx, phone_yolo_error

    if DISABLE_PHONE_YOLO:
        phone_yolo_model = None
        phone_yolo_onnx = None
        phone_yolo_error = "disabled"
        app.logger.info("phone YOLO disabled (DISABLE_PHONE_YOLO / Render 512MB)")
        return

    # --- ONNX (onnxruntime, ~80MB RAM) ---
    if PHONE_YOLO_ONNX_PATH.exists():
        try:
            import onnxruntime as ort  # noqa: PLC0415
            sess_opts = ort.SessionOptions()
            sess_opts.inter_op_num_threads = 1
            sess_opts.intra_op_num_threads = 1
            phone_yolo_onnx = ort.InferenceSession(
                str(PHONE_YOLO_ONNX_PATH),
                sess_options=sess_opts,
                providers=["CPUExecutionProvider"],
            )
            _validate_phone_onnx_contract(phone_yolo_onnx)
            phone_yolo_model = None
            phone_yolo_error = ""
            app.logger.info("phone_yolo.onnx loaded OK (onnxruntime)")
            return
        except Exception as exc:
            app.logger.warning("phone_yolo.onnx load failed, trying .pt: %s", exc)
            phone_yolo_onnx = None
            phone_yolo_error = "onnx_load_failed"

    # --- Fallback: ultralytics .pt (cần PyTorch ~200MB) ---
    if not PHONE_YOLO_MODEL_PATH.exists() or not YOLO_AVAILABLE:
        phone_yolo_model = None
        phone_yolo_error = "model_missing"
        return
    try:
        phone_yolo_model = _load_hash_pinned_yolo_pt(PHONE_YOLO_MODEL_PATH)
        phone_yolo_error = ""
        app.logger.info("phone_yolo.pt loaded OK (ultralytics fallback)")
    except Exception as exc:
        app.logger.warning("phone_yolo.pt load failed: %s", exc)
        phone_yolo_model = None
        phone_yolo_error = "pt_load_failed"


# --- ONNX inference helpers ---

def _yolo_letterbox(img, new_size: int = 640):
    """Resize + pad về new_size x new_size (letterbox). Trả về (img_padded, scale, (pad_w, pad_h))."""
    h, w = img.shape[:2]
    scale = min(new_size / h, new_size / w)
    nw, nh = int(round(w * scale)), int(round(h * scale))
    img_r = cv2.resize(img, (nw, nh))
    pad_w = (new_size - nw) / 2
    pad_h = (new_size - nh) / 2
    top, bottom = int(round(pad_h - 0.1)), int(round(pad_h + 0.1))
    left, right  = int(round(pad_w - 0.1)), int(round(pad_w + 0.1))
    img_p = cv2.copyMakeBorder(img_r, top, bottom, left, right,
                                cv2.BORDER_CONSTANT, value=(114, 114, 114))
    return img_p, scale, (pad_w, pad_h)


def _yolo_onnx_detect(session, img_bgr, conf_thres: float = 0.4, iou_thres: float = 0.5):
    """
    Chạy inference với onnxruntime session. Output YOLOv8: (1, 5, 8400).
    Trả về list dict {"label","x","y","w","h","prob"} với tọa độ chuẩn hóa [0,1].
    """
    orig_h, orig_w = img_bgr.shape[:2]
    _validate_phone_onnx_contract(session)
    img_pad, scale, (pad_w, pad_h) = _yolo_letterbox(img_bgr, 640)

    # Preprocess: BGR → RGB, HWC → CHW, normalize
    inp = cv2.cvtColor(img_pad, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    inp = np.transpose(inp, (2, 0, 1))[np.newaxis]  # (1,3,640,640)

    input_name = session.get_inputs()[0].name
    output = session.run(None, {input_name: inp})[0]  # (1, 5, 8400)
    if output.ndim != 3 or output.shape[0] != 1 or output.shape[1] != 5:
        raise ValueError("unsupported single-class phone output")
    preds = output[0].T  # (8400, 5): cx,cy,w,h,conf

    # Filter confidence
    mask = np.isfinite(preds).all(axis=1) & (preds[:, 4] >= conf_thres) & (preds[:, 4] <= 1) & (preds[:, 2] > 0) & (preds[:, 3] > 0)
    preds = preds[mask]
    if len(preds) == 0:
        return []

    # cx,cy,w,h in 640-space → x1,y1,x2,y2
    cx, cy, w, h = preds[:, 0], preds[:, 1], preds[:, 2], preds[:, 3]
    x1 = cx - w / 2
    y1 = cy - h / 2
    x2 = cx + w / 2
    y2 = cy + h / 2
    confs = preds[:, 4]

    # NMS via cv2
    boxes_cv = np.stack([x1, y1, w, h], axis=1).tolist()
    scores_cv = confs.tolist()
    indices = cv2.dnn.NMSBoxes(boxes_cv, scores_cv, conf_thres, iou_thres)
    if len(indices) == 0:
        return []
    indices = [int(i) for i in (indices.flatten() if hasattr(indices, "flatten") else indices)]

    result = []
    for idx in indices:
        # Undo letterbox padding, scale về original image
        bx1 = (float(x1[idx]) - pad_w) / scale
        by1 = (float(y1[idx]) - pad_h) / scale
        bx2 = (float(x2[idx]) - pad_w) / scale
        by2 = (float(y2[idx]) - pad_h) / scale

        # Chuẩn hóa [0,1] theo kích thước gốc
        bx1 = max(0.0, bx1 / orig_w)
        by1 = max(0.0, by1 / orig_h)
        bx2 = min(1.0, bx2 / orig_w)
        by2 = min(1.0, by2 / orig_h)

        bw = bx2 - bx1
        bh = by2 - by1
        if bw <= 0 or bh <= 0:
            continue

        result.append({
            "label": "phone",
            "x": float(bx1 + bw / 2),   # tâm x
            "y": float(by1 + bh / 2),   # tâm y
            "w": float(bw),
            "h": float(bh),
            "prob": float(confs[idx]),
        })
    return result


# Lazy loading — chỉ load khi có request đầu tiên, tránh OOM lúc startup (Render 512MB)
_models_loaded = False
_models_load_attempted = False
_face_mesh = None
_hands = None


def _ensure_face_mesh_loaded() -> None:
    """Chỉ OpenCV + MediaPipe FaceMesh — không unpickle sklearn (identity / vector mặt thô)."""
    global cv2, _face_mesh
    if _face_mesh is not None:
        return

    with _FACE_LOAD_LOCK:
        if _face_mesh is not None:
            return
        import cv2 as _cv2  # noqa: PLC0415
        import mediapipe as mp  # noqa: PLC0415
        cv2 = _cv2
        # HTTP images belong to independent users/requests, not a single video.
        # Browser FaceMesh retains temporal tracking; the shared backend graph is stateless.
        _face_mesh = mp.solutions.face_mesh.FaceMesh(
            max_num_faces=2, refine_landmarks=True,
            min_detection_confidence=0.55, min_tracking_confidence=0.55,
            static_image_mode=True,
        )


def _ensure_models_loaded() -> None:
    """Load sklearn .pkl + MediaPipe Hands; FaceMesh dùng chung qua _ensure_face_mesh_loaded().
    Nếu DISABLE_HAND_DETECT=1 thì bỏ qua MediaPipe Hands + hand_model (~80MB tiết kiệm RAM).
    """
    global _models_loaded, _models_load_attempted, _hands, joblib

    _ensure_face_mesh_loaded()

    if _models_load_attempted:
        return

    import joblib as _joblib  # noqa: PLC0415

    joblib = _joblib

    load_model()  # landmark sklearn model (luôn cần)

    if not DISABLE_HAND_DETECT:
        load_hand_model()
        if hand_model is not None and hand_idx_to_label and _hands is None:
            import mediapipe as mp  # noqa: PLC0415
            _hands = mp.solutions.hands.Hands(
                static_image_mode=True,
                max_num_hands=2,
                min_detection_confidence=0.5,
                min_tracking_confidence=0.5,
            )

    if DISABLE_HAND_DETECT:
        _models_loaded = model is not None and bool(idx_to_label)
    else:
        _models_loaded = (
            model is not None
            and bool(idx_to_label)
            and hand_model is not None
            and bool(hand_idx_to_label)
        )
    _models_load_attempted = True


# YOLO load riêng — lazy, chỉ chạy khi endpoint phone/detect được gọi lần đầu
# Không gộp vào _ensure_models_loaded() để tránh tốn RAM (PyTorch ~150MB) khi không cần
_yolo_loaded = False

def _ensure_yolo_loaded() -> None:
    global _yolo_loaded, cv2
    if _yolo_loaded:
        return
    with _PHONE_LOAD_LOCK:
        if _yolo_loaded:
            return
        if cv2 is None:
            import cv2 as _cv2  # noqa: PLC0415

            cv2 = _cv2
        load_phone_yolo_model()
        _yolo_loaded = True
        reg = get_model_registry()
        if phone_yolo_onnx is not None:
            reg.update_status(
                "phone_yolo_v1_onnx",
                "SHADOW",
                warmup_status="WARMED",
                provider="onnxruntime_cpu",
            )
        elif phone_yolo_model is not None:
            reg.update_status(
                "phone_yolo_v1_onnx",
                "SHADOW",
                warmup_status="WARMED",
                provider="ultralytics_pt",
            )
        elif not DISABLE_PHONE_YOLO:
            reg.update_status(
                "phone_yolo_v1_onnx",
                "ERROR",
                reason=phone_yolo_error or "model_unavailable",
            )


def _yolo_available() -> bool:
    if DISABLE_PHONE_YOLO:
        return False
    return phone_yolo_onnx is not None or phone_yolo_model is not None


def _phone_detect_boxes(img: Any) -> List[Dict[str, Any]]:
    """Run the active phone detector once and normalize all boxes to [0, 1]."""

    with _PHONE_INFERENCE_LOCK:
        if phone_yolo_onnx is not None:
            return _yolo_onnx_detect(
                phone_yolo_onnx,
                img,
                conf_thres=PHONE_YOLO_CANDIDATE_CONFIDENCE,
            )
        if phone_yolo_model is None:
            raise RuntimeError("phone model unavailable")
        results = phone_yolo_model(
            img,
            conf=PHONE_YOLO_CANDIDATE_CONFIDENCE,
            iou=0.5,
            verbose=False,
        )[0]

    boxes_out: List[Dict[str, Any]] = []
    if results.boxes is None or len(results.boxes) == 0:
        return boxes_out
    xywhn = results.boxes.xywhn.cpu().numpy()
    confs = results.boxes.conf.cpu().numpy()
    clss = results.boxes.cls.cpu().numpy().astype(int)
    names = results.names
    for (cx, cy, width, height), confidence, cls_idx in zip(
        xywhn, confs, clss
    ):
        label = (
            str(names.get(int(cls_idx), int(cls_idx)))
            if isinstance(names, dict)
            else str(int(cls_idx))
        )
        if label.lower() not in {"phone", "cell phone", "mobile phone"}:
            continue
        boxes_out.append(
            {
                "label": "phone",
                "x": float(cx),
                "y": float(cy),
                "w": float(width),
                "h": float(height),
                "prob": float(confidence),
            }
        )
    return boxes_out


def _phone_result_payload(
    *,
    boxes: List[Dict[str, Any]] | None = None,
    status: str,
    available: bool,
    frame_id: Any = None,
    stream_id: Any = None,
    inference_ms: float | None = None,
    reason: str | None = None,
) -> Dict[str, Any]:
    return {
        "boxes": boxes or [],
        "status": status,
        "available": available,
        "frame_id": frame_id,
        "stream_id": stream_id if isinstance(stream_id, str) and len(stream_id) <= 96 else None,
        "inference_ms": round(inference_ms, 1) if inference_ms is not None else None,
        "server_timestamp_ms": int(time.time() * 1000),
        # YOLO establishes object visibility only. Never treat this as gaze or a warning.
        "observation_kind": "PHONE_VISIBILITY_ONLY",
        "gaze_to_phone": "UNKNOWN",
        "phone_distraction_warning": False,
        "reason": reason,
    }


NUM_LANDMARKS_PER_HAND = 21


def _get_dominant_hand_landmark(multi_hand_landmarks, multi_handedness):
    """Giống collect_hands.get_dominant_hand: tay có score handedness cao nhất."""
    if not multi_hand_landmarks:
        return None, 0.0
    best_lm = None
    best_conf = -1.0
    for i, hlm in enumerate(multi_hand_landmarks):
        conf = 0.0
        if multi_handedness and i < len(multi_handedness):
            conf = float(multi_handedness[i].classification[0].score)
        if conf > best_conf:
            best_conf = conf
            best_lm = hlm
    return best_lm, best_conf


def _normalize_single_hand_landmarks(hand_landmarks) -> List[float] | None:
    """Giống collect_hands.normalize_landmarks: trừ cổ tay, chia max(abs)."""
    if hand_landmarks is None:
        return None
    pts = np.array(
        [(lm.x, lm.y, lm.z) for lm in hand_landmarks.landmark],
        dtype=np.float32,
    )
    pts = pts - pts[0]
    scale = float(np.max(np.abs(pts)))
    if scale < 1e-6:
        return None
    pts /= scale
    return pts.flatten().tolist()


def _hands_to_vector(multi_hand_landmarks, multi_handedness) -> List[float]:
    """Chuyển 1 hoặc 2 bàn tay → vector 126 số (left 63 + right 63)."""
    left_vec = [0.0] * (NUM_LANDMARKS_PER_HAND * 3)
    right_vec = [0.0] * (NUM_LANDMARKS_PER_HAND * 3)

    if multi_hand_landmarks is None or len(multi_hand_landmarks) == 0:
        return left_vec + right_vec

    for i, hand_landmarks in enumerate(multi_hand_landmarks):
        handedness = "Left"
        if multi_handedness and i < len(multi_handedness):
            handedness = multi_handedness[i].classification[0].label

        coords = []
        for lm in hand_landmarks.landmark:
            coords.extend([lm.x, lm.y, lm.z])

        if handedness == "Left":
            left_vec = coords
        else:
            right_vec = coords

    return left_vec + right_vec


def _hands_to_feature_vector(multi_hand_landmarks, multi_handedness) -> List[float] | None:
    """
    Vector đưa vào hand_model:
    - vec_len 63 (train_hands + collect_hands): 1 tay dominant + normalize.
    - vec_len 126 (legacy): raw left 63 + right 63 như cũ.
    Trả về None khi model 63-dim mà không có tay / landmark suy biến.
    """
    if hand_vec_len == 63:
        if multi_hand_landmarks is None or len(multi_hand_landmarks) == 0:
            return None
        lm, _conf = _get_dominant_hand_landmark(
            multi_hand_landmarks, multi_handedness
        )
        if lm is None:
            return None
        return _normalize_single_hand_landmarks(lm)
    return _hands_to_vector(multi_hand_landmarks, multi_handedness)


class MultipleFacesError(ValueError):
    """Identity enrollment/verification requires exactly one visible face."""


def _image_base64_to_landmarks(image_b64: str) -> List[float] | None:
    """
    Decode base64 → MediaPipe Face Mesh → vector 1434 số.
    Trả về None nếu không detect được mặt (để API trả no_face thay vì lỗi).
    """
    _ensure_face_mesh_loaded()
    raw = base64.b64decode(image_b64)
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Không decode được ảnh từ base64.")
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    light = float(np.mean(gray))
    if light < 30 or light > 235:
        raise FaceQualityError("lighting_insufficient")
    if float(cv2.Laplacian(gray, cv2.CV_64F).var()) < 20:
        raise FaceQualityError("image_blurred")
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    with _FACE_INFERENCE_LOCK:
        results = _face_mesh.process(rgb)
    if results.multi_face_landmarks is None or len(results.multi_face_landmarks) == 0:
        return None
    if len(results.multi_face_landmarks) > 1:
        raise MultipleFacesError("Multiple faces detected")
    lms = results.multi_face_landmarks[0]
    coords = []
    for lm in lms.landmark:
        coords.extend([lm.x, lm.y, lm.z])
    LegacyFaceGeometryAdapter.inspect_landmarks(coords)
    return coords


def _image_base64_to_landmarks_for_predict(image_b64: str, flip: bool = False) -> List[float] | None:
    """
    Landmark cho endpoint dự đoán (landmark model).
    flip=False: khớp Kaggle training data (ảnh thẳng, không mirror).
    flip=True: fallback cho webcam data được thu với cv2.flip(frame,1).
    """
    _ensure_face_mesh_loaded()
    raw = base64.b64decode(image_b64)
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Không decode được ảnh từ base64.")

    if LANDMARK_FLIP_INPUT or flip:
        img = cv2.flip(img, 1)

    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    with _FACE_INFERENCE_LOCK:
        results = _face_mesh.process(rgb)
    if results.multi_face_landmarks is None or len(results.multi_face_landmarks) == 0:
        return None
    lms = results.multi_face_landmarks[0]
    coords = []
    for lm in lms.landmark:
        coords.extend([lm.x, lm.y, lm.z])
    return coords


def _image_base64_to_hand_landmarks(image_b64: str) -> List[float] | None:
    """Decode base64 → MediaPipe Hands → vector khớp hand_vec_len (63 hoặc 126)."""
    _ensure_models_loaded()
    raw = base64.b64decode(image_b64)
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    
    if img is None:
        raise ValueError("Không decode được ảnh từ base64.")
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    results = _hands.process(rgb)
    return _hands_to_feature_vector(
        results.multi_hand_landmarks, results.multi_handedness
    )



 
def _cosine_similarity(a: List[float], b: List[float]) -> float:
    """Tính cosine similarity giữa hai vector embedding."""
    if not a or not b or len(a) != len(b):
        return 0.0
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    if va.ndim != 1 or vb.ndim != 1 or not np.isfinite(va).all() or not np.isfinite(vb).all():
        return 0.0
    na = np.linalg.norm(va)
    nb = np.linalg.norm(vb)
    if na == 0 or nb == 0:
        return 0.0
    return float(np.dot(va, vb) / (na * nb))


def _normalize_face_embedding(vec: List[float]) -> List[float]:
    """
    Chuẩn hoá embedding landmark để giảm false-positive:
    - dịch tâm về gốc (x,y)
    - scale theo kích thước mặt trung bình
    - chuẩn hoá L2 toàn vector
    """
    if not vec:
        return []

    arr = np.asarray(vec, dtype=np.float32).reshape(-1, 3)
    if not np.isfinite(arr).all():
        raise ValueError("invalid face geometry")
    center_xy = np.mean(arr[:, :2], axis=0)
    arr[:, 0] -= center_xy[0]
    arr[:, 1] -= center_xy[1]

    scale = float(np.mean(np.linalg.norm(arr[:, :2], axis=1)))
    if scale > 1e-6:
        arr[:, :2] /= scale

    flat = arr.reshape(-1)
    norm = float(np.linalg.norm(flat))
    if norm > 1e-6:
        flat /= norm

    return flat.tolist()


def _extract_images_from_payload(payload: Dict[str, Any]) -> List[str]:
    images: List[str] = []

    image_one = payload.get("image")
    if isinstance(image_one, str) and image_one.strip():
        images.append(image_one.strip())

    image_many = payload.get("images")
    if isinstance(image_many, list):
        for it in image_many:
            if isinstance(it, str) and it.strip():
                images.append(it.strip())

    # unique + strip data URL prefix
    out: List[str] = []
    seen = set()
    for img in images:
        cleaned = img.split(",", 1)[-1] if img.startswith("data:") else img
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            out.append(cleaned)
    return out


def _collect_face_embeddings(images: List[str]) -> List[List[float]]:
    embeddings: List[List[float]] = []
    for image_b64 in images:
        emb = _get_face_embedding_from_image(image_b64)
        if emb is not None:
            embeddings.append(emb)
    return embeddings


def _mean_embedding(embeddings: List[List[float]]) -> List[float]:
    if not embeddings:
        return []
    arr = np.asarray(embeddings, dtype=np.float32)
    return np.mean(arr, axis=0).tolist()


def _get_face_embedding_from_image(image_b64: str) -> List[float] | None:
    """
    Lấy embedding khuôn mặt dùng trực tiếp vector landmark (1434 số).
    Nếu sau này muốn thay bằng model embedding khác thì chỉ cần đổi hàm này.
    """
    vec = _image_base64_to_landmarks(image_b64)
    if vec is None:
        return None
    return _normalize_face_embedding(vec)



@app.get("/")
def index() -> Any:
    frontend_url = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
    register_url = f"{frontend_url}/test5" if frontend_url else "/test5"
    html = f"""<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DMS Backend</title>
  <style>
    :root {{
      color-scheme: dark;
    }}
    * {{
      box-sizing: border-box;
      font-family: Inter, Segoe UI, Roboto, Arial, sans-serif;
    }}
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: radial-gradient(circle at 20% 20%, #1f2a44, #0b1220 55%);
      color: #e5e7eb;
      padding: 24px;
    }}
    .card {{
      width: min(560px, 96vw);
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: rgba(15, 23, 42, 0.75);
      border-radius: 18px;
      padding: 28px;
      backdrop-filter: blur(6px);
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
    }}
    h1 {{
      margin: 0 0 12px;
      font-size: 28px;
    }}
    p {{
      margin: 8px 0;
      color: #cbd5e1;
      line-height: 1.55;
    }}
    .actions {{
      margin-top: 22px;
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }}
    .btn {{
      border: 0;
      border-radius: 12px;
      padding: 11px 16px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }}
    .btn-primary {{
      background: linear-gradient(135deg, #3b82f6, #2563eb);
      color: #fff;
    }}
    .btn-secondary {{
      background: #1f2937;
      color: #e5e7eb;
      border: 1px solid #374151;
    }}
    code {{
      color: #93c5fd;
      background: rgba(30, 41, 59, 0.7);
      padding: 2px 6px;
      border-radius: 6px;
    }}
  </style>
</head>
<body>
  <main class="card">
    <h1>AI Driver Monitoring System</h1>
    <p>Backend đang hoạt động bình thường.</p>
    <p>Bạn có thể vào trang đăng ký khuôn mặt để bắt đầu nhận diện tài xế.</p>
    <div class="actions">
      <a class="btn btn-primary" href="{register_url}">Dang ky khuon mat</a>
      <a class="btn btn-secondary" href="/api/ping-db">Kiem tra ket noi DB</a>
    </div>
    <p style="margin-top: 16px;">Duong dan dang ky: <code>{register_url}</code></p>
  </main>
</body>
</html>"""
    return html, 200, {"Content-Type": "text/html; charset=utf-8"}


def _database_available():
    conn = None
    try:
        conn = get_mysql_conn()
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
        return True
    except Exception as error:
        code = error.args[0] if error.args and isinstance(error.args[0], int) else None
        app.logger.warning("Database unavailable (%s, code=%s)", type(error).__name__, code)
        return False
    finally:
        if conn is not None:
            conn.close()


@app.get("/api/ping-db")
def ping_db() -> Any:
    available = _database_available()
    return jsonify({"status": "ok" if available else "unavailable", "backend": DB_BACKEND}), 200 if available else 503


@app.get("/health")
def health() -> Any:
    available = _database_available()
    models = {}
    for name, path, loaded, enabled in [
        ("landmark", MODEL_PATH, model is not None, True),
        ("hand", HAND_MODEL_PATH, hand_model is not None, not DISABLE_HAND_DETECT),
        ("phone", PHONE_YOLO_ONNX_PATH if PHONE_YOLO_ONNX_PATH.exists() else PHONE_YOLO_MODEL_PATH,
         _yolo_available(), not DISABLE_PHONE_YOLO),
    ]:
        models[name] = {"artifact_present": path.is_file(), "loaded": loaded, "enabled": enabled}
        if name in ("landmark", "hand"):
            models[name]["compatibility"] = _model_compatibility.get(name, {"status": "NOT_CHECKED"})
    smoking_valid, smoking_reason, smoking_manifest = _smoking_manifest_status()
    models["smoking"] = {
        "artifact_present": SMOKING_MODEL_PATH.is_file(),
        "loaded": smoking_model is not None,
        "enabled": smoking_valid,
        "reason": (
            smoking_model_error
            if smoking_model_error not in {"", "not_loaded"}
            else smoking_reason
        ),
        "validation_accuracy": (
            smoking_manifest.get("validation_accuracy") if smoking_manifest else None
        ),
    }
    models["road_object_detector"] = adas_pipeline.obstacle_detector.status()
    registry_summary = get_model_registry().snapshot()["summary"]
    return jsonify({"service": "dms", "status": "ok" if available else "degraded",
                    "database": {"available": available, "backend": DB_BACKEND},
                    "models": models,
                    "model_registry_summary": registry_summary}), 200 if available else 503


def _parse_landmarks(payload: Dict[str, Any]) -> List[float]:
    if "landmarks" not in payload:
        raise ValueError("Thiếu trường 'landmarks' trong JSON body.")

    landmarks = payload["landmarks"]
    if not isinstance(landmarks, list):
        raise ValueError("'landmarks' phải là một mảng số.")

    try:
        vec = [float(v) for v in landmarks]
    except (TypeError, ValueError):
        raise ValueError("'landmarks' chứa phần tử không phải số.")

    return vec


def _landmark_unavailable_response():
    reason = "artifact_missing" if not MODEL_PATH.is_file() else "model_load_failed"
    return (
        jsonify(
            {
                "code": "model_unavailable",
                "label": "unavailable",
                "available": False,
                "reason": reason,
                "prob": None,
                "scores": {},
                "error": "Landmark inference unavailable",
            }
        ),
        503,
    )


def _classify_landmark_result(
    predicted_label: str, scores: Dict[str, float]
) -> tuple[str, float | None, str | None]:
    best_prob = float(max(scores.values())) if scores else None
    if len(scores) < 2 or best_prob is None:
        return predicted_label, best_prob, None
    sorted_probabilities = sorted(scores.values(), reverse=True)
    margin = sorted_probabilities[0] - sorted_probabilities[1]
    if best_prob < LANDMARK_MIN_CONFIDENCE or margin < LANDMARK_AMBIGUOUS_MARGIN:
        return "unknown", best_prob, "ambiguous_inference"
    return predicted_label, best_prob, None


@app.post("/api/landmark/predict")
@require_auth()
def predict_landmark() -> Any:
    _ensure_models_loaded()
    if model is None or not idx_to_label:
        return _landmark_unavailable_response()

    try:
        payload = request.get_json(force=True, silent=False)  # type: ignore[assignment]
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return (
            jsonify(
                {
                    "error": "Không đọc được JSON body. Hãy gửi Content-Type: application/json.",
                }
            ),
            400,
        )

    try:
        vec = _parse_landmarks(payload)  # list[float], length 1434
    except ValueError as exc:
        return jsonify({"error": "Invalid request data"}), 400

    x = np.asarray(vec, dtype=np.float32).reshape(1, -1)

    try:
        pred_idx = int(model.predict(x)[0])  # type: ignore[arg-type]
        if hasattr(model, "predict_proba"):
            proba = model.predict_proba(x)[0]  # type: ignore[arg-type]
        else:
            proba = None
    except Exception as exc:
        return _api_error()

    label = idx_to_label.get(pred_idx, str(pred_idx))

    scores: Dict[str, float] = {}
    if proba is not None:
        for i, p in enumerate(proba):
            scores[idx_to_label.get(i, str(i))] = float(p)

    label, best_prob, reason = _classify_landmark_result(label, scores)
    return jsonify({
        "label": label,
        "prob": best_prob,
        "scores": scores,
        "available": True,
        "reason": reason,
    })


@app.post("/api/landmark/predict_from_frame")
@require_auth()
def predict_from_frame() -> Any:
    """
    Nhận ảnh base64 (từ webcam), chạy MediaPipe Face Mesh để trích landmark,
    rồi dùng model đã train để dự đoán label.
    Body JSON: { "image": "data:image/jpeg;base64,..." hoặc "base64_string" }
    """
    try:
        try:
            _ensure_models_loaded()
        except Exception:
            return _api_error(503)

        if model is None or not idx_to_label:
            return _landmark_unavailable_response()

        try:
            payload = request.get_json(force=True, silent=False)
            if payload is None:
                raise ValueError("Body phải là JSON hợp lệ.")
        except Exception:
            return (
                jsonify(
                    {
                        "error": "Không đọc được JSON body. Hãy gửi Content-Type: application/json.",
                    }
                ),
                400,
            )

        image_b64 = payload.get("image")
        if not image_b64 or not isinstance(image_b64, str):
            return jsonify({"error": "Thiếu trường 'image' (base64) trong JSON body."}), 400

        if image_b64.startswith("data:"):
            image_b64 = image_b64.split(",", 1)[-1]

        # Thử flip=False trước (khớp Kaggle training), fallback flip=True
        vec = None
        for flip_val in (False, True):
            try:
                vec = _image_base64_to_landmarks_for_predict(image_b64, flip=flip_val)
            except ValueError as exc:
                return jsonify({"error": "Invalid request data"}), 400
            if vec is not None:
                break

        if vec is None:
            return jsonify(
                {
                    "label": "no_face",
                    "prob": None,
                    "scores": {},
                }
            )

        x = np.asarray(vec, dtype=np.float32).reshape(1, -1)

        try:
            pred_idx = int(model.predict(x)[0])
            if hasattr(model, "predict_proba"):
                proba = model.predict_proba(x)[0]
            else:
                proba = None
        except Exception as exc:
            return _api_error()

        label = idx_to_label.get(pred_idx, str(pred_idx))
        scores: Dict[str, float] = {}
        if proba is not None:
            for i, p in enumerate(proba):
                scores[idx_to_label.get(i, str(i))] = float(p)

        label, best_prob, reason = _classify_landmark_result(label, scores)

        return jsonify(
            {
                "label": label,
                "prob": best_prob,
                "scores": scores,
                "available": True,
                "reason": reason,
            }
        )
    except Exception:
        return _api_error()


# ═══════════════════════════════════════════════════════════════
# SMOKING API (hút thuốc)
# ═══════════════════════════════════════════════════════════════


def _smoking_unavailable():
    valid, reason, _manifest = _smoking_manifest_status()
    if valid and smoking_model_error:
        reason = smoking_model_error
    return {"label": "unavailable", "prob": None, "available": False,
            "reason": reason,
            "error": "Smoking detection unavailable"}


def _parse_smoking_vector(raw_landmarks: Any) -> np.ndarray:
    if not isinstance(raw_landmarks, list) or len(raw_landmarks) != smoking_vec_len:
        raise ValueError("invalid smoking landmark vector")
    try:
        vector = np.asarray(raw_landmarks, dtype=np.float32)
    except (TypeError, ValueError, OverflowError) as error:
        raise ValueError("invalid smoking landmark vector") from error
    if vector.shape != (smoking_vec_len,) or not np.isfinite(vector).all():
        raise ValueError("invalid smoking landmark vector")
    return vector.reshape(1, -1)


def _predict_smoking_vector(raw_landmarks: Any) -> Dict[str, Any]:
    vector = _parse_smoking_vector(raw_landmarks)
    if smoking_model is None or not smoking_idx_to_label:
        return _smoking_unavailable()
    with _smoking_inference_lock:
        prediction = int(smoking_model.predict(vector)[0])
        probabilities = (
            smoking_model.predict_proba(vector)[0]
            if hasattr(smoking_model, "predict_proba")
            else None
        )
    label = smoking_idx_to_label.get(prediction)
    if label not in {"smoking", "no_smoking"}:
        raise ValueError("invalid smoking model prediction")
    scores = {}
    if probabilities is not None:
        scores = {
            smoking_idx_to_label.get(index, str(index)): float(probability)
            for index, probability in enumerate(probabilities)
        }
    probability = float(scores.get(label, 0.0)) if scores else None
    return {
        "label": label,
        "prob": probability,
        "scores": scores,
        "available": True,
        "reason": "validated_model",
    }


@app.post("/api/smoking/predict_from_frame")
@require_auth()
def smoking_predict_from_frame() -> Any:
    _ensure_smoking_model_loaded()
    if smoking_model is None:
        return jsonify(_smoking_unavailable()), 503
    payload = request.get_json(silent=True) or {}
    try:
        if "landmarks" in payload:
            result = _predict_smoking_vector(payload.get("landmarks"))
        else:
            image_b64 = payload.get("image")
            if not isinstance(image_b64, str) or not image_b64:
                raise ValueError("image or landmarks is required")
            if image_b64.startswith("data:"):
                image_b64 = image_b64.split(",", 1)[-1]
            landmarks = _image_base64_to_landmarks(image_b64)
            if landmarks is None:
                return jsonify({
                    "label": "no_face",
                    "prob": None,
                    "scores": {},
                    "available": True,
                    "reason": "face_not_detected",
                })
            result = _predict_smoking_vector(landmarks)
    except (ValueError, TypeError, base64.binascii.Error):
        return jsonify({"error": "Invalid request data"}), 400
    except Exception:
        app.logger.exception("Smoking inference failed")
        return jsonify(_smoking_unavailable()), 503
    return jsonify(result)


# ═══════════════════════════════════════════════════════════════
# PHONE API (phone / no_phone từ ảnh full-frame)
# ═══════════════════════════════════════════════════════════════


@app.post("/api/phone/predict_from_frame")
@require_auth()
def phone_predict_from_frame() -> Any:
    """
    Nhận ảnh base64 (từ webcam), resize + grayscale giống train_phone.py,
    rồi dùng phone model (ảnh full-frame) để dự đoán:
        - "phone"    : có điện thoại
        - "no_phone" : không dùng điện thoại

    Body JSON: { "image": "data:image/jpeg;base64,..." hoặc "base64_string" }
    """
    _ensure_models_loaded()
    if phone_model is None or not phone_idx_to_label:
        return (
            jsonify(
                {
                    "error": "Phone model chưa được load. Hãy train model trước (train_phone.py).",
                }
            ),
            500,
        )

    try:
        payload = request.get_json(force=True, silent=False)
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return (
            jsonify(
                {
                    "error": "Không đọc được JSON body. Hãy gửi Content-Type: application/json.",
                }
            ),
            400,
        )

    image_b64 = payload.get("image")
    if not image_b64 or not isinstance(image_b64, str):
        return jsonify({"error": "Thiếu trường 'image' (base64) trong JSON body."}), 400

    if image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[-1]

    # Decode base64 → BGR image
    try:
        raw = base64.b64decode(image_b64)
        arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception:
        img = None

    if img is None:
        return jsonify({"error": "Không decode được ảnh từ base64."}), 400

    # Preprocess giống train_phone.py
    size = phone_image_size or 160
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(gray, (size, size), interpolation=cv2.INTER_AREA)
    vec = gray.astype("float32") / 255.0
    x = vec.flatten().reshape(1, -1)

    try:
        pred_idx = int(phone_model.predict(x)[0])
        if hasattr(phone_model, "predict_proba"):
            proba = phone_model.predict_proba(x)[0]
        else:
            proba = None
    except Exception as exc:
        return _api_error()

    label = phone_idx_to_label.get(pred_idx, str(pred_idx))
    scores: Dict[str, float] = {}
    if proba is not None:
        for i, p in enumerate(proba):
            scores[phone_idx_to_label.get(i, str(i))] = float(p)

    best_prob = float(max(scores.values())) if scores else None

    return jsonify(
        {
            "label": label,
            "prob": best_prob,
            "scores": scores,
        }
    )


@app.post("/api/phone/detect_from_frame")
@require_auth()
def phone_detect_from_frame() -> Any:
    """Detect phones and distinguish empty evidence from detector failure."""
    if DISABLE_PHONE_YOLO:
        return jsonify(
            _phone_result_payload(
                status="MODEL_UNAVAILABLE", available=False, reason="disabled"
            )
        ), 503

    try:
        _ensure_yolo_loaded()
    except Exception:
        app.logger.exception("Phone REST model initialization failed")
        return jsonify(
            _phone_result_payload(
                status="MODEL_UNAVAILABLE",
                available=False,
                reason="model_load_failed",
            )
        ), 503
    if not _yolo_available():
        return jsonify(
            _phone_result_payload(
                status="MODEL_UNAVAILABLE",
                available=False,
                reason=phone_yolo_error or "model_unavailable",
            )
        ), 503

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Invalid JSON body"}), 400

    image_b64 = payload.get("image")
    if not image_b64 or not isinstance(image_b64, str):
        return jsonify({"error": "image is required"}), 400

    if image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[-1]

    try:
        raw = base64.b64decode(image_b64, validate=True)
        arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception:
        img = None

    if img is None:
        return jsonify({"error": "Invalid base64 image"}), 400

    started = time.perf_counter()
    try:
        boxes = _phone_detect_boxes(img)
    except Exception:
        app.logger.exception("Phone REST inference failed")
        return jsonify(
            _phone_result_payload(
                status="STREAM_ERROR",
                available=False,
                frame_id=payload.get("frame_id"),
                reason="inference_failed",
            )
        ), 503

    inference_ms = (time.perf_counter() - started) * 1000.0
    best_probability = max((box["prob"] for box in boxes), default=0.0)
    if not boxes:
        status = "NO_PHONE"
    elif best_probability >= PHONE_YOLO_CONFIRM_CONFIDENCE:
        status = "PHONE_DETECTED"
    else:
        status = "LOW_CONFIDENCE"
    return jsonify(
        _phone_result_payload(
            boxes=boxes,
            status=status,
            available=True,
            frame_id=payload.get("frame_id"),
            inference_ms=inference_ms,
        )
    )


# ═══════════════════════════════════════════════════════════════
# HAND SIGN API (ký hiệu tay - tài xế khiếm thính)
# ═══════════════════════════════════════════════════════════════


def _parse_hand_landmarks(payload: Dict[str, Any]) -> List[float]:
    if not isinstance(payload, dict) or "landmarks" not in payload:
        raise ValueError("Thiếu trường 'landmarks' trong JSON body.")

    landmarks = payload["landmarks"]
    if not isinstance(landmarks, list) or len(landmarks) not in (63, 126):
        raise ValueError("'landmarks' phải là một mảng số.")

    try:
        vec = [float(v) for v in landmarks]
    except (TypeError, ValueError):
        raise ValueError("'landmarks' chứa phần tử không phải số.")

    if any(isinstance(v, bool) for v in landmarks) or not np.isfinite(vec).all() or any(abs(v) > 2 for v in vec):
        raise ValueError("Invalid normalized hand vector")
    return vec


_hand_classifier_load_attempted = False


def _ensure_hand_classifier_loaded():
    """Landmark-only browser path: sklearn without creating any MediaPipe graph."""
    global joblib, _hand_classifier_load_attempted
    if DISABLE_HAND_DETECT:
        return False
    with _HAND_CLASSIFIER_LOAD_LOCK:
        if hand_model is not None and hand_idx_to_label:
            return True
        if not _hand_classifier_load_attempted:
            import joblib as hand_joblib
            joblib = hand_joblib
            load_hand_model()
            _hand_classifier_load_attempted = True
            reg = get_model_registry()
            if hand_model is not None and hand_idx_to_label:
                reg.update_status("hand_mlp_legacy", "SHADOW", warmup_status="WARMED", provider="sklearn_pickle")
            else:
                reg.update_status("hand_mlp_legacy", "ERROR", reason="model_unavailable")
    return hand_model is not None and bool(hand_idx_to_label)


@app.post("/api/hand/predict")
@require_auth()
def predict_hand() -> Any:
    """
    Nhận vector landmark tay (63 sau normalize như collect_hands, hoặc 126 legacy)
    → dự đoán ký hiệu tay.
    Body JSON: { "landmarks": [...] } độ dài khớp vec_len của model đã train.
    """
    if not _ensure_hand_classifier_loaded():
        return jsonify({"error": "Hand inference unavailable"}), 503

    try:
        payload = request.get_json(force=True, silent=False)
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return (
            jsonify(
                {
                    "error": "Không đọc được JSON body. Hãy gửi Content-Type: application/json.",
                }
            ),
            400,
        )

    try:
        vec = _parse_hand_landmarks(payload)
    except ValueError as exc:
        return jsonify({"error": "Invalid request data"}), 400

    if len(vec) != hand_vec_len:
        return (
            jsonify(
                {
                    "error": (
                        f"Độ dài landmarks {len(vec)} không khớp model "
                        f"(cần {hand_vec_len})."
                    ),
                }
            ),
            400,
        )

    x = np.asarray(vec, dtype=np.float32).reshape(1, -1)

    try:
        started_hand = time.perf_counter()
        pred_idx = int(hand_model.predict(x)[0])
        if hasattr(hand_model, "predict_proba"):
            proba = hand_model.predict_proba(x)[0]
        else:
            proba = None
        hand_ms = (time.perf_counter() - started_hand) * 1000.0
        get_model_registry().record_inference("hand_mlp_legacy", hand_ms, ok=True)
        get_async_pipeline().record_direct("hand_gesture", latency_ms=hand_ms, ok=True)
    except Exception as exc:
        get_model_registry().record_inference("hand_mlp_legacy", None, ok=False, error=type(exc).__name__)
        get_async_pipeline().record_direct("hand_gesture", latency_ms=None, ok=False)
        return _api_error()

    label = hand_idx_to_label.get(pred_idx, str(pred_idx))

    scores: Dict[str, float] = {}
    if proba is not None:
        for i, p in enumerate(proba):
            scores[hand_idx_to_label.get(i, str(i))] = float(p)

    return jsonify(
        {
            "label": label,
            "prob": float(max(scores.values())) if scores else None,
            "scores": scores,
        }
    )


def _json_hand_no_hand_in_frame() -> Any:
    """Khi không detect tay (model 63-dim): coi như no_sign để frontend đóng menu."""
    ordered = sorted(hand_idx_to_label.keys())
    all_lbls = [hand_idx_to_label[i] for i in ordered]
    if not all_lbls:
        return jsonify({"label": "no_sign", "prob": 1.0, "scores": {}})
    if "no_sign" in all_lbls:
        scores = {l: (1.0 if l == "no_sign" else 0.0) for l in all_lbls}
        return jsonify({"label": "no_sign", "prob": 1.0, "scores": scores})
    scores = {l: 1.0 / len(all_lbls) for l in all_lbls}
    return jsonify(
        {
            "label": all_lbls[0],
            "prob": 0.05,
            "scores": scores,
        }
    )


@app.post("/api/hand/predict_from_frame")
@require_auth()
def hand_predict_from_frame() -> Any:
    """
    Nhận ảnh base64 (từ webcam), chạy MediaPipe Hands để trích landmark,
    rồi dùng hand model đã train để dự đoán ký hiệu tay.
    Body JSON: { "image": "data:image/jpeg;base64,..." hoặc "base64_string" }
    """
    try:
        try:
            _ensure_models_loaded()
        except Exception:
            return _api_error(503)

        if hand_model is None or not hand_idx_to_label:
            return jsonify({"error": "Hand inference unavailable"}), 503

        try:
            payload = request.get_json(force=True, silent=False)
            if payload is None:
                raise ValueError("Body phải là JSON hợp lệ.")
        except Exception:
            return (
                jsonify(
                    {
                        "error": "Không đọc được JSON body. Hãy gửi Content-Type: application/json.",
                    }
                ),
                400,
            )

        image_b64 = payload.get("image")
        if not image_b64 or not isinstance(image_b64, str):
            return jsonify({"error": "Thiếu trường 'image' (base64) trong JSON body."}), 400

        if image_b64.startswith("data:"):
            image_b64 = image_b64.split(",", 1)[-1]

        try:
            vec = _image_base64_to_hand_landmarks(image_b64)
        except ValueError as exc:
            return jsonify({"error": "Invalid request data"}), 400

        if vec is None:
            return _json_hand_no_hand_in_frame()

        x = np.asarray(vec, dtype=np.float32).reshape(1, -1)

        try:
            pred_idx = int(hand_model.predict(x)[0])
            if hasattr(hand_model, "predict_proba"):
                proba = hand_model.predict_proba(x)[0]
            else:
                proba = None
        except Exception as exc:
            return _api_error()

        label = hand_idx_to_label.get(pred_idx, str(pred_idx))
        scores: Dict[str, float] = {}
        if proba is not None:
            for i, p in enumerate(proba):
                scores[hand_idx_to_label.get(i, str(i))] = float(p)

        return jsonify(
            {
                "label": label,
                "prob": float(max(scores.values())) if scores else None,
                "scores": scores,
            }
        )
    except Exception:
        return _api_error()


@app.post("/api/adas/process-frame")
@require_auth()
def adas_process_frame() -> Any:
    """Analyze one throttled road frame for visualization-only ADAS simulation."""
    if not _adas_processing_lock.acquire(blocking=False):
        return jsonify({"error": "ADAS processor busy; drop this frame"}), 429
    try:
        payload = request.get_json(silent=True) or {}
        if not isinstance(payload, dict):
            return jsonify({"error": "JSON object required"}), 400
        stream_id = payload.get("stream_id", "legacy")
        timestamp_s = payload.get("timestamp_s")
        if (not isinstance(stream_id, str) or not stream_id or len(stream_id) > 96
                or ("reset" in payload and not isinstance(payload["reset"], bool))):
            return jsonify({"error": "invalid stream metadata"}), 400
        if timestamp_s is not None:
            try:
                if isinstance(timestamp_s, bool) or not 0 <= float(timestamp_s) <= 100_000_000:
                    raise ValueError()
                timestamp_s = float(timestamp_s)
            except (TypeError, ValueError):
                return jsonify({"error": "invalid timestamp_s"}), 400
        image_data = payload.get("image")
        try:
            frame = decode_adas_frame(
                image_data,
                max_chars=ADAS_CONFIG.max_frame_chars,
                max_pixels=ADAS_CONFIG.max_input_pixels,
            )
        except ValueError as error:
            return jsonify({"error": str(error)}), 400
        principal = g.auth_principal
        result = adas_pipeline.process(
            frame, reset=payload.get("reset", False), timestamp_s=timestamp_s,
            stream_key=(principal.role, principal.session_id, principal.driver_id, stream_id),
        )
        return jsonify(result)
    except Exception:
        return _api_error()
    finally:
        _adas_processing_lock.release()


@app.post("/api/dms/attention")
@require_auth()
def dms_attention() -> Any:
    """Analyze compact FaceMesh landmarks for one authenticated camera stream."""
    payload = request.get_json(silent=True) or {}
    stream_id = str(payload.get("stream_id") or "").strip()
    if not 8 <= len(stream_id) <= 80 or any(
        char not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"
        for char in stream_id
    ):
        return jsonify({"error": "invalid stream_id"}), 400

    try:
        timestamp_ms = float(payload.get("timestamp_ms"))
        frame_width = int(payload.get("frame_width"))
        frame_height = int(payload.get("frame_height"))
    except (TypeError, ValueError, OverflowError):
        return jsonify({"error": "invalid timestamp or frame dimensions"}), 400
    if (
        not np.isfinite(timestamp_ms)
        or timestamp_ms < 0
        or not 160 <= frame_width <= 4096
        or not 120 <= frame_height <= 4096
    ):
        return jsonify({"error": "invalid timestamp or frame dimensions"}), 400

    face_detected = bool(payload.get("face_detected", True))
    try:
        points = parse_landmark_payload(payload.get("landmarks", []))
    except ValueError:
        return jsonify({"error": "invalid landmarks"}), 400

    principal: Principal = g.auth_principal
    owner = principal.driver_id or principal.role
    key = f"{principal.role}:{owner}:{stream_id}"
    raw_frame_id = payload.get("frame_id")
    frame_id = (
        int(raw_frame_id)
        if isinstance(raw_frame_id, int) and not isinstance(raw_frame_id, bool) and raw_frame_id >= 0
        else None
    )
    raw_orientation = payload.get("orientation")
    orientation = (
        str(raw_orientation).strip().lower()
        if isinstance(raw_orientation, str)
        and str(raw_orientation).strip().lower() in {"portrait", "landscape", "landscape-left", "landscape-right"}
        else None
    )
    started_attention = time.perf_counter()
    try:
        result = dms_attention_registry.analyze(
            key,
            points,
            timestamp_ms / 1000.0,
            frame_width,
            frame_height,
            face_detected=face_detected,
            orientation=orientation,
            reset=bool(payload.get("reset")),
            run_fusion=False,
        )
    except ValueError:
        return jsonify({"error": "invalid attention sample"}), 400
    attention_ms = (time.perf_counter() - started_attention) * 1000.0
    pose_ok = isinstance(result.get("head_pose"), dict) and result["head_pose"].get("reason") == "ok"
    get_model_registry().record_inference("head_pose_pnp_v1", attention_ms, ok=pose_ok or not face_detected)
    get_async_pipeline().record_direct(
        "head_pose",
        latency_ms=attention_ms,
        ok=pose_ok or not face_detected,
        session_id=principal.session_id,
        stream_id=stream_id,
    )
    profile_mgr = get_runtime_profile_manager()
    if EYE_STATE_CNN_ENABLED or profile_mgr.is_model_enabled("eye_state_v1"):
        # Additive telemetry only. Legacy EAR/PERCLOS attention remains authoritative.
        result["eye_cnn"] = _eye_cnn_evidence(
            key, payload, result, timestamp_ms / 1000.0
        )
    if YAWNING_CNN_ENABLED or profile_mgr.is_model_enabled("yawning_v1"):
        result["yawning_cnn"] = _yawning_cnn_evidence(
            key, payload, result, timestamp_ms / 1000.0
        )
    gaze_ctx = payload.get("gaze") if isinstance(payload.get("gaze"), dict) else None
    phone_ctx = payload.get("phone") if isinstance(payload.get("phone"), dict) else None
    hand_ctx = payload.get("hand") if isinstance(payload.get("hand"), dict) else None
    result["hybrid_fusion"] = dms_attention_registry.evaluate_fusion(
        key,
        now_ms=timestamp_ms,
        session_id=principal.session_id or f"{principal.role}:{owner}",
        frame_id=frame_id,
        attention=result,
        eye_cnn=result.get("eye_cnn"),
        yawning_cnn=result.get("yawning_cnn"),
        gaze=gaze_ctx,
        phone=phone_ctx,
        hand=hand_ctx,
    )
    return jsonify({"schema_version": 1, **result})


_NEUTRAL_CALIBRATION_ERRORS = {
    "stream_not_found": "Chưa có luồng quan sát khuôn mặt đang hoạt động.",
    "eyes_not_open": "Hãy mở mắt tự nhiên trước khi đặt chuẩn góc thẳng.",
    "driver_yawning": "Tạm chặn hiệu chuẩn khi đang phát hiện ngáp.",
    "pose_unavailable": "Chưa đo được góc đầu ổn định từ camera.",
    "insufficient_stable_samples": "Giữ đầu thẳng ổn định khoảng 1–2 giây rồi thử lại.",
    "head_moving_keep_still": "Đầu đang di chuyển — hãy giữ đầu yên khi đặt chuẩn.",
    "neutral_offset_out_of_bounds": "Góc lệch camera vượt giới hạn an toàn (±28° ngang / ±22° dọc); hãy xoay mặt hướng thẳng hơn về màn hình.",
    "invalid_neutral_angles": "Góc đầu không hợp lệ.",
}


@app.post("/api/dms/attention/calibrate-neutral")
@require_auth()
def dms_attention_calibrate_neutral() -> Any:
    """Explicitly calibrate or reset the server-side neutral head pose baseline for one stream."""
    payload = request.get_json(silent=True) or {}
    stream_id = str(payload.get("stream_id") or "").strip()
    if not 8 <= len(stream_id) <= 80 or any(
        char not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"
        for char in stream_id
    ):
        return jsonify({"ok": False, "code": "invalid_stream_id", "error": "invalid stream_id"}), 400
    action = str(payload.get("action") or "calibrate").strip().lower()
    if action not in {"calibrate", "reset"}:
        return jsonify({"ok": False, "code": "invalid_action", "error": "action must be calibrate or reset"}), 400

    principal: Principal = g.auth_principal
    owner = principal.driver_id or principal.role
    key = f"{principal.role}:{owner}:{stream_id}"
    if action == "reset":
        ok, reason, calibration = dms_attention_registry.reset_neutral(key)
    else:
        ok, reason, calibration = dms_attention_registry.calibrate_neutral(key)
    if not ok:
        status_code = 404 if reason == "stream_not_found" else 409
        return jsonify({
            "ok": False,
            "code": reason,
            "error": _NEUTRAL_CALIBRATION_ERRORS.get(reason, reason),
            "calibration": calibration,
        }), status_code
    return jsonify({
        "ok": True,
        "code": reason,
        "calibration": calibration,
    })


# ═══════════════════════════════════════════════════════════════
# IDENTITY API (xác thực tài xế chính chủ bằng khuôn mặt)
# ═══════════════════════════════════════════════════════════════


@app.post("/api/identity/enrollment/challenge")
@require_auth()
def create_identity_enrollment_challenge() -> Any:
    payload = request.get_json(silent=True) or {}
    principal: Principal = g.auth_principal
    requested_driver_id = str(payload.get("driver_id") or "").strip() or None
    if not principal.is_admin and requested_driver_id not in (None, principal.driver_id):
        return jsonify({"code": "driver_mismatch", "error": "Access denied"}), 403
    driver_id = requested_driver_id if principal.is_admin else principal.driver_id
    if not driver_id:
        return jsonify({"code": "missing_driver_id", "error": "Missing driver_id"}), 400
    if not principal.session_id:
        return jsonify({"code": "auth_session_required", "error": "Authentication session unavailable"}), 401

    operation = str(payload.get("operation") or "").strip().lower()
    purpose_by_operation = {
        "initial_enroll": IDENTITY_INITIAL_ENROLL,
        "replace": IDENTITY_REPLACE,
    }
    purpose = purpose_by_operation.get(operation)
    if not purpose:
        return jsonify({"code": "invalid_operation", "error": "operation must be initial_enroll or replace"}), 400

    challenge_id = generate_secret()[:32]
    verification_token = generate_secret()
    now_dt = datetime.utcnow()
    now = _utc_string(now_dt)
    expires_at = _utc_string(now_dt + timedelta(seconds=DRIVING_CHALLENGE_TTL_SECONDS))
    owner_row = None
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT driver_id FROM driver_identity WHERE driver_id = %s LIMIT 1",
                (driver_id,),
            )
            profile_exists = cur.fetchone() is not None
            if operation == "initial_enroll" and profile_exists:
                conn.rollback()
                return jsonify({"code": "profile_exists", "error": "Driver profile already exists"}), 409
            if operation == "replace" and not profile_exists:
                conn.rollback()
                return jsonify({"code": "profile_missing", "error": "Driver profile does not exist"}), 409

            cur.execute(
                """
                SELECT telegram_chat_id, telegram_user_id
                FROM driver_telegram_owner WHERE driver_id = %s LIMIT 1
                """,
                (driver_id,),
            )
            owner_row = cur.fetchone()
            # Missing Telegram can request authenticated admin approval, never self-approve.
            chat_id = int(owner_row.get("telegram_chat_id") or 0) if owner_row else None
            user_id = int(owner_row.get("telegram_user_id") or 0) if owner_row else None
            cur.execute(
                """
                INSERT INTO dms_verification_challenges
                    (challenge_id, secret_hash, driver_id, auth_session_hash, purpose,
                     status, requested_at, expires_at, decided_at,
                     decided_by_type, decided_by_id, telegram_chat_id,
                     telegram_user_id, telegram_message_id)
                VALUES (%s, %s, %s, %s, %s, 'pending', %s, %s,
                        NULL, NULL, NULL, %s, %s, NULL)
                """,
                (
                    challenge_id,
                    hash_secret(verification_token),
                    driver_id,
                    principal.session_id,
                    purpose,
                    now,
                    expires_at,
                    chat_id,
                    user_id,
                ),
            )
            _security_audit(
                cur,
                event_type="identity_enrollment_challenge_created",
                challenge_id=challenge_id,
                driver_id=driver_id,
                auth_session_hash=principal.session_id,
                actor_type=principal.role,
                actor_id=principal.driver_id or principal.session_id,
                outcome="pending",
                reason_code=purpose,
                created_at=now,
            )
        conn.commit()
    except Exception:
        conn.rollback()
        return _api_error()
    finally:
        conn.close()

    delivery = "admin_approval_required"
    if owner_row and TELEGRAM_BOT_TOKEN:
        try:
            chat_id = int(owner_row["telegram_chat_id"])
            message_id = _telegram_send_verification_challenge(
                chat_id,
                driver_id,
                challenge_id,
                purpose,
                DRIVING_CHALLENGE_TTL_SECONDS,
            )
            conn = get_mysql_conn()
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE dms_verification_challenges
                        SET telegram_message_id = %s
                        WHERE challenge_id = %s AND status = 'pending'
                        """,
                        (message_id, challenge_id),
                    )
                conn.commit()
            finally:
                conn.close()
            delivery = "telegram_owner"
        except Exception:
            app.logger.warning("Identity enrollment Telegram delivery failed")
            delivery = "telegram_failed_admin_fallback"

    return (
        jsonify(
            {
                "challenge_id": challenge_id,
                "verification_token": verification_token,
                "operation": operation,
                "purpose": purpose,
                "status": "pending",
                "expires_at": expires_at,
                "delivery": delivery,
            }
        ),
        202,
    )


@app.post("/api/identity/register")
@require_auth()
def identity_register() -> Any:
    """
    Đăng ký khuôn mặt chính chủ cho một driver_id.

    Body JSON:
    {
        "driver_id": "driver_001",
        "name": "Nguyen Van A",   # optional
        "image": "data:image/jpeg;base64,...." hoặc chỉ chuỗi base64
    }
    """
    try:
        payload = request.get_json(force=True, silent=False)
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return jsonify({"error": "Không đọc được JSON body."}), 400

    driver_id = str(payload.get("driver_id", "")).strip()
    name = str(payload.get("name") or "").strip()
    if not driver_id:
        return jsonify({"error": "Thiếu 'driver_id'."}), 400
    denied = _authorize_driver(driver_id)
    if denied:
        return denied

    principal: Principal = g.auth_principal
    if not principal.session_id:
        return jsonify({"code": "auth_session_required", "error": "Authentication session unavailable"}), 401
    operation = str(payload.get("operation") or "").strip().lower()
    purpose_by_operation = {
        "initial_enroll": IDENTITY_INITIAL_ENROLL,
        "replace": IDENTITY_REPLACE,
    }
    purpose = purpose_by_operation.get(operation)
    if not purpose:
        return jsonify({"code": "invalid_operation", "error": "operation must be initial_enroll or replace"}), 400
    enrollment_grant = str(payload.get("enrollment_grant") or "").strip()
    if not enrollment_grant:
        return jsonify({"code": "enrollment_grant_required", "error": "Admin-approved enrollment grant required"}), 403
    if len(enrollment_grant) > 512:
        return jsonify({"code": "invalid_grant", "error": "Invalid enrollment grant"}), 403

    images = _extract_images_from_payload(payload)
    if not images:
        return jsonify({"error": "Thiếu 'image' hoặc 'images' trong JSON body."}), 400

    try:
        embeddings = _collect_face_embeddings(images)
    except MultipleFacesError:
        return jsonify({
            "code": "multiple_faces",
            "error": "Chỉ được có một khuôn mặt trong khung hình.",
        }), 400
    except FaceQualityError as error:
        return jsonify({"code": error.code, "error": "Mẫu mặt chưa đủ chất lượng; hãy chỉnh vị trí, ánh sáng và thử lại."}), 422
    except ValueError:
        return jsonify({"error": "Invalid request data"}), 400

    if len(embeddings) < IDENTITY_MIN_REGISTER_SAMPLES:
        return (
            jsonify(
                {
                    "error": (
                        "Không đủ frame khuôn mặt hợp lệ để đăng ký. "
                        f"Cần >= {IDENTITY_MIN_REGISTER_SAMPLES}, hiện có {len(embeddings)}."
                    )
                }
            ),
            400,
        )

    try:
        validate_sample_consistency(embeddings)
    except FaceQualityError as error:
        return jsonify({"code": error.code, "error": "Các mẫu mặt không nhất quán. Hãy chụp lại cùng một người."}), 422
    embedding = _mean_embedding(embeddings)

    embedding_json = json.dumps(embedding)
    now_dt = datetime.utcnow()
    created_at = _utc_string(now_dt)
    grant_hash = hash_secret(enrollment_grant)

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT grant_hash, challenge_id, driver_id, auth_session_hash,
                       purpose, expires_at, consumed_at, revoked_at
                FROM dms_authorization_grants
                WHERE grant_hash = %s
                FOR UPDATE
                """,
                (grant_hash,),
            )
            grant_row = cur.fetchone()
            denial = validate_grant_row(
                grant_row,
                driver_id=driver_id,
                auth_session_hash=principal.session_id,
                purpose=purpose,
                now=now_dt,
            )
            if denial:
                conn.rollback()
                return jsonify({"code": denial, "error": "Enrollment grant rejected"}), 403

            cur.execute(
                """
                SELECT driver_id, enrollment_version
                FROM driver_identity
                WHERE driver_id = %s
                FOR UPDATE
                """,
                (driver_id,),
            )
            identity_row = cur.fetchone()
            if operation == "initial_enroll" and identity_row is not None:
                conn.rollback()
                return jsonify({"code": "profile_exists", "error": "Initial enrollment requires no existing profile"}), 409
            if operation == "replace" and identity_row is None:
                conn.rollback()
                return jsonify({"code": "profile_missing", "error": "Replacement requires an existing profile"}), 409

            cur.execute(
                """
                UPDATE dms_authorization_grants
                SET consumed_at = %s
                WHERE grant_hash = %s
                  AND driver_id = %s
                  AND auth_session_hash = %s
                  AND purpose = %s
                  AND consumed_at IS NULL
                  AND revoked_at IS NULL
                  AND expires_at > %s
                """,
                (created_at, grant_hash, driver_id, principal.session_id, purpose, created_at),
            )
            if cur.rowcount != 1:
                conn.rollback()
                return jsonify({"code": "grant_replayed", "error": "Enrollment grant rejected"}), 403

            if operation == "initial_enroll":
                cur.execute(
                    """
                    INSERT INTO driver_identity
                        (driver_id, name, embedding_json, image_base64, created_at,
                         updated_at, enrollment_version, enrollment_status)
                    VALUES (%s, %s, %s, NULL, %s, %s, 1, 'active')
                    """,
                    (driver_id, name, embedding_json, created_at, created_at),
                )
                enrollment_version = 1
            else:
                cur.execute(
                    """
                    UPDATE driver_identity
                    SET name = %s, embedding_json = %s, updated_at = %s,
                        enrollment_version = enrollment_version + 1,
                        enrollment_status = 'active'
                    WHERE driver_id = %s
                    """,
                    (name, embedding_json, created_at, driver_id),
                )
                if cur.rowcount != 1:
                    raise RuntimeError("Identity replacement lost its target row")
                enrollment_version = int(identity_row.get("enrollment_version") or 1) + 1

            _security_audit(
                cur,
                event_type=(
                    "identity_initial_enrollment_completed"
                    if operation == "initial_enroll"
                    else "identity_replacement_completed"
                ),
                challenge_id=str(grant_row.get("challenge_id") or ""),
                driver_id=driver_id,
                auth_session_hash=principal.session_id,
                actor_type=principal.role,
                actor_id=principal.driver_id or principal.session_id,
                outcome="consumed",
                reason_code=purpose,
                created_at=created_at,
            )
        conn.commit()
    except Exception:
        conn.rollback()
        return _api_error()
    finally:
        conn.close()

    return jsonify(
        {
            "status": "ok",
            "driver_id": driver_id,
            "name": name,
            "created_at": created_at,
            "updated_at": created_at,
            "enrollment_version": enrollment_version,
            "operation": operation,
            "samples_used": len(embeddings),
        }
    )


@app.post("/api/identity/verify")
@require_auth()
def identity_verify() -> Any:
    """
    So khớp tài xế hiện tại với chính chủ đã đăng ký.

    Body JSON:
    {
        "driver_id": "driver_001",
        "image": "data:image/jpeg;base64,...."
    }
    """
    try:
        payload = request.get_json(force=True, silent=False)
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return jsonify({"error": "Không đọc được JSON body."}), 400

    driver_id = str(payload.get("driver_id", "")).strip()
    if not driver_id:
        return jsonify({"error": "Thiếu 'driver_id'."}), 400
    denied = _authorize_driver(driver_id)
    if denied:
        return denied

    images = _extract_images_from_payload(payload)
    if not images:
        return jsonify({"error": "Thiếu 'image' hoặc 'images' trong JSON body."}), 400

    try:
        current_embeddings = _collect_face_embeddings(images)
    except MultipleFacesError:
        return jsonify({
            "code": "multiple_faces",
            "error": "Chỉ được có một khuôn mặt trong khung hình.",
        }), 400
    except FaceQualityError as error:
        return jsonify({"code": error.code, "is_owner": False, "error": "Chưa đủ chất lượng khuôn mặt để xác minh."}), 422
    except ValueError:
        return jsonify({"error": "Invalid request data"}), 400

    if len(current_embeddings) < IDENTITY_MIN_VERIFY_SAMPLES:
        return (
            jsonify(
                {
                    "error": (
                        "Không detect được khuôn mặt ổn định để xác thực. "
                        f"Cần >= {IDENTITY_MIN_VERIFY_SAMPLES} frame hợp lệ."
                    )
                }
            ),
            400,
        )

    embedding_now = _mean_embedding(current_embeddings)

    # Lấy embedding đã đăng ký
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT embedding_json, name, created_at, updated_at,
                       enrollment_version, enrollment_status
                FROM driver_identity WHERE driver_id = %s
                """,
                (driver_id,),
            )
            row = cur.fetchone()
    finally:
        conn.close()

    if row is None:
        return jsonify(
            {
                "driver_id": driver_id,
                "has_registered": False,
                "is_owner": False,
                "similarity": None,
                "threshold": None,
                "error": "Chưa có khuôn mặt chính chủ cho driver_id này.",
            }
        )

    if str(row.get("enrollment_status") or "active") != "active":
        return jsonify({"code": "identity_inactive", "has_registered": True,
                        "is_owner": False, "similarity": None, "threshold": None,
                        "error": "Hồ sơ khuôn mặt không ở trạng thái active."}), 409
    try:
        stored_embedding = json.loads(row["embedding_json"])
        stored = np.asarray(stored_embedding, dtype=np.float32)
        if (stored.ndim != 1 or len(stored) != len(embedding_now)
                or not np.isfinite(stored).all() or np.linalg.norm(stored) <= 1e-8):
            raise ValueError("invalid stored face vector")
    except Exception:
        return (
            jsonify({"error": "Không đọc được embedding đã lưu trong database."}),
            500,
        )

    similarity = _cosine_similarity(stored_embedding, embedding_now)
    threshold = IDENTITY_SIM_THRESHOLD

    created_raw = row.get("created_at")
    if hasattr(created_raw, "strftime"):
        registered_at = created_raw.strftime("%Y-%m-%d %H:%M:%S")
    else:
        registered_at = str(created_raw) if created_raw is not None else ""

    reg_name = str(row.get("name") or "").strip()

    return jsonify(
        {
            "driver_id": driver_id,
            "has_registered": True,
            "is_owner": bool(similarity >= threshold),
            "verification_method": "facemesh_geometry_v1",
            "biometric_assurance": "UNVALIDATED",
            "liveness": "NOT_VERIFIED",
            "similarity": float(similarity),
            "threshold": float(threshold),
            "samples_used": len(current_embeddings),
            "registered_name": reg_name,
            "registered_at": registered_at,
            "updated_at": _session_dt_iso(row.get("updated_at")),
            "enrollment_version": int(row.get("enrollment_version") or 1),
            "enrollment_status": str(row.get("enrollment_status") or "active"),
        }
    )


@app.get("/api/identity/driver_profile")
@require_auth()
def identity_driver_profile() -> Any:
    """Trả metadata hồ sơ; không trả raw image hoặc embedding sinh trắc học."""
    driver_id = str(request.args.get("driver_id", "")).strip()
    if not driver_id:
        return jsonify({"error": "Thiếu driver_id."}), 400
    denied = _authorize_driver(driver_id)
    if denied:
        return denied

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT driver_id, name, created_at, updated_at,
                       enrollment_version, enrollment_status
                FROM driver_identity WHERE driver_id = %s
                """,
                (driver_id,),
            )
            row = cur.fetchone()
    finally:
        conn.close()

    if row is None:
        # A missing profile is the expected state before first enrollment, not
        # a failed backend resource lookup.
        return jsonify(
            {
                "driver_id": driver_id,
                "has_registered": False,
                "enrollment_status": "not_registered",
            }
        )

    created_raw = row.get("created_at")
    if hasattr(created_raw, "strftime"):
        registered_at = created_raw.strftime("%Y-%m-%d %H:%M:%S")
    else:
        registered_at = str(created_raw) if created_raw is not None else ""

    reg_name = str(row.get("name") or "").strip()
    did = str(row.get("driver_id") or driver_id)

    return jsonify(
        {
            "driver_id": did,
            "has_registered": True,
            "registered_name": reg_name or did,
            "registered_at": registered_at,
            "updated_at": _session_dt_iso(row.get("updated_at")),
            "enrollment_version": int(row.get("enrollment_version") or 1),
            "enrollment_status": str(row.get("enrollment_status") or "active"),
        }
    )


@app.post("/api/identity/telegram/bind")
@require_auth(admin=True)
def bind_driver_telegram_owner() -> Any:
    try:
        payload = request.get_json(force=True, silent=False)
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return jsonify({"error": "Không đọc được JSON body."}), 400

    driver_id = str(payload.get("driver_id", "")).strip()
    chat_id_raw = payload.get("telegram_chat_id")
    user_id_raw = payload.get("telegram_user_id")
    if not driver_id:
        return jsonify({"error": "Thiếu 'driver_id'."}), 400
    if chat_id_raw is None:
        return jsonify({"error": "Thiếu 'telegram_chat_id'."}), 400

    try:
        chat_id = int(chat_id_raw)
    except Exception:
        return jsonify({"error": "'telegram_chat_id' phải là số."}), 400

    user_id = None
    if user_id_raw is not None:
        try:
            user_id = int(user_id_raw)
        except Exception:
            user_id = None

    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            _ensure_identity_tables(cur)
            upsert_row(
                cur, "driver_telegram_owner",
                ("driver_id", "telegram_chat_id", "telegram_user_id", "created_at", "updated_at"),
                (driver_id, chat_id, user_id, now, now),
                ("driver_id",), ("telegram_chat_id", "telegram_user_id", "updated_at"),
                postgres=POSTGRES_ACTIVE,
            )
        conn.commit()
    finally:
        conn.close()

    return jsonify(
        {
            "status": "ok",
            "driver_id": driver_id,
            "telegram_chat_id": chat_id,
            "telegram_user_id": user_id,
        }
    )


@app.post("/api/identity/telegram/bind-code")
@require_auth()
def create_telegram_bind_code() -> Any:
    payload = request.get_json(silent=True) or {}
    principal: Principal = g.auth_principal
    driver_id = (
        str(payload.get("driver_id") or "").strip()
        if principal.is_admin
        else str(principal.driver_id or "")
    )
    if not driver_id:
        return jsonify({"error": "Missing driver_id"}), 400
    denied = _authorize_driver(driver_id)
    if denied:
        return denied

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
            code, expires_at = _insert_one_time_code(
                cur, driver_id, "telegram_bind", TELEGRAM_BIND_CODE_TTL_MINUTES
            )
        conn.commit()
    finally:
        conn.close()
    return jsonify(
        {
            "driver_id": driver_id,
            "binding_code": code,
            "expires_at": expires_at,
            "command": f"/bind {code}",
        }
    )


@app.post("/api/identity/request_decision")
@require_auth()
def request_identity_decision() -> Any:
    try:
        payload = request.get_json(force=True, silent=False)
        if payload is None:
            raise ValueError("Body phải là JSON hợp lệ.")
    except Exception:
        return jsonify({"error": "Không đọc được JSON body."}), 400

    driver_id = str(payload.get("driver_id", "")).strip()
    if not driver_id:
        return jsonify({"error": "Thiếu 'driver_id'."}), 400
    denied = _authorize_driver(driver_id)
    if denied:
        return denied

    phase = str(payload.get("phase") or "").strip().lower()
    if phase != "auth":
        return jsonify(
            {
                "error": (
                    "Gửi yêu cầu Telegram chỉ được khi xác nhận xe. "
                    "Truyền phase=auth từ bước CAR AUTH (không dùng khi đang lái)."
                )
            }
        ), 400

    similarity = payload.get("similarity")
    threshold = payload.get("threshold")
    reason = str(payload.get("reason", "intruder")).strip() or "intruder"
    timeout_sec = int(payload.get("timeout_sec") or IDENTITY_DECISION_TIMEOUT_SEC)
    timeout_sec = max(10, min(timeout_sec, 300))

    similarity_val = None
    threshold_val = None
    try:
        if similarity is not None:
            similarity_val = float(similarity)
    except Exception:
        similarity_val = None
    try:
        if threshold is not None:
            threshold_val = float(threshold)
    except Exception:
        threshold_val = None

    now_dt = datetime.utcnow()
    now = now_dt.strftime("%Y-%m-%d %H:%M:%S")
    expires_dt = now_dt + timedelta(seconds=timeout_sec)
    expires = expires_dt.strftime("%Y-%m-%d %H:%M:%S")

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            _ensure_identity_tables(cur)
            cur.execute(
                """
                SELECT request_id, expires_at
                FROM identity_decision_requests
                WHERE driver_id = %s AND status = 'pending'
                ORDER BY request_id DESC
                LIMIT 1
                """,
                (driver_id,),
            )
            pending_row = cur.fetchone()

            if pending_row:
                req_id = int(pending_row["request_id"])
                exp = pending_row["expires_at"]
                exp_dt = exp if isinstance(exp, datetime) else datetime.strptime(exp, "%Y-%m-%d %H:%M:%S")
                if exp_dt > now_dt:
                    remaining = int((exp_dt - now_dt).total_seconds())
                    return jsonify(
                        {
                            "status": "pending",
                            "request_id": req_id,
                            "driver_id": driver_id,
                            "remaining_sec": remaining,
                        }
                    )
                cur.execute(
                    """
                    UPDATE identity_decision_requests
                    SET status = 'expired', decided_at = %s
                    WHERE request_id = %s
                    """,
                    (now, req_id),
                )

            cur.execute(
                """
                SELECT telegram_chat_id
                FROM driver_telegram_owner
                WHERE driver_id = %s
                LIMIT 1
                """,
                (driver_id,),
            )
            owner_row = cur.fetchone()
            if not owner_row:
                return jsonify({"error": "Chưa bind Telegram chat_id cho driver_id này."}), 400

            chat_id = int(owner_row["telegram_chat_id"])
            request_id = insert_id(
                cur,
                "INSERT INTO identity_decision_requests "
                "(driver_id, status, reason, similarity, threshold, requested_at, expires_at, telegram_chat_id) "
                "VALUES (%s, 'pending', %s, %s, %s, %s, %s, %s)",
                (driver_id, reason, similarity_val, threshold_val, now, expires, chat_id),
                "request_id", postgres=POSTGRES_ACTIVE,
            )

            try:
                msg_id = _telegram_send_decision_message(
                    chat_id=chat_id,
                    driver_id=driver_id,
                    request_id=request_id,
                    similarity=similarity_val,
                    threshold=threshold_val,
                    timeout_sec=timeout_sec,
                )
            except Exception as exc:
                cur.execute(
                    """
                    UPDATE identity_decision_requests
                    SET status = 'expired', decided_at = %s, reason = %s
                    WHERE request_id = %s
                    """,
                    (now, "telegram_error", request_id),
                )
                conn.commit()
                return _api_error()

            cur.execute(
                """
                UPDATE identity_decision_requests
                SET telegram_message_id = %s
                WHERE request_id = %s
                """,
                (msg_id, request_id),
            )
        conn.commit()
    finally:
        conn.close()

    return jsonify(
        {
            "status": "pending",
            "request_id": request_id,
            "driver_id": driver_id,
            "remaining_sec": timeout_sec,
        }
    )


@app.get("/api/identity/decision_status")
@require_auth()
def identity_decision_status() -> Any:
    request_id_raw = request.args.get("request_id", "").strip()
    if not request_id_raw:
        return jsonify({"error": "Thiếu query 'request_id'."}), 400
    try:
        request_id = int(request_id_raw)
    except Exception:
        return jsonify({"error": "'request_id' phải là số."}), 400

    now_dt = datetime.utcnow()
    now = now_dt.strftime("%Y-%m-%d %H:%M:%S")
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            _ensure_identity_tables(cur)
            cur.execute(
                """
                SELECT request_id, driver_id, status, reason, requested_at, expires_at, decided_at
                FROM identity_decision_requests
                WHERE request_id = %s
                LIMIT 1
                """,
                (request_id,),
            )
            row = cur.fetchone()
            if not row:
                return jsonify({"error": "request_id không tồn tại."}), 404

            denied = _authorize_driver(str(row.get("driver_id") or ""))
            if denied:
                return denied

            status = str(row["status"])
            expires_at = row["expires_at"]
            exp_dt = (
                expires_at
                if isinstance(expires_at, datetime)
                else datetime.strptime(expires_at, "%Y-%m-%d %H:%M:%S")
            )
            if status == "pending" and exp_dt <= now_dt:
                cur.execute(
                    """
                    UPDATE identity_decision_requests
                    SET status = 'expired', decided_at = %s
                    WHERE request_id = %s
                    """,
                    (now, request_id),
                )
                conn.commit()
                status = "expired"

            remaining_sec = max(0, int((exp_dt - now_dt).total_seconds()))
            return jsonify(
                {
                    "request_id": int(row["request_id"]),
                    "driver_id": row["driver_id"],
                    "status": status,
                    "reason": row.get("reason"),
                    "remaining_sec": remaining_sec,
                }
            )
    finally:
        conn.close()


def _security_audit(
    cur,
    *,
    event_type: str,
    challenge_id: str | None,
    driver_id: str | None,
    auth_session_hash: str | None,
    actor_type: str,
    actor_id: str | None,
    outcome: str,
    reason_code: str | None = None,
    created_at: str | None = None,
) -> None:
    cur.execute(
        """
        INSERT INTO dms_security_audit
            (event_type, challenge_id, driver_id, auth_session_hash,
             actor_type, actor_id, outcome, reason_code, created_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            event_type,
            challenge_id,
            driver_id,
            auth_session_hash,
            actor_type,
            actor_id,
            outcome,
            reason_code,
            created_at or _utc_string(),
        ),
    )


def _decide_verification_challenge(
    cur,
    *,
    challenge_id: str,
    decision: str,
    actor_type: str,
    actor_id: str,
    telegram_chat_id: int | None = None,
    telegram_user_id: int | None = None,
    now_dt: datetime | None = None,
) -> tuple[bool, str, Dict[str, Any] | None]:
    """Lock and decide one challenge; grant creation remains in this transaction."""
    now_dt = now_dt or datetime.utcnow()
    now = _utc_string(now_dt)
    cur.execute(
        """
        SELECT challenge_id, secret_hash, driver_id, auth_session_hash, purpose,
               status, expires_at, telegram_chat_id, telegram_user_id
        FROM dms_verification_challenges
        WHERE challenge_id = %s
        FOR UPDATE
        """,
        (challenge_id,),
    )
    row = cur.fetchone()
    if not row:
        return False, "challenge_not_found", None
    if str(row.get("status") or "") != "pending":
        return False, "challenge_already_decided", row
    if challenge_expired(row, now=now_dt):
        cur.execute(
            """
            UPDATE dms_verification_challenges
            SET status = 'expired', decided_at = %s,
                decided_by_type = %s, decided_by_id = %s
            WHERE challenge_id = %s AND status = 'pending'
            """,
            (now, actor_type, actor_id, challenge_id),
        )
        _security_audit(
            cur,
            event_type="verification_challenge_expired",
            challenge_id=challenge_id,
            driver_id=str(row.get("driver_id") or ""),
            auth_session_hash=str(row.get("auth_session_hash") or ""),
            actor_type=actor_type,
            actor_id=actor_id,
            outcome="denied",
            reason_code="challenge_expired",
            created_at=now,
        )
        return False, "challenge_expired", row

    if actor_type == "telegram_owner":
        expected_chat = int(row.get("telegram_chat_id") or 0)
        expected_user = int(row.get("telegram_user_id") or 0)
        if expected_chat <= 0 or expected_chat != int(telegram_chat_id or 0):
            return False, "telegram_owner_mismatch", row
        if expected_user > 0 and expected_user != int(telegram_user_id or 0):
            return False, "telegram_owner_mismatch", row

    approved = decision == "approve"
    new_status = "approved" if approved else "rejected"
    cur.execute(
        """
        UPDATE dms_verification_challenges
        SET status = %s, decided_at = %s,
            decided_by_type = %s, decided_by_id = %s
        WHERE challenge_id = %s AND status = 'pending'
        """,
        (new_status, now, actor_type, actor_id, challenge_id),
    )
    if cur.rowcount != 1:
        return False, "challenge_already_decided", row

    if approved:
        challenge_expiry = parse_database_datetime(row.get("expires_at"))
        grant_expiry = min(
            challenge_expiry,
            now_dt + timedelta(seconds=DRIVING_GRANT_TTL_SECONDS),
        )
        cur.execute(
            """
            INSERT INTO dms_authorization_grants
                (grant_hash, challenge_id, driver_id, auth_session_hash, purpose,
                 created_at, expires_at, consumed_at, revoked_at,
                 approved_by_type, approved_by_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s, NULL, NULL, %s, %s)
            """,
            (
                row["secret_hash"],
                challenge_id,
                row["driver_id"],
                row["auth_session_hash"],
                row["purpose"],
                now,
                _utc_string(grant_expiry),
                actor_type,
                actor_id,
            ),
        )

    _security_audit(
        cur,
        event_type="verification_challenge_decided",
        challenge_id=challenge_id,
        driver_id=str(row.get("driver_id") or ""),
        auth_session_hash=str(row.get("auth_session_hash") or ""),
        actor_type=actor_type,
        actor_id=actor_id,
        outcome=new_status,
        reason_code=None,
        created_at=now,
    )
    return True, new_status, row


@app.post("/api/driving/authorization/challenge")
@require_auth()
def create_driving_authorization_challenge() -> Any:
    payload = request.get_json(silent=True) or {}
    principal: Principal = g.auth_principal
    requested_driver_id = str(payload.get("driver_id") or "").strip() or None
    if not principal.is_admin and requested_driver_id not in (None, principal.driver_id):
        return jsonify({"code": "driver_mismatch", "error": "Access denied"}), 403
    driver_id = requested_driver_id if principal.is_admin else principal.driver_id
    if not driver_id:
        return jsonify({"code": "missing_driver_id", "error": "Missing driver_id"}), 400
    if not principal.session_id:
        return jsonify({"code": "auth_session_required", "error": "Authentication session unavailable"}), 401
    requested_purpose = str(payload.get("purpose") or START_DRIVING_SESSION)
    if requested_purpose != START_DRIVING_SESSION:
        return jsonify({"code": "invalid_purpose", "error": "Unsupported authorization purpose"}), 400

    challenge_id = generate_secret()[:32]
    verification_token = generate_secret()
    now_dt = datetime.utcnow()
    now = _utc_string(now_dt)
    expires_at = _utc_string(now_dt + timedelta(seconds=DRIVING_CHALLENGE_TTL_SECONDS))
    owner_row = None
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT telegram_chat_id, telegram_user_id
                FROM driver_telegram_owner WHERE driver_id = %s LIMIT 1
                """,
                (driver_id,),
            )
            owner_row = cur.fetchone()
            chat_id = int(owner_row.get("telegram_chat_id") or 0) if owner_row else None
            user_id = int(owner_row.get("telegram_user_id") or 0) if owner_row else None
            cur.execute(
                """
                INSERT INTO dms_verification_challenges
                    (challenge_id, secret_hash, driver_id, auth_session_hash, purpose,
                     status, requested_at, expires_at, decided_at,
                     decided_by_type, decided_by_id, telegram_chat_id,
                     telegram_user_id, telegram_message_id)
                VALUES (%s, %s, %s, %s, %s, 'pending', %s, %s,
                        NULL, NULL, NULL, %s, %s, NULL)
                """,
                (
                    challenge_id,
                    hash_secret(verification_token),
                    driver_id,
                    principal.session_id,
                    START_DRIVING_SESSION,
                    now,
                    expires_at,
                    chat_id,
                    user_id,
                ),
            )
            _security_audit(
                cur,
                event_type="verification_challenge_created",
                challenge_id=challenge_id,
                driver_id=driver_id,
                auth_session_hash=principal.session_id,
                actor_type=principal.role,
                actor_id=principal.driver_id or principal.session_id,
                outcome="pending",
                created_at=now,
            )
        conn.commit()
    except Exception:
        conn.rollback()
        return _api_error()
    finally:
        conn.close()

    delivery = "admin_approval_required"
    if owner_row and TELEGRAM_BOT_TOKEN:
        try:
            chat_id = int(owner_row["telegram_chat_id"])
            message_id = _telegram_send_verification_challenge(
                chat_id,
                driver_id,
                challenge_id,
                START_DRIVING_SESSION,
                DRIVING_CHALLENGE_TTL_SECONDS,
            )
            conn = get_mysql_conn()
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE dms_verification_challenges
                        SET telegram_message_id = %s
                        WHERE challenge_id = %s AND status = 'pending'
                        """,
                        (message_id, challenge_id),
                    )
                conn.commit()
            finally:
                conn.close()
            delivery = "telegram_owner"
        except Exception:
            app.logger.warning("Verification challenge Telegram delivery failed")
            delivery = "telegram_failed_admin_fallback"

    return (
        jsonify(
            {
                "challenge_id": challenge_id,
                "verification_token": verification_token,
                "purpose": START_DRIVING_SESSION,
                "status": "pending",
                "expires_at": expires_at,
                "delivery": delivery,
            }
        ),
        202,
    )


@app.get("/api/driving/authorization/challenge/<challenge_id>")
@app.get("/api/authorization/challenge/<challenge_id>")
@require_auth()
def driving_authorization_challenge_status(challenge_id: str) -> Any:
    principal: Principal = g.auth_principal
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT challenge_id, driver_id, auth_session_hash, purpose,
                       status, requested_at, expires_at, decided_at
                FROM dms_verification_challenges
                WHERE challenge_id = %s
                LIMIT 1
                """,
                (challenge_id,),
            )
            row = cur.fetchone()
            if not row:
                return jsonify({"code": "challenge_not_found", "error": "Challenge not found"}), 404
            if (
                str(row.get("auth_session_hash") or "") != str(principal.session_id or "")
                or (not principal.is_admin and str(row.get("driver_id") or "") != principal.driver_id)
            ):
                return jsonify({"code": "challenge_session_mismatch", "error": "Access denied"}), 403
            status = str(row.get("status") or "")
            if status == "pending" and challenge_expired(row):
                status = "expired"
                cur.execute(
                    """
                    UPDATE dms_verification_challenges
                    SET status = 'expired', decided_at = %s
                    WHERE challenge_id = %s AND status = 'pending'
                    """,
                    (_utc_string(), challenge_id),
                )
                conn.commit()
        return jsonify(
            {
                "challenge_id": challenge_id,
                "driver_id": row.get("driver_id"),
                "purpose": row.get("purpose"),
                "status": status,
                "expires_at": _session_dt_iso(row.get("expires_at")),
            }
        )
    finally:
        conn.close()


@app.post("/api/admin/driving/authorization/challenge/<challenge_id>/decision")
@app.post("/api/admin/authorization/challenge/<challenge_id>/decision")
@require_auth(admin=True)
def decide_driving_authorization_challenge(challenge_id: str) -> Any:
    payload = request.get_json(silent=True) or {}
    decision = str(payload.get("decision") or "").strip().lower()
    if decision not in {"approve", "reject"}:
        return jsonify({"code": "invalid_decision", "error": "decision must be approve or reject"}), 400
    principal: Principal = g.auth_principal
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            ok, code, _row = _decide_verification_challenge(
                cur,
                challenge_id=challenge_id,
                decision=decision,
                actor_type="admin",
                actor_id=principal.session_id or "admin",
            )
        if not ok:
            if code == "challenge_expired":
                conn.commit()
            else:
                conn.rollback()
            status = 404 if code == "challenge_not_found" else 409
            return jsonify({"code": code, "error": "Challenge cannot be decided"}), status
        conn.commit()
        return jsonify({"challenge_id": challenge_id, "status": code})
    except Exception:
        conn.rollback()
        return _api_error()
    finally:
        conn.close()


@app.post("/api/admin/driving/authorization/challenge/<challenge_id>/revoke")
@app.post("/api/admin/authorization/challenge/<challenge_id>/revoke")
@require_auth(admin=True)
def revoke_driving_authorization_grant(challenge_id: str) -> Any:
    principal: Principal = g.auth_principal
    now = _utc_string()
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE dms_authorization_grants
                SET revoked_at = %s
                WHERE challenge_id = %s AND consumed_at IS NULL AND revoked_at IS NULL
                """,
                (now, challenge_id),
            )
            if cur.rowcount != 1:
                conn.rollback()
                return jsonify({"code": "grant_not_revocable", "error": "Grant not found or already used"}), 409
            cur.execute(
                """
                UPDATE dms_verification_challenges
                SET status = 'revoked', decided_at = %s,
                    decided_by_type = 'admin', decided_by_id = %s
                WHERE challenge_id = %s
                """,
                (now, principal.session_id or "admin", challenge_id),
            )
            _security_audit(
                cur,
                event_type="authorization_grant_revoked",
                challenge_id=challenge_id,
                driver_id=None,
                auth_session_hash=None,
                actor_type="admin",
                actor_id=principal.session_id or "admin",
                outcome="revoked",
                created_at=now,
            )
        conn.commit()
        return jsonify({"challenge_id": challenge_id, "status": "revoked"})
    except Exception:
        conn.rollback()
        return _api_error()
    finally:
        conn.close()


@app.post("/api/telegram/webhook")
def telegram_webhook() -> Any:
    if not TELEGRAM_BOT_TOKEN or not TELEGRAM_WEBHOOK_SECRET:
        return jsonify({"ok": False, "error": "Telegram unavailable"}), 503
    if TELEGRAM_WEBHOOK_SECRET:
        got = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
        if not got or not hmac.compare_digest(got, TELEGRAM_WEBHOOK_SECRET):
            return jsonify({"ok": False, "error": "Invalid secret"}), 403

    payload = request.get_json(silent=True) or {}

    callback = payload.get("callback_query")
    if isinstance(callback, dict):
        callback_id = str(callback.get("id") or "")
        data = str(callback.get("data") or "")
        message = callback.get("message") or {}
        chat = message.get("chat") or {}
        chat_id = int(chat.get("id") or 0)
        callback_user = callback.get("from") or {}
        callback_user_id = int(callback_user.get("id") or 0)

        parts = data.split(":")
        if len(parts) == 3 and parts[0] == "dvg" and parts[1] in ("approve", "reject"):
            action = parts[1]
            challenge_id = str(parts[2] or "")
            if not challenge_id:
                _telegram_answer_callback(callback_id, "Yeu cau khong hop le.")
                return jsonify({"ok": True, "processed": False, "code": "invalid_challenge"})

            conn = get_mysql_conn()
            try:
                with conn.cursor() as cur:
                    ok, code, _row = _decide_verification_challenge(
                        cur,
                        challenge_id=challenge_id,
                        decision=action,
                        actor_type="telegram_owner",
                        actor_id=str(callback_user_id or chat_id),
                        telegram_chat_id=chat_id,
                        telegram_user_id=callback_user_id,
                    )
                if ok or code == "challenge_expired":
                    conn.commit()
                else:
                    conn.rollback()
            except Exception:
                conn.rollback()
                _telegram_answer_callback(callback_id, "Khong the xu ly yeu cau.")
                return jsonify({"ok": True, "processed": False, "code": "decision_failed"})
            finally:
                conn.close()

            if not ok:
                _telegram_answer_callback(callback_id, "Yeu cau khong hop le, da het han hoac da xu ly.")
                return jsonify({"ok": True, "processed": False, "code": code})
            _telegram_answer_callback(callback_id, "Da ghi nhan lua chon.")
            return jsonify({"ok": True, "processed": True, "status": code})

        if len(parts) == 3 and parts[0] == "idr" and parts[1] in ("accept", "reject"):
            action = parts[1]
            try:
                req_id = int(parts[2])
            except Exception:
                _telegram_answer_callback(callback_id, "Yeu cau khong hop le.")
                return jsonify({"ok": True})

            now = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
            now_dt = datetime.utcnow()
            conn = get_mysql_conn()
            try:
                with conn.cursor() as cur:
                    _ensure_identity_tables(cur)
                    cur.execute(
                        """
                        SELECT request_id, status, expires_at, telegram_chat_id
                        FROM identity_decision_requests
                        WHERE request_id = %s
                        LIMIT 1
                        """,
                        (req_id,),
                    )
                    row = cur.fetchone()
                    if not row:
                        _telegram_answer_callback(callback_id, "Yeu cau khong ton tai.")
                        return jsonify({"ok": True})

                    if int(row.get("telegram_chat_id") or 0) != chat_id:
                        _telegram_answer_callback(callback_id, "Ban khong co quyen xu ly yeu cau nay.")
                        return jsonify({"ok": True})

                    status = str(row.get("status") or "")
                    exp = row.get("expires_at")
                    exp_dt = exp if isinstance(exp, datetime) else datetime.strptime(exp, "%Y-%m-%d %H:%M:%S")
                    if status != "pending" or exp_dt <= now_dt:
                        if exp_dt <= now_dt and status == "pending":
                            cur.execute(
                                """
                                UPDATE identity_decision_requests
                                SET status = 'expired', decided_at = %s
                                WHERE request_id = %s
                                """,
                                (now, req_id),
                            )
                            conn.commit()
                        _telegram_answer_callback(callback_id, "Yeu cau da het han hoac da xu ly.")
                        return jsonify({"ok": True})

                    new_status = "accepted" if action == "accept" else "rejected"
                    cur.execute(
                        """
                        UPDATE identity_decision_requests
                        SET status = %s, decided_at = %s, decided_by_chat_id = %s
                        WHERE request_id = %s
                        """,
                        (new_status, now, chat_id, req_id),
                    )
                conn.commit()
            finally:
                conn.close()

            _telegram_answer_callback(callback_id, "Da ghi nhan lua chon.")
            return jsonify({"ok": True})

    message = payload.get("message")
    if isinstance(message, dict):
        chat = message.get("chat") or {}
        from_user = message.get("from") or {}
        text = str(message.get("text") or "").strip()
        chat_id = int(chat.get("id") or 0)
        user_id = int(from_user.get("id") or 0)

        command = text.split(maxsplit=1)[0].split("@", 1)[0] if text else ""
        if command == "/bind":
            parts = text.split()
            if len(parts) < 2:
                _telegram_send_text(chat_id, "Cach dung: /bind <binding_code>")
                return jsonify({"ok": True})
            binding_code = parts[1].strip()
            if not binding_code:
                _telegram_send_text(chat_id, "Ma lien ket khong hop le.")
                return jsonify({"ok": True})

            now_dt = datetime.utcnow()
            now = _utc_string(now_dt)
            conn = get_mysql_conn()
            try:
                with conn.cursor() as cur:
                    _ensure_identity_tables(cur)
                    ensure_auth_tables(cur, postgres=POSTGRES_ACTIVE)
                    code_hash = hash_secret(binding_code)
                    cur.execute(
                        """
                        SELECT driver_id, purpose, expires_at, used_at
                        FROM dms_one_time_codes
                        WHERE code_hash = %s
                        LIMIT 1
                        """,
                        (code_hash,),
                    )
                    code_row = cur.fetchone()
                    try:
                        code_valid = bool(
                            code_row
                            and code_row.get("used_at") is None
                            and str(code_row.get("purpose")) == "telegram_bind"
                            and parse_database_datetime(code_row.get("expires_at")) > now_dt
                        )
                    except (TypeError, ValueError):
                        code_valid = False
                    if not code_valid:
                        _telegram_send_text(chat_id, "Ma lien ket khong hop le hoac da het han.")
                        return jsonify({"ok": True})
                    driver_id = str(code_row.get("driver_id") or "")
                    cur.execute(
                        """
                        UPDATE dms_one_time_codes
                        SET used_at = %s
                        WHERE code_hash = %s AND used_at IS NULL AND expires_at > %s
                        """,
                        (now, code_hash, now),
                    )
                    if cur.rowcount != 1:
                        _telegram_send_text(chat_id, "Ma lien ket da duoc su dung.")
                        return jsonify({"ok": True})
                    upsert_row(
                        cur, "driver_telegram_owner",
                        ("driver_id", "telegram_chat_id", "telegram_user_id", "created_at", "updated_at"),
                        (driver_id, chat_id, user_id, now, now),
                        ("driver_id",), ("telegram_chat_id", "telegram_user_id", "updated_at"),
                        postgres=POSTGRES_ACTIVE,
                    )
                conn.commit()
            finally:
                conn.close()

            _telegram_send_text(chat_id, f"Da bind thanh cong cho driver_id: {driver_id}")
            return jsonify({"ok": True})

        if text.startswith("/start"):
            _telegram_send_text(chat_id, "Xin chao. Tao ma tren ung dung, sau do dung: /bind <binding_code>.")
            return jsonify({"ok": True})

    return jsonify({"ok": True})


_telegram_polling_lock = Lock()
_telegram_polling_stop = Event()
_telegram_polling_thread: Thread | None = None


def _dispatch_polled_telegram_update(update: Dict[str, Any]) -> bool:
    """Feed a polled update through the authenticated webhook handler.

    Keeping a single update handler prevents local polling and hosted webhooks
    from drifting into different authorization behavior.
    """
    with app.test_client() as client:
        response = client.post(
            "/api/telegram/webhook",
            json=update,
            headers={"X-Telegram-Bot-Api-Secret-Token": TELEGRAM_WEBHOOK_SECRET},
        )
    if not 200 <= response.status_code < 300:
        app.logger.warning(
            "Telegram polled update processing failed status=%s",
            response.status_code,
        )
        return False
    return True


def _telegram_polling_loop() -> None:
    offset: int | None = None
    webhook_checked = False
    retry_seconds = 1
    while not _telegram_polling_stop.is_set():
        try:
            if not webhook_checked:
                webhook_info = _telegram_call("getWebhookInfo", {})
                webhook_url = str((webhook_info.get("result") or {}).get("url") or "").strip()
                if webhook_url:
                    app.logger.error(
                        "Telegram polling not started because an HTTPS webhook is already configured"
                    )
                    return
                webhook_checked = True

            payload: Dict[str, Any] = {
                "timeout": str(TELEGRAM_POLLING_TIMEOUT_SECONDS),
                "allowed_updates": json.dumps(["message", "callback_query"]),
            }
            if offset is not None:
                payload["offset"] = str(offset)
            result = _telegram_call(
                "getUpdates",
                payload,
                request_timeout=TELEGRAM_POLLING_TIMEOUT_SECONDS + 5,
            )
            updates = result.get("result") or []
            if not isinstance(updates, list):
                raise RuntimeError("Telegram getUpdates returned an invalid result")

            delivery_failed = False
            for update in updates:
                if not isinstance(update, dict):
                    continue
                update_id = update.get("update_id")
                if not isinstance(update_id, int):
                    continue
                if not _dispatch_polled_telegram_update(update):
                    delivery_failed = True
                    break
                offset = update_id + 1
            if delivery_failed:
                raise RuntimeError("Telegram update processing failed")

            retry_seconds = 1
        except Exception:
            # _telegram_call already emits a sanitized diagnostic without the
            # bot token or remote response body.
            app.logger.warning("Telegram polling unavailable; retrying")
            if _telegram_polling_stop.wait(retry_seconds):
                return
            retry_seconds = min(retry_seconds * 2, 30)


def start_telegram_update_receiver() -> bool:
    """Start the opt-in single-process receiver used by local development."""
    global _telegram_polling_thread
    if os.getenv('DMS_DISABLE_EXTERNAL_INTEGRATIONS') == '1':
        return False
    if TELEGRAM_UPDATE_MODE != "polling":
        return False
    if not TELEGRAM_BOT_TOKEN or not TELEGRAM_WEBHOOK_SECRET:
        app.logger.warning(
            "Telegram polling disabled because bot token or webhook secret is missing"
        )
        return False

    with _telegram_polling_lock:
        if _telegram_polling_thread and _telegram_polling_thread.is_alive():
            return True
        _telegram_polling_stop.clear()
        _telegram_polling_thread = Thread(
            target=_telegram_polling_loop,
            name="telegram-update-poller",
            daemon=True,
        )
        _telegram_polling_thread.start()
    app.logger.info("Telegram update receiver started in polling mode")
    return True


@app.post("/api/driving/session/start")
@require_auth()
def driving_session_start() -> Any:
    """Bắt đầu phiên lái bằng grant ngắn hạn, đúng session và chỉ dùng một lần."""
    payload = request.get_json(silent=True) or {}
    requested_driver_id = str(payload.get("driver_id") or "").strip() or None
    principal: Principal = g.auth_principal
    if not principal.is_admin and requested_driver_id not in (None, principal.driver_id):
        return jsonify({"error": "Access denied"}), 403
    driver_id = requested_driver_id if principal.is_admin else principal.driver_id
    if not driver_id:
        return jsonify({"error": "Missing driver_id"}), 400
    if not principal.session_id:
        return jsonify({"code": "auth_session_required", "error": "Authentication session unavailable"}), 401
    verification_grant = str(payload.get("verification_grant") or "").strip()
    if not verification_grant:
        return (
            jsonify(
                {
                    "code": "verification_grant_required",
                    "error": "Server-approved verification grant required",
                }
            ),
            403,
        )
    if len(verification_grant) > 512:
        return jsonify({"code": "invalid_grant", "error": "Invalid verification grant"}), 403

    label = (payload.get("label") or "").strip() or None
    now_dt = datetime.utcnow()
    now = _utc_string(now_dt)
    grant_hash = hash_secret(verification_grant)
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT grant_hash, challenge_id, driver_id, auth_session_hash,
                       purpose, expires_at, consumed_at, revoked_at
                FROM dms_authorization_grants
                WHERE grant_hash = %s
                FOR UPDATE
                """,
                (grant_hash,),
            )
            grant_row = cur.fetchone()
            denial = validate_grant_row(
                grant_row,
                driver_id=driver_id,
                auth_session_hash=principal.session_id,
                purpose=START_DRIVING_SESSION,
                now=now_dt,
            )
            if denial:
                conn.rollback()
                return jsonify({"code": denial, "error": "Verification grant rejected"}), 403

            cur.execute(
                """
                UPDATE dms_authorization_grants
                SET consumed_at = %s
                WHERE grant_hash = %s
                  AND driver_id = %s
                  AND auth_session_hash = %s
                  AND purpose = %s
                  AND consumed_at IS NULL
                  AND revoked_at IS NULL
                  AND expires_at > %s
                """,
                (
                    now,
                    grant_hash,
                    driver_id,
                    principal.session_id,
                    START_DRIVING_SESSION,
                    now,
                ),
            )
            if cur.rowcount != 1:
                conn.rollback()
                return jsonify({"code": "grant_replayed", "error": "Verification grant rejected"}), 403

            sid = insert_id(
                cur,
                "INSERT INTO driving_sessions (driver_id, label, started_at, ended_at) VALUES (%s, %s, %s, NULL)",
                (driver_id, label, now), "id", postgres=POSTGRES_ACTIVE,
            )
            _security_audit(
                cur,
                event_type="driving_session_started",
                challenge_id=str(grant_row.get("challenge_id") or ""),
                driver_id=driver_id,
                auth_session_hash=principal.session_id,
                actor_type=principal.role,
                actor_id=principal.driver_id or principal.session_id,
                outcome="consumed",
                created_at=now,
            )
        conn.commit()
    except Exception:
        conn.rollback()
        return _api_error()
    finally:
        conn.close()

    return jsonify({"session_id": int(sid), "started_at": now, "driver_id": driver_id})


def _upsert_alert_target(cur, session_id, alert_type, count):
    suffix = ("ON CONFLICT (session_id, alert_type) DO UPDATE SET count = "
              "GREATEST(driving_session_alerts.count, EXCLUDED.count)" if POSTGRES_ACTIVE else
              "ON DUPLICATE KEY UPDATE count = GREATEST(count, VALUES(count))")
    cur.execute("INSERT INTO driving_session_alerts (session_id, alert_type, count) "
                "VALUES (%s, %s, %s) " + suffix, (session_id, alert_type, count))


@app.post("/api/driving/session/end")
@require_auth()
def driving_session_end() -> Any:
    """Kết thúc phiên lái (ghi ended_at)."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"code": "invalid_session_close"}), 400
    try:
        session_id = int(payload.get("session_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Thiếu hoặc sai 'session_id'."}), 400

    final_counts = payload.get("final_counts", {})
    if (not isinstance(final_counts, dict) or len(final_counts) > len(DRIVING_ALERT_TYPES)
            or any(key not in DRIVING_ALERT_TYPES or isinstance(value, bool) or not isinstance(value, int)
                   or not 0 <= value <= 1_000_000 for key, value in final_counts.items())):
        return jsonify({"code": "invalid_final_counts"}), 400

    elapsed_ms = payload.get("elapsed_ms")
    if "elapsed_ms" in payload and (type(elapsed_ms) is not int or not 0 <= elapsed_ms <= 2**53 - 1):
        return jsonify({"code": "invalid_elapsed_ms"}), 400

    received_at = datetime.utcnow()
    n = 0
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            _ensure_driving_session_tables(cur)
            _session, denied = _authorize_session_row(cur, session_id, lock=True)
            if denied:
                return denied
            if _session.get("ended_at") is not None:
                return jsonify({"ok": True, "session_id": session_id,
                                "ended_at": _session_dt_iso(_session["ended_at"]), "already_ended": True})
            ended_at = received_at
            if elapsed_ms is not None:
                started_at = parse_database_datetime(_session["started_at"])
                # The browser measures elapsed time before queuing an offline close.
                # Cap it to the session lifetime observed by the server.
                maximum_seconds = max(0, (received_at - started_at).total_seconds())
                ended_at = started_at + timedelta(seconds=min(elapsed_ms // 1000, maximum_seconds))
            closed_at = _utc_string(ended_at)
            for alert_type, count in final_counts.items():
                if count > 0:
                    _upsert_alert_target(cur, session_id, alert_type, count)
            cur.execute(
                """
                UPDATE driving_sessions
                SET ended_at = %s
                WHERE id = %s AND ended_at IS NULL
                """,
                (closed_at, session_id),
            )
            n = cur.rowcount
        conn.commit()
    except Exception as exc:
        return _api_error()
    finally:
        conn.close()

    if not n:
        return jsonify({"error": "session_id không tồn tại hoặc đã kết thúc."}), 404
    return jsonify({"ok": True, "session_id": session_id, "ended_at": closed_at})


@app.post("/api/driving/session/alert")
@require_auth()
def driving_session_alert() -> Any:
    """Tăng số lần cảnh báo theo loại (delta mặc định 1)."""
    payload = request.get_json(silent=True) or {}
    try:
        session_id = int(payload.get("session_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Thiếu hoặc sai 'session_id'."}), 400

    alert_type = (payload.get("alert_type") or "").strip().lower()
    if alert_type not in DRIVING_ALERT_TYPES:
        return (
            jsonify(
                {
                    "error": f"alert_type không hợp lệ. Cho phép: {sorted(DRIVING_ALERT_TYPES)}",
                }
            ),
            400,
        )

    try:
        delta = int(payload.get("delta", 1))
    except (TypeError, ValueError):
        return jsonify({"error": "'delta' phải là số nguyên."}), 400
    if delta < 1 or delta > 1000:
        return jsonify({"error": "'delta' phải trong [1, 1000]."}), 400

    target_count = payload.get("target_count")
    if target_count is not None:
        if (isinstance(target_count, bool) or not isinstance(target_count, int)
                or not 1 <= target_count <= 1_000_000 or "delta" in payload):
            return jsonify({"error": "invalid target_count"}), 400

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            _ensure_driving_session_tables(cur)
            _session, denied = _authorize_session_row(cur, session_id, lock=True)
            if denied:
                return denied
            if _session.get("ended_at") is not None:
                cur.execute("SELECT count FROM driving_session_alerts WHERE session_id = %s AND alert_type = %s",
                            (session_id, alert_type))
                row = cur.fetchone()
                count = int(row["count"]) if row else 0
                if target_count is not None and target_count <= count:
                    return jsonify({"ok": True, "session_id": session_id, "alert_type": alert_type, "count": count})
                return jsonify({"code": "session_ended", "error": "Session ended; no new alert transitions allowed"}), 409
            if target_count is not None:
                # One browser owns a newly-created driving session. Retries and
                # out-of-order acknowledgements must never count the same transition twice.
                _upsert_alert_target(cur, session_id, alert_type, target_count)
            else:
                upsert_row(
                    cur, "driving_session_alerts", ("session_id", "alert_type", "count"),
                    (session_id, alert_type, delta), ("session_id", "alert_type"), ("count",),
                    postgres=POSTGRES_ACTIVE, increments=("count",),
                )
            cur.execute(
                """
                SELECT count FROM driving_session_alerts
                WHERE session_id = %s AND alert_type = %s
                """,
                (session_id, alert_type),
            )
            row = cur.fetchone()
            total = int(row["count"]) if row else delta
        conn.commit()
    except Exception as exc:
        return _api_error()
    finally:
        conn.close()

    return jsonify(
        {"ok": True, "session_id": session_id, "alert_type": alert_type, "count": total}
    )


@app.get("/api/driving/sessions")
@require_auth()
def driving_sessions_list() -> Any:
    """Danh sách phiên gần đây (kèm tổng cảnh báo)."""
    try:
        limit = min(100, max(1, int(request.args.get("limit", "30"))))
    except ValueError:
        limit = 30
    requested_driver_id = (request.args.get("driver_id") or "").strip() or None
    principal: Principal = g.auth_principal
    if not principal.is_admin and requested_driver_id not in (None, principal.driver_id):
        return jsonify({"error": "Access denied"}), 403
    driver_id = requested_driver_id if principal.is_admin else principal.driver_id

    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            if driver_id:
                cur.execute(
                    """
                    SELECT id, driver_id, label, started_at, ended_at
                    FROM driving_sessions
                    WHERE driver_id = %s
                    ORDER BY started_at DESC, id DESC
                    LIMIT %s
                    """,
                    (driver_id, limit),
                )
            else:
                cur.execute(
                    """
                    SELECT id, driver_id, label, started_at, ended_at
                    FROM driving_sessions
                    ORDER BY started_at DESC, id DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
            sessions = cur.fetchall() or []
            alerts_by_session: dict[int, dict[str, int]] = {}
            if sessions:
                session_ids = tuple(int(row["id"]) for row in sessions)
                placeholders = ", ".join(["%s"] * len(session_ids))
                cur.execute(
                    f"""
                    SELECT session_id, alert_type, count FROM driving_session_alerts
                    WHERE session_id IN ({placeholders})
                    """,
                    session_ids,
                )
                for alert in cur.fetchall() or []:
                    alerts = alerts_by_session.setdefault(int(alert["session_id"]), {})
                    alerts[str(alert["alert_type"])] = int(alert["count"])
            out: List[Dict[str, Any]] = []
            for s in sessions:
                sid = int(s["id"])
                out.append(
                    {
                        "session_id": sid,
                        "driver_id": s.get("driver_id"),
                        "label": s.get("label"),
                        "started_at": _session_dt_iso(s.get("started_at")),
                        "ended_at": _session_dt_iso(s.get("ended_at")),
                        "alerts": alerts_by_session.get(sid, {}),
                    }
                )
    except Exception as exc:
        return _api_error()
    finally:
        conn.close()

    return jsonify({"sessions": out})


def _session_dt_iso(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    return str(v)


@app.get("/api/driving/session/<int:session_id>")
@require_auth()
def driving_session_detail(session_id: int) -> Any:
    conn = get_mysql_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, driver_id, label, started_at, ended_at
                FROM driving_sessions WHERE id = %s LIMIT 1
                """,
                (session_id,),
            )
            s = cur.fetchone()
            if not s:
                return jsonify({"error": "Không tìm thấy phiên."}), 404
            denied = _authorize_driver(str(s.get("driver_id") or ""))
            if denied:
                return denied
            cur.execute(
                """
                SELECT alert_type, count FROM driving_session_alerts
                WHERE session_id = %s
                """,
                (session_id,),
            )
            alerts = {str(r["alert_type"]): int(r["count"]) for r in (cur.fetchall() or [])}
    except Exception as exc:
        return _api_error()
    finally:
        conn.close()

    return jsonify(
        {
            "session_id": int(s["id"]),
            "driver_id": s.get("driver_id"),
            "label": s.get("label"),
            "started_at": _session_dt_iso(s.get("started_at")),
            "ended_at": _session_dt_iso(s.get("ended_at")),
            "alerts": alerts,
        }
    )


try:
    import eventlet  # noqa: F401

    _async_mode = "eventlet"
except Exception:
    # Local run / environment may not have eventlet or EngineIO may not accept it.
    _async_mode = "threading"

socketio = SocketIO(app, cors_allowed_origins=CORS_ORIGINS, async_mode=_async_mode)
_socket_sessions: Dict[str, Principal] = {}
_socket_sessions_lock = Lock()


def _authenticate_socket_credentials(auth) -> Principal | None:
    token = extract_bearer_token(request.headers.get("Authorization"))
    if token is None and isinstance(auth, dict):
        token = auth.get("token")
    if not isinstance(token, str) or not 1 <= len(token) <= 512:
        return None
    return _principal_for_session_hash(hash_secret(token), ensure_schema=False)


@socketio.on("connect")
def socket_connect(auth=None):
    try:
        principal = _authenticate_socket_credentials(auth)
    except Exception:
        return False
    if principal is None or not principal.session_id:
        return False
    with _socket_sessions_lock:
        if len(_socket_sessions) >= 256:
            return False
        _socket_sessions[request.sid] = principal


@socketio.on("disconnect")
def socket_disconnect(*_args):
    with _socket_sessions_lock:
        _socket_sessions.pop(request.sid, None)


def _require_socket_principal() -> Principal | None:
    with _socket_sessions_lock:
        bound = _socket_sessions.get(request.sid)
    principal = None
    if bound is not None:
        try:
            principal = _principal_for_session_hash(bound.session_id, ensure_schema=False)
        except Exception:
            principal = None
    if (principal is None or bound is None or principal.role != bound.role
            or principal.driver_id != bound.driver_id):
        emit("dms_auth_error", {"code": "authorization_required"})
        from flask_socketio import disconnect
        disconnect()
        return None
    return principal


@socketio.on_error_default
def socket_error(_error):
    app.logger.exception("Socket request failed")
    event = getattr(request, "event", {}).get("message")
    if event == "phone_frame":
        emit(
            "phone_result",
            _phone_result_payload(
                status="STREAM_ERROR",
                available=False,
                reason="socket_handler_failed",
            ),
        )
    elif event == "smoking_frame":
        emit("smoking_result", {"label": "unavailable", "prob": None, "error": "Inference unavailable"})


# phone pro
@socketio.on("phone_frame")
def handle_phone_frame(data):
    """Run one bounded phone inference and return a machine-readable state."""
    if _require_socket_principal() is None:
        return
    frame_id = data.get("frame_id") if isinstance(data, dict) else None
    stream_id = data.get("stream_id") if isinstance(data, dict) else None
    active_phone_detector = get_runtime_profile_manager().active_phone_detector()
    if DISABLE_PHONE_YOLO or active_phone_detector == "off":
        emit(
            "phone_result",
            _phone_result_payload(
                status="MODEL_UNAVAILABLE",
                available=False,
                frame_id=frame_id,
                stream_id=stream_id,
                reason="disabled" if DISABLE_PHONE_YOLO else "disabled_by_profile",
            ),
        )
        return

    if active_phone_detector == "v1_onnx":
        try:
            _ensure_yolo_loaded()
        except Exception:
            app.logger.exception("Phone model initialization failed")
            emit(
                "phone_result",
                _phone_result_payload(
                    status="MODEL_UNAVAILABLE",
                    available=False,
                    frame_id=frame_id,
                    stream_id=stream_id,
                    reason="model_load_failed",
                ),
            )
            return
        if not _yolo_available():
            emit(
                "phone_result",
                _phone_result_payload(
                    status="MODEL_UNAVAILABLE",
                    available=False,
                    frame_id=frame_id,
                    stream_id=stream_id,
                    reason=phone_yolo_error or "model_unavailable",
                ),
            )
            return

    if not isinstance(data, dict):
        emit(
            "phone_result",
            _phone_result_payload(
                status="STREAM_ERROR",
                available=False,
                reason="invalid_payload",
            ),
        )
        return
    image_b64 = data.get("image", "")
    if not isinstance(image_b64, str) or not image_b64:
        emit(
            "phone_result",
            _phone_result_payload(
                status="STREAM_ERROR",
                available=False,
                frame_id=frame_id,
                stream_id=stream_id,
                reason="image_missing",
            ),
        )
        return
    if image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[-1]

    try:
        raw = base64.b64decode(image_b64, validate=True)
        arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception:
        img = None
    if img is None:
        emit(
            "phone_result",
            _phone_result_payload(
                status="STREAM_ERROR",
                available=False,
                frame_id=frame_id,
                stream_id=stream_id,
                reason="image_decode_failed",
            ),
        )
        return

    active_model_id = "phone_yolo_v1_onnx"
    try:
        if active_phone_detector in {"v2_stage1", "v2_stage2"}:
            from data.api.vision import run_profile_phone_detector

            boxes, inference_ms, active_model_id = run_profile_phone_detector(
                active_phone_detector, img
            )
            get_model_registry().update_status(
                active_model_id,
                "SHADOW",
                warmup_status="WARMED",
                provider="onnxruntime_cpu",
                sha256_verified=True,
            )
            get_model_registry().record_inference(active_model_id, inference_ms, ok=True)
        else:
            started = time.perf_counter()
            boxes = _phone_detect_boxes(img)
            inference_ms = (time.perf_counter() - started) * 1000.0
            get_model_registry().record_inference("phone_yolo_v1_onnx", inference_ms, ok=True)
        get_async_pipeline().record_direct(
            "phone",
            latency_ms=inference_ms,
            ok=True,
            stream_id=str(stream_id) if isinstance(stream_id, str) else None,
        )
        best_probability = max((box["prob"] for box in boxes), default=0.0)
        if not boxes:
            status = "NO_PHONE"
        elif best_probability >= PHONE_YOLO_CONFIRM_CONFIDENCE:
            status = "PHONE_DETECTED"
        else:
            status = "LOW_CONFIDENCE"
        payload_out = _phone_result_payload(
            boxes=boxes,
            status=status,
            available=True,
            frame_id=frame_id,
            stream_id=stream_id,
            inference_ms=inference_ms,
        )
        payload_out["model_id"] = active_model_id
        payload_out["shadow_only"] = active_phone_detector in {"v2_stage1", "v2_stage2"}
        emit("phone_result", payload_out)
    except Exception as exc:
        get_model_registry().record_inference(active_model_id, None, ok=False, error=type(exc).__name__)
        get_async_pipeline().record_direct("phone", latency_ms=None, ok=False)
        app.logger.exception("Phone inference failed")
        emit(
            "phone_result",
            _phone_result_payload(
                status="STREAM_ERROR",
                available=False,
                frame_id=frame_id,
                stream_id=stream_id,
                reason="inference_failed",
            ),
        )
        return

    # Important: phone_frame should ONLY run phone inference.
    return


@socketio.on("smoking_frame")
def handle_smoking_frame(data):
    if _require_socket_principal() is None:
        return
    _ensure_smoking_model_loaded()
    if smoking_model is None:
        emit("smoking_result", _smoking_unavailable())
        return
    try:
        if not isinstance(data, dict):
            raise ValueError("invalid socket payload")
        result = _predict_smoking_vector(data.get("landmarks"))
    except (TypeError, ValueError):
        result = {
            "label": "unknown",
            "prob": None,
            "scores": {},
            "available": True,
            "reason": "landmarks_invalid",
        }
    except Exception:
        app.logger.exception("Smoking socket inference failed")
        result = _smoking_unavailable()
    emit("smoking_result", result)

from data.api.cockpit import register_cockpit_routes
import sys
register_cockpit_routes(sys.modules[__name__])
from data.api.vision import register_vision_routes
register_vision_routes(sys.modules[__name__])

if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    debug = os.getenv("DEBUG", "0").lower() in ("1", "true", "yes")
    start_telegram_update_receiver()
    socketio.run(
        app,
        host="0.0.0.0",
        port=port,
        debug=debug,
        allow_unsafe_werkzeug=True,
    )
