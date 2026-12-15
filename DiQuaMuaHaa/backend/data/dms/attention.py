from __future__ import annotations

import math
import statistics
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
    HeadNodDetector,
    HeadPoseEstimator,
    HeadPoseTracker,
)
from .hybrid_fusion import HybridRiskFusionEngine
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
            config.perclos_min_coverage,
        )
        self.pose_estimator = pose_estimator or HeadPoseEstimator()
        self.pose_tracker = HeadPoseTracker(
            config.yaw_threshold_degrees,
            config.pitch_threshold_degrees,
            config.pose_exit_margin_degrees,
            config.pose_smoothing_alpha,
            config.pose_neutral_calibration_samples,
            config.roll_tilt_threshold_degrees,
        )
        self.nod_detector = HeadNodDetector(
            drop_pitch_degrees=config.pitch_threshold_degrees,
            max_gap_seconds=max(1.5, config.max_sample_gap_seconds * 2.0),
        )
        self.yawn_tracker = YawnTracker(
            minimum_open_mar=config.yawn_minimum_mar,
            baseline_open_ratio=config.yawn_baseline_open_ratio,
            baseline_exit_ratio=config.yawn_baseline_exit_ratio,
            minimum_duration_seconds=config.yawn_minimum_duration_seconds,
            cooldown_seconds=config.yawn_cooldown_seconds,
            baseline_alpha=config.yawn_baseline_alpha,
            max_baseline_mar=config.yawn_max_baseline_mar,
            repeat_window_seconds=config.yawn_repeat_window_seconds,
            repeat_threshold=config.yawn_repeat_threshold,
        )
        self.hybrid_fusion = HybridRiskFusionEngine(
            max_sample_gap_seconds=max(1.0, config.max_sample_gap_seconds),
        )
        self._closed_since: float | None = None
        self._partial_since: float | None = None
        self._open_since: float | None = None
        self._consecutive_closed_frames: int = 0
        self._away_since: float | None = None
        self._blink_times: deque[float] = deque()
        self._last_blink_duration = 0.0
        self._last_timestamp: float | None = None
        self._last_frame_size: tuple[int, int] | None = None
        self._last_orientation: str | None = None
        self._last_yawn_state: str = "UNKNOWN"
        self._recent_raw_poses: deque[tuple[float, float, float, float, float]] = deque(maxlen=12)

    def reset(self) -> None:
        self.eye_tracker.reset()
        self.perclos.reset()
        self.pose_tracker.reset()
        self.nod_detector.reset()
        self.yawn_tracker.reset()
        self.hybrid_fusion.reset()
        self._closed_since = None
        self._partial_since = None
        self._open_since = None
        self._consecutive_closed_frames = 0
        self._away_since = None
        self._blink_times.clear()
        self._last_blink_duration = 0.0
        self._last_timestamp = None
        self._last_frame_size = None
        self._last_orientation = None
        self._last_yawn_state = "UNKNOWN"
        self._recent_raw_poses.clear()

    def calibrate_neutral_pose(self) -> tuple[bool, str, dict[str, Any]]:
        """Calibrate neutral head pose strictly from recent server-computed SolvePnP poses.

        Never allows calibration when eyes are closed/unavailable, driver is yawning,
        pose samples are unstable, or raw camera parallax exceeds safe physical limits.
        """
        if self.eye_tracker.state != "OPEN" or self._closed_since is not None:
            return False, "eyes_not_open", self._pose_calibration_payload()
        if self._last_yawn_state == "YAWNING":
            return False, "driver_yawning", self._pose_calibration_payload()
        if self._last_timestamp is None or not self._recent_raw_poses:
            return False, "pose_unavailable", self._pose_calibration_payload()
        fresh = [
            sample
            for sample in self._recent_raw_poses
            if (self._last_timestamp - sample[0]) <= 3.0 and sample[4] >= 0.35
        ]
        if len(fresh) < 3:
            return False, "insufficient_stable_samples", self._pose_calibration_payload()
        yaws = [s[1] for s in fresh]
        pitches = [s[2] for s in fresh]
        rolls = [s[3] for s in fresh]
        if (max(yaws) - min(yaws)) > 8.0 or (max(pitches) - min(pitches)) > 8.0:
            return False, "head_moving_keep_still", self._pose_calibration_payload()
        med_yaw = statistics.median(yaws)
        med_pitch = statistics.median(pitches)
        med_roll = statistics.median(rolls)
        ok, reason = self.pose_tracker.apply_explicit_neutral(med_yaw, med_pitch, med_roll)
        if not ok:
            return False, reason, self._pose_calibration_payload()
        if self.pose_tracker.direction == "FORWARD":
            self._away_since = None
        return True, "calibrated", self._pose_calibration_payload()

    def reset_neutral_pose(self) -> dict[str, Any]:
        self.pose_tracker.clear_neutral_calibration()
        return self._pose_calibration_payload()

    def _pose_calibration_payload(self) -> dict[str, Any]:
        payload = {
            key: round(value, 2) if isinstance(value, float) else value
            for key, value in self.pose_tracker.calibration.items()
        }
        payload["orientation"] = self._last_orientation
        return payload

    def update(
        self,
        points: Mapping[int, Point3D],
        timestamp_seconds: float,
        frame_width: int,
        frame_height: int,
        *,
        face_detected: bool = True,
        orientation: str | None = None,
        run_fusion: bool = True,
        session_id: str | None = None,
        frame_id: int | None = None,
        eye_cnn: Mapping[str, Any] | None = None,
        yawning_cnn: Mapping[str, Any] | None = None,
        gaze: Mapping[str, Any] | None = None,
        phone: Mapping[str, Any] | None = None,
        hand: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        if not math.isfinite(timestamp_seconds) or timestamp_seconds < 0:
            raise ValueError("invalid timestamp")
        if self._last_timestamp is not None and timestamp_seconds <= self._last_timestamp:
            # Reject delayed/replayed samples before they mutate calibration or
            # temporal evidence. A new camera epoch uses an explicit reset.
            raise ValueError("attention timestamps must increase")
        frame_size = (frame_width, frame_height)
        norm_orientation = (
            orientation.strip().lower()
            if isinstance(orientation, str) and orientation.strip().lower() in {"portrait", "landscape", "landscape-left", "landscape-right"}
            else None
        )
        if self._last_frame_size is not None and frame_size != self._last_frame_size:
            self.reset()
        elif (
            norm_orientation is not None
            and self._last_orientation is not None
            and norm_orientation != self._last_orientation
        ):
            # Rotating a phone 180 deg (landscape-left <-> landscape-right) flips which side
            # the front camera sits on even when frame_width x frame_height is unchanged.
            self.reset()
        if (
            self._last_timestamp is not None
            and timestamp_seconds - self._last_timestamp > self.config.max_sample_gap_seconds
        ):
            self._closed_since = None
            self._partial_since = None
            self._open_since = None
            self._consecutive_closed_frames = 0
            self._away_since = None
            self.eye_tracker.state = "UNKNOWN"
            self.pose_tracker.update(None)
            self.yawn_tracker.break_continuity()
        metric_points = pixel_metric_points(points, frame_width, frame_height)
        self._last_timestamp = timestamp_seconds
        self._last_frame_size = frame_size
        if norm_orientation is not None:
            self._last_orientation = norm_orientation
        if not face_detected:
            return self._unknown(
                timestamp_seconds,
                "face_not_detected",
                run_fusion=run_fusion,
                session_id=session_id,
                frame_id=frame_id,
                eye_cnn=eye_cnn,
                yawning_cnn=yawning_cnn,
                gaze=gaze,
                phone=phone,
                hand=hand,
            )

        eye = compute_eye_metrics(metric_points)
        # An unreliable eye channel must not erase independently valid mouth/pose evidence.
        prev_closed_count = self._consecutive_closed_frames
        eye_state = self.eye_tracker.update(eye.average_ear if eye else None)
        eye_available = eye is not None and eye_state != "UNKNOWN"
        is_closed = eye_state == "CLOSED"
        perclos = (self.perclos.update(timestamp_seconds, is_closed) if eye_available
                   else self.perclos.mark_missing(timestamp_seconds))
        # On low-FPS mobile Wi-Fi links (e.g. 2-4 FPS), a single isolated CLOSED blink sample
        # would otherwise credit up to max_gap (0.75s) of sleep time into PERCLOS. Clamp only
        # single-sample CLOSED->OPEN bounces while preserving multi-frame closure intervals intact.
        if eye_available and not is_closed and prev_closed_count == 1:
            self.perclos.clamp_last_closed_interval(0.25)
            perclos = self.perclos.value(timestamp_seconds)

        if is_closed:
            self._consecutive_closed_frames += 1
            self._open_since = None
            if self._closed_since is None:
                self._closed_since = timestamp_seconds
        else:
            self._consecutive_closed_frames = 0
            if eye_available and self._closed_since is not None:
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
        # Never confirm SUSTAINED_PARTIAL_CLOSURE before personal eye calibration completes;
        # real prolonged CLOSED (<= closed_threshold) still alerts immediately even before calibration.
        if eye_state == "PARTIAL" and self.eye_tracker.calibration_ready:
            self._open_since = None
            if self._partial_since is None:
                self._partial_since = timestamp_seconds
        else:
            self._partial_since = None
        if eye_state == "OPEN":
            if self._open_since is None:
                self._open_since = timestamp_seconds
        elif eye_state != "OPEN":
            self._open_since = None
        partial_duration = (
            max(0.0, timestamp_seconds - self._partial_since)
            if self._partial_since is not None
            else 0.0
        )
        continuous_open_duration = (
            max(0.0, timestamp_seconds - self._open_since)
            if self._open_since is not None
            else 0.0
        )
        while self._blink_times and timestamp_seconds - self._blink_times[0] > 60.0:
            self._blink_times.popleft()

        mouth = compute_mouth_metrics(metric_points)
        yawn = self.yawn_tracker.update(
            mouth.mar if mouth is not None else None, timestamp_seconds
        )
        self._last_yawn_state = yawn.state

        raw_pose = self.pose_estimator.estimate(points, frame_width, frame_height)
        pose, direction = self.pose_tracker.update(raw_pose)
        if pose is not None and self.pose_tracker._pose is not None:
            raw_smoothed = self.pose_tracker._pose
            self._recent_raw_poses.append(
                (timestamp_seconds, raw_smoothed.yaw, raw_smoothed.pitch, raw_smoothed.roll, raw_smoothed.confidence)
            )
        head_nodding, nod_count = self.nod_detector.update(
            pose.pitch if pose is not None else None, timestamp_seconds
        )
        pose_candidates = {
            **self.pose_tracker.pose_candidates(pose),
            "head_nodding": head_nodding,
            "nod_count": nod_count,
        }
        if pose is None:
            self._away_since = None
            distraction_state, distraction_duration = "UNKNOWN", 0.0
        else:
            distraction_state, distraction_duration = self._update_distraction(
                direction, timestamp_seconds
            )
        recent_perclos, recent_observed = self.perclos.recent_ratio(timestamp_seconds, 6.0)
        high_perclos_raw = bool(
            eye_available
            and perclos.value is not None
            and perclos.value >= self.config.perclos_threshold
        )
        # Clear historical 30s HIGH_PERCLOS once the driver genuinely keeps eyes open
        # continuously (>= 4.0s) with clean recent 6s window (< 15% closed).
        perclos_recovered = bool(
            high_perclos_raw
            and continuous_open_duration >= 4.0
            and recent_observed >= 3.5
            and recent_perclos is not None
            and recent_perclos < 0.15
        )
        high_perclos_active = high_perclos_raw and not perclos_recovered
        drowsy = eye_available and (
            closed_duration >= self.config.prolonged_closure_seconds
            or partial_duration >= self.config.partial_closure_seconds
            or high_perclos_active
        )
        distracted = distraction_state == "DISTRACTED"
        yawning = yawn.state == "YAWNING"
        active_signals: list[str] = []
        if closed_duration >= self.config.prolonged_closure_seconds:
            active_signals.append("PROLONGED_EYE_CLOSURE")
        if partial_duration >= self.config.partial_closure_seconds:
            active_signals.append("SUSTAINED_PARTIAL_CLOSURE")
        if high_perclos_active:
            active_signals.append("HIGH_PERCLOS")
        if yawning:
            active_signals.append("YAWNING")
        if distracted:
            active_signals.append("DISTRACTED")

        if drowsy:
            drowsiness_stage = "DROWSY_CONFIRMED"
        elif closed_duration >= 0.8:
            drowsiness_stage = "EYE_CLOSED_PROLONGED"
        elif is_closed or (eye_state == "PARTIAL" and partial_duration < 1.0):
            drowsiness_stage = "BLINK_TRANSIENT"
        elif eye_state == "PARTIAL":
            drowsiness_stage = "DROWSY_CANDIDATE"
        elif perclos_recovered:
            drowsiness_stage = "RECOVERED"
        elif eye_state == "OPEN":
            drowsiness_stage = "EYE_OPEN"
        else:
            drowsiness_stage = "UNKNOWN"
        drowsiness_info = {
            "stage": drowsiness_stage,
            "reason_codes": [
                sig for sig in active_signals
                if sig in {"PROLONGED_EYE_CLOSURE", "SUSTAINED_PARTIAL_CLOSURE", "HIGH_PERCLOS"}
            ],
            "continuous_open_seconds": round(continuous_open_duration, 3),
            "recent_6s_perclos": round(recent_perclos, 4) if recent_perclos is not None else None,
            "perclos_suppressed_by_recovery": perclos_recovered,
            "calibration_ready": self.eye_tracker.calibration_ready,
            "baseline_ear": round(self.eye_tracker.open_baseline, 4) if self.eye_tracker.open_baseline is not None else None,
            "current_ear": round(eye.average_ear, 4) if eye is not None else None,
        }

        if (drowsy and (distracted or yawning)) or (yawning and distracted):
            attention_state = "HIGH_RISK"
        elif drowsy:
            attention_state = "DROWSY"
        elif yawning:
            attention_state = "YAWNING"
        elif distracted:
            attention_state = "DISTRACTED"
        elif pose is None or not eye_available:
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
        result = self._result(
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
            pose_candidates=pose_candidates,
            drowsiness_info=drowsiness_info,
        )
        if run_fusion:
            result["hybrid_fusion"] = self.hybrid_fusion.evaluate(
                now_ms=timestamp_seconds * 1000.0,
                session_id=session_id,
                frame_id=frame_id,
                attention=result,
                eye_cnn=eye_cnn,
                yawning_cnn=yawning_cnn,
                gaze=gaze,
                phone=phone,
                hand=hand,
            )
        return result

    def _unknown(
        self,
        timestamp: float,
        reason: str,
        *,
        run_fusion: bool = True,
        session_id: str | None = None,
        frame_id: int | None = None,
        eye_cnn: Mapping[str, Any] | None = None,
        yawning_cnn: Mapping[str, Any] | None = None,
        gaze: Mapping[str, Any] | None = None,
        phone: Mapping[str, Any] | None = None,
        hand: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        perclos = self.perclos.mark_missing(timestamp)
        self.eye_tracker.reset()
        self.pose_tracker.reset()
        self.nod_detector.reset()
        self.yawn_tracker.mark_face_missing(timestamp)
        self._last_yawn_state = "UNKNOWN"
        self._recent_raw_poses.clear()
        self._closed_since = None
        self._partial_since = None
        self._open_since = None
        self._consecutive_closed_frames = 0
        self._away_since = None
        result = self._result(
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
            drowsiness_info={
                "stage": "UNKNOWN",
                "reason_codes": [],
                "continuous_open_seconds": 0.0,
                "recent_6s_perclos": None,
                "perclos_suppressed_by_recovery": False,
                "calibration_ready": self.eye_tracker.calibration_ready,
                "baseline_ear": None,
                "current_ear": None,
            },
        )
        if run_fusion:
            result["hybrid_fusion"] = self.hybrid_fusion.evaluate(
                now_ms=timestamp * 1000.0,
                session_id=session_id,
                frame_id=frame_id,
                attention=result,
                eye_cnn=eye_cnn,
                yawning_cnn=yawning_cnn,
                gaze=gaze,
                phone=phone,
                hand=hand,
            )
        return result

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
        pose_candidates: dict[str, Any] | None = None,
        drowsiness_info: dict[str, Any] | None = None,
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
            "eye_calibration_quality": self.eye_tracker.calibration_quality,
            "drowsiness": drowsiness_info or {
                "stage": "UNKNOWN",
                "reason_codes": [],
                "continuous_open_seconds": 0.0,
                "recent_6s_perclos": None,
                "perclos_suppressed_by_recovery": False,
                "calibration_ready": self.eye_tracker.calibration_ready,
                "baseline_ear": round(self.eye_tracker.open_baseline, 4) if self.eye_tracker.open_baseline is not None else None,
                "current_ear": round(eye.average_ear, 4) if eye is not None else None,
            },
            "perclos": round(perclos.value, 4) if perclos.value is not None else None,
            "perclos_observed_seconds": round(perclos.observed_seconds, 3),
            "perclos_coverage": round(perclos.coverage, 3),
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
                "yawn_count_window": yawn.yawn_count_window if yawn else 0,
                "repeated_yawning": bool(yawn.repeated_yawning) if yawn else False,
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
                "candidates": pose_candidates or {
                    "head_down": False,
                    "head_turn": False,
                    "head_tilt": False,
                    "head_nodding": False,
                    "nod_count": 0,
                },
                "reason": (
                    reason if reason == "face_not_detected" else "ok" if pose else (
                        self.pose_tracker.last_reason if self.pose_tracker.last_reason != "estimate_unavailable"
                        else getattr(self.pose_estimator, "last_reason", "unavailable")
                    )
                ),
                "calibration": self._pose_calibration_payload(),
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
        orientation: str | None = None,
        reset: bool = False,
        run_fusion: bool = True,
        session_id: str | None = None,
        frame_id: int | None = None,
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
                orientation=orientation,
                run_fusion=run_fusion,
                session_id=session_id,
                frame_id=frame_id,
            )
            self._items[key] = (analyzer, now)
            if len(self._items) > self.max_streams:
                oldest = min(self._items, key=lambda stream: self._items[stream][1])
                if oldest != key:
                    self._items.pop(oldest, None)
            return result

    def calibrate_neutral(self, key: str) -> tuple[bool, str, dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            self._prune(now)
            item = self._items.get(key)
            if item is None:
                return False, "stream_not_found", {}
            analyzer = item[0]
            self._items[key] = (analyzer, now)
            return analyzer.calibrate_neutral_pose()

    def reset_neutral(self, key: str) -> tuple[bool, str, dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            self._prune(now)
            item = self._items.get(key)
            if item is None:
                return False, "stream_not_found", {}
            analyzer = item[0]
            self._items[key] = (analyzer, now)
            return True, "reset", analyzer.reset_neutral_pose()

    def evaluate_fusion(
        self,
        key: str,
        *,
        now_ms: float,
        session_id: str | None,
        frame_id: int | None,
        attention: Mapping[str, Any],
        eye_cnn: Mapping[str, Any] | None = None,
        yawning_cnn: Mapping[str, Any] | None = None,
        gaze: Mapping[str, Any] | None = None,
        phone: Mapping[str, Any] | None = None,
        hand: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Run session-scoped hybrid risk fusion once after all frame channels settle."""
        now = time.monotonic()
        with self._lock:
            item = self._items.get(key)
            if item is None:
                analyzer = AttentionAnalyzer(self.config)
                self._items[key] = (analyzer, now)
            else:
                analyzer = item[0]
                self._items[key] = (analyzer, now)
            return analyzer.hybrid_fusion.evaluate(
                now_ms=now_ms,
                session_id=session_id,
                frame_id=frame_id,
                attention=attention,
                eye_cnn=eye_cnn,
                yawning_cnn=yawning_cnn,
                gaze=gaze,
                phone=phone,
                hand=hand,
            )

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
