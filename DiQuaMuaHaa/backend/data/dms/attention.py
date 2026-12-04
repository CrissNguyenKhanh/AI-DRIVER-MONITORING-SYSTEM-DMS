from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Mapping, Sequence
from typing import Any

from .config import DMSAttentionConfig
from .eye_metrics import (
    REQUIRED_EYE_INDICES,
    EyeStateTracker,
    Point3D,
    compute_eye_metrics,
)
from .head_pose import (
    REQUIRED_POSE_INDICES,
    HeadPoseEstimator,
    HeadPoseTracker,
)
from .mouth_metrics import (
    REQUIRED_MOUTH_INDICES,
    YawnTracker,
    compute_mouth_metrics,
)
from .perclos import PerclosResult, TimestampPerclos
from .geometry import pixel_metric_points


REQUIRED_ATTENTION_INDICES = (
    REQUIRED_EYE_INDICES | REQUIRED_POSE_INDICES | REQUIRED_MOUTH_INDICES
)


def parse_landmark_payload(raw_landmarks: Any) -> dict[int, Point3D]:
    """Parse the compact [{index,x,y,z}] client schema with strict bounds."""

    if not isinstance(raw_landmarks, Sequence) or isinstance(raw_landmarks, (str, bytes)):
        raise ValueError("landmarks must be an array")
    if len(raw_landmarks) > 64:
        raise ValueError("too many landmarks")
    parsed: dict[int, Point3D] = {}
    for item in raw_landmarks:
        if not isinstance(item, Mapping):
            raise ValueError("each landmark must be an object")
        try:
            index = int(item["index"])
            point = (float(item["x"]), float(item["y"]), float(item.get("z", 0.0)))
        except (KeyError, TypeError, ValueError, OverflowError) as error:
            raise ValueError("invalid landmark") from error
        if index not in REQUIRED_ATTENTION_INDICES:
            continue
        if not all(math.isfinite(value) for value in point):
            raise ValueError("invalid landmark coordinate")
        parsed[index] = point
    return parsed


class AttentionAnalyzer:
    """Stateful timestamp-driven driver attention analysis for one camera stream."""

    def __init__(
        self,
        config: DMSAttentionConfig,
        pose_estimator: HeadPoseEstimator | None = None,
    ):
        self.config = config
        self.eye_tracker = EyeStateTracker(
            config.eye_closed_threshold,
            config.eye_open_threshold,
            calibration_samples=config.eye_calibration_samples,
            closed_ratio=config.eye_closed_ratio,
            partial_ratio=config.eye_partial_ratio,
            open_ratio=config.eye_open_ratio,
        )
        self.perclos = TimestampPerclos(
            config.perclos_window_seconds,
            config.perclos_min_observation_seconds,
            config.max_sample_gap_seconds,
        )
        self.pose_estimator = pose_estimator or HeadPoseEstimator()
        self.pose_tracker = HeadPoseTracker(
            config.yaw_threshold_degrees,
            config.pitch_threshold_degrees,
            config.pose_exit_margin_degrees,
            config.pose_smoothing_alpha,
            config.pose_neutral_calibration_samples,
        )
        self.yawn_tracker = YawnTracker(
            minimum_open_mar=config.yawn_minimum_mar,
            baseline_open_ratio=config.yawn_baseline_open_ratio,
            baseline_exit_ratio=config.yawn_baseline_exit_ratio,
            minimum_duration_seconds=config.yawn_minimum_duration_seconds,
            cooldown_seconds=config.yawn_cooldown_seconds,
            baseline_alpha=config.yawn_baseline_alpha,
        )
        self._closed_since: float | None = None
        self._partial_since: float | None = None
        self._away_since: float | None = None
        self._blink_times: deque[float] = deque()
        self._last_blink_duration = 0.0
        self._last_timestamp: float | None = None
        self._last_frame_size: tuple[int, int] | None = None

    def reset(self) -> None:
        self.eye_tracker.reset()
        self.perclos.reset()
        self.pose_tracker.reset()
        self.yawn_tracker.reset()
        self._closed_since = None
        self._partial_since = None
        self._away_since = None
        self._blink_times.clear()
        self._last_blink_duration = 0.0
        self._last_timestamp = None
        self._last_frame_size = None

    def update(
        self,
        points: Mapping[int, Point3D],
        timestamp_seconds: float,
        frame_width: int,
        frame_height: int,
        *,
        face_detected: bool = True,
    ) -> dict[str, Any]:
        if not math.isfinite(timestamp_seconds) or timestamp_seconds < 0:
            raise ValueError("invalid timestamp")
        if self._last_timestamp is not None and timestamp_seconds <= self._last_timestamp:
            # Reject delayed/replayed samples before they mutate calibration or
            # temporal evidence. A new camera epoch uses an explicit reset.
            raise ValueError("attention timestamps must increase")
        frame_size = (frame_width, frame_height)
        if self._last_frame_size is not None and frame_size != self._last_frame_size:
            self.reset()
        if (
            self._last_timestamp is not None
            and timestamp_seconds - self._last_timestamp > self.config.max_sample_gap_seconds
        ):
            self._closed_since = None
            self._partial_since = None
            self._away_since = None
            self.eye_tracker.state = "UNKNOWN"
            self.pose_tracker.update(None)
            self.yawn_tracker.break_continuity()
        metric_points = pixel_metric_points(points, frame_width, frame_height)
        self._last_timestamp = timestamp_seconds
        self._last_frame_size = frame_size
        if not face_detected:
            return self._unknown(timestamp_seconds, "face_not_detected")

        eye = compute_eye_metrics(metric_points)
        # An unreliable eye channel must not erase independently valid mouth/pose evidence.
        eye_state = self.eye_tracker.update(eye.average_ear if eye else None)
        is_closed = eye_state == "CLOSED"
        perclos = (self.perclos.update(timestamp_seconds, is_closed) if eye
                   else self.perclos.mark_missing(timestamp_seconds))
        if is_closed:
            if self._closed_since is None:
                self._closed_since = timestamp_seconds
        else:
            if eye is not None and self._closed_since is not None:
                blink_duration = max(0.0, timestamp_seconds - self._closed_since)
                if 0.05 <= blink_duration <= 0.8:
                    self._blink_times.append(timestamp_seconds)
                    self._last_blink_duration = blink_duration
            self._closed_since = None
        closed_duration = (
            max(0.0, timestamp_seconds - self._closed_since)
            if self._closed_since is not None
            else 0.0
        )
        if eye_state == "PARTIAL":
            if self._partial_since is None:
                self._partial_since = timestamp_seconds
        else:
            self._partial_since = None
        partial_duration = (
            max(0.0, timestamp_seconds - self._partial_since)
            if self._partial_since is not None
            else 0.0
        )
        while self._blink_times and timestamp_seconds - self._blink_times[0] > 60.0:
            self._blink_times.popleft()

        mouth = compute_mouth_metrics(metric_points)
        yawn = self.yawn_tracker.update(
            mouth.mar if mouth is not None else None, timestamp_seconds
        )

        raw_pose = self.pose_estimator.estimate(points, frame_width, frame_height)
        pose, direction = self.pose_tracker.update(raw_pose)
        if pose is None:
            self._away_since = None
            distraction_state, distraction_duration = "UNKNOWN", 0.0
        else:
            distraction_state, distraction_duration = self._update_distraction(
                direction, timestamp_seconds
            )
        drowsy = eye is not None and (
            closed_duration >= self.config.prolonged_closure_seconds
            or partial_duration >= self.config.partial_closure_seconds
            or (perclos.value is not None and perclos.value >= self.config.perclos_threshold)
        )
        distracted = distraction_state == "DISTRACTED"
        yawning = yawn.state == "YAWNING"
        active_signals: list[str] = []
        if closed_duration >= self.config.prolonged_closure_seconds:
            active_signals.append("PROLONGED_EYE_CLOSURE")
        if partial_duration >= self.config.partial_closure_seconds:
            active_signals.append("SUSTAINED_PARTIAL_CLOSURE")
        if eye is not None and perclos.value is not None and perclos.value >= self.config.perclos_threshold:
            active_signals.append("HIGH_PERCLOS")
        if yawning:
            active_signals.append("YAWNING")
        if distracted:
            active_signals.append("DISTRACTED")

        if (drowsy and (distracted or yawning)) or (yawning and distracted):
            attention_state = "HIGH_RISK"
        elif drowsy:
            attention_state = "DROWSY"
        elif yawning:
            attention_state = "YAWNING"
        elif distracted:
            attention_state = "DISTRACTED"
        elif pose is None or eye is None:
            attention_state = "UNKNOWN"
        else:
            attention_state = "NORMAL"
        evidence_confidence = max(
            yawn.confidence,
            min(1.0, closed_duration / self.config.prolonged_closure_seconds),
            min(1.0, partial_duration / self.config.partial_closure_seconds),
            perclos.value or 0.0,
        )
        confidence = max(
            evidence_confidence,
            min(1.0, max(0.0, pose.confidence)) if pose is not None else 0.0,
        )
        return self._result(
            eye,
            eye_state,
            perclos,
            closed_duration,
            partial_duration,
            mouth,
            yawn,
            pose,
            direction,
            distraction_state,
            distraction_duration,
            attention_state,
            "head_pose_unavailable" if pose is None else "eye_landmarks_invalid" if eye is None else None,
            confidence,
            active_signals,
        )

    def _unknown(self, timestamp: float, reason: str) -> dict[str, Any]:
        perclos = self.perclos.mark_missing(timestamp)
        self.eye_tracker.reset()
        self.pose_tracker.reset()
        self.yawn_tracker.reset()
        self._closed_since = None
        self._partial_since = None
        self._away_since = None
        return self._result(
            None,
            "UNKNOWN",
            perclos,
            0.0,
            0.0,
            None,
            None,
            None,
            "UNKNOWN",
            "UNKNOWN",
            0.0,
            "UNKNOWN",
            reason,
            0.0,
            [],
        )

    def _update_distraction(self, direction: str, timestamp: float) -> tuple[str, float]:
        if direction == "FORWARD":
            self._away_since = None
            return "FORWARD", 0.0
        if direction == "UNKNOWN":
            self._away_since = None
            return "UNKNOWN", 0.0
        if self._away_since is None:
            self._away_since = timestamp
        duration = max(0.0, timestamp - self._away_since)
        state = "DISTRACTED" if duration >= self.config.distraction_seconds else "SHORT_GLANCE"
        return state, duration

    def _result(
        self,
        eye: Any,
        eye_state: str,
        perclos: PerclosResult,
        closed_duration: float,
        partial_duration: float,
        mouth: Any,
        yawn: Any,
        pose: Any,
        direction: str,
        distraction_state: str,
        distraction_duration: float,
        attention_state: str,
        reason: str | None,
        confidence: float = 0.0,
        active_signals: list[str] | None = None,
    ) -> dict[str, Any]:
        eye_thresholds = self.eye_tracker.thresholds
        return {
            "ear": {
                "left": round(eye.left_ear, 4) if eye else None,
                "right": round(eye.right_ear, 4) if eye else None,
                "average": round(eye.average_ear, 4) if eye else None,
            },
            "eye_state": eye_state,
            "eye_calibration": {
                key: round(value, 4) if value is not None else None
                for key, value in eye_thresholds.items()
            },
            "eye_calibration_ready": self.eye_tracker.calibration_ready,
            "perclos": round(perclos.value, 4) if perclos.value is not None else None,
            "perclos_observed_seconds": round(perclos.observed_seconds, 3),
            "perclos_window_seconds": self.config.perclos_window_seconds,
            "eye_closed_duration_seconds": round(closed_duration, 3),
            "partial_eye_closure_duration_seconds": round(partial_duration, 3),
            "blink": {
                "count_last_minute": len(self._blink_times),
                "last_duration_seconds": round(self._last_blink_duration, 3),
            },
            "mouth": {
                "mar": round(mouth.mar, 4) if mouth else None,
                "baseline_mar": (
                    round(yawn.baseline_mar, 4)
                    if yawn is not None and yawn.baseline_mar is not None
                    else None
                ),
                "open_threshold": round(yawn.open_threshold, 4) if yawn else None,
                "state": yawn.state if yawn else "UNKNOWN",
                "duration_seconds": round(yawn.duration_seconds, 3) if yawn else 0.0,
                "confidence": round(yawn.confidence, 3) if yawn else 0.0,
            },
            "head_pose": {
                "yaw": round(pose.yaw, 2) if pose else None,
                "pitch": round(pose.pitch, 2) if pose else None,
                "roll": round(pose.roll, 2) if pose else None,
                "confidence": round(pose.confidence, 3) if pose else 0.0,
                "reprojection_error_px": (
                    round(pose.reprojection_error, 2)
                    if pose and pose.reprojection_error is not None
                    else None
                ),
                "reason": (
                    reason if reason == "face_not_detected" else "ok" if pose else (
                        self.pose_tracker.last_reason if self.pose_tracker.last_reason != "estimate_unavailable"
                        else getattr(self.pose_estimator, "last_reason", "unavailable")
                    )
                ),
                "calibration": {
                    key: round(value, 2) if isinstance(value, float) else value
                    for key, value in self.pose_tracker.calibration.items()
                },
            },
            "direction": direction,
            "distraction": {
                "state": distraction_state,
                "duration_seconds": round(distraction_duration, 3),
            },
            "attention_state": attention_state,
            "active_signals": active_signals or [],
            "confidence": round(confidence, 3),
            "reason": reason,
            "thresholds": {
                "ear_closed": self.config.eye_closed_threshold,
                "perclos": self.config.perclos_threshold,
                "prolonged_closure_seconds": self.config.prolonged_closure_seconds,
                "partial_closure_seconds": self.config.partial_closure_seconds,
                "yawn_minimum_duration_seconds": self.config.yawn_minimum_duration_seconds,
                "yawn_cooldown_seconds": self.config.yawn_cooldown_seconds,
                "yaw_degrees": self.config.yaw_threshold_degrees,
                "pitch_degrees": self.config.pitch_threshold_degrees,
                "distraction_seconds": self.config.distraction_seconds,
            },
        }


class AttentionRegistry:
    """Bounded thread-safe analyzer ownership for authenticated camera streams."""

    def __init__(
        self,
        config: DMSAttentionConfig,
        *,
        ttl_seconds: float = 90.0,
        max_streams: int = 128,
    ):
        self.config = config
        self.ttl_seconds = ttl_seconds
        self.max_streams = max_streams
        self._items: dict[str, tuple[AttentionAnalyzer, float]] = {}
        self._lock = threading.Lock()

    def analyze(
        self,
        key: str,
        points: Mapping[int, Point3D],
        timestamp_seconds: float,
        frame_width: int,
        frame_height: int,
        *,
        face_detected: bool,
        reset: bool = False,
    ) -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            self._prune(now)
            item = self._items.get(key)
            if item is None or reset:
                analyzer = AttentionAnalyzer(self.config)
            else:
                analyzer = item[0]
            result = analyzer.update(
                points,
                timestamp_seconds,
                frame_width,
                frame_height,
                face_detected=face_detected,
            )
            self._items[key] = (analyzer, now)
            if len(self._items) > self.max_streams:
                oldest = min(self._items, key=lambda stream: self._items[stream][1])
                if oldest != key:
                    self._items.pop(oldest, None)
            return result

    def reset(self, key: str) -> None:
        with self._lock:
            self._items.pop(key, None)

    def _prune(self, now: float) -> None:
        expired = [
            key for key, (_analyzer, last_seen) in self._items.items()
            if now - last_seen > self.ttl_seconds
        ]
        for key in expired:
            self._items.pop(key, None)
