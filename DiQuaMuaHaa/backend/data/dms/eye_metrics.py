from __future__ import annotations

import math
import statistics
from dataclasses import dataclass
from typing import Mapping, Sequence


Point3D = tuple[float, float, float]

LEFT_EYE_INDICES = (33, 160, 158, 133, 153, 144)
RIGHT_EYE_INDICES = (362, 385, 387, 263, 373, 380)
REQUIRED_EYE_INDICES = frozenset(LEFT_EYE_INDICES + RIGHT_EYE_INDICES)


@dataclass(frozen=True)
class EyeMetrics:
    left_ear: float
    right_ear: float
    average_ear: float


def _distance(a: Point3D, b: Point3D) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def eye_aspect_ratio(points: Mapping[int, Point3D], indices: Sequence[int]) -> float | None:
    """Return the standard six-point EAR, or None for incomplete/degenerate input."""

    try:
        p1, p2, p3, p4, p5, p6 = (points[index] for index in indices)
    except (KeyError, TypeError, ValueError):
        return None
    values = (*p1, *p2, *p3, *p4, *p5, *p6)
    if not all(math.isfinite(value) for value in values):
        return None
    horizontal = _distance(p1, p4)
    if horizontal <= 1e-6:
        return None
    ear = (_distance(p2, p6) + _distance(p3, p5)) / (2.0 * horizontal)
    return ear if 0.0 <= ear <= 1.0 else None


def compute_eye_metrics(points: Mapping[int, Point3D]) -> EyeMetrics | None:
    left = eye_aspect_ratio(points, LEFT_EYE_INDICES)
    right = eye_aspect_ratio(points, RIGHT_EYE_INDICES)
    if left is None or right is None:
        return None
    # A severely asymmetric/winking/occluded eye pair is not bilateral closure.
    if max(left, right) > 1e-6 and min(left, right) / max(left, right) < 0.5:
        return None
    return EyeMetrics(left_ear=left, right_ear=right, average_ear=(left + right) / 2.0)


class EyeStateTracker:
    """Personalize EAR thresholds and preserve hysteresis near boundaries."""

    def __init__(
        self,
        closed_threshold: float,
        open_threshold: float,
        *,
        calibration_samples: int = 8,
        closed_ratio: float = 0.65,
        partial_ratio: float = 0.82,
        open_ratio: float = 0.90,
    ):
        if open_threshold < closed_threshold:
            raise ValueError("open_threshold must be >= closed_threshold")
        if not 0.0 < closed_ratio < partial_ratio < open_ratio <= 1.0:
            raise ValueError("invalid adaptive EAR ratios")
        self.closed_threshold = closed_threshold
        self.open_threshold = open_threshold
        self.calibration_samples = calibration_samples
        self.closed_ratio = closed_ratio
        self.partial_ratio = partial_ratio
        self.open_ratio = open_ratio
        self.state = "UNKNOWN"
        self.open_baseline: float | None = None
        self._calibration_values: list[float] = []
        self._calibrated_baseline: float | None = None
        self._high_drift_count = 0
        self._recovery_open_count = 0
        self._steady_open_count = 0
        self._prev_ear: float | None = None
        self.calibration_quality = "COLLECTING"

    def reset(self) -> None:
        self.state = "UNKNOWN"
        self.open_baseline = None
        self._calibration_values.clear()
        self._calibrated_baseline = None
        self._high_drift_count = 0
        self._recovery_open_count = 0
        self._steady_open_count = 0
        self._prev_ear = None
        self.calibration_quality = "COLLECTING"

    def update(self, average_ear: float | None) -> str:
        if average_ear is None or not math.isfinite(average_ear):
            self.state = "UNKNOWN"
            self._recovery_open_count = 0
            self._steady_open_count = 0
            self._prev_ear = None
            return self.state

        value = float(average_ear)
        if len(self._calibration_values) < self.calibration_samples:
            # A closed-eye startup must not teach the tracker that closure is
            # this driver's open-eye baseline. Wait for plausible open evidence.
            if value >= self.open_threshold:
                self._calibration_values.append(value)
                self.open_baseline = statistics.median(self._calibration_values)
                if len(self._calibration_values) >= self.calibration_samples:
                    median = statistics.median(self._calibration_values)
                    outliers = sum(abs(item - median) > max(0.04, median * 0.2)
                                   for item in self._calibration_values)
                    if outliers > max(1, self.calibration_samples // 5):
                        self._calibration_values.clear()
                        self.open_baseline = None
                        self.calibration_quality = "INVALID_VARIANCE"
                        self.state = "UNKNOWN"
                        self._prev_ear = None
                        return self.state
                    self._calibrated_baseline = median
                    self.calibration_quality = "READY"
            if self.calibration_quality.startswith("INVALID"):
                self.state = "UNKNOWN"
                self._prev_ear = None
                return self.state
            # The bounded absolute threshold is only a bootstrap safeguard.
            # Once calibrated, all decisions are relative to this driver.
            self.state = (
                "CLOSED" if value <= self.closed_threshold
                else "PARTIAL" if value < self.open_threshold
                else "OPEN"
            )
            self._prev_ear = value
            return self.state

        baseline = max(self.open_baseline or value, 1e-6)
        if self._calibrated_baseline is not None and value > self._calibrated_baseline * 1.35:
            self._high_drift_count += 1
        else:
            self._high_drift_count = 0
        if self._high_drift_count >= self.calibration_samples:
            self._calibration_values.clear()
            self.open_baseline = None
            self._calibrated_baseline = None
            self._high_drift_count = 0
            self._recovery_open_count = 0
            self._steady_open_count = 0
            self._prev_ear = None
            self.calibration_quality = "INVALID_DRIFT_RECALIBRATE"
            self.state = "UNKNOWN"
            return self.state
        closed_cutoff = baseline * self.closed_ratio
        partial_cutoff = baseline * self.partial_ratio
        open_cutoff = baseline * self.open_ratio
        recovery_cutoff = baseline * ((self.partial_ratio + self.open_ratio) * 0.5)
        plausible_resting_open = (
            value >= max(self.open_threshold, closed_cutoff + 0.03)
            and value >= baseline * 0.76
            and self._prev_ear is not None
            and abs(value - self._prev_ear) <= 0.025
        )

        if value <= closed_cutoff:
            self.state = "CLOSED"
            self._recovery_open_count = 0
            self._steady_open_count = 0
        elif value >= open_cutoff:
            self.state = "OPEN"
            self._recovery_open_count = 0
            self._steady_open_count = 0
            # Balanced gentle EMA prevents brief wide-eye spikes at startup from
            # ratcheting open_baseline 8x faster upward than downward resting posture.
            self.open_baseline = 0.975 * baseline + 0.025 * value
        else:
            # Handle both < partial_cutoff and [partial_cutoff, open_cutoff) uniformly
            # so resting posture adaptation doesn't freeze right above partial_cutoff.
            if plausible_resting_open:
                self._steady_open_count += 1
                if self._steady_open_count >= 8:
                    baseline = max(self.open_threshold, 0.92 * baseline + 0.08 * value)
                    self.open_baseline = baseline
                    closed_cutoff = baseline * self.closed_ratio
                    partial_cutoff = baseline * self.partial_ratio
                    open_cutoff = baseline * self.open_ratio
                    recovery_cutoff = baseline * ((self.partial_ratio + self.open_ratio) * 0.5)
            else:
                self._steady_open_count = 0

            if value >= open_cutoff:
                self.state = "OPEN"
                self._recovery_open_count = 0
            elif value < partial_cutoff:
                self.state = "PARTIAL"
                self._recovery_open_count = 0
            elif self.state != "OPEN":
                if value >= recovery_cutoff or self._steady_open_count >= 8:
                    self._recovery_open_count += 1
                    if self._recovery_open_count >= 2 or self._steady_open_count >= 8:
                        self.state = "OPEN"
                        self._recovery_open_count = 0
                    else:
                        self.state = "PARTIAL"
                else:
                    self._recovery_open_count = 0
                    self.state = "PARTIAL"
            else:
                self._recovery_open_count = 0
        self._prev_ear = value
        return self.state

    @property
    def calibration_ready(self) -> bool:
        return len(self._calibration_values) >= self.calibration_samples

    @property
    def thresholds(self) -> dict[str, float | None]:
        if self.open_baseline is None:
            return {"baseline": None, "closed": None, "partial": None, "open": None}
        return {
            "baseline": self.open_baseline,
            "closed": self.open_baseline * self.closed_ratio,
            "partial": self.open_baseline * self.partial_ratio,
            "open": self.open_baseline * self.open_ratio,
        }
