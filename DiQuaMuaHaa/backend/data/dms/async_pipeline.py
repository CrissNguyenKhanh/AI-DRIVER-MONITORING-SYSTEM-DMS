"""Bounded latest-frame asynchronous inference pipeline.

Guarantees:
- Camera/HTTP threads are never blocked by unbounded inference queues.
- Each channel keeps only the latest pending frame (capacity 1); stale frames
  are overwritten under backpressure instead of growing memory or latency.
- Every task carries frame_id, session_id, stream_id and monotonic timestamps.
- Results from ended or superseded sessions are discarded before delivery.
- Clean worker shutdown prevents thread or session leaks.
"""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Any, Callable


# Initial design cadence targets (benchmark targets, not guaranteed hardware FPS).
DESIGN_TARGET_INTERVALS_MS: dict[str, float] = {
    "face_landmarks": 40.0,   # ~25 Hz target
    "head_pose": 50.0,        # ~20 Hz target
    "hand_gesture": 66.0,     # ~15 Hz target
    "eye_state": 100.0,       # ~10 Hz target
    "yawning": 200.0,         # ~5 Hz target
    "phone": 150.0,           # ~6.7 Hz target
    "gaze": 400.0,            # ~2.5 Hz target
}


@dataclass(frozen=True)
class FrameTask:
    channel: str
    session_id: str
    stream_id: str
    frame_id: int
    capture_ts_ms: float
    submitted_monotonic: float
    payload: Any
    event: threading.Event | None = None


@dataclass(frozen=True)
class TaskResult:
    channel: str
    session_id: str
    stream_id: str
    frame_id: int
    capture_ts_ms: float
    completed_monotonic: float
    latency_ms: float
    status: str  # OK | STALE_DROPPED | SESSION_MISMATCH | ERROR | TIMEOUT
    data: Any = None
    error: str | None = None


class LatestFrameWorker:
    """Single-slot latest-frame async worker with session & staleness guards."""

    def __init__(
        self,
        channel: str,
        handler: Callable[[FrameTask], Any],
        *,
        min_interval_ms: float = 100.0,
        max_age_ms: float = 750.0,
        clock: Callable[[], float] = time.monotonic,
    ):
        if min_interval_ms < 0 or max_age_ms <= 0:
            raise ValueError("invalid worker timing configuration")
        self.channel = channel
        self._handler = handler
        self.min_interval_ms = float(min_interval_ms)
        self.max_age_ms = float(max_age_ms)
        self._clock = clock

        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self._pending: FrameTask | None = None
        self._active_sessions: dict[str, str] = {}
        self._latest_results: dict[str, TaskResult] = {}
        self._task_results: dict[int, TaskResult] = {}
        self._last_run_monotonic = -math.inf
        self._stopped = False
        self._thread: threading.Thread | None = None

        # Bounded telemetry
        self._submitted = 0
        self._completed = 0
        self._dropped_backpressure = 0
        self._dropped_stale = 0
        self._dropped_session_mismatch = 0
        self._errors = 0
        self._direct_observations = 0
        self._worker_completions = 0
        self._latencies_ms: deque[float] = deque(maxlen=120)
        self._completion_stamps: deque[float] = deque(maxlen=120)

    def start(self) -> None:
        with self._lock:
            if self._stopped:
                self._stopped = False
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(
                    target=self._run_loop,
                    name=f"dms-async-{self.channel}",
                    daemon=True,
                )
                self._thread.start()

    def set_active_session(self, stream_id: str, session_id: str) -> None:
        with self._lock:
            prev = self._active_sessions.get(stream_id)
            if prev != session_id:
                self._active_sessions[stream_id] = session_id
                self._latest_results.pop(stream_id, None)
                if self._pending and self._pending.stream_id == stream_id and self._pending.session_id != session_id:
                    self._cancel_pending_locked("SESSION_MISMATCH")

    def invalidate_session(self, stream_id: str | None = None, session_id: str | None = None) -> None:
        """Stop pending/future delivery for an ended stream or session."""
        with self._lock:
            if stream_id is None and session_id is None:
                self._active_sessions.clear()
                self._latest_results.clear()
                if self._pending is not None:
                    self._cancel_pending_locked("SESSION_MISMATCH")
                return
            to_drop = [
                sid
                for sid, active_sess in self._active_sessions.items()
                if (stream_id is None or sid == stream_id)
                and (session_id is None or active_sess == session_id)
            ]
            for sid in to_drop:
                self._active_sessions.pop(sid, None)
                self._latest_results.pop(sid, None)
            if self._pending is not None:
                match_stream = stream_id is None or self._pending.stream_id == stream_id
                match_sess = session_id is None or self._pending.session_id == session_id
                if match_stream and match_sess:
                    self._cancel_pending_locked("SESSION_MISMATCH")

    def submit(
        self,
        *,
        session_id: str,
        stream_id: str,
        frame_id: int,
        capture_ts_ms: float,
        payload: Any,
        wait: bool = False,
        timeout_s: float = 1.5,
    ) -> TaskResult | None:
        if not session_id or not stream_id or not math.isfinite(capture_ts_ms) or capture_ts_ms < 0:
            raise ValueError("invalid frame task context")
        now = self._clock()
        done_event = threading.Event() if wait else None
        task = FrameTask(
            channel=self.channel,
            session_id=str(session_id),
            stream_id=str(stream_id),
            frame_id=int(frame_id),
            capture_ts_ms=float(capture_ts_ms),
            submitted_monotonic=now,
            payload=payload,
            event=done_event,
        )
        with self._cond:
            if self._stopped:
                return TaskResult(
                    channel=self.channel,
                    session_id=task.session_id,
                    stream_id=task.stream_id,
                    frame_id=task.frame_id,
                    capture_ts_ms=task.capture_ts_ms,
                    completed_monotonic=now,
                    latency_ms=0.0,
                    status="SESSION_MISMATCH",
                    error="worker_stopped",
                )
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(
                    target=self._run_loop,
                    name=f"dms-async-{self.channel}",
                    daemon=True,
                )
                self._thread.start()
            self._submitted += 1
            if self._active_sessions.get(task.stream_id) != task.session_id:
                self._active_sessions[task.stream_id] = task.session_id
                self._latest_results.pop(task.stream_id, None)
            if self._pending is not None:
                self._dropped_backpressure += 1
                self._cancel_pending_locked("STALE_DROPPED", count_stale=False)
            self._pending = task
            self._cond.notify()

        if not wait or done_event is None:
            return None
        if not done_event.wait(timeout=max(0.01, timeout_s)):
            with self._lock:
                self._task_results.pop(id(task), None)
            return TaskResult(
                channel=self.channel,
                session_id=task.session_id,
                stream_id=task.stream_id,
                frame_id=task.frame_id,
                capture_ts_ms=task.capture_ts_ms,
                completed_monotonic=self._clock(),
                latency_ms=round((self._clock() - now) * 1000.0, 3),
                status="TIMEOUT",
                error="inference_timeout",
            )
        with self._lock:
            return self._task_results.pop(id(task), None)

    def latest_result(self, stream_id: str, session_id: str) -> TaskResult | None:
        now = self._clock()
        with self._lock:
            if self._active_sessions.get(stream_id) != session_id:
                return None
            result = self._latest_results.get(stream_id)
            if result is None or result.session_id != session_id:
                return None
            if (now - result.completed_monotonic) * 1000.0 > self.max_age_ms:
                return None
            return result

    def shutdown(self, timeout_s: float = 2.0) -> None:
        with self._cond:
            self._stopped = True
            if self._pending is not None:
                self._cancel_pending_locked("SESSION_MISMATCH")
            self._cond.notify_all()
            thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=timeout_s)
        with self._lock:
            self._thread = None
            self._active_sessions.clear()
            self._latest_results.clear()
            self._task_results.clear()

    def metrics(self) -> dict[str, Any]:
        now = self._clock()
        with self._lock:
            while self._completion_stamps and now - self._completion_stamps[0] > 3.0:
                self._completion_stamps.popleft()
            ordered = sorted(self._latencies_ms)
            mean_ms = round(sum(ordered) / len(ordered), 3) if ordered else None
            p95_ms = (
                round(ordered[max(0, min(len(ordered) - 1, math.ceil(len(ordered) * 0.95) - 1))], 3)
                if ordered
                else None
            )
            worker_running = bool(self._thread and self._thread.is_alive() and not self._stopped)
            execution_mode = (
                "async_worker"
                if worker_running or self._worker_completions > 0
                else "inline_direct"
                if self._direct_observations > 0
                else "idle"
            )
            return {
                "channel": self.channel,
                "running": worker_running,
                "execution_mode": execution_mode,
                "worker_completions": self._worker_completions,
                "direct_observations": self._direct_observations,
                "min_interval_ms": self.min_interval_ms,
                "max_age_ms": self.max_age_ms,
                "queue_depth": 1 if self._pending is not None else 0,
                "max_queue_depth": 1,
                "submitted": self._submitted,
                "completed": self._completed,
                "dropped_backpressure": self._dropped_backpressure,
                "dropped_stale": self._dropped_stale,
                "dropped_session_mismatch": self._dropped_session_mismatch,
                "errors": self._errors,
                "mean_latency_ms": mean_ms,
                "p95_latency_ms": p95_ms,
                "effective_hz": round(len(self._completion_stamps) / 3.0, 2),
                "active_sessions": len(self._active_sessions),
            }

    def record_observation(
        self,
        *,
        latency_ms: float | None,
        ok: bool = True,
        session_id: str | None = None,
        stream_id: str | None = None,
    ) -> None:
        """Record telemetry for bounded inline/sync calls sharing a pipeline channel."""
        now = self._clock()
        with self._lock:
            self._submitted += 1
            self._direct_observations += 1
            if stream_id and session_id:
                self._active_sessions[str(stream_id)] = str(session_id)
            if ok:
                self._completed += 1
                self._completion_stamps.append(now)
                if latency_ms is not None and math.isfinite(latency_ms) and latency_ms >= 0.0:
                    self._latencies_ms.append(float(latency_ms))
            else:
                self._errors += 1

    def _cancel_pending_locked(self, status: str, *, count_stale: bool = True) -> None:
        task = self._pending
        self._pending = None
        if task is None:
            return
        if status == "SESSION_MISMATCH":
            self._dropped_session_mismatch += 1
        elif count_stale:
            self._dropped_stale += 1
        if task.event is not None:
            self._task_results[id(task)] = TaskResult(
                channel=self.channel,
                session_id=task.session_id,
                stream_id=task.stream_id,
                frame_id=task.frame_id,
                capture_ts_ms=task.capture_ts_ms,
                completed_monotonic=self._clock(),
                latency_ms=0.0,
                status=status,
                error=status.lower(),
            )
            task.event.set()

    def _run_loop(self) -> None:
        while True:
            with self._cond:
                while self._pending is None and not self._stopped:
                    self._cond.wait(timeout=0.5)
                if self._stopped:
                    return
                task = self._pending
                self._pending = None

            if task is None:
                continue

            now = self._clock()
            wait_s = (self.min_interval_ms / 1000.0) - (now - self._last_run_monotonic)
            if wait_s > 0:
                time.sleep(min(wait_s, self.max_age_ms / 1000.0))
                now = self._clock()

            # Check staleness and active session BEFORE running heavy inference.
            age_ms = (now - task.submitted_monotonic) * 1000.0
            with self._lock:
                session_valid = (
                    not self._stopped
                    and self._active_sessions.get(task.stream_id) == task.session_id
                )
            if not session_valid:
                self._finish_task(task, TaskResult(
                    channel=self.channel,
                    session_id=task.session_id,
                    stream_id=task.stream_id,
                    frame_id=task.frame_id,
                    capture_ts_ms=task.capture_ts_ms,
                    completed_monotonic=now,
                    latency_ms=0.0,
                    status="SESSION_MISMATCH",
                    error="session_invalidated",
                ), count_session_mismatch=True)
                continue
            if age_ms > self.max_age_ms:
                self._finish_task(task, TaskResult(
                    channel=self.channel,
                    session_id=task.session_id,
                    stream_id=task.stream_id,
                    frame_id=task.frame_id,
                    capture_ts_ms=task.capture_ts_ms,
                    completed_monotonic=now,
                    latency_ms=0.0,
                    status="STALE_DROPPED",
                    error="pre_inference_stale",
                ), count_stale=True)
                continue

            started = self._clock()
            try:
                data = self._handler(task)
                finished = self._clock()
                latency_ms = (finished - started) * 1000.0
                total_age_ms = (finished - task.submitted_monotonic) * 1000.0
                with self._lock:
                    still_valid = (
                        not self._stopped
                        and self._active_sessions.get(task.stream_id) == task.session_id
                    )
                if not still_valid:
                    self._finish_task(task, TaskResult(
                        channel=self.channel,
                        session_id=task.session_id,
                        stream_id=task.stream_id,
                        frame_id=task.frame_id,
                        capture_ts_ms=task.capture_ts_ms,
                        completed_monotonic=finished,
                        latency_ms=round(latency_ms, 3),
                        status="SESSION_MISMATCH",
                        error="session_changed_during_inference",
                    ), count_session_mismatch=True)
                    continue
                if total_age_ms > self.max_age_ms:
                    self._finish_task(task, TaskResult(
                        channel=self.channel,
                        session_id=task.session_id,
                        stream_id=task.stream_id,
                        frame_id=task.frame_id,
                        capture_ts_ms=task.capture_ts_ms,
                        completed_monotonic=finished,
                        latency_ms=round(latency_ms, 3),
                        status="STALE_DROPPED",
                        error="post_inference_stale",
                    ), count_stale=True)
                    continue
                self._last_run_monotonic = finished
                self._finish_task(task, TaskResult(
                    channel=self.channel,
                    session_id=task.session_id,
                    stream_id=task.stream_id,
                    frame_id=task.frame_id,
                    capture_ts_ms=task.capture_ts_ms,
                    completed_monotonic=finished,
                    latency_ms=round(latency_ms, 3),
                    status="OK",
                    data=data,
                ), count_ok=True)
            except Exception as exc:
                finished = self._clock()
                latency_ms = (finished - started) * 1000.0
                self._finish_task(task, TaskResult(
                    channel=self.channel,
                    session_id=task.session_id,
                    stream_id=task.stream_id,
                    frame_id=task.frame_id,
                    capture_ts_ms=task.capture_ts_ms,
                    completed_monotonic=finished,
                    latency_ms=round(latency_ms, 3),
                    status="ERROR",
                    error=type(exc).__name__,
                ), count_error=True)

    def _finish_task(
        self,
        task: FrameTask,
        result: TaskResult,
        *,
        count_ok: bool = False,
        count_stale: bool = False,
        count_session_mismatch: bool = False,
        count_error: bool = False,
    ) -> None:
        with self._lock:
            if count_ok:
                self._completed += 1
                self._worker_completions += 1
                self._latencies_ms.append(result.latency_ms)
                self._completion_stamps.append(result.completed_monotonic)
                if self._active_sessions.get(task.stream_id) == task.session_id:
                    self._latest_results[task.stream_id] = result
            if count_stale:
                self._dropped_stale += 1
            if count_session_mismatch:
                self._dropped_session_mismatch += 1
            if count_error:
                self._errors += 1
            if task.event is not None:
                self._task_results[id(task)] = result
                task.event.set()


class AsyncInferencePipeline:
    """Coordinated multi-channel async worker manager for DMS inference."""

    def __init__(self) -> None:
        self._workers: dict[str, LatestFrameWorker] = {}
        self._lock = threading.RLock()

    def register_channel(
        self,
        channel: str,
        handler: Callable[[FrameTask], Any],
        *,
        min_interval_ms: float | None = None,
        max_age_ms: float = 750.0,
    ) -> LatestFrameWorker:
        interval = (
            DESIGN_TARGET_INTERVALS_MS.get(channel, 100.0)
            if min_interval_ms is None
            else min_interval_ms
        )
        worker = LatestFrameWorker(
            channel,
            handler,
            min_interval_ms=interval,
            max_age_ms=max_age_ms,
        )
        with self._lock:
            old = self._workers.get(channel)
            if old is not None:
                old.shutdown()
            self._workers[channel] = worker
        return worker

    def get_worker(self, channel: str) -> LatestFrameWorker | None:
        with self._lock:
            return self._workers.get(channel)

    def record_direct(
        self,
        channel: str,
        *,
        latency_ms: float | None,
        ok: bool = True,
        session_id: str | None = None,
        stream_id: str | None = None,
    ) -> None:
        """Ensure channel exists and record an inline/direct execution observation."""
        with self._lock:
            worker = self._workers.get(channel)
            if worker is None:
                worker = LatestFrameWorker(
                    channel,
                    lambda task: task.payload,
                    min_interval_ms=DESIGN_TARGET_INTERVALS_MS.get(channel, 100.0),
                    max_age_ms=1000.0,
                )
                self._workers[channel] = worker
        worker.record_observation(
            latency_ms=latency_ms,
            ok=ok,
            session_id=session_id,
            stream_id=stream_id,
        )

    def invalidate_session(self, stream_id: str | None = None, session_id: str | None = None) -> None:
        with self._lock:
            workers = list(self._workers.values())
        for worker in workers:
            worker.invalidate_session(stream_id=stream_id, session_id=session_id)

    def shutdown(self) -> None:
        with self._lock:
            workers = list(self._workers.values())
        for worker in workers:
            worker.shutdown()

    def metrics(self) -> dict[str, Any]:
        with self._lock:
            channels = {name: worker.metrics() for name, worker in self._workers.items()}
        return {
            "schema_version": 1,
            "design_target_intervals_ms": dict(DESIGN_TARGET_INTERVALS_MS),
            "channels": channels,
            "totals": {
                "submitted": sum(c["submitted"] for c in channels.values()),
                "completed": sum(c["completed"] for c in channels.values()),
                "dropped_backpressure": sum(c["dropped_backpressure"] for c in channels.values()),
                "dropped_stale": sum(c["dropped_stale"] for c in channels.values()),
                "dropped_session_mismatch": sum(c["dropped_session_mismatch"] for c in channels.values()),
                "errors": sum(c["errors"] for c in channels.values()),
            },
        }


_GLOBAL_PIPELINE: AsyncInferencePipeline | None = None
_PIPELINE_LOCK = threading.Lock()


def get_async_pipeline() -> AsyncInferencePipeline:
    global _GLOBAL_PIPELINE
    if _GLOBAL_PIPELINE is None:
        with _PIPELINE_LOCK:
            if _GLOBAL_PIPELINE is None:
                _GLOBAL_PIPELINE = AsyncInferencePipeline()
    return _GLOBAL_PIPELINE
