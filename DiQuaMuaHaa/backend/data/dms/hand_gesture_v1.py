"""Reviewed, hardened Hand Gesture V1 engine + optional MediaPipe Task adapter.

Replaces experimental assertions and missing guards from the reference source
(`ai_artifacts/hand_gesture/reference_source/gesture_engine.py`) with:
- Input shape / NaN / scale validation (fail closed to UNKNOWN, never crash).
- Pinch hysteresis (PINCH_CLICK / PINCH_RELEASE) with release requirement.
- Swipe detection (SWIPE_LEFT / SWIPE_RIGHT) with monotonic timestamp & hand-ID guards.
- Temporal gesture guard for Open_Palm, Closed_Fist, Pointing_Up, Thumb_Up,
  Thumb_Down, Victory with hold duration, cooldown, release-required,
  lost-hand timeout, auto-close timeout, stale timestamp rejection, and strict
  context authorization (PARKED_DEMO / SIMULATION only).
- Safety boundary: NEVER authorizes real vehicle control and NEVER dismisses
  active required safety warnings via a single gesture.
"""

from __future__ import annotations

import hashlib
import json
import math
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np


DEFAULT_GESTURE_CONFIG: dict[str, Any] = {
    "enabled_by_default": False,
    "minimum_confidence": 0.80,
    "activation_hold_ms": 800,
    "command_hold_ms": 500,
    "command_cooldown_ms": 1500,
    "release_required": True,
    "lost_hand_timeout_ms": 500,
    "auto_close_timeout_sec": 10,
    "gesture_mapping": {
        "Open_Palm": "OPEN_PANEL",
        "Closed_Fist": "CLOSE_PANEL",
        "Pointing_Up": "SELECT",
        "Thumb_Up": "CONFIRM",
        "Thumb_Down": "CANCEL",
        "Victory": "SWITCH_VIEW",
    },
    "allow_real_vehicle_control": False,
    "allowed_contexts": ["PARKED_DEMO", "SIMULATION"],
    "pinch_close_threshold": 0.30,
    "pinch_open_threshold": 0.45,
    "swipe_min_distance": 0.20,
    "swipe_window_ms": 600,
    "swipe_cooldown_ms": 1000,
}

PINNED_TASK_SHA256 = "97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482"


def analyze_hand_landmarks(points: Any) -> dict[str, Any]:
    """Compute scale-normalized pinch ratio & virtual pointer safely (no bare asserts)."""
    try:
        arr = np.asarray(points, dtype=np.float64)
    except (TypeError, ValueError):
        return {"status": "UNKNOWN", "reason": "invalid_landmarks"}
    if arr.shape != (21, 3) or not np.isfinite(arr).all():
        return {"status": "UNKNOWN", "reason": "invalid_landmark_shape_or_nan"}
    if (arr[:, :2] < -0.1).any() or (arr[:, :2] > 1.1).any():
        return {"status": "UNKNOWN", "reason": "landmarks_out_of_bounds"}

    wrist = arr[0]
    thumb_tip = arr[4]
    index_tip = arr[8]
    middle_mcp = arr[9]
    hand_scale = float(np.linalg.norm(wrist - middle_mcp))
    if not math.isfinite(hand_scale) or hand_scale < 0.02:
        return {"status": "UNKNOWN", "reason": "hand_scale_too_small"}

    pinch_distance = float(np.linalg.norm(thumb_tip - index_tip))
    pinch_ratio = pinch_distance / hand_scale
    if not math.isfinite(pinch_ratio):
        return {"status": "UNKNOWN", "reason": "invalid_pinch_ratio"}

    return {
        "status": "VALID",
        "reason": "ok",
        "pinch_ratio": round(pinch_ratio, 4),
        "pinch_candidate": pinch_ratio < 0.30,
        "pointer_x": float(max(0.0, min(1.0, index_tip[0]))),
        "pointer_y": float(max(0.0, min(1.0, index_tip[1]))),
        "hand_scale": round(hand_scale, 4),
    }


class PinchStateMachine:
    """Hysteresis pinch click/release detector requiring release before next click."""

    def __init__(self, close_threshold: float = 0.30, open_threshold: float = 0.45):
        if close_threshold >= open_threshold:
            raise ValueError("close_threshold must be < open_threshold")
        self.close_threshold = close_threshold
        self.open_threshold = open_threshold
        self.pressed = False
        self.armed = False

    def reset(self) -> None:
        self.pressed = False
        self.armed = False

    def update(self, ratio: float | None) -> str | None:
        if ratio is None or not isinstance(ratio, (int, float)) or not math.isfinite(ratio) or ratio < 0:
            self.reset()
            return None
        if ratio >= self.open_threshold:
            was_pressed = self.pressed
            self.pressed = False
            self.armed = True
            if was_pressed:
                return "PINCH_RELEASE"
        elif ratio < self.close_threshold and not self.pressed and self.armed:
            self.pressed = True
            self.armed = False
            return "PINCH_CLICK"
        return None


class SwipeStateMachine:
    """Monotonic-timestamp horizontal swipe detector bound to a single hand identity."""

    def __init__(
        self,
        *,
        window_ms: float = 600.0,
        min_distance: float = 0.20,
        max_vertical_drift: float = 0.12,
        min_duration_ms: float = 150.0,
        cooldown_ms: float = 1000.0,
    ):
        self.window_ms = window_ms
        self.min_distance = min_distance
        self.max_vertical_drift = max_vertical_drift
        self.min_duration_ms = min_duration_ms
        self.cooldown_ms = cooldown_ms
        self._history: deque[tuple[float, float, float]] = deque(maxlen=64)
        self._last_ts = -math.inf
        self._last_event = -math.inf
        self._hand_id: str | None = None

    def reset(self) -> None:
        self._history.clear()
        self._last_ts = -math.inf
        self._hand_id = None

    def update(self, x: float, y: float, timestamp_ms: float, hand_id: str | None = None) -> str | None:
        if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (x, y, timestamp_ms)):
            self.reset()
            return None
        if timestamp_ms <= self._last_ts:
            return None
        if self._hand_id is not None and hand_id != self._hand_id:
            self._history.clear()
        self._hand_id = hand_id
        self._last_ts = float(timestamp_ms)
        self._history.append((float(x), float(y), float(timestamp_ms)))

        while self._history and (timestamp_ms - self._history[0][2]) > self.window_ms:
            self._history.popleft()
        if len(self._history) < 4:
            return None
        x0, y0, t0 = self._history[0]
        dx, dy = x - x0, y - y0
        duration = timestamp_ms - t0
        if duration < self.min_duration_ms:
            return None
        if (timestamp_ms - self._last_event) < self.cooldown_ms:
            return None
        if abs(dx) >= self.min_distance and abs(dy) < self.max_vertical_drift:
            self._last_event = float(timestamp_ms)
            self._history.clear()
            return "SWIPE_RIGHT" if dx > 0 else "SWIPE_LEFT"
        return None


class HandGestureEngine:
    """Context-authorized, session-isolated hand gesture state machine."""

    def __init__(self, config: Mapping[str, Any] | None = None):
        merged = dict(DEFAULT_GESTURE_CONFIG)
        if config:
            merged.update(config)
        # Hard safety invariant: never allow real vehicle actuation.
        merged["allow_real_vehicle_control"] = False
        self.config = merged
        self.pinch = PinchStateMachine(
            close_threshold=float(merged["pinch_close_threshold"]),
            open_threshold=float(merged["pinch_open_threshold"]),
        )
        self.swipe = SwipeStateMachine(
            window_ms=float(merged["swipe_window_ms"]),
            min_distance=float(merged["swipe_min_distance"]),
            cooldown_ms=float(merged["swipe_cooldown_ms"]),
        )
        self.reset()

    def reset(self) -> None:
        self.session_id: str | None = None
        self.panel_open = False
        self.active_gesture: str | None = None
        self.gesture_started_ms: float | None = None
        self.last_trigger_ms = -math.inf
        self.last_timestamp_ms: float | None = None
        self.last_hand_seen_ms: float | None = None
        self.last_interaction_ms: float | None = None
        self.active_hand_id: str | None = None
        self.armed = True
        self.pinch.reset()
        self.swipe.reset()

    def update(
        self,
        *,
        session_id: str,
        context: str,
        timestamp_ms: float,
        hand_count: int,
        gesture: str | None = None,
        confidence: float | None = None,
        landmarks: Sequence[Sequence[float]] | None = None,
        hand_id: str | None = None,
        active_safety_alert: bool = False,
    ) -> dict[str, Any]:
        if session_id != self.session_id:
            self.reset()
            self.session_id = session_id

        if not isinstance(timestamp_ms, (int, float)) or not math.isfinite(timestamp_ms) or timestamp_ms < 0:
            self.reset()
            return self._output(status="UNKNOWN", reason="invalid_timestamp")

        if self.last_timestamp_ms is not None and timestamp_ms <= self.last_timestamp_ms:
            return self._output(status="STALE", reason="stale_or_duplicate_timestamp")
        self.last_timestamp_ms = float(timestamp_ms)

        allowed_contexts = set(self.config.get("allowed_contexts") or ())
        if context not in allowed_contexts:
            self.panel_open = False
            self.active_gesture = None
            self.gesture_started_ms = None
            self.pinch.reset()
            self.swipe.reset()
            return self._output(status="CONTEXT_BLOCKED", reason="context_not_authorized")

        # Auto-close idle panel after inactivity timeout
        auto_close_ms = float(self.config.get("auto_close_timeout_sec", 10)) * 1000.0
        if self.panel_open and self.last_interaction_ms is not None and (timestamp_ms - self.last_interaction_ms) >= auto_close_ms:
            self.panel_open = False
            self.active_gesture = None
            self.gesture_started_ms = None
            return self._output(status="PANEL_AUTO_CLOSED", reason="inactivity_timeout", command="CLOSE_PANEL")

        # Two or more hands -> pause controls safely
        if hand_count > 1:
            self.active_gesture = None
            self.gesture_started_ms = None
            self.pinch.reset()
            self.swipe.reset()
            return self._output(status="MULTIPLE_HANDS_PAUSED", reason="multiple_hands_detected")

        # Lost hand handling
        if hand_count <= 0:
            self.active_gesture = None
            self.gesture_started_ms = None
            self.pinch.reset()
            self.swipe.reset()
            self.armed = True
            lost_timeout = float(self.config.get("lost_hand_timeout_ms", 500))
            if self.last_hand_seen_ms is not None and (timestamp_ms - self.last_hand_seen_ms) >= lost_timeout:
                self.active_hand_id = None
                return self._output(status="HAND_LOST", reason="hand_lost_timeout")
            return self._output(status="NO_HAND", reason="no_hand_in_frame")

        self.last_hand_seen_ms = float(timestamp_ms)

        # Hand identity switch resets in-progress holds & pinch/swipe latches
        if self.active_hand_id is not None and hand_id is not None and hand_id != self.active_hand_id:
            self.active_gesture = None
            self.gesture_started_ms = None
            self.pinch.reset()
            self.swipe.reset()
            self.armed = False
        self.active_hand_id = hand_id or self.active_hand_id

        # Analyze 21 landmarks for pointer, pinch & swipe
        hand_geom = analyze_hand_landmarks(landmarks) if landmarks is not None else {"status": "UNKNOWN"}
        pointer = None
        pinch_event = None
        swipe_event = None
        if hand_geom.get("status") == "VALID":
            pointer = {"x": hand_geom["pointer_x"], "y": hand_geom["pointer_y"]}
            if self.panel_open:
                pinch_event = self.pinch.update(hand_geom["pinch_ratio"])
                swipe_event = self.swipe.update(pointer["x"], pointer["y"], timestamp_ms, self.active_hand_id)
                if pinch_event or swipe_event:
                    self.last_interaction_ms = float(timestamp_ms)
        else:
            self.pinch.reset()
            self.swipe.reset()

        # Static gesture hold + release-required + cooldown guard
        command: str | None = None
        hold_progress = 0.0
        mapping = self.config["gesture_mapping"]
        min_conf = float(self.config["minimum_confidence"])
        cooldown_ms = float(self.config["command_cooldown_ms"])
        cooldown_remaining_ms = max(0.0, cooldown_ms - (timestamp_ms - self.last_trigger_ms))

        if gesture in (None, "", "None"):
            self.active_gesture = None
            self.gesture_started_ms = None
            self.armed = True
        elif not isinstance(confidence, (int, float)) or not math.isfinite(confidence) or confidence < min_conf:
            self.active_gesture = None
            self.gesture_started_ms = None
        elif gesture in mapping:
            if gesture != self.active_gesture:
                self.active_gesture = gesture
                self.gesture_started_ms = float(timestamp_ms)
            hold_ms = float(
                self.config["activation_hold_ms"]
                if gesture == "Open_Palm"
                else self.config["command_hold_ms"]
            )
            held_ms = max(0.0, timestamp_ms - (self.gesture_started_ms or timestamp_ms))
            hold_progress = min(1.0, held_ms / max(hold_ms, 1.0))

            release_ok = self.armed if self.config.get("release_required", True) else True
            if release_ok and held_ms >= hold_ms and cooldown_remaining_ms <= 0.0:
                candidate_cmd = mapping[gesture]
                # Never allow a single gesture to silence/dismiss an active required safety warning
                if active_safety_alert and candidate_cmd in {"CANCEL", "CONFIRM"}:
                    return self._output(
                        status="SAFETY_ALERT_GUARDED",
                        reason="cannot_dismiss_required_safety_alert_by_gesture",
                        pointer=pointer,
                        gesture=gesture,
                        confidence=confidence,
                        hold_progress=hold_progress,
                        cooldown_remaining_ms=cooldown_remaining_ms,
                    )
                if candidate_cmd == "OPEN_PANEL" and not self.panel_open:
                    self.panel_open = True
                    command = candidate_cmd
                elif candidate_cmd == "CLOSE_PANEL" and self.panel_open:
                    self.panel_open = False
                    command = candidate_cmd
                elif self.panel_open and candidate_cmd not in {"OPEN_PANEL", "CLOSE_PANEL"}:
                    command = candidate_cmd

                if command is not None:
                    self.armed = False
                    self.last_trigger_ms = float(timestamp_ms)
                    self.last_interaction_ms = float(timestamp_ms)
                    cooldown_remaining_ms = cooldown_ms

        dynamic_event = pinch_event or swipe_event
        return self._output(
            status="PANEL_ACTIVE" if self.panel_open else "HAND_READY",
            reason="ok",
            command=command or dynamic_event,
            dynamic_event=dynamic_event,
            pointer=pointer,
            gesture=gesture,
            confidence=confidence,
            hold_progress=hold_progress,
            cooldown_remaining_ms=cooldown_remaining_ms,
            pinch_ratio=hand_geom.get("pinch_ratio"),
        )

    def _output(
        self,
        *,
        status: str,
        reason: str,
        command: str | None = None,
        dynamic_event: str | None = None,
        pointer: dict[str, float] | None = None,
        gesture: str | None = None,
        confidence: float | None = None,
        hold_progress: float = 0.0,
        cooldown_remaining_ms: float = 0.0,
        pinch_ratio: float | None = None,
    ) -> dict[str, Any]:
        return {
            "schema_version": 1,
            "status": status,
            "reason": reason,
            "panel_open": self.panel_open,
            "command": command,
            "dynamic_event": dynamic_event,
            "pointer": pointer,
            "gesture": gesture or "None",
            "confidence": round(confidence, 4) if isinstance(confidence, (int, float)) and math.isfinite(confidence) else None,
            "hold_progress": round(hold_progress, 3),
            "cooldown_remaining_ms": round(cooldown_remaining_ms, 1),
            "pinch_ratio": pinch_ratio,
            "active_hand_id": self.active_hand_id,
            "allow_real_vehicle_control": False,
        }


class MediaPipeGestureTaskAdapter:
    """Lazy, hash-pinned wrapper around MediaPipe GestureRecognizer (.task)."""

    def __init__(
        self,
        model_path: Path,
        *,
        pinned_sha256: str = PINNED_TASK_SHA256,
        enabled: bool = False,
        min_confidence: float = 0.5,
    ):
        self.model_path = Path(model_path)
        self.pinned_sha256 = pinned_sha256.strip().lower()
        self.enabled = enabled
        self.min_confidence = min_confidence
        self._recognizer: Any = None
        self._mp: Any = None
        self._error: str | None = None
        self._lock = threading.Lock()

    def status(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "artifact_present": self.model_path.is_file(),
            "loaded": self._recognizer is not None,
            "reason": self._error or ("ok" if self._recognizer is not None else "disabled" if not self.enabled else "not_loaded"),
        }

    def _load(self) -> None:
        if not self.model_path.is_file():
            raise RuntimeError("gesture_task_missing")
        model_bytes = self.model_path.read_bytes()
        digest = hashlib.sha256(model_bytes).hexdigest()
        if digest != self.pinned_sha256:
            raise RuntimeError("gesture_task_sha256_mismatch")
        import mediapipe as mp

        options = mp.tasks.vision.GestureRecognizerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_buffer=model_bytes),
            num_hands=2,
            min_hand_detection_confidence=self.min_confidence,
            min_hand_presence_confidence=self.min_confidence,
            min_tracking_confidence=self.min_confidence,
        )
        self._recognizer = mp.tasks.vision.GestureRecognizer.create_from_options(options)
        self._mp = mp
        self._error = None

    def recognize_rgb(self, rgb_image: np.ndarray) -> dict[str, Any]:
        if not self.enabled:
            return {"available": False, "reason": "disabled", "hand_count": 0}
        with self._lock:
            try:
                if self._recognizer is None:
                    self._load()
                started = time.perf_counter()
                mp_img = self._mp.Image(
                    image_format=self._mp.ImageFormat.SRGB,
                    data=np.ascontiguousarray(rgb_image, dtype=np.uint8),
                )
                result = self._recognizer.recognize(mp_img)
                latency_ms = (time.perf_counter() - started) * 1000.0
                hand_count = len(result.hand_landmarks)
                gesture_name = "None"
                gesture_score = None
                landmarks = None
                hand_id = None
                if hand_count == 1:
                    if result.gestures and result.gestures[0]:
                        top = result.gestures[0][0]
                        gesture_name = str(top.category_name or "None")
                        gesture_score = float(top.score)
                    if result.handedness and result.handedness[0]:
                        hand_id = str(result.handedness[0][0].category_name or "UNKNOWN")
                    landmarks = [[p.x, p.y, p.z] for p in result.hand_landmarks[0]]
                return {
                    "available": True,
                    "reason": "ok",
                    "hand_count": hand_count,
                    "gesture": gesture_name,
                    "confidence": gesture_score,
                    "hand_id": hand_id,
                    "landmarks": landmarks,
                    "inference_ms": round(latency_ms, 3),
                }
            except Exception as exc:
                self._error = str(exc)
                return {"available": False, "reason": self._error, "hand_count": 0}

    def close(self) -> None:
        with self._lock:
            if self._recognizer is not None:
                try:
                    self._recognizer.close()
                finally:
                    self._recognizer = None
