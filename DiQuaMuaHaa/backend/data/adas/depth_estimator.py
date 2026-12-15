"""Local-only Depth Anything metric inference, exposed as uncalibrated relative depth."""
from __future__ import annotations

import base64
from collections import deque
from typing import Callable

import numpy as np

from .config import ADASConfig


class DepthEstimator:
    def __init__(self, config: ADASConfig, model_loader: Callable | None = None):
        self.config = config
        self._loader = model_loader
        self._predict = None
        self._reason = "not_loaded" if config.depth_enabled else "disabled"
        self._depth = None
        self._depth_timestamp = None
        self._samples = {}
        self._cached_view = {}

    def reset(self):
        self._depth = None
        self._depth_timestamp = None
        self._samples.clear()
        self._cached_view = {}

    def _default_loader(self):
        import torch
        from transformers import AutoImageProcessor, AutoModelForDepthEstimation

        path = str(self.config.depth_model_path)
        processor = AutoImageProcessor.from_pretrained(path, local_files_only=True,
                                                       trust_remote_code=False, use_fast=False)
        model = AutoModelForDepthEstimation.from_pretrained(
            path, local_files_only=True, trust_remote_code=False, use_safetensors=True,
        ).eval()
        if (model.config.model_type != "depth_anything"
                or model.config.depth_estimation_type != "metric"
                or model.config.max_depth != 80):
            raise ValueError("expected outdoor metric Depth Anything checkpoint")

        def predict(frame):
            size = self.config.depth_input_size
            inputs = processor(images=frame[:, :, ::-1], return_tensors="pt",
                               size={"height": size, "width": size})
            with torch.inference_mode():
                predicted = model(**inputs).predicted_depth[:, None]
                predicted = torch.nn.functional.interpolate(
                    predicted, size=frame.shape[:2], mode="bilinear", align_corners=False)
            return predicted[0, 0].cpu().numpy()
        return predict

    def _load(self):
        if not self.config.depth_enabled:
            return False
        if self._predict is not None:
            return True
        if self._reason in ("load_failed", "dependency_missing"):
            return False
        if not self._loader and not (self.config.depth_model_path / "model.safetensors").is_file():
            self._reason = "model_missing"
            return False
        try:
            self._predict = self._loader() if self._loader else self._default_loader()
            return True
        except ImportError:
            self._reason = "dependency_missing"
        except Exception:
            self._reason = "load_failed"
        return False

    def status(self):
        return {"available": self._predict is not None and self._reason is None,
                "enabled": self.config.depth_enabled, "reason": self._reason,
                "calibration_status": "UNCALIBRATED", "units": "RELATIVE DEPTH",
                "quality_type": "spatial_consistency_heuristic"}

    def process(self, frame, timestamp_s, *, run=True):
        import cv2

        fresh = False
        if run and self._load():
            try:
                depth = np.asarray(self._predict(frame), dtype=np.float32)
                if depth.shape != frame.shape[:2] or not np.isfinite(depth).any():
                    raise ValueError("invalid depth map")
                valid = np.isfinite(depth) & (depth > 0) & (depth <= 80)
                if np.mean(valid) < .5:
                    raise ValueError("insufficient depth support")
                self._depth = np.where(valid, depth / 80.0, np.nan)
                self._depth_timestamp, self._reason, fresh = timestamp_s, None, True
                reduced = cv2.resize(np.nan_to_num(self._depth), (56, 32), interpolation=cv2.INTER_AREA)
                colored = cv2.applyColorMap(np.uint8(np.clip(1 - reduced, 0, 1) * 255), cv2.COLORMAP_TURBO)
                ok, image = cv2.imencode(".png", colored)
                self._cached_view = {
                    "map": np.round(reduced, 3).tolist(),
                    "heatmap": "data:image/png;base64," + base64.b64encode(image).decode("ascii") if ok else None,
                }
            except Exception:
                self._depth, self._depth_timestamp = None, None
                self._cached_view, self._samples = {}, {}
                self._reason = "inference_failed"
        age = timestamp_s - self._depth_timestamp if self._depth_timestamp is not None else None
        usable = self._depth is not None and age is not None and 0 <= age <= self.config.depth_max_age_s
        if not usable:
            self._depth = None
            self._cached_view = {}
        self._samples = {key: value for key, value in self._samples.items()
                         if timestamp_s - value[-1][0] <= self.config.tracking_max_age_s}
        return {**self.status(), "available": self.status()["available"] and usable,
                "reason": self._reason if self._reason else (None if usable else "stale_depth"),
                "fresh": fresh, "age_s": round(age, 3) if age is not None else None,
                **(self._cached_view if usable else {})}

    def attach(self, detections, timestamp_s, *, fresh):
        result = []
        for detection in detections:
            estimate = {"status": "UNKNOWN", "relative_depth": None, "quality_score": 0.0,
                        "distance_m": None, "ttc_s": None, "trend": "UNKNOWN",
                        "calibration_status": "UNCALIBRATED"}
            if self._depth is not None and fresh and detection.get("observed", True):
                h, w = self._depth.shape
                box = detection["bbox"]
                # Interior lower-middle support reduces background at box edges.
                x1, x2 = [int(np.clip(box["x"] + box["width"] * p, 0, 1) * w) for p in (.25, .75)]
                y1, y2 = [int(np.clip(box["y"] + box["height"] * p, 0, 1) * h) for p in (.4, .85)]
                roi = self._depth[y1:y2, x1:x2]
                valid = roi[np.isfinite(roi)]
                if valid.size >= 8:
                    value = float(np.median(valid))
                    spread = float(np.percentile(valid, 75) - np.percentile(valid, 25))
                    quality = float(valid.size / roi.size / (1 + spread / max(value, 1e-6)))
                    key = detection.get("track_id")
                    if quality >= .45:
                        if key is not None:
                            if detection.get("is_new"):
                                self._samples.pop(key, None)
                            samples = self._samples.setdefault(key, deque(maxlen=12))
                            smoothed = .4 * value + .6 * samples[-1][1] if samples else value
                            samples.append((timestamp_s, smoothed))
                            value = smoothed
                            if len(samples) >= 3 and samples[-1][0] - samples[0][0] >= .5:
                                times, values = np.asarray(samples).T
                                slope = float(np.polyfit(times - times[0], values, 1)[0])
                                relative_rate = slope / max(float(np.median(values)), .001)
                                estimate["trend"] = ("APPROACHING" if relative_rate < -.03 else
                                                     "RECEDING" if relative_rate > .03 else "STABLE")
                        estimate.update(status="RELATIVE DEPTH", relative_depth=round(value, 4),
                                        quality_score=round(quality, 3))
            result.append({**detection, "depth": estimate})
        return result
