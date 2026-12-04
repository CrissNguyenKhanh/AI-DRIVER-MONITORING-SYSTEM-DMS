from __future__ import annotations

from time import perf_counter, monotonic
from typing import Any

import numpy as np

from .config import ADASConfig
from .lane_detector import LaneDetector
from .obstacle_detector import RoadObjectDetector
from .path_planner import SimulatedPathPlanner
from .risk_analyzer import RoadRiskAnalyzer
from .tracking import VehicleTracker
from .depth_estimator import DepthEstimator


class ADASPipeline:
    def __init__(
        self,
        config: ADASConfig,
        *,
        lane_detector: LaneDetector | None = None,
        obstacle_detector: RoadObjectDetector | None = None,
        tracker: VehicleTracker | None = None,
        depth_estimator: DepthEstimator | None = None,
    ):
        self.config = config
        self.lane_detector = lane_detector or LaneDetector(config)
        self.obstacle_detector = obstacle_detector or RoadObjectDetector(config)
        self.risk_analyzer = RoadRiskAnalyzer(config)
        self.path_planner = SimulatedPathPlanner(config)
        self.tracker = tracker or VehicleTracker(config)
        self.depth_estimator = depth_estimator or DepthEstimator(config)
        self._stream_key = None
        self._last_timestamp_s = None
        self._last_wall_s = None
        self._frame_index = 0
        self._cached_detections: list[dict[str, Any]] = []
        self._object_status = self.obstacle_detector.status()

    def reset(self) -> None:
        self.lane_detector.reset()
        self.tracker.reset()
        self.depth_estimator.reset()
        self._last_timestamp_s = None
        self._last_wall_s = None
        self._frame_index = 0
        self._cached_detections = []
        self._object_status = self.obstacle_detector.status()

    def process(self, frame: np.ndarray, *, reset: bool = False,
                timestamp_s: float | None = None, stream_key=None) -> dict[str, Any]:
        import cv2

        now = monotonic()
        timestamp_s = now if timestamp_s is None else float(timestamp_s)
        if not np.isfinite(timestamp_s) or timestamp_s < 0:
            raise ValueError("invalid timestamp_s")
        discontinuity = self._last_timestamp_s is not None and (
            timestamp_s <= self._last_timestamp_s
            or timestamp_s - self._last_timestamp_s > self.config.tracking_max_age_s
            or now - self._last_wall_s > 15
        )
        if reset or stream_key != self._stream_key or discontinuity:
            self.reset()
        self._stream_key = stream_key
        self._last_timestamp_s, self._last_wall_s = timestamp_s, now
        started = perf_counter()
        height, width = frame.shape[:2]
        scale = min(1.0, self.config.max_processing_width / width)
        if scale < 1.0:
            frame = cv2.resize(
                frame,
                (int(width * scale), int(height * scale)),
                interpolation=cv2.INTER_AREA,
            )

        lane = self.lane_detector.detect(frame)
        run_objects = self._frame_index % self.config.object_inference_interval == 0
        if run_objects:
            self._cached_detections, self._object_status = self.obstacle_detector.detect(frame)
        detections = self.tracker.update(self._cached_detections, timestamp_s, observed=run_objects)
        depth = self.depth_estimator.process(frame, timestamp_s,
                                             run=self._frame_index % self.config.depth_interval == 0)
        detections = self.depth_estimator.attach(detections, timestamp_s, fresh=depth["fresh"])
        risk = self.risk_analyzer.analyze(lane, detections)
        if not self._object_status.get("available") or not run_objects:
            risk.update(level="UNCERTAIN", reason="object_model_unavailable" if run_objects else "cached_observation",
                        confidence=0.0, corridor_blocked=False, side_risk={"left": 1.0, "right": 1.0})
        decision = self.path_planner.decide(lane, risk)
        path = self.path_planner.visualize(decision, lane)
        self._frame_index += 1

        latency_ms = (perf_counter() - started) * 1000
        return {
            "simulation_only": True,
            "lane": lane,
            "detections": risk["obstacles"],
            "object_detector": self._object_status,
            "tracking": self.tracker.status(),
            "depth": depth,
            "timestamp_s": round(timestamp_s, 4),
            "calibration": {"status": "UNCALIBRATED", "distance_m": None, "ttc_s": None},
            "risk": {
                key: value
                for key, value in risk.items()
                if key not in ("obstacles", "side_risk")
            },
            "side_risk": risk["side_risk"],
            "decision": decision,
            "planned_path": path,
            "metrics": {
                "latency_ms": round(latency_ms, 2),
                "processing_fps": round(1000 / latency_ms, 2) if latency_ms > 0 else None,
                "object_inference_ran": run_objects,
                "frame_index": self._frame_index,
            },
        }
