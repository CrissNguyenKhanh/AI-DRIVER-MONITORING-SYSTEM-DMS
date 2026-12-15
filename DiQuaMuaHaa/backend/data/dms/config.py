from __future__ import annotations

import os
from dataclasses import dataclass


def _env_float(name: str, default: float, minimum: float, maximum: float) -> float:
    try:
        value = float(os.getenv(name, str(default)))
    except ValueError:
        value = default
    return max(minimum, min(maximum, value))


def _env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        value = default
    return max(minimum, min(maximum, value))


@dataclass(frozen=True)
class DMSAttentionConfig:
    """Central thresholds for the explainable DMS attention pipeline."""

    eye_closed_threshold: float = 0.21
    eye_open_threshold: float = 0.23
    eye_calibration_samples: int = 8
    eye_closed_ratio: float = 0.65
    eye_partial_ratio: float = 0.82
    eye_open_ratio: float = 0.90
    perclos_window_seconds: float = 30.0
    perclos_threshold: float = 0.40
    perclos_min_observation_seconds: float = 10.0
    perclos_min_coverage: float = 0.5
    max_sample_gap_seconds: float = 0.75
    prolonged_closure_seconds: float = 2.0
    partial_closure_seconds: float = 4.0
    yawn_minimum_mar: float = 0.30
    yawn_baseline_open_ratio: float = 2.4
    yawn_baseline_exit_ratio: float = 1.65
    yawn_minimum_duration_seconds: float = 1.5
    yawn_cooldown_seconds: float = 4.0
    yawn_baseline_alpha: float = 0.08
    yawn_max_baseline_mar: float = 0.22
    yawn_repeat_window_seconds: float = 120.0
    yawn_repeat_threshold: int = 2
    yaw_threshold_degrees: float = 20.0
    pitch_threshold_degrees: float = 15.0
    roll_tilt_threshold_degrees: float = 20.0
    pose_exit_margin_degrees: float = 4.0
    pose_smoothing_alpha: float = 0.35
    pose_neutral_calibration_samples: int = 6
    distraction_seconds: float = 2.0


def load_dms_attention_config() -> DMSAttentionConfig:
    """Load bounded environment overrides without accepting unsafe values."""

    closed = _env_float("DMS_EAR_CLOSED_THRESHOLD", 0.21, 0.05, 0.5)
    opened = _env_float("DMS_EAR_OPEN_THRESHOLD", 0.23, closed, 0.6)
    return DMSAttentionConfig(
        eye_closed_threshold=closed,
        eye_open_threshold=opened,
        eye_calibration_samples=_env_int("DMS_EYE_CALIBRATION_SAMPLES", 8, 3, 60),
        eye_closed_ratio=_env_float("DMS_EYE_CLOSED_RATIO", 0.65, 0.40, 0.80),
        eye_partial_ratio=_env_float("DMS_EYE_PARTIAL_RATIO", 0.82, 0.65, 0.92),
        eye_open_ratio=_env_float("DMS_EYE_OPEN_RATIO", 0.90, 0.80, 0.98),
        perclos_window_seconds=_env_float("DMS_PERCLOS_WINDOW_SECONDS", 30.0, 10.0, 120.0),
        perclos_threshold=_env_float("DMS_PERCLOS_THRESHOLD", 0.40, 0.1, 0.9),
        perclos_min_observation_seconds=_env_float(
            "DMS_PERCLOS_MIN_OBSERVATION_SECONDS", 10.0, 0.0, 30.0
        ),
        perclos_min_coverage=_env_float("DMS_PERCLOS_MIN_COVERAGE", 0.5, 0.1, 1.0),
        max_sample_gap_seconds=_env_float("DMS_MAX_SAMPLE_GAP_SECONDS", 0.75, 0.1, 3.0),
        prolonged_closure_seconds=_env_float(
            "DMS_PROLONGED_CLOSURE_SECONDS", 2.0, 1.0, 10.0
        ),
        partial_closure_seconds=_env_float(
            "DMS_PARTIAL_CLOSURE_SECONDS", 4.0, 2.0, 15.0
        ),
        yawn_minimum_mar=_env_float("DMS_YAWN_MINIMUM_MAR", 0.30, 0.18, 0.70),
        yawn_baseline_open_ratio=_env_float(
            "DMS_YAWN_BASELINE_OPEN_RATIO", 2.4, 1.5, 4.0
        ),
        yawn_baseline_exit_ratio=_env_float(
            "DMS_YAWN_BASELINE_EXIT_RATIO", 1.65, 1.1, 3.0
        ),
        yawn_minimum_duration_seconds=_env_float(
            "DMS_YAWN_MINIMUM_DURATION_SECONDS", 1.5, 0.8, 5.0
        ),
        yawn_cooldown_seconds=_env_float(
            "DMS_YAWN_COOLDOWN_SECONDS", 4.0, 1.0, 20.0
        ),
        yawn_baseline_alpha=_env_float(
            "DMS_YAWN_BASELINE_ALPHA", 0.08, 0.01, 0.5
        ),
        yawn_max_baseline_mar=_env_float(
            "DMS_YAWN_MAX_BASELINE_MAR", 0.22, 0.14, 0.28
        ),
        yawn_repeat_window_seconds=_env_float(
            "DMS_YAWN_REPEAT_WINDOW_SECONDS", 120.0, 30.0, 600.0
        ),
        yawn_repeat_threshold=_env_int("DMS_YAWN_REPEAT_THRESHOLD", 2, 2, 6),
        yaw_threshold_degrees=_env_float("DMS_YAW_THRESHOLD_DEGREES", 20.0, 8.0, 50.0),
        pitch_threshold_degrees=_env_float(
            "DMS_PITCH_THRESHOLD_DEGREES", 15.0, 8.0, 45.0
        ),
        roll_tilt_threshold_degrees=_env_float(
            "DMS_ROLL_TILT_THRESHOLD_DEGREES", 20.0, 10.0, 45.0
        ),
        pose_exit_margin_degrees=_env_float(
            "DMS_POSE_EXIT_MARGIN_DEGREES", 4.0, 1.0, 10.0
        ),
        pose_smoothing_alpha=_env_float("DMS_POSE_SMOOTHING_ALPHA", 0.35, 0.05, 1.0),
        pose_neutral_calibration_samples=_env_int(
            "DMS_POSE_NEUTRAL_CALIBRATION_SAMPLES", 6, 3, 30
        ),
        distraction_seconds=_env_float("DMS_DISTRACTION_SECONDS", 2.0, 0.5, 10.0),
    )
