"""Offline deterministic tests for head pose, PERCLOS, and attention state."""

import unittest
from dataclasses import replace
from unittest.mock import MagicMock, patch

import cv2
import numpy as np

from data.api import api
from data.auth import Principal
from data.dms.attention import AttentionAnalyzer, parse_landmark_payload
from data.dms.config import DMSAttentionConfig
from data.dms.eye_metrics import (
    LEFT_EYE_INDICES,
    RIGHT_EYE_INDICES,
    compute_eye_metrics,
    eye_aspect_ratio,
)
from data.dms.head_pose import (
    FACE_MODEL_POINTS,
    POSE_LANDMARK_INDICES,
    HeadPoseEstimator,
    HeadPoseTracker,
    PoseEstimate,
    camera_matrix,
    classify_direction,
)
from data.dms.mouth_metrics import (
    MOUTH_HORIZONTAL_INDICES,
    MOUTH_VERTICAL_PAIRS,
    compute_mouth_metrics,
    YawnTracker,
)
from data.dms.perclos import TimestampPerclos


def eye_points(ear: float):
    points = {}
    for indices, offset in ((LEFT_EYE_INDICES, 0.0), (RIGHT_EYE_INDICES, 2.0)):
        p1, p2, p3, p4, p5, p6 = indices
        points.update(
            {
                p1: (offset, 0.0, 0.0),
                p2: (offset + 0.25, ear / 2.0, 0.0),
                p3: (offset + 0.75, ear / 2.0, 0.0),
                p4: (offset + 1.0, 0.0, 0.0),
                p5: (offset + 0.75, -ear / 2.0, 0.0),
                p6: (offset + 0.25, -ear / 2.0, 0.0),
            }
        )
    return points


def mouth_points(mar: float):
    left, right = MOUTH_HORIZONTAL_INDICES
    points = {left: (0.0, 0.0, 0.0), right: (1.0, 0.0, 0.0)}
    for offset, (upper, lower) in enumerate(MOUTH_VERTICAL_PAIRS):
        x = 0.35 + offset * 0.15
        points[upper] = (x, -mar / 2.0, 0.0)
        points[lower] = (x, mar / 2.0, 0.0)
    return points


def face_points(ear: float, mar: float):
    # Convert the square-coordinate fixture into normalized 640x480 geometry.
    # Production distances must account for the independent X/Y normalizers.
    return {i: (x, y * 640 / 480, z) for i, (x, y, z) in
            {**eye_points(ear), **mouth_points(mar)}.items()}


class FixedPoseEstimator:
    def __init__(self, pose):
        self.pose = pose

    def estimate(self, _points, _width, _height):
        return self.pose


class EyeMetricTests(unittest.TestCase):
    def test_ear_formula_and_invalid_geometry(self):
        points = eye_points(0.2)
        self.assertAlmostEqual(eye_aspect_ratio(points, LEFT_EYE_INDICES), 0.2)
        metrics = compute_eye_metrics(points)
        self.assertIsNotNone(metrics)
        self.assertAlmostEqual(metrics.average_ear, 0.2)

        points[LEFT_EYE_INDICES[3]] = points[LEFT_EYE_INDICES[0]]
        self.assertIsNone(eye_aspect_ratio(points, LEFT_EYE_INDICES))

    def test_compact_landmark_parser_rejects_non_finite_values(self):
        parsed = parse_landmark_payload(
            [{"index": 33, "x": 0.2, "y": 0.3, "z": -0.1}, {"index": 999, "x": 1, "y": 1}]
        )
        self.assertEqual(parsed, {33: (0.2, 0.3, -0.1)})
        with self.assertRaises(ValueError):
            parse_landmark_payload([{"index": 33, "x": float("nan"), "y": 0.3}])

    def test_mouth_aspect_ratio_uses_multiple_vertical_pairs(self):
        metrics = compute_mouth_metrics(mouth_points(0.42))
        self.assertIsNotNone(metrics)
        self.assertAlmostEqual(metrics.mar, 0.42)

    def test_asymmetric_eye_landmarks_are_not_bilateral_closure(self):
        points = eye_points(0.3)
        right = eye_points(0.08)
        points.update({index: right[index] for index in RIGHT_EYE_INDICES})
        self.assertIsNone(compute_eye_metrics(points))


class PerclosTests(unittest.TestCase):
    def test_time_weighted_half_closed_window(self):
        perclos = TimestampPerclos(10.0, 0.0, 6.0)
        perclos.update(0.0, False)
        perclos.update(5.0, True)
        result = perclos.update(10.0, True)
        self.assertAlmostEqual(result.observed_seconds, 10.0)
        self.assertAlmostEqual(result.value, 0.5)


    def test_large_gap_is_excluded_and_missing_breaks_continuity(self):
        perclos = TimestampPerclos(30.0, 0.5, 0.75)
        perclos.update(0.0, True)
        perclos.update(2.0, True)
        self.assertIsNone(perclos.value(2.0).value)
        perclos.update(2.5, True)
        self.assertIsNone(perclos.value(2.5).value)
        self.assertLess(perclos.value(2.5).coverage, 0.5)
        perclos.mark_missing(2.6)
        perclos.update(3.0, False)
        self.assertLess(perclos.value(3.0).observed_seconds, 1.0)

    def test_missing_eye_endpoint_does_not_invent_closed_exposure(self):
        perclos = TimestampPerclos(10.0, 0.1, 0.75)
        perclos.update(0.0, True)
        missing = perclos.mark_missing(0.7)
        self.assertEqual(missing.observed_seconds, 0.0)
        self.assertIsNone(missing.value)
        perclos.update(0.8, True)
        recovered = perclos.update(1.0, True)
        self.assertAlmostEqual(recovered.observed_seconds, 0.2)
        self.assertIsNone(recovered.value)
        self.assertAlmostEqual(recovered.coverage, 0.2)

    def test_sparse_closed_samples_cannot_activate_perclos(self):
        perclos = TimestampPerclos(30.0, 3.0, 1.1)
        for timestamp in (0.0, 1.0, 2.0, 3.0):
            result = perclos.update(timestamp, True)
        self.assertEqual(result.value, 1.0)
        self.assertEqual(result.coverage, 1.0)
        perclos.mark_missing(3.2)
        for timestamp in (20.0, 21.0, 22.0, 23.0):
            recovered = perclos.update(timestamp, False)
        self.assertIsNone(recovered.value)
        self.assertAlmostEqual(recovered.observed_seconds, 6.0)
        self.assertLess(recovered.coverage, 0.5)


class YawnTrackerTests(unittest.TestCase):
    def test_occluded_confirmed_yawn_requires_observed_close_to_rearm(self):
        tracker = YawnTracker(minimum_open_mar=0.30, baseline_open_ratio=2.4,
                              baseline_exit_ratio=1.65, minimum_duration_seconds=1.5,
                              cooldown_seconds=4.0, baseline_alpha=0.08)
        tracker.update(0.1, 0.0)
        tracker.update(0.5, 1.0)
        self.assertEqual(tracker.update(0.5, 2.6).state, "YAWNING")
        self.assertEqual(tracker.update(None, 2.7).state, "UNKNOWN")
        self.assertEqual(tracker.update(0.5, 3.0).state, "COOLDOWN")
        self.assertEqual(tracker.update(0.5, 8.0).state, "MOUTH_OPEN")
        self.assertEqual(tracker.update(0.1, 8.1).state, "CLOSED")
        self.assertEqual(tracker.update(0.5, 8.2).state, "MOUTH_OPEN")
        self.assertEqual(tracker.update(0.5, 9.8).state, "YAWNING")


class HeadPoseTests(unittest.TestCase):
    def test_solve_pnp_returns_finite_pose_for_projected_face(self):
        width, height = 640, 480
        image_points, _ = cv2.projectPoints(
            FACE_MODEL_POINTS,
            np.zeros((3, 1), dtype=np.float64),
            np.array([[0.0], [0.0], [1000.0]], dtype=np.float64),
            camera_matrix(width, height),
            np.zeros((4, 1), dtype=np.float64),
        )
        points = {
            index: (float(pixel[0]) / width, float(pixel[1]) / height, 0.0)
            for index, pixel in zip(POSE_LANDMARK_INDICES, image_points.reshape(-1, 2))
        }
        pose = HeadPoseEstimator().estimate(points, width, height)
        self.assertIsNotNone(pose)
        self.assertTrue(np.isfinite([pose.yaw, pose.pitch, pose.roll]).all())
        self.assertEqual(classify_direction(pose.yaw, pose.pitch, 20.0, 15.0), "FORWARD")

    def test_anatomical_frontal_face_does_not_select_180_degree_branch(self):
        """Regression: OpenCV camera coords are right-handed (+X right, +Y down, +Z away)."""

        width, height = 640, 480
        camera_aligned_face = np.array(
            [
                (0.0, 0.0, 0.0),
                (0.0, 330.0, 65.0),
                (-225.0, -170.0, 135.0),
                (225.0, -170.0, 135.0),
                (-150.0, 150.0, 125.0),
                (150.0, 150.0, 125.0),
            ],
            dtype=np.float64,
        )
        image_points, _ = cv2.projectPoints(
            camera_aligned_face,
            np.zeros((3, 1), dtype=np.float64),
            np.array([[0.0], [0.0], [1000.0]], dtype=np.float64),
            camera_matrix(width, height),
            np.zeros((4, 1), dtype=np.float64),
        )
        points = {
            index: (float(pixel[0]) / width, float(pixel[1]) / height, 0.0)
            for index, pixel in zip(POSE_LANDMARK_INDICES, image_points.reshape(-1, 2))
        }

        pose = HeadPoseEstimator().estimate(points, width, height)

        self.assertIsNotNone(pose)
        self.assertAlmostEqual(pose.yaw, 0.0, delta=0.5)
        self.assertAlmostEqual(pose.pitch, 0.0, delta=0.5)
        self.assertAlmostEqual(pose.roll, 0.0, delta=0.5)
        self.assertEqual(classify_direction(pose.yaw, pose.pitch, 20.0, 15.0), "FORWARD")

    def test_real_mediapipe_frontal_and_pitched_proportions_succeed(self):
        """Regression (BUG-012): real webcam frontal & pitched-down faces must not fail translation_invalid."""
        width, height = 640, 480
        base = {
            1: (0.50, 0.52, 0.0),
            152: (0.50, 0.72, 0.0),
            33: (0.42, 0.44, 0.0),
            263: (0.58, 0.44, 0.0),
            61: (0.45, 0.62, 0.0),
            291: (0.55, 0.62, 0.0),
        }
        estimator = HeadPoseEstimator()
        neutral = estimator.estimate(base, width, height)
        self.assertIsNotNone(neutral, f"Neutral face failed: {estimator.last_reason}")
        self.assertEqual(estimator.last_reason, "ok")
        self.assertLess(abs(neutral.yaw), 5.0)
        self.assertLess(abs(neutral.roll), 5.0)

        pitched_down = dict(base)
        pitched_down[1] = (0.50, 0.57, 0.0)
        pitched_down[152] = (0.50, 0.73, 0.0)
        pitched_down[61] = (0.45, 0.64, 0.0)
        pitched_down[291] = (0.55, 0.64, 0.0)
        down_pose = estimator.estimate(pitched_down, width, height)
        self.assertIsNotNone(down_pose, f"Pitched-down face failed: {estimator.last_reason}")
        self.assertGreater(down_pose.pitch, neutral.pitch)

        turned_right = dict(base)
        turned_right[1] = (0.46, 0.52, 0.0)  # driver turns right -> nose shifts left in unmirrored camera image
        right_pose = estimator.estimate(turned_right, width, height)
        self.assertIsNotNone(right_pose, f"Turned-right face failed: {estimator.last_reason}")
        self.assertGreater(right_pose.yaw, 15.0)

    def test_direction_boundaries_and_hysteresis(self):
        self.assertEqual(classify_direction(-21.0, 0.0, 20.0, 15.0), "LEFT")
        self.assertEqual(classify_direction(21.0, 0.0, 20.0, 15.0), "RIGHT")
        self.assertEqual(classify_direction(0.0, -16.0, 20.0, 15.0), "UP")
        self.assertEqual(classify_direction(0.0, 16.0, 20.0, 15.0), "DOWN")
        tracker = HeadPoseTracker(20.0, 15.0, 4.0, 1.0)
        self.assertEqual(tracker.update(PoseEstimate(-21.0, 0.0, 0.0, 1.0))[1], "LEFT")
        self.assertEqual(tracker.update(PoseEstimate(-17.0, 0.0, 0.0, 1.0))[1], "LEFT")
        self.assertEqual(tracker.update(PoseEstimate(-15.0, 0.0, 0.0, 1.0))[1], "FORWARD")

    def test_neutral_calibration_survives_a_dropped_pose_frame(self):
        tracker = HeadPoseTracker(20.0, 15.0, 4.0, 1.0, 3)
        for _ in range(3):
            tracker.update(PoseEstimate(3.0, 2.0, 0.0, 1.0))
        self.assertTrue(tracker.calibration["ready"])

        pose, direction = tracker.update(None)
        self.assertIsNone(pose)
        self.assertEqual(direction, "UNKNOWN")
        self.assertTrue(tracker.calibration["ready"])

        recovered, direction = tracker.update(PoseEstimate(3.0, 2.0, 0.0, 1.0))
        self.assertAlmostEqual(recovered.yaw, 0.0)
        self.assertAlmostEqual(recovered.pitch, 0.0)
        self.assertEqual(direction, "FORWARD")

    def test_solver_failure_returns_none(self):
        fake_cv = MagicMock()
        fake_cv.SOLVEPNP_ITERATIVE = 0
        fake_cv.solvePnP.return_value = (False, None, None)
        points = {index: (0.4 + i * 0.02, 0.3 + i * 0.03, 0.0) for i, index in enumerate(POSE_LANDMARK_INDICES)}
        self.assertIsNone(HeadPoseEstimator(fake_cv).estimate(points, 640, 480))


class AttentionStateTests(unittest.TestCase):
    def setUp(self):
        self.config = replace(
            DMSAttentionConfig(),
            perclos_min_observation_seconds=3.0,
            max_sample_gap_seconds=1.1,
            pose_smoothing_alpha=1.0,
            distraction_seconds=2.0,
        )

    def test_short_glance_then_sustained_distraction_then_recovery(self):
        pose = FixedPoseEstimator(PoseEstimate(25.0, 0.0, 0.0, 1.0))
        analyzer = AttentionAnalyzer(self.config, pose)
        points = eye_points(0.3)
        self.assertEqual(analyzer.update(points, 0.0, 640, 480)["distraction"]["state"], "SHORT_GLANCE")
        self.assertEqual(analyzer.update(points, 1.0, 640, 480)["attention_state"], "NORMAL")
        sustained = analyzer.update(points, 2.0, 640, 480)
        self.assertEqual(sustained["distraction"]["state"], "DISTRACTED")
        self.assertEqual(sustained["attention_state"], "DISTRACTED")

        pose.pose = PoseEstimate(0.0, 0.0, 0.0, 1.0)
        recovered = analyzer.update(points, 3.0, 640, 480)
        self.assertEqual(recovered["direction"], "FORWARD")
        self.assertEqual(recovered["attention_state"], "NORMAL")

    def test_downward_head_pose_is_distraction_without_phone_claim(self):
        pose = FixedPoseEstimator(PoseEstimate(0.0, 20.0, 0.0, 1.0))
        analyzer = AttentionAnalyzer(self.config, pose)
        for timestamp in (0.0, 1.0, 2.0):
            result = analyzer.update(face_points(0.3, 0.1), timestamp, 640, 480)
        self.assertEqual(result["direction"], "DOWN")
        self.assertEqual(result["attention_state"], "DISTRACTED")
        self.assertEqual(result["active_signals"], ["DISTRACTED"])

    def test_drowsy_high_risk_face_loss_and_pose_failure(self):
        pose = FixedPoseEstimator(PoseEstimate(25.0, 0.0, 0.0, 1.0))
        analyzer = AttentionAnalyzer(self.config, pose)
        closed = eye_points(0.1)
        result = None
        for timestamp in (0.0, 1.0, 2.0, 3.0):
            result = analyzer.update(closed, timestamp, 640, 480)
        self.assertEqual(result["eye_state"], "CLOSED")
        self.assertEqual(result["attention_state"], "HIGH_RISK")

        missing = analyzer.update({}, 4.0, 640, 480, face_detected=False)
        self.assertEqual(missing["attention_state"], "UNKNOWN")
        self.assertEqual(missing["direction"], "UNKNOWN")

        pose.pose = None
        failed = analyzer.update(eye_points(0.3), 5.0, 640, 480)
        self.assertEqual(failed["attention_state"], "DROWSY")
        self.assertEqual(failed["reason"], "head_pose_unavailable")

    def test_sustained_yawn_but_not_brief_speech_is_detected(self):
        pose = FixedPoseEstimator(PoseEstimate(0.0, 0.0, 0.0, 1.0))
        analyzer = AttentionAnalyzer(self.config, pose)
        for timestamp in (0.0, 0.25, 0.5):
            normal = analyzer.update(face_points(0.3, 0.10), timestamp, 640, 480)
        self.assertEqual(normal["mouth"]["state"], "CLOSED")

        brief = analyzer.update(face_points(0.3, 0.48), 1.0, 640, 480)
        self.assertEqual(brief["mouth"]["state"], "MOUTH_OPEN")
        self.assertEqual(brief["attention_state"], "NORMAL")
        recovered = analyzer.update(face_points(0.3, 0.11), 1.6, 640, 480)
        self.assertEqual(recovered["attention_state"], "NORMAL")

        analyzer.update(face_points(0.3, 0.50), 2.0, 640, 480)
        analyzer.update(face_points(0.3, 0.50), 2.8, 640, 480)
        yawn = analyzer.update(face_points(0.3, 0.50), 3.6, 640, 480)
        self.assertEqual(yawn["mouth"]["state"], "YAWNING")
        self.assertEqual(yawn["attention_state"], "YAWNING")
        self.assertIn("YAWNING", yawn["active_signals"])

        cooldown = analyzer.update(face_points(0.3, 0.11), 3.8, 640, 480)
        self.assertEqual(cooldown["mouth"]["state"], "COOLDOWN")
        suppressed = analyzer.update(face_points(0.3, 0.50), 5.5, 640, 480)
        self.assertEqual(suppressed["mouth"]["state"], "COOLDOWN")
        self.assertEqual(suppressed["attention_state"], "NORMAL")

    def test_face_loss_during_yawn_does_not_realert_until_mouth_closes(self):
        analyzer = AttentionAnalyzer(self.config, FixedPoseEstimator(PoseEstimate(0, 0, 0, 1)))
        analyzer.update(face_points(0.3, 0.1), 0.0, 640, 480)
        analyzer.update(face_points(0.3, 0.5), 1.0, 640, 480)
        analyzer.update(face_points(0.3, 0.5), 1.8, 640, 480)
        self.assertEqual(analyzer.update(face_points(0.3, 0.5), 2.6, 640, 480)["mouth"]["state"], "YAWNING")
        self.assertEqual(analyzer.update({}, 2.7, 640, 480, face_detected=False)["attention_state"], "UNKNOWN")
        self.assertEqual(analyzer.update(face_points(0.3, 0.5), 3.0, 640, 480)["mouth"]["state"], "COOLDOWN")
        self.assertEqual(analyzer.update(face_points(0.3, 0.5), 8.0, 640, 480)["mouth"]["state"], "MOUTH_OPEN")
        analyzer.update(face_points(0.3, 0.1), 8.1, 640, 480)
        analyzer.update(face_points(0.3, 0.5), 8.2, 640, 480)
        analyzer.update(face_points(0.3, 0.5), 9.0, 640, 480)
        self.assertEqual(analyzer.update(face_points(0.3, 0.5), 9.8, 640, 480)["mouth"]["state"], "YAWNING")

    def test_adaptive_partial_closure_and_normal_blink(self):
        config = replace(
            self.config,
            eye_calibration_samples=4,
            partial_closure_seconds=2.0,
            prolonged_closure_seconds=1.5,
        )
        pose = FixedPoseEstimator(PoseEstimate(0.0, 0.0, 0.0, 1.0))
        analyzer = AttentionAnalyzer(config, pose)
        for timestamp in (0.0, 0.2, 0.4, 0.6):
            analyzer.update(face_points(0.30, 0.1), timestamp, 640, 480)

        analyzer.update(face_points(0.10, 0.1), 1.0, 640, 480)
        blink = analyzer.update(face_points(0.30, 0.1), 1.2, 640, 480)
        self.assertEqual(blink["attention_state"], "NORMAL")
        self.assertEqual(blink["blink"]["count_last_minute"], 1)

        analyzer.update(face_points(0.22, 0.1), 2.0, 640, 480)
        analyzer.update(face_points(0.22, 0.1), 3.0, 640, 480)
        partial = analyzer.update(face_points(0.22, 0.1), 4.1, 640, 480)
        self.assertEqual(partial["eye_state"], "PARTIAL")
        self.assertEqual(partial["attention_state"], "DROWSY")
        self.assertIn("SUSTAINED_PARTIAL_CLOSURE", partial["active_signals"])

    def test_prolonged_closure_survives_head_pose_unavailable(self):
        config = replace(self.config, eye_calibration_samples=3)
        pose = FixedPoseEstimator(None)
        analyzer = AttentionAnalyzer(config, pose)
        for timestamp in (0.0, 0.2, 0.4):
            analyzer.update(face_points(0.30, 0.1), timestamp, 640, 480)
        analyzer.update(face_points(0.08, 0.1), 1.0, 640, 480)
        analyzer.update(face_points(0.08, 0.1), 1.7, 640, 480)
        analyzer.update(face_points(0.08, 0.1), 2.4, 640, 480)
        result = analyzer.update(face_points(0.08, 0.1), 3.1, 640, 480)
        self.assertEqual(result["attention_state"], "DROWSY")
        self.assertEqual(result["direction"], "UNKNOWN")
        self.assertEqual(result["reason"], "head_pose_unavailable")

    def test_observation_gap_does_not_confirm_closure_yawn_or_distraction(self):
        config = replace(self.config, perclos_min_observation_seconds=20.0)
        pose = FixedPoseEstimator(PoseEstimate(25.0, 0.0, 0.0, 1.0))
        analyzer = AttentionAnalyzer(config, pose)
        analyzer.update(face_points(0.08, 0.50), 1.0, 640, 480)
        result = analyzer.update(face_points(0.08, 0.50), 8.0, 640, 480)
        self.assertEqual(result["eye_closed_duration_seconds"], 0.0)
        self.assertEqual(result["mouth"]["state"], "MOUTH_OPEN")
        self.assertEqual(result["distraction"]["state"], "SHORT_GLANCE")
        self.assertEqual(result["active_signals"], [])

    def test_missing_eye_then_open_recovery_has_no_false_high_perclos(self):
        analyzer = AttentionAnalyzer(self.config, FixedPoseEstimator(PoseEstimate(0, 0, 0, 1)))
        for timestamp in (0.0, 1.0, 2.0, 3.0):
            analyzer.update(face_points(0.08, 0.10), timestamp, 640, 480)
        missing = analyzer.update({}, 3.2, 640, 480, face_detected=False)
        self.assertEqual(missing["attention_state"], "UNKNOWN")
        for timestamp in (20.0, 21.0, 22.0, 23.0):
            recovered = analyzer.update(face_points(0.30, 0.10), timestamp, 640, 480)
        self.assertEqual(recovered["attention_state"], "NORMAL")
        self.assertIsNone(recovered["perclos"])
        self.assertLess(recovered["perclos_coverage"], 0.5)
        self.assertEqual(recovered["active_signals"], [])

    def test_closed_eyes_at_startup_are_not_learned_as_open(self):
        config = replace(self.config, eye_calibration_samples=3)
        pose = FixedPoseEstimator(None)
        analyzer = AttentionAnalyzer(config, pose)
        for timestamp in (0.0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4):
            result = analyzer.update(face_points(0.08, 0.10), timestamp, 640, 480)
        self.assertEqual(result["eye_state"], "CLOSED")
        self.assertIsNone(result["eye_calibration"]["baseline"])
        self.assertIn("PROLONGED_EYE_CLOSURE", result["active_signals"])

    def test_invalid_eye_calibration_does_not_add_open_perclos_exposure(self):
        config = replace(self.config, eye_calibration_samples=4)
        analyzer = AttentionAnalyzer(config, FixedPoseEstimator(PoseEstimate(0, 0, 0, 1)))
        for stamp, ear in zip((0.0, .2, .4, .6), (.30, .30, .60, .60)):
            result = analyzer.update(face_points(ear, .1), stamp, 640, 480)
        self.assertEqual(result["eye_state"], "UNKNOWN")
        self.assertEqual(result["eye_calibration_quality"], "INVALID_VARIANCE")
        self.assertIsNone(result["perclos"])
        self.assertEqual(result["active_signals"], [])

    def test_duplicate_or_out_of_order_sample_cannot_mutate_state(self):
        analyzer = AttentionAnalyzer(self.config, FixedPoseEstimator(None))
        analyzer.update(face_points(0.30, 0.10), 5.0, 640, 480)
        for timestamp in (5.0, 4.0):
            with self.assertRaises(ValueError):
                analyzer.update(face_points(0.08, 0.50), timestamp, 640, 480)
        result = analyzer.update(face_points(0.30, 0.10), 5.2, 640, 480)
        self.assertEqual(result["eye_state"], "OPEN")
        self.assertEqual(result["mouth"]["state"], "CLOSED")

    def test_ear_and_mar_are_independent_of_frame_aspect_ratio(self):
        pixels = {i: (x * 640, y * 480, z) for i, (x, y, z) in
                  face_points(0.30, 0.10).items()}
        for width, height in ((640, 480), (1280, 720), (480, 640)):
            points = {i: (x / width, y / height, z) for i, (x, y, z) in pixels.items()}
            analyzer = AttentionAnalyzer(self.config, FixedPoseEstimator(None))
            result = analyzer.update(points, 1.0, width, height)
            self.assertAlmostEqual(result["ear"]["average"], 0.30, places=4)
            self.assertAlmostEqual(result["mouth"]["mar"], 0.10, places=4)


class AttentionApiTests(unittest.TestCase):
    def setUp(self):
        self.client = api.app.test_client()

    def test_endpoint_requires_authentication(self):
        response = self.client.post("/api/dms/attention", json={})
        self.assertEqual(response.status_code, 401)

    def test_authenticated_endpoint_returns_versioned_metrics(self):
        expected = {"attention_state": "UNKNOWN", "direction": "UNKNOWN"}
        payload = {
            "stream_id": "test_stream_01",
            "timestamp_ms": 1000,
            "frame_width": 640,
            "frame_height": 480,
            "face_detected": False,
            "landmarks": [],
            "reset": True,
        }
        with patch.object(
            api, "_authenticate_request", return_value=Principal("driver", "driver-a")
        ), patch.object(api.dms_attention_registry, "analyze", return_value=expected) as analyze:
            response = self.client.post("/api/dms/attention", json=payload)
        self.assertEqual(response.status_code, 200, response.json)
        self.assertEqual(response.json["schema_version"], 1)
        self.assertEqual(response.json["attention_state"], "UNKNOWN")
        analyze.assert_called_once()

    def test_cnn_flag_missing_crop_falls_back_without_changing_attention(self):
        expected = {"attention_state": "DROWSY", "eye_state": "CLOSED",
                    "active_signals": ["PROLONGED_EYE_CLOSURE"]}
        payload = {"stream_id": "test_stream_cnn", "timestamp_ms": 1000,
                   "frame_width": 640, "frame_height": 480,
                   "face_detected": True, "landmarks": [], "reset": True}
        with patch.object(api, "_authenticate_request",
                          return_value=Principal("driver", "driver-a")), \
             patch.object(api.dms_attention_registry, "analyze", return_value=expected), \
             patch.object(api, "EYE_STATE_CNN_ENABLED", True):
            response = self.client.post("/api/dms/attention", json=payload)
        self.assertEqual(response.status_code, 200, response.json)
        self.assertEqual(response.json["eye_cnn"]["status"], "FALLBACK")
        self.assertEqual(response.json["eye_cnn"]["hybrid"], None)
        self.assertEqual(response.json["attention_state"], "DROWSY")
        self.assertEqual(response.json["active_signals"], ["PROLONGED_EYE_CLOSURE"])

    def test_explicit_neutral_calibration_for_mobile_landscape_parallax_and_orientation_flip(self):
        # Portrait and landscape share the same physical lens focal length (max dimension).
        self.assertEqual(camera_matrix(640, 480)[0, 0], 640.0)
        self.assertEqual(camera_matrix(480, 640)[0, 0], 640.0)

        # Simulate iPhone held in landscape-left: user looks straight at screen center while
        # side-offset TrueDepth camera sees raw Yaw=17.7 deg, Pitch=7.4 deg.
        pose_estimator = FixedPoseEstimator(PoseEstimate(17.7, 7.4, 1.0, 0.9))
        config = replace(
            DMSAttentionConfig(),
            perclos_min_observation_seconds=3.0,
            max_sample_gap_seconds=1.1,
            pose_smoothing_alpha=1.0,
            distraction_seconds=2.0,
        )
        analyzer = AttentionAnalyzer(config, pose_estimator)
        pts = face_points(0.30, 0.10)
        for t in (0.0, 0.25, 0.50, 0.75):
            analyzer.update(pts, t, 640, 480, orientation="landscape-left")

        ok, reason, cal = analyzer.calibrate_neutral_pose()
        self.assertTrue(ok, reason)
        self.assertEqual(cal["source"], "explicit")
        self.assertAlmostEqual(cal["neutral_yaw"], 17.7, places=1)
        self.assertAlmostEqual(cal["neutral_pitch"], 7.4, places=1)

        # Looking straight at the screen now reads ~0 deg (FORWARD), without loosening ±20 deg threshold.
        res_forward = analyzer.update(pts, 1.0, 640, 480, orientation="landscape-left")
        self.assertEqual(res_forward["direction"], "FORWARD")
        self.assertAlmostEqual(res_forward["head_pose"]["yaw"], 0.0, delta=0.2)

        # Turning 21 deg further away from screen center STILL triggers RIGHT -> DISTRACTED!
        pose_estimator.pose = PoseEstimate(38.7, 7.4, 1.0, 0.9)
        analyzer.update(pts, 1.25, 640, 480, orientation="landscape-left")
        res_away = analyzer.update(pts, 3.4, 640, 480, orientation="landscape-left")
        self.assertEqual(res_away["direction"], "RIGHT")

        # Flipping 180 deg to landscape-right (same 640x480!) MUST clear stale opposite-side baseline.
        pose_estimator.pose = PoseEstimate(-17.7, 7.4, 1.0, 0.9)
        res_flipped = analyzer.update(pts, 3.7, 640, 480, orientation="landscape-right")
        self.assertEqual(res_flipped["head_pose"]["calibration"]["source"], "none")
        self.assertAlmostEqual(res_flipped["head_pose"]["calibration"]["neutral_yaw"], 0.0, places=2)

    def test_explicit_neutral_calibration_rejects_closed_eyes_and_extreme_head_turn(self):
        pose_estimator = FixedPoseEstimator(PoseEstimate(36.0, 0.0, 0.0, 0.9))
        config = replace(DMSAttentionConfig(), pose_smoothing_alpha=1.0, max_sample_gap_seconds=1.1)
        analyzer = AttentionAnalyzer(config, pose_estimator)
        pts_open = face_points(0.30, 0.10)
        for t in (0.0, 0.2, 0.4):
            analyzer.update(pts_open, t, 640, 480)
        ok, reason, _ = analyzer.calibrate_neutral_pose()
        self.assertFalse(ok)
        self.assertEqual(reason, "neutral_offset_out_of_bounds")

        # Closed eyes must also refuse calibration.
        pose_estimator.pose = PoseEstimate(15.0, 5.0, 0.0, 0.9)
        analyzer.update(face_points(0.10, 0.10), 0.6, 640, 480)
        ok_closed, reason_closed, _ = analyzer.calibrate_neutral_pose()
        self.assertFalse(ok_closed)
        self.assertEqual(reason_closed, "eyes_not_open")

    def test_calibrate_neutral_endpoint_requires_auth_and_routes_actions(self):
        unauth = self.client.post("/api/dms/attention/calibrate-neutral", json={"stream_id": "test_stream_01"})
        self.assertEqual(unauth.status_code, 401)
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a")), \
             patch.object(api.dms_attention_registry, "calibrate_neutral", return_value=(True, "calibrated", {"source": "explicit", "neutral_yaw": 17.7})):
            ok_resp = self.client.post("/api/dms/attention/calibrate-neutral", json={"stream_id": "test_stream_01"})
        self.assertEqual(ok_resp.status_code, 200, ok_resp.json)
        self.assertTrue(ok_resp.json["ok"])
        self.assertEqual(ok_resp.json["calibration"]["source"], "explicit")

    def test_false_drowsiness_prevented_on_mobile_resting_posture_blinks_and_recovers_cleanly(self):
        # Regression (BUG-A): reproduces iPhone 15 Pro Max false drowsiness scenarios:
        # 1) Uncalibrated resting EAR in [0.215, 0.228] must NOT trigger SUSTAINED_PARTIAL_CLOSURE.
        uncal_analyzer = AttentionAnalyzer(DMSAttentionConfig(), FixedPoseEstimator(PoseEstimate(0.0, 8.0, 0.0, 0.9)))
        for t in (0.0, 0.5, 1.0, 2.0, 3.0, 4.0, 4.5):
            r = uncal_analyzer.update(face_points(0.22, 0.10), t, 480, 640)
            self.assertNotEqual(r["attention_state"], "DROWSY")
            self.assertNotIn("SUSTAINED_PARTIAL_CLOSURE", r["active_signals"])

        # 2) High startup EAR (0.34 looking at camera lens) relaxed to comfortable screen EAR (0.265 > 0.23)
        # must adapt smoothly without staying trapped in PARTIAL or firing DROWSY after 4s.
        analyzer = AttentionAnalyzer(DMSAttentionConfig(), FixedPoseEstimator(PoseEstimate(0.0, 7.4, 0.0, 0.9)))
        t = 0.0
        for _ in range(10):
            analyzer.update(face_points(0.34, 0.10), t, 640, 480)
            t += 0.2
        # Single blink -> reopen to 0.275 must recover cleanly to OPEN (not sticky PARTIAL).
        analyzer.update(face_points(0.12, 0.10), t, 640, 480)
        t += 0.25
        reopen1 = analyzer.update(face_points(0.295, 0.10), t, 640, 480)
        t += 0.25
        reopen2 = analyzer.update(face_points(0.295, 0.10), t, 640, 480)
        self.assertEqual(reopen2["eye_state"], "OPEN")
        self.assertEqual(reopen2["attention_state"], "NORMAL")
        # Relax comfortably looking at iPhone screen (EAR=0.265 > open_threshold 0.23) for 5+ seconds:
        # must remain awake/NORMAL instead of false SUSTAINED_PARTIAL_CLOSURE.
        for _ in range(25):
            t += 0.25
            resting = analyzer.update(face_points(0.265, 0.10), t, 640, 480)
        self.assertEqual(resting["eye_state"], "OPEN")
        self.assertEqual(resting["attention_state"], "NORMAL")

        # 3) Slow mobile Wi-Fi blink (1 frame CLOSED followed by OPEN 0.65s later) must be clamped
        # to BLINK_TRANSIENT <= 0.25s instead of inflating startup PERCLOS to >= 40%.
        low_fps = AttentionAnalyzer(DMSAttentionConfig(), FixedPoseEstimator(PoseEstimate(0.0, 0.0, 0.0, 0.9)))
        lt = 0.0
        for _ in range(8):
            low_fps.update(face_points(0.30, 0.10), lt, 480, 640)
            lt += 0.25
        blink_frame = low_fps.update(face_points(0.10, 0.10), lt, 480, 640)
        self.assertEqual(blink_frame["drowsiness"]["stage"], "BLINK_TRANSIENT")
        lt += 0.65
        after_blink = low_fps.update(face_points(0.30, 0.10), lt, 480, 640)
        self.assertEqual(after_blink["attention_state"], "NORMAL")

        # 4) True prolonged closure MUST still confirm DROWSY in >= 2.0s, AND recover cleanly once open >= 4.0s.
        for _ in range(6):
            lt += 0.5
            closed = low_fps.update(face_points(0.09, 0.10), lt, 480, 640)
        self.assertEqual(closed["attention_state"], "DROWSY")
        self.assertEqual(closed["drowsiness"]["stage"], "DROWSY_CONFIRMED")
        # Now keep eyes wide open for >= 5.0s: must recover to NORMAL cleanly even while 30s PERCLOS tail decays.
        for _ in range(12):
            lt += 0.45
            awake = low_fps.update(face_points(0.30, 0.10), lt, 480, 640)
        self.assertEqual(awake["eye_state"], "OPEN")
        self.assertEqual(awake["attention_state"], "NORMAL")


if __name__ == "__main__":
    unittest.main()
