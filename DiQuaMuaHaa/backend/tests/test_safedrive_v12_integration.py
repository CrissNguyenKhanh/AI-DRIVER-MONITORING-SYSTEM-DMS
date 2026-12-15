"""SafeDrive AI V12 runtime integration, Yawning preprocessing & AI Test Center tests."""

from __future__ import annotations

import base64
import io
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from data.api import api, vision
from data.auth import Principal
from data.dms.async_pipeline import get_async_pipeline
from data.dms.model_registry import get_model_registry
from data.dms.yawning_cnn import (
    YawningModel,
    inspect_blazeface_blocker,
    verify_yawning_preprocessing_pipeline,
)
from data.gaze.service import unknown as gaze_unknown


REPO_ROOT = Path(__file__).resolve().parents[3]
YAWNING_DIR = REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "yawning" / "models"


def _png_b64(size=(64, 64), color=(120, 120, 120)) -> str:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _forward_landmarks() -> list[dict]:
    # Compact FaceMesh payload with required eyes, mouth, and 6 pose points
    pts = {
        # Exact pinhole projection of FACE_MODEL_POINTS at (0,0,0) on 640x480
        1: (0.5000, 0.5000, 0.00),
        152: (0.5000, 0.7274, -0.03),
        33: (0.3794, 0.3785, -0.07),
        263: (0.6206, 0.3785, -0.07),
        61: (0.4200, 0.6067, -0.06),
        291: (0.5800, 0.6067, -0.06),
        # Left eye (33, 160, 158, 133, 153, 144)
        160: (0.40, 0.36, -0.07),
        158: (0.43, 0.36, -0.07),
        133: (0.45, 0.3785, -0.07),
        153: (0.43, 0.40, -0.07),
        144: (0.40, 0.40, -0.07),
        # Right eye (362, 385, 387, 263, 373, 380)
        362: (0.55, 0.3785, -0.07),
        385: (0.57, 0.36, -0.07),
        387: (0.60, 0.36, -0.07),
        373: (0.60, 0.40, -0.07),
        380: (0.57, 0.40, -0.07),
        # Mouth (61, 291, 13, 14, 78, 308, 82, 87, 312, 317)
        13: (0.50, 0.60, -0.06),
        14: (0.50, 0.615, -0.06),
        78: (0.43, 0.6067, -0.06),
        308: (0.57, 0.6067, -0.06),
        82: (0.47, 0.60, -0.06),
        87: (0.47, 0.615, -0.06),
        312: (0.53, 0.60, -0.06),
        317: (0.53, 0.615, -0.06),
    }
    return [{"index": idx, "x": x, "y": y, "z": z} for idx, (x, y, z) in pts.items()]


class SafeDriveV12RuntimeIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = api.app.test_client()
        self.driver = Principal(role="driver", driver_id="driver-v12", session_id="sess-v12-001")

    def test_async_gaze_worker_executes_estimate_route_and_updates_pipeline_metrics(self):
        before = get_async_pipeline().metrics()["channels"]["gaze"]["submitted"]
        with patch.object(api, "_authenticate_request", return_value=self.driver), \
             patch.object(vision.gaze_service, "infer", return_value=gaze_unknown("disabled")) as mocked:
            resp = self.client.post(
                "/api/gaze/estimate",
                json={
                    "driver_id": "driver-v12",
                    "frame_id": 101,
                    "stream_id": "v12-gaze-stream",
                    "timestamp_ms": 2000,
                    "face_count": 1,
                    "image": _png_b64((64, 64)),
                },
            )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json["frame_id"], 101)
        mocked.assert_called_once()
        after = get_async_pipeline().metrics()["channels"]["gaze"]["submitted"]
        self.assertGreater(after, before)

    def test_attention_route_runs_full_hybrid_fusion_with_session_and_shadow_context(self):
        before_count = get_model_registry().snapshot("head_pose_pnp_v1")["inference_count"]
        with patch.object(api, "_authenticate_request", return_value=self.driver):
            resp = self.client.post(
                "/api/dms/attention",
                json={
                    "stream_id": "v12-attn-stream",
                    "frame_id": 77,
                    "timestamp_ms": 5000,
                    "frame_width": 640,
                    "frame_height": 480,
                    "face_detected": True,
                    "reset": True,
                    "landmarks": _forward_landmarks(),
                    "gaze": {"valid": True, "timestamp_ms": 4950, "yaw": 0.02, "pitch": -0.01, "direction": "FORWARD", "confidence": 0.9},
                    "phone": {"status": "PHONE_DETECTED", "timestamp_ms": 4900, "confidence": 0.85, "boxes": [{"x": 0.5, "y": 0.6, "w": 0.1, "h": 0.2}]},
                    "hand": {"state": "HAND_DETECTED", "timestamp_ms": 4950, "gesture": "Open_Palm", "confidence": 0.88},
                },
            )
        self.assertEqual(resp.status_code, 200)
        fusion = resp.json["hybrid_fusion"]
        sources = {item["source"]: item for item in fusion["evidence_summary"]}
        self.assertIn("l2cs_gaze", sources)
        self.assertIn("phone_detector", sources)
        self.assertIn("hand_tracking", sources)
        self.assertEqual(sources["ear_eye_state"]["session_id"], "sess-v12-001")
        self.assertEqual(sources["ear_eye_state"]["frame_id"], 77)
        # Shadow evidence must never escalate official alert authority
        self.assertFalse(fusion["shadow_models_alert_authorized"])
        self.assertIn("PHONE_VISIBLE_SHADOW", fusion["shadow_notes"])
        after_count = get_model_registry().snapshot("head_pose_pnp_v1")["inference_count"]
        self.assertGreater(after_count, before_count)

    def test_yawning_blazeface_blocker_and_preprocessing_contract_verification(self):
        # Missing asset still fails closed
        missing = inspect_blazeface_blocker(YAWNING_DIR / "nonexistent_blazeface.tflite", "")
        self.assertFalse(missing["ready"])
        self.assertEqual(missing["reason"], "BLAZEFACE_ASSET_MISSING")
        self.assertEqual(missing["substitution_policy"], "NEVER_SUBSTITUTE_UNPROVEN_DETECTOR")

        # Recovered official Google MediaPipe Tasks blaze_face_short_range.tflite passes SHA-256 pin
        recovered = inspect_blazeface_blocker(
            YAWNING_DIR / "blaze_face_short_range.tflite",
            api.YAWNING_CNN_DETECTOR_SHA256,
        )
        self.assertTrue(recovered["ready"])
        self.assertEqual(recovered["reason"], "ok")
        self.assertEqual(recovered["provenance"], "RECOVERED_OFFICIAL_MEDIAPIPE_TASKS_V1_FLOAT16")

        model = YawningModel.load(
            YAWNING_DIR / "yawning_v1.onnx",
            YAWNING_DIR / "metadata.json",
            pinned_sha256=api.YAWNING_CNN_SHA256,
        )
        verified = verify_yawning_preprocessing_pipeline(
            Image.new("RGB", (320, 240), (130, 110, 100)),
            (60, 40, 140, 150),
            model=model,
        )
        stages = verified["stages"]
        self.assertEqual(stages["letterbox_target"], [224, 224])
        self.assertEqual(stages["tensor_shape"], [1, 3, 224, 224])
        self.assertEqual(stages["tensor_dtype"], "float32")
        self.assertTrue(stages["tensor_finite"])
        self.assertFalse(verified["alert_authorized"])
        self.assertIn(verified["prediction"]["state"], {"YAWN", "NO_YAWN"})

    def test_hand_gesture_normalizes_legacy_labels_to_canonical_contract(self):
        self.assertEqual(vision.normalize_gesture_label("open"), "Open_Palm")
        self.assertEqual(vision.normalize_gesture_label("no_sign"), "None")
        self.assertEqual(vision.normalize_gesture_label("map"), "Pointing_Up")
        with patch.object(api, "_authenticate_request", return_value=self.driver):
            # Spoofed client PARKED_DEMO without server-side /api/dms/hand/context grant is blocked
            spoofed = self.client.post(
                "/api/dms/hand/gesture",
                json={
                    "driver_id": "driver-v12",
                    "session_id": "sess-v12-hand",
                    "context": "PARKED_DEMO",
                    "timestamp_ms": 500,
                    "hand_count": 1,
                    "gesture": "open",
                    "confidence": 0.92,
                    "reset": True,
                },
            )
            self.assertEqual(spoofed.status_code, 200)
            self.assertEqual(spoofed.json["status"], "CONTEXT_BLOCKED")
            self.assertFalse(spoofed.json["server_context_verified"])

            # Grant server-side session context explicitly
            grant = self.client.post(
                "/api/dms/hand/context",
                json={
                    "driver_id": "driver-v12",
                    "session_id": "sess-v12-hand",
                    "context": "PARKED_DEMO",
                    "stationary_demo_confirmed": True,
                },
            )
            self.assertEqual(grant.status_code, 200)
            self.assertTrue(grant.json["authorized"])

            r1 = self.client.post(
                "/api/dms/hand/gesture",
                json={
                    "driver_id": "driver-v12",
                    "session_id": "sess-v12-hand",
                    "context": "PARKED_DEMO",
                    "timestamp_ms": 1000,
                    "hand_count": 1,
                    "gesture": "open",
                    "confidence": 0.92,
                    "reset": True,
                },
            )
            r2 = self.client.post(
                "/api/dms/hand/gesture",
                json={
                    "driver_id": "driver-v12",
                    "session_id": "sess-v12-hand",
                    "context": "PARKED_DEMO",
                    "timestamp_ms": 1900,
                    "hand_count": 1,
                    "gesture": "open",
                    "confidence": 0.92,
                },
            )
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(r2.json["server_context_verified"])
        self.assertEqual(r2.json["gesture"], "Open_Palm")
        self.assertEqual(r2.json["command"], "OPEN_PANEL")
        self.assertTrue(r2.json["panel_open"])
        self.assertFalse(r2.json["allow_real_vehicle_control"])

    def test_ai_test_center_probe_requires_auth_and_never_grants_alert_authority(self):
        # Unauthenticated must fail closed (401)
        unauth = self.client.post("/api/dms/test-center/probe", json={"model": "head_pose"})
        self.assertEqual(unauth.status_code, 401)

        # Driver mismatch must fail closed (403)
        with patch.object(api, "_authenticate_request", return_value=self.driver):
            mismatch = self.client.post(
                "/api/dms/test-center/probe",
                json={"model": "head_pose", "driver_id": "other-driver"},
            )
            self.assertEqual(mismatch.status_code, 403)

            # Unknown model rejected (400)
            bad = self.client.post("/api/dms/test-center/probe", json={"model": "unknown_xyz"})
            self.assertEqual(bad.status_code, 400)

            # Probe eye_state, yawning, head_pose, hand_gesture, phone, gaze (mocking heavy gaze)
            for model_key in ("eye_state", "yawning", "head_pose", "hand_gesture", "phone"):
                resp = self.client.post(
                    "/api/dms/test-center/probe",
                    json={
                        "model": model_key,
                        "mode": "fixture",
                        "driver_id": "driver-v12",
                        "baseline": {"eye_state": "OPEN", "ear": 0.31, "mouth_state": "CLOSED", "mar": 0.14},
                    },
                )
                self.assertEqual(resp.status_code, 200, model_key)
                self.assertFalse(resp.json["alert_authorized"], model_key)
                self.assertTrue(resp.json["test_mode"], model_key)
                self.assertEqual(resp.json["model_key"], model_key)
                self.assertIsNotNone(resp.json["processed_prediction"], model_key)

            with patch.object(vision.gaze_service, "infer", return_value={
                "valid": True, "status": "GAZE_OK", "reason": None,
                "yaw": 2.86, "pitch": -2.29, "gaze_vector": [0.0, 0.0, -1.0],
                "confidence": 0.85, "backend": "onnx", "inference_ms": 12.5,
            }):
                gaze_resp = self.client.post(
                    "/api/dms/test-center/probe",
                    json={"model": "gaze", "mode": "fixture", "driver_id": "driver-v12"},
                )
            self.assertEqual(gaze_resp.status_code, 200)
            self.assertFalse(gaze_resp.json["alert_authorized"])
            self.assertFalse(gaze_resp.json["processed_prediction"]["target_association_validated"])
            self.assertAlmostEqual(gaze_resp.json["processed_prediction"]["yaw_deg"], 2.86, places=1)


if __name__ == "__main__":
    unittest.main()
