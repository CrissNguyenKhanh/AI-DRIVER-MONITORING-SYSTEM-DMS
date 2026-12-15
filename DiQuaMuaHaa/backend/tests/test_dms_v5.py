"""DMS V5 synthetic contracts. No real biometric data, DB writes or Telegram calls."""
import json
import unittest
import warnings
from pathlib import Path
from unittest.mock import MagicMock, patch

from data.api import api
from data.auth import Principal
from data.dms.attention import AttentionAnalyzer
from data.dms.config import DMSAttentionConfig
from data.dms.eye_metrics import EyeStateTracker, LEFT_EYE_INDICES
from data.dms.head_pose import HeadPoseTracker, PoseEstimate
from data.dms.mouth_metrics import YawnTracker, compute_mouth_metrics
import test_dms_attention as fixtures


class ModelCompatibilityV5Tests(unittest.TestCase):
    def test_version_mismatch_is_exposed_without_rewriting_artifact(self):
        from sklearn.exceptions import InconsistentVersionWarning
        model = object()

        def load(_path):
            warnings.warn(InconsistentVersionWarning(
                estimator_name="test-only", current_sklearn_version="1.6.1",
                original_sklearn_version="1.7.2"))
            return model

        with patch.object(api, "_model_compatibility", {}), patch.object(api, "joblib", MagicMock(load=load)):
            self.assertIs(api._compat_joblib_load(Path("landmark_model.pkl")), model)
            self.assertEqual(api._model_compatibility["landmark"], {
                "status": "VERSION_MISMATCH", "trained_versions": ["1.7.2"], "runtime_versions": ["1.6.1"]})

    def test_load_failure_is_not_reported_as_compatible(self):
        with patch.object(api, "_model_compatibility", {}), \
             patch.object(api, "joblib", MagicMock(load=MagicMock(side_effect=ValueError))):
            with self.assertRaises(ValueError):
                api._compat_joblib_load(Path("landmark_model.pkl"))
            self.assertEqual(api._model_compatibility["landmark"], {"status": "LOAD_FAILED"})


class IdentityV5Tests(unittest.TestCase):
    def test_inactive_or_invalid_identity_never_verifies(self):
        for status, vector, expected in (("disabled", [1., 0.], 409),
                                          ("active", [float("nan"), 0.], 500),
                                          ("active", [1.], 500)):
            conn = MagicMock()
            conn.cursor.return_value.__enter__.return_value.fetchone.return_value = {
                "embedding_json": json.dumps(vector), "enrollment_status": status}
            with patch.object(api, "_authenticate_request", return_value=Principal("driver", "demo")), \
                 patch.object(api, "_collect_face_embeddings", return_value=[[1., 0.]] * 2), \
                 patch.object(api, "get_mysql_conn", return_value=conn):
                response = api.app.test_client().post("/api/identity/verify", json={
                    "driver_id": "demo", "images": ["one", "two"]})
            self.assertEqual(response.status_code, expected)
            self.assertFalse(response.json.get("is_owner", False))
            conn.commit.assert_not_called()

    def test_existing_embedding_format_and_enrollment_are_preserved(self):
        conn = MagicMock()
        conn.cursor.return_value.__enter__.return_value.fetchone.return_value = {
            "embedding_json": "[1.0,0.0]", "enrollment_status": "active"}
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "demo")), \
             patch.object(api, "_collect_face_embeddings", return_value=[[1., 0.]] * 2), \
             patch.object(api, "get_mysql_conn", return_value=conn):
            response = api.app.test_client().post("/api/identity/verify", json={
                "driver_id": "demo", "images": ["one", "two"]})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["is_owner"])
        self.assertEqual(response.json["biometric_assurance"], "UNVALIDATED")
        conn.commit.assert_not_called()

    def test_face_graph_is_initialized_once_for_independent_http_images(self):
        model = MagicMock()
        factory = MagicMock(return_value=model)
        module = MagicMock()
        module.solutions.face_mesh.FaceMesh = factory
        with patch.object(api, "_face_mesh", None), patch.dict("sys.modules", {"mediapipe": module}):
            api._ensure_face_mesh_loaded()
            api._ensure_face_mesh_loaded()
        factory.assert_called_once()
        self.assertTrue(factory.call_args.kwargs["static_image_mode"])

    def test_non_finite_geometry_cannot_become_identity_evidence(self):
        self.assertEqual(api._cosine_similarity([float("nan")], [1.]), 0)
        with self.assertRaises(ValueError):
            api._normalize_face_embedding([float("nan"), 0, 0])


class EyeYawnPoseV5Tests(unittest.TestCase):
    def test_eye_baseline_rejects_unstable_calibration_and_recovers(self):
        tracker = EyeStateTracker(.21, .23, calibration_samples=4)
        for value in (.30, .30, .60, .60):
            state = tracker.update(value)
        self.assertEqual(state, "UNKNOWN")
        self.assertEqual(tracker.calibration_quality, "INVALID_VARIANCE")
        self.assertFalse(tracker.calibration_ready)
        for _ in range(4):
            state = tracker.update(.30)
        self.assertEqual(state, "OPEN")
        self.assertEqual(tracker.calibration_quality, "READY")

    def test_sustained_high_eye_baseline_drift_requires_recalibration(self):
        tracker = EyeStateTracker(.21, .23, calibration_samples=4)
        for _ in range(4):
            tracker.update(.30)
        for _ in range(4):
            state = tracker.update(.50)
        self.assertEqual(state, "UNKNOWN")
        self.assertEqual(tracker.calibration_quality, "INVALID_DRIFT_RECALIBRATE")
        self.assertIsNone(tracker.open_baseline)
        self.assertEqual(tracker.update(.30), "UNKNOWN")
        for _ in range(3):
            state = tracker.update(.30)
        self.assertEqual(state, "OPEN")

    def test_eye_calibration_resists_one_extreme_open_sample(self):
        tracker = EyeStateTracker(.21, .23)
        for value in (.30, .30, .90, .30, .30, .30, .30, .30):
            tracker.update(value)
        self.assertAlmostEqual(tracker.open_baseline, .30)
        self.assertEqual(tracker.update(.30), "OPEN")
        self.assertEqual(tracker.update(.23), "PARTIAL")

    def test_one_occluded_eye_does_not_create_bilateral_drowsiness_or_erase_yawn(self):
        analyzer = AttentionAnalyzer(DMSAttentionConfig(), fixtures.FixedPoseEstimator(PoseEstimate(0, 0, 0, 1)))
        for stamp in (0, .3, .6):
            analyzer.update(fixtures.face_points(.30, .10), stamp, 640, 480)
        points = fixtures.face_points(.30, .50)
        # Degenerate vertical eye support, while independently observed lips remain valid.
        for upper, lower in ((LEFT_EYE_INDICES[1], LEFT_EYE_INDICES[5]),
                             (LEFT_EYE_INDICES[2], LEFT_EYE_INDICES[4])):
            points[upper] = points[lower]
        for stamp in (1., 1.4, 1.8, 2.2, 2.6, 3., 3.4, 3.8, 4.2, 4.6, 5.):
            result = analyzer.update(points, stamp, 640, 480)
        self.assertEqual(result["eye_state"], "UNKNOWN")
        self.assertEqual(result["eye_closed_duration_seconds"], 0)
        self.assertNotIn("PROLONGED_EYE_CLOSURE", result["active_signals"])
        self.assertEqual(result["mouth"]["state"], "YAWNING")
        self.assertEqual(result["attention_state"], "YAWNING")

    def test_repeated_yawn_cooldown_and_missing_mouth_break_continuity(self):
        yawn = AttentionAnalyzer(DMSAttentionConfig()).yawn_tracker
        self.assertEqual(yawn.update(.10, 0).state, "CLOSED")
        yawn.update(.50, 1)
        self.assertEqual(yawn.update(.50, 3).state, "YAWNING")
        self.assertEqual(yawn.update(.10, 3.1).state, "COOLDOWN")
        self.assertEqual(yawn.update(.50, 4).state, "COOLDOWN")
        yawn.update(.50, 8)
        self.assertEqual(yawn.update(.50, 10).state, "YAWNING")
        self.assertEqual(yawn.update(None, 10.1).state, "UNKNOWN")
        self.assertEqual(yawn.update(.50, 10.2).state, "COOLDOWN")
        self.assertEqual(yawn.update(.50, 15).state, "MOUTH_OPEN")
        self.assertEqual(yawn.update(.10, 15.1).state, "CLOSED")
        self.assertEqual(yawn.update(.50, 15.2).state, "MOUTH_OPEN")

    def test_short_speech_and_wide_smile_geometry_do_not_confirm_yawn(self):
        yawn = AttentionAnalyzer(DMSAttentionConfig()).yawn_tracker
        yawn.update(.10, 0)
        yawn.update(.45, 1)
        self.assertNotEqual(yawn.update(.10, 1.4).state, "YAWNING")
        points = fixtures.mouth_points(.35)
        wide = {i: (x * 2, y, z) for i, (x, y, z) in points.items()}
        mar = compute_mouth_metrics(wide).mar
        self.assertEqual(yawn.update(mar, 2).state, "CLOSED")
        self.assertEqual(yawn.update(mar, 5).state, "CLOSED")

    def test_head_roll_does_not_change_mouth_aspect_ratio(self):
        import math
        points = fixtures.mouth_points(.42)
        a = math.pi / 4
        rotated = {i: (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z)
                   for i, (x, y, z) in points.items()}
        self.assertAlmostEqual(compute_mouth_metrics(rotated).mar, .42)

    def test_low_confidence_pose_is_unknown_and_cannot_accumulate_distraction(self):
        tracker = HeadPoseTracker(20, 15, 4, 1, 6)
        pose, direction = tracker.update(PoseEstimate(40, 0, 0, .05))
        self.assertIsNone(pose)
        self.assertEqual(direction, "UNKNOWN")
        self.assertEqual(tracker.last_reason, "confidence_low")

    def test_face_loss_cannot_retain_a_previous_successful_pose_reason(self):
        analyzer = AttentionAnalyzer(DMSAttentionConfig(), fixtures.FixedPoseEstimator(PoseEstimate(0, 0, 0, 1)))
        observed = analyzer.update(fixtures.face_points(.30, .10), 0, 640, 480)
        self.assertEqual(observed["head_pose"]["reason"], "ok")
        lost = analyzer.update({}, .3, 640, 480, face_detected=False)
        self.assertEqual(lost["direction"], "UNKNOWN")
        self.assertEqual(lost["head_pose"]["reason"], "face_not_detected")


class InferenceAuthorizationV5Tests(unittest.TestCase):
    def test_alert_target_count_uses_atomic_max_with_existing_session_ownership(self):
        for postgres in (False, True):
            conn = MagicMock()
            cursor = conn.cursor.return_value.__enter__.return_value
            cursor.fetchone.side_effect = [{"id": 1, "driver_id": "demo"}, {"count": 3}]
            with patch.object(api, "_authenticate_request", return_value=Principal("driver", "demo")), \
                 patch.object(api, "POSTGRES_ACTIVE", postgres), patch.object(api, "get_mysql_conn", return_value=conn):
                response = api.app.test_client().post("/api/driving/session/alert", json={
                    "session_id": 1, "alert_type": "drowsy", "target_count": 3})
            self.assertEqual(response.status_code, 200, response.json)
            writes = [c.args[0] for c in cursor.execute.call_args_list if "INSERT INTO driving_session_alerts" in c.args[0]]
            self.assertEqual(len(writes), 1)
            self.assertIn("GREATEST", writes[0])
            self.assertEqual(response.json["count"], 3)

    def test_phone_letterbox_color_normalization_and_output_coordinates(self):
        import cv2
        import numpy as np
        output = np.array([[[320], [320], [128], [256], [.9]]], np.float32)
        session = MagicMock()
        session.get_inputs.return_value = [MagicMock(name="input")]
        session.get_inputs.return_value[0].name = "images"
        session.get_inputs.return_value[0].shape = [1, 3, 640, 640]
        session.get_inputs.return_value[0].type = "tensor(float)"
        session.get_outputs.return_value = [MagicMock(shape=[1, 5, 1])]
        session.get_modelmeta.return_value.custom_metadata_map = {"names": "{0: 'phone'}"}
        session.run.return_value = [output]
        image = np.zeros((480, 640, 3), np.uint8)
        image[:, :, 2] = 255
        with patch.object(api, "cv2", cv2):
            boxes = api._yolo_onnx_detect(session, image)
        tensor = session.run.call_args.args[1]["images"]
        self.assertEqual(tensor.shape, (1, 3, 640, 640))
        self.assertEqual(tensor[0, 0, 320, 320], 1)
        self.assertEqual(tensor[0, 2, 320, 320], 0)
        self.assertAlmostEqual(boxes[0]["x"], .5)
        self.assertAlmostEqual(boxes[0]["y"], .5)
        self.assertAlmostEqual(boxes[0]["w"], .2)
        self.assertAlmostEqual(boxes[0]["h"], 256/480)

    def test_all_inference_rest_routes_deny_anonymous_before_loading(self):
        paths = ("landmark/predict", "landmark/predict_from_frame", "hand/predict",
                 "hand/predict_from_frame", "phone/predict_from_frame", "phone/detect_from_frame",
                 "smoking/predict_from_frame")
        with patch.object(api, "_ensure_yolo_loaded") as load_phone, \
             patch.object(api, "_ensure_models_loaded") as load_models:
            for path in paths:
                response = api.app.test_client().post("/api/" + path, json={})
                self.assertEqual(response.status_code, 401, path)
        load_phone.assert_not_called()
        load_models.assert_not_called()

    def test_socket_denies_missing_or_invalid_credentials(self):
        with patch.object(api, "_principal_for_session_hash", return_value=None) as lookup:
            anonymous = api.socketio.test_client(api.app)
            self.assertFalse(anonymous.is_connected())
            lookup.assert_not_called()
            invalid = api.socketio.test_client(api.app, auth={"token": "invalid-test-only"})
            self.assertFalse(invalid.is_connected())

    def test_socket_revocation_is_checked_before_every_frame(self):
        principal = Principal("driver", "test", "test-session-hash")
        with patch.object(api, "_authenticate_socket_credentials", return_value=principal), \
             patch.object(api, "_principal_for_session_hash", return_value=None), \
             patch.object(api, "_phone_detect_boxes") as infer:
            client = api.socketio.test_client(api.app, auth={"token": "test-only"})
            self.assertTrue(client.is_connected())
            client.emit("phone_frame", {"image": "invalid"})
            self.assertFalse(client.is_connected())
        infer.assert_not_called()

    def test_authorized_socket_still_returns_phone_detections(self):
        import cv2
        import base64
        import numpy as np
        _, image = cv2.imencode(".jpg", np.zeros((180, 320, 3), np.uint8))
        principal = Principal("driver", "test", "test-session-hash")
        box = {"label": "phone", "x": .5, "y": .5, "w": .2, "h": .3, "prob": .9}
        with patch.object(api, "_authenticate_socket_credentials", return_value=principal), \
             patch.object(api, "_principal_for_session_hash", return_value=principal), \
             patch.object(api, "_ensure_yolo_loaded"), patch.object(api, "_yolo_available", return_value=True), \
             patch.object(api, "DISABLE_PHONE_YOLO", False), patch.object(api, "cv2", cv2), \
             patch.object(api, "_phone_detect_boxes", return_value=[box]):
            client = api.socketio.test_client(api.app, auth={"token": "test-only"})
            client.emit("phone_frame", {"image": base64.b64encode(image).decode(), "frame_id": 42,
                                        "stream_id": "test-camera-epoch"})
            result = next(event["args"][0] for event in client.get_received() if event["name"] == "phone_result")
            client.disconnect()
        self.assertEqual(result["status"], "PHONE_DETECTED")
        self.assertEqual(result["frame_id"], 42)
        self.assertEqual(result["stream_id"], "test-camera-epoch")
