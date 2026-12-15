from __future__ import annotations

import math
import statistics
from dataclasses import dataclass
from typing import Any, Mapping

import numpy as np

from .eye_metrics import Point3D


POSE_LANDMARK_INDICES = (1, 152, 33, 263, 61, 291)
REQUIRED_POSE_INDICES = frozenset(POSE_LANDMARK_INDICES)
FACE_MODEL_POINTS = np.array(
    [
        (0.0, 0.0, 0.0),
        # OpenCV camera/image coordinates use +X right, +Y down, and +Z into
        # the scene (away from the camera). The nose tip is closest to the
        # camera (z=0) while chin, eyes, and mouth corners lie further back
        # (z>0). Keeping z<0 after flipping Y created a left-handed inside-out
        # face model that forced real webcam frames to solve behind the camera
        # (translation[2] < 0 -> translation_invalid).
        (0.0, 330.0, 65.0),
        (-225.0, -170.0, 135.0),
        (225.0, -170.0, 135.0),
        (-150.0, 150.0, 125.0),
        (150.0, 150.0, 125.0),
    ],
    dtype=np.float64,
)


@dataclass(frozen=True)
class PoseEstimate:
    yaw: float
    pitch: float
    roll: float
    confidence: float
    reprojection_error: float | None = None


def camera_matrix(width: int, height: int) -> np.ndarray:
    # Use the longer sensor dimension so rotating the same physical mobile camera
    # between landscape (640x480) and portrait (480x640) preserves focal length.
    focal_length = float(max(width, height))
    return np.array(
        [[focal_length, 0.0, width / 2.0], [0.0, focal_length, height / 2.0], [0.0, 0.0, 1.0]],
        dtype=np.float64,
    )


class HeadPoseEstimator:
    """Six-point solvePnP head pose in degrees; failure never fabricates forward."""

    def __init__(self, cv_module: Any | None = None):
        self._cv = cv_module
        self.last_reason = "not_run"

    def _fail(self, reason: str) -> None:
        self.last_reason = reason
        return None

    def estimate(
        self, points: Mapping[int, Point3D], frame_width: int, frame_height: int
    ) -> PoseEstimate | None:
        if frame_width <= 0 or frame_height <= 0:
            return self._fail("invalid_frame_size")
        try:
            normalized = np.array(
                [(points[index][0], points[index][1]) for index in POSE_LANDMARK_INDICES],
                dtype=np.float64,
            )
        except (KeyError, TypeError, ValueError, IndexError):
            return self._fail("landmarks_missing")
        if normalized.shape != (6, 2) or not np.isfinite(normalized).all():
            return self._fail("landmarks_invalid")
        if (normalized < -0.2).any() or (normalized > 1.2).any():
            return self._fail("landmarks_out_of_bounds")
        face_width = abs(normalized[3, 0] - normalized[2, 0])
        face_height = abs(normalized[1, 1] - (normalized[2, 1] + normalized[3, 1]) / 2.0)
        if face_width < 0.035 or face_height < 0.04:
            return self._fail("face_too_small")

        image_points = normalized * np.array([frame_width, frame_height], dtype=np.float64)
        intrinsic_matrix = camera_matrix(frame_width, frame_height)
        distortion = np.zeros((4, 1), dtype=np.float64)
        cv = self._cv
        if cv is None:
            import cv2 as cv  # noqa: PLC0415
        try:
            # Seed iterative PnP in front of the camera (+Z) centered on the
            # observed nose ray so DLT planar ambiguity cannot flip the pose
            # behind the camera (tz < 0, roll ~ 180 deg) on real webcam faces.
            focal_length = float(max(frame_width, frame_height))
            init_z = max(800.0, min(4000.0, 450.0 / max(face_width, 0.05)))
            init_rvec = np.zeros((3, 1), dtype=np.float64)
            init_tvec = np.array(
                [
                    [(image_points[0, 0] - frame_width / 2.0) * init_z / focal_length],
                    [(image_points[0, 1] - frame_height / 2.0) * init_z / focal_length],
                    [init_z],
                ],
                dtype=np.float64,
            )
            success, rotation_vector, translation_vector = cv.solvePnP(
                FACE_MODEL_POINTS,
                image_points,
                intrinsic_matrix,
                distortion,
                init_rvec,
                init_tvec,
                True,
                flags=cv.SOLVEPNP_ITERATIVE,
            )
            if not success:
                return self._fail("solvepnp_failed")
            translation = np.asarray(translation_vector, dtype=np.float64).reshape(-1)
            if (
                translation.size < 3
                or not np.isfinite(translation).all()
                or translation[2] <= 0.0
            ):
                return self._fail("translation_invalid")
            rotation_matrix, _ = cv.Rodrigues(rotation_vector)
            angles = cv.RQDecomp3x3(rotation_matrix)[0]
            pitch, yaw, roll = (_wrap_degrees(float(value)) for value in angles[:3])
            projected, _ = cv.projectPoints(
                FACE_MODEL_POINTS,
                rotation_vector,
                translation_vector,
                intrinsic_matrix,
                distortion,
            )
            residual = projected.reshape(-1, 2) - image_points
            reprojection_error = float(
                np.sqrt(np.mean(np.sum(np.square(residual), axis=1)))
            )
        except Exception:
            return self._fail("solver_exception")
        if not all(
            math.isfinite(value)
            for value in (yaw, pitch, roll, reprojection_error)
        ):
            return self._fail("angles_invalid")

        # A six-point fit outside the observable frontal/side-face range is
        # less trustworthy than an unavailable result.  Returning None keeps
        # bad geometry from becoming a false driver-distraction alarm.
        if abs(yaw) > 90.0 or abs(pitch) > 90.0 or abs(roll) > 90.0:
            return self._fail("implausible_rotation")
        face_width_pixels = face_width * frame_width
        # Six generic 3-D anchor points cannot fit every real face at the old
        # 12% limit. Keep a measured reprojection gate, but reflect poorer fits
        # in confidence instead of turning valid FaceMesh tracking into UNKNOWN.
        maximum_error = max(5.0, face_width_pixels * 0.20)
        if reprojection_error > maximum_error:
            return self._fail("reprojection_error_high")

        size_confidence = min(1.0, max(0.0, (face_width - 0.035) / 0.12))
        fit_confidence = min(1.0, max(0.0, 1.0 - reprojection_error / maximum_error))
        confidence = size_confidence * (0.5 + 0.5 * fit_confidence)
        self.last_reason = "ok"
        return PoseEstimate(
            yaw=yaw,
            pitch=pitch,
            roll=roll,
            confidence=confidence,
            reprojection_error=reprojection_error,
        )


def _wrap_degrees(value: float) -> float:
    """Normalize OpenCV Euler output to one stable signed revolution."""

    wrapped = (value + 180.0) % 360.0 - 180.0
    return 0.0 if abs(wrapped) < 1e-9 else wrapped


def classify_direction(
    yaw: float,
    pitch: float,
    yaw_threshold: float,
    pitch_threshold: float,
) -> str:
    """Classify the dominant threshold excursion using camera-space angles."""

    yaw_score = abs(yaw) / yaw_threshold
    pitch_score = abs(pitch) / pitch_threshold
    if yaw_score < 1.0 and pitch_score < 1.0:
        return "FORWARD"
    if yaw_score >= pitch_score:
        return "RIGHT" if yaw > 0 else "LEFT"
    return "DOWN" if pitch > 0 else "UP"


class HeadNodDetector:
    """Detect repeated downward pitch drops followed by recovery (drowsiness candidate)."""

    def __init__(
        self,
        *,
        drop_pitch_degrees: float = 15.0,
        recovery_pitch_degrees: float = 8.0,
        window_seconds: float = 12.0,
        nod_count_threshold: int = 2,
        max_gap_seconds: float = 1.5,
    ):
        self.drop_pitch_degrees = drop_pitch_degrees
        self.recovery_pitch_degrees = recovery_pitch_degrees
        self.window_seconds = window_seconds
        self.nod_count_threshold = nod_count_threshold
        self.max_gap_seconds = max_gap_seconds
        self._nod_times: list[float] = []
        self._in_drop = False
        self._last_ts: float | None = None

    def reset(self) -> None:
        self._nod_times.clear()
        self._in_drop = False
        self._last_ts = None

    def update(self, pitch: float | None, timestamp_seconds: float) -> tuple[bool, int]:
        if not math.isfinite(timestamp_seconds) or timestamp_seconds < 0:
            self.reset()
            return False, 0
        if self._last_ts is not None and (timestamp_seconds - self._last_ts) > self.max_gap_seconds:
            self._in_drop = False
        self._last_ts = timestamp_seconds
        self._nod_times = [t for t in self._nod_times if (timestamp_seconds - t) <= self.window_seconds]
        if pitch is None or not math.isfinite(pitch):
            self._in_drop = False
            return len(self._nod_times) >= self.nod_count_threshold, len(self._nod_times)
        if not self._in_drop and pitch >= self.drop_pitch_degrees:
            self._in_drop = True
        elif self._in_drop and pitch <= self.recovery_pitch_degrees:
            self._in_drop = False
            self._nod_times.append(timestamp_seconds)
        return len(self._nod_times) >= self.nod_count_threshold, len(self._nod_times)


EXPLICIT_NEUTRAL_MAX_YAW_DEGREES = 28.0
EXPLICIT_NEUTRAL_MAX_PITCH_DEGREES = 22.0
EXPLICIT_NEUTRAL_MAX_ROLL_DEGREES = 18.0


class HeadPoseTracker:
    """EMA smoothing plus exit hysteresis for stable direction labels."""

    def __init__(
        self,
        yaw_threshold: float,
        pitch_threshold: float,
        exit_margin: float,
        smoothing_alpha: float,
        neutral_calibration_samples: int = 6,
        roll_tilt_threshold: float = 20.0,
    ):
        self.yaw_threshold = yaw_threshold
        self.pitch_threshold = pitch_threshold
        self.exit_margin = exit_margin
        self.alpha = smoothing_alpha
        self.neutral_calibration_samples = neutral_calibration_samples
        self.roll_tilt_threshold = roll_tilt_threshold
        self._pose: PoseEstimate | None = None
        self.direction = "UNKNOWN"
        self.last_reason = "estimate_unavailable"
        self.neutral_yaw = 0.0
        self.neutral_pitch = 0.0
        self.neutral_roll = 0.0
        self.calibration_source = "none"
        self._neutral_samples: list[tuple[float, float, float]] = []

    def reset(self) -> None:
        self._pose = None
        self.direction = "UNKNOWN"
        self.last_reason = "estimate_unavailable"
        self.neutral_yaw = 0.0
        self.neutral_pitch = 0.0
        self.neutral_roll = 0.0
        self.calibration_source = "none"
        self._neutral_samples.clear()

    def clear_neutral_calibration(self) -> None:
        self.neutral_yaw = 0.0
        self.neutral_pitch = 0.0
        self.neutral_roll = 0.0
        self.calibration_source = "none"
        self._neutral_samples.clear()

    def apply_explicit_neutral(
        self,
        neutral_yaw: float,
        neutral_pitch: float,
        neutral_roll: float = 0.0,
    ) -> tuple[bool, str]:
        """Set a bounded user-calibrated camera parallax baseline (e.g. off-center mobile lens).

        Never widens distraction thresholds and rejects extreme head-turn angles so a
        driver looking away cannot calibrate an unsafe posture as forward.
        """
        if not all(math.isfinite(v) for v in (neutral_yaw, neutral_pitch, neutral_roll)):
            return False, "invalid_neutral_angles"
        if (
            abs(neutral_yaw) > EXPLICIT_NEUTRAL_MAX_YAW_DEGREES
            or abs(neutral_pitch) > EXPLICIT_NEUTRAL_MAX_PITCH_DEGREES
            or abs(neutral_roll) > EXPLICIT_NEUTRAL_MAX_ROLL_DEGREES
        ):
            return False, "neutral_offset_out_of_bounds"
        self.neutral_yaw = float(neutral_yaw)
        self.neutral_pitch = float(neutral_pitch)
        self.neutral_roll = float(neutral_roll)
        self.calibration_source = "explicit"
        self._neutral_samples.clear()
        if self._pose is not None:
            adjusted_yaw = self._pose.yaw - self.neutral_yaw
            adjusted_pitch = self._pose.pitch - self.neutral_pitch
            self.direction = classify_direction(
                adjusted_yaw, adjusted_pitch, self.yaw_threshold, self.pitch_threshold
            )
        return True, "calibrated"

    def update(self, estimate: PoseEstimate | None) -> tuple[PoseEstimate | None, str]:
        self.last_reason = "ok"
        if estimate is not None and (not all(np.isfinite(v) for v in
                (estimate.yaw, estimate.pitch, estimate.roll, estimate.confidence))
                or estimate.confidence < 0.2):
            self.last_reason = "confidence_low"
            self._pose = None
            self.direction = "UNKNOWN"
            return None, "UNKNOWN"
        if estimate is None:
            self.last_reason = "estimate_unavailable"
            # A dropped/invalid frame clears the live direction so distraction
            # timers cannot accumulate, but keeps a completed neutral calibration.
            # The analyzer's explicit session reset still clears calibration.
            self._pose = None
            self.direction = "UNKNOWN"
            return None, "UNKNOWN"
        if self._pose is None:
            smoothed = estimate
        else:
            a = self.alpha
            smoothed = PoseEstimate(
                yaw=a * estimate.yaw + (1.0 - a) * self._pose.yaw,
                pitch=a * estimate.pitch + (1.0 - a) * self._pose.pitch,
                roll=a * estimate.roll + (1.0 - a) * self._pose.roll,
                confidence=a * estimate.confidence + (1.0 - a) * self._pose.confidence,
                reprojection_error=estimate.reprojection_error,
            )
        # Auto-calibrate only near the geometrically neutral branch when no explicit
        # orientation baseline has been calibrated.
        if (
            self.calibration_source != "explicit"
            and len(self._neutral_samples) < self.neutral_calibration_samples
            and smoothed.confidence >= 0.2
            and abs(smoothed.yaw) <= 10.0
            and abs(smoothed.pitch) <= 10.0
        ):
            self._neutral_samples.append((smoothed.yaw, smoothed.pitch, smoothed.roll))
            if len(self._neutral_samples) >= self.neutral_calibration_samples:
                self.neutral_yaw = statistics.median(x[0] for x in self._neutral_samples)
                self.neutral_pitch = statistics.median(x[1] for x in self._neutral_samples)
                self.neutral_roll = statistics.median(x[2] for x in self._neutral_samples)
                self.calibration_source = "auto"
        adjusted = PoseEstimate(
            yaw=smoothed.yaw - self.neutral_yaw,
            pitch=smoothed.pitch - self.neutral_pitch,
            roll=smoothed.roll - self.neutral_roll,
            confidence=smoothed.confidence,
            reprojection_error=smoothed.reprojection_error,
        )
        self._pose = smoothed
        if self._inside_current_hysteresis(adjusted):
            return adjusted, self.direction
        self.direction = classify_direction(
            adjusted.yaw, adjusted.pitch, self.yaw_threshold, self.pitch_threshold
        )
        return adjusted, self.direction

    def pose_candidates(self, adjusted: PoseEstimate | None) -> dict[str, bool]:
        if adjusted is None:
            return {"head_down": False, "head_turn": False, "head_tilt": False}
        return {
            "head_down": adjusted.pitch >= self.pitch_threshold,
            "head_turn": abs(adjusted.yaw) >= self.yaw_threshold,
            "head_tilt": abs(adjusted.roll) >= self.roll_tilt_threshold,
        }

    @property
    def calibration(self) -> dict[str, float | int | bool | str | None]:
        raw = self._pose
        return {
            "ready": (
                self.calibration_source == "explicit"
                or len(self._neutral_samples) >= self.neutral_calibration_samples
            ),
            "source": self.calibration_source,
            "samples": (
                self.neutral_calibration_samples
                if self.calibration_source == "explicit"
                else len(self._neutral_samples)
            ),
            "required_samples": self.neutral_calibration_samples,
            "neutral_yaw": self.neutral_yaw,
            "neutral_pitch": self.neutral_pitch,
            "neutral_roll": self.neutral_roll,
            "raw_yaw": raw.yaw if raw is not None else None,
            "raw_pitch": raw.pitch if raw is not None else None,
            "raw_roll": raw.roll if raw is not None else None,
        }

    def _inside_current_hysteresis(self, pose: PoseEstimate) -> bool:
        yaw_exit = max(0.0, self.yaw_threshold - self.exit_margin)
        pitch_exit = max(0.0, self.pitch_threshold - self.exit_margin)
        return (
            (self.direction == "LEFT" and pose.yaw <= -yaw_exit)
            or (self.direction == "RIGHT" and pose.yaw >= yaw_exit)
            or (self.direction == "UP" and pose.pitch <= -pitch_exit)
            or (self.direction == "DOWN" and pose.pitch >= pitch_exit)
        )
