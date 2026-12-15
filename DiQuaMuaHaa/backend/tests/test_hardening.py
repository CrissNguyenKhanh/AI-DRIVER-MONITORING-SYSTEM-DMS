"""Offline regressions; never connects to a real database, camera or Telegram."""
import base64
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from data.api import api
from data.security import cors_origins


def authorize_inference(testcase):
    """This module tests inference behavior after a valid mocked driver session."""
    principal = api.Principal("driver", "test-driver", "test-session-hash")
    for name in ("_authenticate_request", "_authenticate_socket_credentials", "_principal_for_session_hash"):
        mocked = patch.object(api, name, return_value=principal)
        mocked.start()
        testcase.addCleanup(mocked.stop)


class SecurityTests(unittest.TestCase):
    def setUp(self):
        authorize_inference(self)
        self.client = api.app.test_client()

    def test_explicit_origin_and_blocked_origin(self):
        for origin, allowed in [("http://localhost:5173", True), ("https://untrusted.invalid", False)]:
            response = self.client.get("/", headers={"Origin": origin})
            self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), origin if allowed else None)
        self.assertEqual(api.socketio.server.eio.cors_allowed_origins, api.CORS_ORIGINS)

    def test_invalid_cors_configuration(self):
        for value in ["*", "https://example.org/path", "https://user:pass@example.org"]:
            with patch.dict(os.environ, {"CORS_ALLOWED_ORIGINS": value}):
                with self.assertRaises(ValueError):
                    cors_origins()

    def test_webhook_disabled_without_secrets(self):
        with patch.object(api, "TELEGRAM_BOT_TOKEN", ""), patch.object(api, "TELEGRAM_WEBHOOK_SECRET", ""):
            response = self.client.post("/api/telegram/webhook", json={})
        self.assertEqual(response.status_code, 503)

    def test_telegram_failure_is_logged_without_token_or_remote_body(self):
        token = "test-token-never-log"
        with patch.object(api, "TELEGRAM_BOT_TOKEN", token), \
                patch.object(api.urlrequest, "urlopen", side_effect=RuntimeError(token)), \
                patch.object(api.app.logger, "error") as logged:
            with self.assertRaisesRegex(RuntimeError, "Telegram request failed"):
                api._telegram_call("sendMessage", {"chat_id": "1"})
        rendered_log_call = str(logged.call_args)
        self.assertNotIn(token, rendered_log_call)
        self.assertNotIn("chat_id", rendered_log_call)
        self.assertIn("sendMessage", rendered_log_call)

    def test_stale_callback_acknowledgement_is_best_effort(self):
        with patch.object(api, "_telegram_call", side_effect=RuntimeError("rejected")), \
                patch.object(api.app.logger, "warning") as logged:
            self.assertFalse(api._telegram_answer_callback("old-callback", "Expired"))
        logged.assert_called_once()

    def test_polled_update_reuses_authenticated_webhook_handler(self):
        with patch.object(api, "TELEGRAM_BOT_TOKEN", "configured"), \
                patch.object(api, "TELEGRAM_WEBHOOK_SECRET", "polling-secret"):
            self.assertTrue(api._dispatch_polled_telegram_update({"update_id": 7}))

    def test_local_polling_receiver_starts_only_once(self):
        thread = MagicMock()
        thread.is_alive.return_value = True
        with patch.object(api, "TELEGRAM_UPDATE_MODE", "polling"), \
                patch.object(api, "TELEGRAM_BOT_TOKEN", "configured"), \
                patch.object(api, "TELEGRAM_WEBHOOK_SECRET", "polling-secret"), \
                patch.object(api, "_telegram_polling_thread", None), \
                patch.object(api, "Thread", return_value=thread):
            self.assertTrue(api.start_telegram_update_receiver())
            self.assertTrue(api.start_telegram_update_receiver())
        thread.start.assert_called_once_with()

    def test_legacy_backends_do_not_ship_default_admin_passwords(self):
        for relative_path in ("len.py", "data/database.py"):
            source = (api.BASE_DIR / relative_path).read_text(encoding="utf-8")
            self.assertNotIn("admin123", source)
            self.assertNotIn("user123", source)


class ErrorAndHealthTests(unittest.TestCase):
    def setUp(self):
        authorize_inference(self)
        self.client = api.app.test_client()
        self.secret_error = RuntimeError("private-password /srv/private/model.pkl")

    def test_health_success_does_not_load_models(self):
        connection = MagicMock()
        with patch.object(api, "get_mysql_conn", return_value=connection), patch.object(api, "_ensure_models_loaded") as loader:
            response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["database"]["available"])
        self.assertIn("smoking", response.json["models"])
        loader.assert_not_called()
        connection.close.assert_called_once()
        connection.cursor.return_value.__enter__.return_value.execute.assert_called_once_with("SELECT 1")

    def test_failure_responses_do_not_leak(self):
        with patch.object(api, "get_mysql_conn", side_effect=self.secret_error), \
                patch.object(api.app.logger, "warning") as logger, \
                patch.object(api.app.logger, "exception") as traceback_logger:
            for endpoint in ["/health", "/api/ping-db", "/api/identity/driver_profile?driver_id=test"]:
                response = self.client.get(endpoint)
                self.assertGreaterEqual(response.status_code, 400)
                self.assertNotIn("private", response.get_data(as_text=True))
            self.assertTrue(logger.called)
            self.assertNotIn("private", str(logger.call_args_list))
            traceback_logger.assert_not_called()

    def test_model_loader_failure_and_http_errors(self):
        with patch.object(api, "_ensure_models_loaded", side_effect=self.secret_error), patch.object(api.app.logger, "exception") as logger:
            for endpoint in ["/api/landmark/predict_from_frame", "/api/hand/predict_from_frame"]:
                response = self.client.post(endpoint, json={"image": "invalid"})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json, {"error": "Service unavailable"})
            self.assertEqual(logger.call_count, 2)
        self.assertEqual(self.client.get("/not-a-route").status_code, 404)

    def test_socket_exception_is_sanitized(self):
        with patch.object(api, "DISABLE_PHONE_YOLO", False), patch.object(api, "_ensure_yolo_loaded", side_effect=self.secret_error), patch.object(api.app.logger, "exception"):
            client = api.socketio.test_client(api.app)
            try:
                client.emit("phone_frame", {"image": "invalid"})
                results = client.get_received()
                self.assertEqual(results[0]["name"], "phone_result")
                self.assertNotIn("private", str(results))
            finally:
                client.disconnect()


class PhoneDetectionTests(unittest.TestCase):
    def setUp(self):
        authorize_inference(self)
        self.client = api.app.test_client()
        self.encoded_image = base64.b64encode(b"test-image").decode("ascii")

    def test_disabled_or_failed_model_is_not_reported_as_no_phone(self):
        with patch.object(api, "DISABLE_PHONE_YOLO", True):
            response = self.client.post(
                "/api/phone/detect_from_frame", json={"image": self.encoded_image}
            )
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["status"], "MODEL_UNAVAILABLE")
        self.assertFalse(response.json["available"])

        with patch.object(api, "DISABLE_PHONE_YOLO", False), patch.object(
            api, "_ensure_yolo_loaded", side_effect=RuntimeError("load failed")
        ), patch.object(api.app.logger, "exception"):
            response = self.client.post(
                "/api/phone/detect_from_frame", json={"image": self.encoded_image}
            )
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["status"], "MODEL_UNAVAILABLE")
        self.assertEqual(response.json["reason"], "model_load_failed")

    def test_rest_distinguishes_no_phone_low_confidence_and_detection(self):
        detections = [
            [],
            [{"label": "phone", "x": 0.5, "y": 0.5, "w": 0.2, "h": 0.3, "prob": 0.3}],
            [{"label": "phone", "x": 0.5, "y": 0.5, "w": 0.2, "h": 0.3, "prob": 0.8}],
        ]
        fake_cv = SimpleNamespace(
            IMREAD_COLOR=1,
            imdecode=MagicMock(return_value=object()),
        )
        with patch.object(api, "DISABLE_PHONE_YOLO", False), patch.object(
            api, "_ensure_yolo_loaded"
        ), patch.object(api, "_yolo_available", return_value=True), patch.object(
            api, "cv2", fake_cv
        ), patch.object(api, "_phone_detect_boxes", side_effect=detections):
            responses = [
                self.client.post(
                    "/api/phone/detect_from_frame",
                    json={"image": self.encoded_image, "frame_id": frame_id},
                )
                for frame_id in (1, 2, 3)
            ]

        self.assertEqual(
            [response.json["status"] for response in responses],
            ["NO_PHONE", "LOW_CONFIDENCE", "PHONE_DETECTED"],
        )
        self.assertEqual([response.json["frame_id"] for response in responses], [1, 2, 3])
        self.assertTrue(all(response.json["available"] for response in responses))

    def test_socket_invalid_image_returns_structured_stream_error(self):
        with patch.object(api, "DISABLE_PHONE_YOLO", False), patch.object(
            api, "_ensure_yolo_loaded"
        ), patch.object(api, "_yolo_available", return_value=True):
            client = api.socketio.test_client(api.app)
            try:
                client.emit("phone_frame", {"image": "not-base64", "frame_id": 9})
                result = client.get_received()[0]
            finally:
                client.disconnect()
        payload = result["args"][0]
        self.assertEqual(result["name"], "phone_result")
        self.assertEqual(payload["status"], "STREAM_ERROR")
        self.assertFalse(payload["available"])
        self.assertEqual(payload["frame_id"], 9)


class SmokingUnavailableTests(unittest.TestCase):
    def setUp(self):
        authorize_inference(self)

    def test_rest_and_socket_never_fake_negative_or_load_other_models(self):
        with patch.object(api, "_ensure_smoking_model_loaded") as loader, \
                patch.object(api, "_ensure_models_loaded") as other_loader, \
                patch.object(api, "DISABLE_SMOKING_DETECT", False), \
                patch.object(api, "SMOKING_MODEL_PATH") as path, \
                patch.object(api, "smoking_model", None), \
                patch.object(api, "smoking_model_error", "model_missing"):
            path.is_file.return_value = False
            response = api.app.test_client().post("/api/smoking/predict_from_frame", json={"image": "invalid"})
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json["label"], "unavailable")
            self.assertEqual(response.json["reason"], "model_missing")
            self.assertIsNone(response.json["prob"])
            client = api.socketio.test_client(api.app)
            try:
                client.emit("smoking_frame", None)
                events = client.get_received()
                self.assertEqual(events[0]["name"], "smoking_result")
                self.assertEqual(events[0]["args"][0], response.json)
            finally:
                client.disconnect()
            self.assertEqual(loader.call_count, 2)
            other_loader.assert_not_called()

    def test_unvalidated_artifact_is_not_automatically_enabled(self):
        with patch.object(api, "SMOKING_MODEL_PATH") as path, \
                patch.object(api, "SMOKING_MODEL_MANIFEST_PATH") as manifest_path, \
                patch.object(api, "DISABLE_SMOKING_DETECT", False), \
                patch.object(api, "_database_available", return_value=True), \
                patch.object(api, "smoking_model", None), \
                patch.object(api, "smoking_model_error", "not_loaded"):
            path.is_file.return_value = True
            manifest_path.is_file.return_value = False
            response = api.app.test_client().get("/health")
            status = response.json["models"]["smoking"]
            self.assertFalse(status["enabled"])
            self.assertFalse(status["loaded"])
            self.assertEqual(status["reason"], "manifest_missing")

    def test_landmark_only_artifact_is_rejected_as_smoking_evidence(self):
        manifest = MagicMock()
        manifest.is_file.return_value = True
        manifest.read_text.return_value = (
            '{"schema_version": 1, "input_type": "face_mesh_landmarks"}'
        )
        model = MagicMock()
        model.is_file.return_value = True
        with patch.object(api, "DISABLE_SMOKING_DETECT", False), \
                patch.object(api, "SMOKING_MODEL_PATH", model), \
                patch.object(api, "SMOKING_MODEL_MANIFEST_PATH", manifest):
            valid, reason, metadata = api._smoking_manifest_status()
        self.assertFalse(valid)
        self.assertEqual(reason, "visual_evidence_required")
        self.assertIsNone(metadata)


class ModelCompatibilityTests(unittest.TestCase):
    def setUp(self):
        authorize_inference(self)

    def test_invalid_artifacts_do_not_train_or_overwrite_files(self):
        for loader, model_name in [
            (api.load_model, "model"),
            (api.load_hand_model, "hand_model"),
        ]:
            with self.subTest(loader=loader.__name__), \
                    patch.object(api, "_compat_joblib_load", side_effect=ValueError("incompatible")), \
                    patch.object(api.app.logger, "exception") as logged:
                loader()
                self.assertIsNone(getattr(api, model_name))
                logged.assert_called_once()

    def test_failed_models_are_not_reloaded_for_every_request(self):
        with patch.object(api, "_models_load_attempted", False), \
                patch.object(api, "_models_loaded", False), \
                patch.object(api, "model", None), \
                patch.object(api, "hand_model", None), \
                patch.object(api, "hand_idx_to_label", {}), \
                patch.object(api, "_ensure_face_mesh_loaded") as face, \
                patch.object(api, "load_model") as landmark, \
                patch.object(api, "load_hand_model") as hand:
            api._ensure_models_loaded()
            api._ensure_models_loaded()
            self.assertEqual(face.call_count, 2)
            landmark.assert_called_once()
            hand.assert_called_once()

    def test_unavailable_hand_model_returns_service_unavailable(self):
        with patch.object(api, "_ensure_models_loaded"), \
                patch.object(api, "_hand_classifier_load_attempted", True), \
                patch.object(api, "hand_model", None), \
                patch.object(api, "hand_idx_to_label", {}):
            client = api.app.test_client()
            for endpoint in ["/api/hand/predict", "/api/hand/predict_from_frame"]:
                response = client.post(endpoint, json={})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json, {"error": "Hand inference unavailable"})

    def test_landmark_ambiguity_is_unknown_never_safe(self):
        ambiguous_model = MagicMock()
        ambiguous_model.predict.return_value = [0]
        ambiguous_model.predict_proba.return_value = [[0.51, 0.49]]
        with patch.object(api, "_ensure_models_loaded"), \
                patch.object(api, "model", ambiguous_model), \
                patch.object(api, "idx_to_label", {0: "safe", 1: "drowsy"}):
            response = api.app.test_client().post(
                "/api/landmark/predict", json={"landmarks": [0.0, 1.0]}
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["label"], "unknown")
        self.assertEqual(response.json["reason"], "ambiguous_inference")
        self.assertTrue(response.json["available"])

    def test_unavailable_landmark_model_is_machine_readable_503(self):
        missing_path = MagicMock()
        missing_path.is_file.return_value = False
        with patch.object(api, "_ensure_models_loaded"), \
                patch.object(api, "model", None), \
                patch.object(api, "idx_to_label", {}), \
                patch.object(api, "MODEL_PATH", missing_path):
            client = api.app.test_client()
            for endpoint in ["/api/landmark/predict", "/api/landmark/predict_from_frame"]:
                response = client.post(endpoint, json={})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json["code"], "model_unavailable")
                self.assertEqual(response.json["label"], "unavailable")
                self.assertFalse(response.json["available"])
                self.assertIsNone(response.json["prob"])

    def test_torch_loader_is_restored_when_trusted_model_load_raises(self):
        def original_load(*_args, **_kwargs):
            return "original"

        fake_torch = SimpleNamespace(load=original_load)
        with patch.object(api, "ALLOW_TRUSTED_LOCAL_PT_MODELS", True), \
                patch.object(api, "PHONE_YOLO_MODEL_SHA256", "a" * 64), \
                patch.object(api, "_sha256_file", return_value="a" * 64), \
                patch.object(api, "YOLO", side_effect=RuntimeError("invalid model")), \
                patch.dict(sys.modules, {"torch": fake_torch}):
            with self.assertRaisesRegex(RuntimeError, "invalid model"):
                api._load_hash_pinned_yolo_pt(api.PHONE_YOLO_MODEL_PATH)
        self.assertIs(fake_torch.load, original_load)

    def test_unpinned_pytorch_model_is_never_deserialized(self):
        with patch.object(api, "ALLOW_TRUSTED_LOCAL_PT_MODELS", False), \
                patch.object(api, "YOLO") as yolo:
            with self.assertRaisesRegex(RuntimeError, "disabled"):
                api._load_hash_pinned_yolo_pt(api.PHONE_YOLO_MODEL_PATH)
        yolo.assert_not_called()


if __name__ == "__main__":
    unittest.main()
