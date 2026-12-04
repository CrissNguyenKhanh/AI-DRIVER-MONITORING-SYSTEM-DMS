"""Bounded timestamped history around Ultralytics ByteTrack, without model downloads."""
from __future__ import annotations

from collections import deque
from types import SimpleNamespace
from typing import Any, Callable

import numpy as np

from .config import ADASConfig


class VehicleTracker:
    def __init__(self, config: ADASConfig, tracker_factory: Callable | None = None):
        self.config = config
        self._factory = tracker_factory
        self._tracker = None
        self._reason = "not_loaded"
        self._records: dict[int, dict[str, Any]] = {}

    def reset(self):
        self._tracker = None
        self._reason = "not_loaded"
        self._records.clear()

    def _load(self):
        if self._tracker is not None:
            return True
        if self._reason in ("dependency_missing", "tracking_failed"):
            return False
        try:
            if self._factory:
                self._tracker = self._factory()
            else:
                # Check before importing Ultralytics (older releases auto-install lap).
                import importlib.util
                if importlib.util.find_spec("lap") is None:
                    self._reason = "dependency_missing"
                    return False
                from ultralytics.trackers.byte_tracker import BYTETracker
                self._tracker = BYTETracker(SimpleNamespace(
                    track_high_thresh=self.config.object_confidence,
                    track_low_thresh=0.1,
                    new_track_thresh=self.config.object_confidence,
                    track_buffer=8, match_thresh=0.8, fuse_score=True,
                ), frame_rate=30)
            self._reason = None
            return True
        except ImportError:
            self._reason = "dependency_missing"
            return False

    def status(self):
        return {"available": self._tracker is not None and self._reason is None,
                "algorithm": "ByteTrack", "reason": self._reason,
                "active_count": sum(r["state"] == "tracked" for r in self._records.values()),
                "lost_count": sum(r["state"] == "lost" for r in self._records.values())}

    def _expire(self, timestamp_s):
        expired = {key for key, record in self._records.items()
                   if timestamp_s - record["last_seen_s"] > self.config.tracking_max_age_s}
        for key in expired:
            del self._records[key]
        if self._tracker is not None:
            for name in ("tracked_stracks", "lost_stracks"):
                if hasattr(self._tracker, name):
                    setattr(self._tracker, name, [t for t in getattr(self._tracker, name)
                                                 if t.track_id not in expired])

    def update(self, detections, timestamp_s, *, observed=True):
        self._expire(timestamp_s)
        if not observed:
            return [{**r["detection"], "observed": False,
                     "observation_age_s": round(timestamp_s - r["last_seen_s"], 3)}
                    for r in self._records.values() if r["state"] == "tracked"]
        if not self._load():
            return [{**d, "track_id": None, "tracking_state": "unavailable",
                     "observed": True, "observation_age_s": 0.0} for d in detections]
        xywh = [[(d["bbox"]["x"] + d["bbox"]["width"] / 2) * 1000,
                 (d["bbox"]["y"] + d["bbox"]["height"] / 2) * 1000,
                 d["bbox"]["width"] * 1000, d["bbox"]["height"] * 1000] for d in detections]
        boxes = SimpleNamespace(
            xywh=np.asarray(xywh, dtype=np.float32).reshape(-1, 4),
            conf=np.asarray([d["confidence"] for d in detections], dtype=np.float32),
            cls=np.asarray([self.config.road_classes.index(d["class"]) for d in detections], dtype=np.float32),
        )
        try:
            tracks = self._tracker.update(boxes)
        except Exception:
            self._reason = "tracking_failed"
            self._tracker = None
            self._records.clear()
            return [{**d, "track_id": None, "tracking_state": "unavailable",
                     "observed": True, "observation_age_s": 0.0} for d in detections]
        for record in self._records.values():
            record["state"] = "lost"
        output, assigned = [], set()
        for track in tracks:
            index, track_id = int(track[-1]), int(track[4])
            if not 0 <= index < len(detections):
                continue
            assigned.add(index)
            previous = self._records.get(track_id)
            # ByteTrack can associate across class labels; start new history in that case.
            if previous and previous["detection"]["class"] != detections[index]["class"]:
                previous = None
            history = previous["history"] if previous else deque(maxlen=self.config.tracking_history_size)
            history.append({"timestamp_s": round(timestamp_s, 4), **detections[index]["center"]})
            item = {**detections[index], "track_id": track_id, "is_new": previous is None,
                    "tracking_state": "tracked", "observed": True, "observation_age_s": 0.0,
                    "history": list(history)}
            self._records[track_id] = {"detection": item, "history": history,
                                       "state": "tracked", "last_seen_s": timestamp_s}
            output.append(item)
        # Unconfirmed boxes still matter to risk analysis, even without an ID.
        output.extend({**d, "track_id": None, "tracking_state": "unconfirmed",
                       "observed": True, "observation_age_s": 0.0}
                      for index, d in enumerate(detections)
                      if index not in assigned and d["confidence"] >= self.config.object_confidence)
        # Bound history even on unusually crowded or malformed streams.
        while len(self._records) > 256:
            del self._records[min(self._records, key=lambda key: self._records[key]["last_seen_s"])]
        return output
