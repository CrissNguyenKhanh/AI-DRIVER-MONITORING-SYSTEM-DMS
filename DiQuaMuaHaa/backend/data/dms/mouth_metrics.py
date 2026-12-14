from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Mapping

from .eye_metrics import Point3D


MOUTH_HORIZONTAL_INDICES = (61, 291)
MOUTH_VERTICAL_PAIRS = ((13, 14), (82, 87), (312, 317))
REQUIRED_MOUTH_INDICES = frozenset(
    MOUTH_HORIZONTAL_INDICES
    + tuple(index for pair in MOUTH_VERTICAL_PAIRS for index in pair)
)


@dataclass(frozen=True)
class MouthMetrics:
    mar: float


@dataclass(frozen=True)
class YawnResult:
    state: str
    duration_seconds: float
    baseline_mar: float | None
    open_threshold: float
    confidence: float
    yawn_count_window: int = 0
    repeated_yawning: bool = False


def _distance(a: Point3D, b: Point3D) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def compute_mouth_metrics(points: Mapping[int, Point3D]) -> MouthMetrics | None:
    """Compute a scale-independent mouth aspect ratio from inner/outer lips."""

    try:
        left, right = (points[index] for index in MOUTH_HORIZONTAL_INDICES)
        vertical = [
            (points[upper], points[lower]) for upper, lower in MOUTH_VERTICAL_PAIRS
        ]
    except (KeyError, TypeError, ValueError):
        return None
    values = (*left, *right, *(value for pair in vertical for point in pair for value in point))
    if not all(math.isfinite(value) for value in values):
        return None
    width = _distance(left, right)
    if width <= 1e-6:
        return None
    mar = sum(_distance(upper, lower) for upper, lower in vertical) / (3.0 * width)
    if not 0.0 <= mar <= 2.0:
        return None
    return MouthMetrics(mar=mar)


class YawnTracker:
    """Detect sustained, unusually large mouth opening with hysteresis.

    The baseline is updated only while the mouth is below the yawn threshold,
    preventing a long yawn from calibrating itself away. Duration is required so
    ordinary speech, smiles, and brief mouth openings do not become alerts.
    """

    def __init__(
        self,
        *,
        minimum_open_mar: float,
        baseline_open_ratio: float,
        baseline_exit_ratio: float,
        minimum_duration_seconds: float,
        cooldown_seconds: float,
        baseline_alpha: float,
        max_baseline_mar: float = 0.22,
        repeat_window_seconds: float = 120.0,
        repeat_threshold: int = 2,
    ):
        self.minimum_open_mar = minimum_open_mar
        self.baseline_open_ratio = baseline_open_ratio
        self.baseline_exit_ratio = baseline_exit_ratio
        self.minimum_duration_seconds = minimum_duration_seconds
        self.cooldown_seconds = cooldown_seconds
        self.baseline_alpha = baseline_alpha
        self.max_baseline_mar = max_baseline_mar
        self.repeat_window_seconds = repeat_window_seconds
        self.repeat_threshold = repeat_threshold
        self.baseline_mar: float | None = None
        self._open_since: float | None = None
        self._opening = False
        self._confirmed = False
        self._cooldown_until = 0.0
        self._needs_closed_rearm = False
        self._yawn_events: list[float] = []

    def reset(self) -> None:
        self.baseline_mar = None
        self.break_continuity()
        self._cooldown_until = 0.0
        self._needs_closed_rearm = False
        self._yawn_events.clear()

    def break_continuity(self) -> None:
        """An observation gap cannot prove sustained mouth opening."""
        if self._confirmed:
            self._needs_closed_rearm = True
        self._open_since = None
        self._opening = False
        self._confirmed = False

    def mark_face_missing(self, timestamp: float) -> None:
        """Drop person-specific baseline without rearming an occluded yawn."""
        self.update(None, timestamp)
        self.baseline_mar = None

    def _prune_events(self, timestamp: float) -> None:
        self._yawn_events = [
            t for t in self._yawn_events if (timestamp - t) <= self.repeat_window_seconds
        ]

    def update(self, mar: float | None, timestamp: float) -> YawnResult:
        self._prune_events(timestamp)
        yawn_count = len(self._yawn_events)
        repeated = yawn_count >= self.repeat_threshold

        if mar is None or not math.isfinite(mar):
            if self._confirmed:
                self._cooldown_until = max(self._cooldown_until, timestamp + self.cooldown_seconds)
            self.break_continuity()
            return YawnResult("UNKNOWN", 0.0, self.baseline_mar, self._threshold(), 0.0, yawn_count, repeated)

        threshold = self._threshold()
        exit_threshold = max(
            0.12,
            (self.baseline_mar or 0.10) * self.baseline_exit_ratio,
        )
        # An occluded confirmed yawn may still be the same uninterrupted
        # opening. Require an observed close before a second alert can arm.
        if self._needs_closed_rearm:
            if mar >= exit_threshold:
                state = "COOLDOWN" if timestamp < self._cooldown_until else "MOUTH_OPEN"
                return YawnResult(state, 0.0, self.baseline_mar, threshold, 0.0, yawn_count, repeated)
            self._needs_closed_rearm = False
        was_confirmed = self._confirmed
        if self._opening:
            self._opening = mar >= exit_threshold
        else:
            self._opening = mar >= threshold

        if self._opening:
            if self._open_since is None:
                self._open_since = timestamp
            duration = max(0.0, timestamp - self._open_since)
        else:
            self._open_since = None
            duration = 0.0
            if was_confirmed:
                self._cooldown_until = timestamp + self.cooldown_seconds
            # Calibrate only on truly closed/relaxed mouth geometry (capped at
            # max_baseline_mar) so speaking or breathing slightly open cannot
            # push the adaptive threshold above a genuine yawn.
            if mar < min(self.minimum_open_mar, self.max_baseline_mar):
                if self.baseline_mar is None:
                    self.baseline_mar = mar
                else:
                    a = self.baseline_alpha
                    self.baseline_mar = min(
                        self.max_baseline_mar,
                        (1.0 - a) * self.baseline_mar + a * mar,
                    )
                threshold = self._threshold()

        if timestamp < self._cooldown_until:
            self._opening = False
            self._open_since = None
            self._confirmed = False
            remaining = self._cooldown_until - timestamp
            return YawnResult(
                "COOLDOWN",
                round(remaining, 3),
                self.baseline_mar,
                threshold,
                0.0,
                yawn_count,
                repeated,
            )

        confirmed = self._opening and duration >= self.minimum_duration_seconds
        if confirmed and not was_confirmed:
            self._yawn_events.append(timestamp)
            yawn_count = len(self._yawn_events)
            repeated = yawn_count >= self.repeat_threshold
        self._confirmed = confirmed
        if confirmed:
            state = "YAWNING"
        elif self._opening:
            state = "MOUTH_OPEN"
        else:
            state = "CLOSED"
        opening_strength = max(0.0, min(1.0, (mar - threshold) / 0.25))
        duration_strength = max(
            0.0, min(1.0, duration / max(self.minimum_duration_seconds, 1e-6))
        )
        confidence = 0.45 * opening_strength + 0.55 * duration_strength
        return YawnResult(
            state,
            duration,
            self.baseline_mar,
            threshold,
            confidence if self._opening else 0.0,
            yawn_count,
            repeated,
        )

    def _threshold(self) -> float:
        adaptive = (self.baseline_mar or 0.0) * self.baseline_open_ratio
        return max(self.minimum_open_mar, adaptive)
