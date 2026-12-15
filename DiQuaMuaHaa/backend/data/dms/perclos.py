from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass


@dataclass(frozen=True)
class PerclosResult:
    value: float | None
    observed_seconds: float
    closed_seconds: float
    coverage: float


class TimestampPerclos:
    """Time-weighted PERCLOS with gaps excluded instead of guessed open/closed."""

    def __init__(
        self, window_seconds: float, min_observation_seconds: float,
        max_gap_seconds: float, min_coverage: float = 0.5,
    ):
        if (window_seconds <= 0 or min_observation_seconds < 0 or max_gap_seconds <= 0
                or not 0 < min_coverage <= 1):
            raise ValueError("invalid PERCLOS timing configuration")
        self.window_seconds = window_seconds
        self.min_observation_seconds = min_observation_seconds
        self.max_gap_seconds = max_gap_seconds
        self.min_coverage = min_coverage
        self._intervals: deque[tuple[float, float, bool]] = deque()
        self._first_timestamp: float | None = None
        self._last_timestamp: float | None = None
        self._last_closed: bool | None = None

    def reset(self) -> None:
        self._intervals.clear()
        self._first_timestamp = None
        self._last_timestamp = None
        self._last_closed = None

    def mark_missing(self, timestamp: float) -> PerclosResult:
        self._validate_timestamp(timestamp)
        # A missing endpoint cannot justify carrying the last eye state into
        # the unobserved interval, even when the gap is shorter than max_gap.
        self._last_timestamp = None
        self._last_closed = None
        return self.value(timestamp)

    def update(self, timestamp: float, closed: bool) -> PerclosResult:
        self._validate_timestamp(timestamp)
        if self._first_timestamp is None:
            self._first_timestamp = timestamp
        self._append_previous_interval(timestamp)
        self._last_timestamp = timestamp
        self._last_closed = bool(closed)
        return self.value(timestamp)

    def value(self, timestamp: float) -> PerclosResult:
        self._validate_timestamp(timestamp)
        window_start = timestamp - self.window_seconds
        while self._intervals and self._intervals[0][1] <= window_start:
            self._intervals.popleft()

        observed = 0.0
        closed = 0.0
        for start, end, is_closed in self._intervals:
            duration = max(0.0, end - max(start, window_start))
            observed += duration
            if is_closed:
                closed += duration
        # A few isolated valid intervals cannot represent a mostly unobserved
        # window. At startup the denominator grows from the first valid eye
        # sample; after a full window it is the configured window length.
        exposure = (timestamp - max(window_start, self._first_timestamp)
                    if self._first_timestamp is not None else 0.0)
        coverage = min(1.0, observed / exposure) if exposure > 0 else 0.0
        ratio = (closed / observed if observed >= self.min_observation_seconds
                 and observed > 0 and coverage >= self.min_coverage else None)
        return PerclosResult(value=ratio, observed_seconds=observed,
                             closed_seconds=closed, coverage=coverage)

    def recent_ratio(self, timestamp: float, subwindow_seconds: float = 6.0) -> tuple[float | None, float]:
        """Return PERCLOS ratio and observed duration over a recent sub-window for recovery verification."""
        self._validate_timestamp(timestamp)
        if subwindow_seconds <= 0:
            return None, 0.0
        start_cut = timestamp - subwindow_seconds
        observed = 0.0
        closed = 0.0
        for start, end, is_closed in self._intervals:
            if end <= start_cut:
                continue
            duration = max(0.0, end - max(start, start_cut))
            observed += duration
            if is_closed:
                closed += duration
        if observed <= 0:
            return None, 0.0
        return closed / observed, observed

    def clamp_last_closed_interval(self, max_closed_seconds: float = 0.25) -> None:
        """Bound a single isolated low-FPS blink interval to physiological blink duration."""
        if not self._intervals or max_closed_seconds <= 0:
            return
        start, end, is_closed = self._intervals[-1]
        duration = end - start
        if is_closed and duration > max_closed_seconds:
            self._intervals[-1] = (end - max_closed_seconds, end, True)

    @staticmethod
    def _validate_timestamp(timestamp: float) -> None:
        if not math.isfinite(timestamp) or timestamp < 0:
            raise ValueError("timestamp must be a non-negative finite number")

    def _append_previous_interval(self, timestamp: float) -> None:
        if self._last_timestamp is None or self._last_closed is None:
            return
        delta = timestamp - self._last_timestamp
        if delta < 0:
            self.reset()
            return
        if 0 < delta <= self.max_gap_seconds:
            self._intervals.append((self._last_timestamp, timestamp, self._last_closed))
