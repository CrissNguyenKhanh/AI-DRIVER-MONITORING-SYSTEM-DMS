"""Synthetic contract/regression tests; these do not measure road accuracy."""
import unittest
from dataclasses import replace
from unittest.mock import MagicMock, patch

import numpy as np

from data.adas.config import ADASConfig
from data.adas.pipeline import ADASPipeline
from data.adas.tracking import VehicleTracker
from data.adas.depth_estimator import DepthEstimator
from data.adas.lane_detector import LaneDetector
from data.api import api
from test_adas import detection, valid_lane
import test_adas as legacy_tests


class TrackingTests(unittest.TestCase):
    def test_real_bytetrack_continuity_occlusion_expiry_reset(self):
        tracker = VehicleTracker(ADASConfig())
        frame = [detection(0.4, 0.45, 0.15, 0.3)]
        first = tracker.update(frame, 0.0)
        if tracker.status()["reason"] == "dependency_missing":
            self.skipTest("optional lap/Ultralytics dependency unavailable")
        first_id = first[0]["track_id"]
        self.assertIsNotNone(first_id)
        self.assertTrue(first[0]["is_new"])
        second = tracker.update([detection(0.405, 0.45, 0.15, 0.3)], 0.3)
        self.assertEqual(second[0]["track_id"], first_id)
        self.assertEqual(len(second[0]["history"]), 2)
        tracker.update([], 0.6)
        self.assertEqual(tracker.status()["lost_count"], 1)
        recovered = tracker.update(frame, 0.9)
        self.assertEqual(recovered[0]["track_id"], first_id)
        tracker.update([], 3.1)
        self.assertEqual(tracker.status()["lost_count"], 0)
        tracker.reset()
        new = tracker.update(frame, 0.0)
        self.assertTrue(new[0]["is_new"])
        self.assertEqual(len(new[0]["history"]), 1)

    def test_dependency_failure_keeps_untracked_observations(self):
        tracker = VehicleTracker(ADASConfig(), tracker_factory=MagicMock(side_effect=ImportError))
        result = tracker.update([detection(0.4, 0.5, 0.2, 0.3)], 0.0)
        self.assertIsNone(result[0]["track_id"])
        self.assertEqual(tracker.status()["reason"], "dependency_missing")

    def test_cached_boxes_do_not_create_history(self):
        fake = MagicMock()
        fake.update.return_value = np.array([[400, 400, 600, 800, 7, .9, 3, 0]])
        tracker = VehicleTracker(ADASConfig(), tracker_factory=lambda: fake)
        tracker.update([detection(.4, .4, .2, .4)], 1.0)
        cached = tracker.update([], 1.3, observed=False)
        self.assertFalse(cached[0]["observed"])
        self.assertEqual(len(cached[0]["history"]), 1)
        self.assertEqual(tracker.update([], 4.0, observed=False), [])


class PipelineV4Tests(unittest.TestCase):
    def make_pipeline(self):
        lane = MagicMock()
        lane.detect.return_value = valid_lane()
        objects = MagicMock()
        objects.status.return_value = {"available": True}
        objects.detect.return_value = ([detection(.4, .4, .2, .4)], {"available": True})
        fake = MagicMock()
        fake.update.return_value = np.array([[400, 400, 600, 800, 7, .9, 3, 0]])
        return ADASPipeline(ADASConfig(), lane_detector=lane, obstacle_detector=objects,
                            tracker=VehicleTracker(ADASConfig(), tracker_factory=lambda: fake))

    def test_source_owner_seek_and_reset_clear_temporal_history(self):
        pipeline = self.make_pipeline()
        frame = np.zeros((180, 320, 3), dtype=np.uint8)
        for stamp, owner, expected_length in [(0, "a", 1), (.3, "a", 2),
                                               (.6, "b", 1), (.1, "b", 1), (5, "b", 1)]:
            result = pipeline.process(frame, timestamp_s=stamp, stream_key=owner)
            self.assertEqual(len(result["detections"][0]["history"]), expected_length)
        result = pipeline.process(frame, timestamp_s=5.3, stream_key="b", reset=True)
        self.assertEqual(len(result["detections"][0]["history"]), 1)

    def test_missing_detector_is_uncertain_even_with_good_lanes(self):
        pipeline = self.make_pipeline()
        pipeline.obstacle_detector.detect.return_value = ([], {"available": False})
        result = pipeline.process(np.zeros((180, 320, 3), dtype=np.uint8))
        self.assertEqual(result["risk"]["level"], "UNCERTAIN")
        self.assertEqual(result["decision"], "UNKNOWN")
        self.assertIsNone(result["calibration"]["ttc_s"])


class ApiV4Tests(unittest.TestCase):
    def test_invalid_metadata_rejected_before_processing(self):
        principal = api.Principal(role="driver", driver_id="test")
        client = api.app.test_client()
        payloads = [[1], {"timestamp_s": "NaN"}, {"timestamp_s": -1},
                    {"timestamp_s": True}, {"reset": "false"}, {"stream_id": "x" * 97}]
        with patch.object(api, "_authenticate_request", return_value=principal):
            for payload in payloads:
                self.assertEqual(client.post("/api/adas/process-frame", json=payload).status_code, 400)

    def test_owner_and_video_timestamp_are_bound_to_authenticated_session(self):
        principal = api.Principal(role="driver", driver_id="test", session_id="session-a")
        with patch.object(api, "_authenticate_request", return_value=principal), \
             patch.object(api.adas_pipeline, "process", return_value={}) as process:
            response = api.app.test_client().post("/api/adas/process-frame", json={
                "image": legacy_tests.ADASApiTests.encoded_frame(), "stream_id": "video-a", "timestamp_s": 1.5})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(process.call_args.kwargs["stream_key"], ("driver", "session-a", "test", "video-a"))
        self.assertEqual(process.call_args.kwargs["timestamp_s"], 1.5)


class DepthTests(unittest.TestCase):
    def setUp(self):
        self.frame = np.zeros((180, 320, 3), np.uint8)
        self.config = replace(ADASConfig(), depth_enabled=True)

    def test_missing_and_disabled_model_never_download(self):
        disabled = DepthEstimator(ADASConfig(), model_loader=MagicMock())
        self.assertEqual(disabled.process(self.frame, 0)["reason"], "disabled")
        disabled._loader.assert_not_called()
        from pathlib import Path
        absent = DepthEstimator(replace(self.config, depth_model_path=Path("does-not-exist")))
        self.assertEqual(absent.process(self.frame, 0)["reason"], "model_missing")

    def test_relative_depth_trend_without_metric_claims(self):
        values = iter([40, 30, 20, 10])
        estimator = DepthEstimator(self.config, model_loader=lambda: lambda frame: np.full(frame.shape[:2], next(values)))
        obj = {**detection(.4, .4, .2, .4), "track_id": 1, "observed": True}
        for stamp in (0, .6, 1.2):
            view = estimator.process(self.frame, stamp)
            result = estimator.attach([obj], stamp, fresh=view["fresh"])[0]["depth"]
        self.assertEqual(result["trend"], "APPROACHING")
        self.assertEqual(result["status"], "RELATIVE DEPTH")
        self.assertIsNone(result["distance_m"])
        self.assertIsNone(result["ttc_s"])
        self.assertEqual(np.asarray(view["map"]).shape, (32, 56))
        self.assertTrue(view["heatmap"].startswith("data:image/png;base64,"))
        estimator.reset()
        self.assertFalse(estimator._samples)

    def test_cached_or_invalid_map_does_not_generate_motion_samples(self):
        predict = MagicMock(return_value=np.full(self.frame.shape[:2], 20.0))
        estimator = DepthEstimator(self.config, model_loader=lambda: predict)
        estimator.process(self.frame, 0)
        obj = {**detection(.4, .4, .2, .4), "track_id": 1}
        self.assertEqual(estimator.attach([obj], .3, fresh=False)[0]["depth"]["status"], "UNKNOWN")
        self.assertFalse(estimator.process(self.frame, 2, run=False)["available"])
        predict.return_value = np.full(self.frame.shape[:2], np.nan)
        self.assertEqual(estimator.process(self.frame, 3)["reason"], "inference_failed")
        predict.return_value = np.full(self.frame.shape[:2], 20.0)
        self.assertTrue(estimator.process(self.frame, 3.3)["available"])


class AdvancedLaneTests(unittest.TestCase):
    def test_curved_dashed_lanes_and_hood_exclusion(self):
        import cv2
        frame = np.zeros((360, 640, 3), np.uint8)
        # Independent analytic lane raster, with gaps, yellow/white markings and a bright hood.
        for side, color in ((-1, (0, 220, 255)), (1, (255, 255, 255))):
            for y in range(190, 338):
                if (y // 24) % 2 == 0:
                    continue
                t = (y - 180) / 180
                x = 320 + side * (35 + 155 * t) + 20 * t * t
                cv2.circle(frame, (round(x), y), 4, color, -1)
        cv2.rectangle(frame, (0, 343), (639, 359), (255, 255, 255), -1)
        detector = LaneDetector(ADASConfig())
        result = detector.detect(frame)
        self.assertEqual(result["status"], "detected", result)
        self.assertEqual(len(result["left_lane"]), 12)
        self.assertTrue(all(p["y"] <= .94 for p in result["left_lane"]))
        for _ in range(6):
            missing = detector.detect(np.zeros_like(frame))
        self.assertEqual(missing["status"], "not_detected")
        self.assertEqual(missing["corridor"], [])
        detector.reset()
        self.assertEqual(detector.detect(np.zeros_like(frame))["reason"], "no_lane_evidence")
