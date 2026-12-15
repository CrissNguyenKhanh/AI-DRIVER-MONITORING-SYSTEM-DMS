"""Yawning V1 artifact, shadow and temporal tests; no biometric inputs."""

import base64
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

from data.api import api
from data.auth import Principal
from data.dms.yawning_cnn import (
    BlazeFaceRoi, HybridYawningEvidence, YawningContractError, YawningModel,
    _validate_metadata, crop_face, decode_yawning_frame, letterbox_rgb,
)


ARTIFACTS = Path(__file__).parents[2] / "ai_artifacts" / "yawning"


class YawningCnnTests(unittest.TestCase):
    def test_artifact_contract_and_cpu_forward(self):
        model_path = ARTIFACTS / "models" / "yawning_v1.onnx"
        metadata_path = ARTIFACTS / "models" / "metadata.json"
        model = YawningModel.load(model_path, metadata_path, pinned_sha256=api.YAWNING_CNN_SHA256)
        self.assertEqual(model.sha256, api.YAWNING_CNN_SHA256)
        result = model.predict(Image.new("RGB", (320, 240), (110, 110, 110)))
        self.assertIn(result["state"], {"YAWN", "NO_YAWN"})
        self.assertAlmostEqual(result["yawn_probability"] + result["no_yawn_probability"], 1, places=4)
        self.assertGreaterEqual(result["inference_ms"], 0)

    def test_report_counts_and_group_separation(self):
        metadata = json.loads((ARTIFACTS / "models" / "metadata.json").read_text())
        report = json.loads((ARTIFACTS / "evaluations" / "test_report.json").read_text())
        prep = json.loads((ARTIFACTS / "evaluations" / "preprocessing_report.json").read_text())
        self.assertEqual(sum(map(sum, report["confusion_matrix"])), report["test_images"])
        self.assertEqual(report["wrong_predictions"], 4)
        self.assertAlmostEqual(report["accuracy"], 342 / 346)
        self.assertEqual(metadata["evaluation"]["accuracy"], report["accuracy"])
        self.assertEqual(sum(part["images"] for part in prep["splits"].values()), prep["valid_images"])
        self.assertEqual(len(prep["manifest"]), prep["valid_images"])
        groups = {split: {item["group_id"] for item in prep["manifest"] if item["split"] == split}
                  for split in ("train", "val", "test")}
        self.assertFalse(groups["train"] & groups["val"])
        self.assertFalse(groups["train"] & groups["test"])
        self.assertFalse(groups["val"] & groups["test"])
        self.assertFalse(report["subject_independent_verified"])
        self.assertFalse(metadata["validation"]["production_ready"])

    def test_preprocessing_contract_rejects_mismatch(self):
        metadata = json.loads((ARTIFACTS / "models" / "metadata.json").read_text())
        metadata["output"]["class_to_idx"] = {"yawn": 0, "no_yawn": 1}
        with self.assertRaisesRegex(YawningContractError, "no_yawn=0"):
            _validate_metadata(metadata, api.YAWNING_CNN_SHA256)
        metadata["output"]["class_to_idx"] = {"no_yawn": 0, "yawn": 1}
        metadata["input"]["resampling"] = "BILINEAR"
        with self.assertRaisesRegex(YawningContractError, "preprocessing"):
            _validate_metadata(metadata, api.YAWNING_CNN_SHA256)

    def test_letterbox_crop_and_invalid_frame(self):
        image = Image.new("RGB", (320, 160), (255, 0, 0))
        crop = crop_face(image, (0, 0, 100, 80))
        self.assertEqual(crop.size, (120, 96))
        tensor = letterbox_rgb(image, np.zeros(3), np.ones(3))
        self.assertEqual(tensor.shape, (1, 3, 224, 224))
        self.assertEqual(tensor.dtype, np.float32)
        self.assertEqual(float(tensor[0, 0, 0, 0]), 0.0)
        with io.BytesIO() as buffer:
            image.save(buffer, format="JPEG")
            decoded = decode_yawning_frame(base64.b64encode(buffer.getvalue()).decode())
        self.assertEqual(decoded.size, image.size)
        with self.assertRaises(YawningContractError):
            decode_yawning_frame("invalid base64")

    def test_temporal_dwell_dedup_unknown_and_rearm(self):
        tracker = HybridYawningEvidence()
        cnn = {"yawn_probability": 0.95, "no_yawn_probability": 0.05}
        mouth = {"state": "MOUTH_OPEN", "mar": 0.5, "duration_seconds": 2.0}
        pose = {"reason": "ok", "confidence": 0.9}
        for at in (0.0, 0.5, 1.0):
            self.assertEqual(tracker.update(at, cnn, mouth, pose)["state"], "OPENING")
        event = tracker.update(1.5, cnn, mouth, pose)
        self.assertEqual(event["state"], "YAWN_CANDIDATE")
        self.assertEqual(event["event_count"], 1)
        self.assertFalse(event["alert_authorized"])
        self.assertEqual(tracker.update(2.0, cnn, mouth, pose)["state"], "COOLDOWN")
        self.assertEqual(tracker.update(2.5, None, mouth, pose, "MULTIPLE_FACES")["state"], "UNKNOWN")
        self.assertEqual(tracker.event_count, 1)
        self.assertEqual(tracker.update(3.0, cnn, mouth, pose)["state"], "COOLDOWN")
        closed = {"state": "CLOSED", "mar": 0.1, "duration_seconds": 0}
        self.assertEqual(tracker.update(3.5, {"yawn_probability": 0.05, "no_yawn_probability": 0.95}, closed, pose)["state"], "CLOSED")
        self.assertEqual(tracker.update(3.5, cnn, mouth, pose)["reason"], "STALE_TIMESTAMP")
        self.assertEqual(tracker.event_count, 1)

    def test_blazeface_roi_rejects_missing_and_multiple_faces(self):
        with tempfile.TemporaryDirectory() as temp:
            asset = Path(temp) / "blaze_face_short_range.tflite"
            with self.assertRaisesRegex(YawningContractError, "ASSET_MISSING"):
                BlazeFaceRoi(asset, "0" * 64)
            asset.write_bytes(b"not-a-detector")
            with self.assertRaisesRegex(YawningContractError, "SHA256_MISMATCH"):
                BlazeFaceRoi(asset, "0" * 64)
        class FakeDetection:
            def __init__(self, x):
                self.bounding_box = type("Box", (), {"origin_x": x, "origin_y": 10,
                                                      "width": 80, "height": 80})()
        class FakeDetector:
            detections = []

            def detect(self, _frame):
                return self

        detector = object.__new__(BlazeFaceRoi)
        detector._mp = type("MP", (), {"Image": lambda *_args, **_kwargs: object(),
                                       "ImageFormat": type("Format", (), {"SRGB": 1})})()
        detector._detector = FakeDetector()
        image = Image.new("RGB", (320, 240), "gray")
        self.assertEqual(detector.detect(image)[1], "NO_FACE")
        detector._detector.detections = [FakeDetection(10), FakeDetection(150)]
        self.assertEqual(detector.detect(image)[1], "MULTIPLE_FACES")
        detector._detector.detections = [FakeDetection(10)]
        face, status = detector.detect(image)
        self.assertEqual(status, "VALID")
        self.assertEqual(face.size, (106, 106))

    def test_scheduled_frame_is_held_briefly_then_expires(self):
        class FakeModel:
            version = "test"

            def __init__(self):
                self.calls = 0

            def predict(self, _image):
                self.calls += 1
                return {"state": "YAWN", "yawn_probability": 0.95,
                        "no_yawn_probability": 0.05, "confidence": 0.95,
                        "inference_ms": 1.0}

        class FakeRoi:
            def detect(self, image):
                return image, "VALID"

        with io.BytesIO() as buffer:
            Image.new("RGB", (320, 240), "gray").save(buffer, format="JPEG")
            encoded = base64.b64encode(buffer.getvalue()).decode()
        attention = {"mouth": {"state": "MOUTH_OPEN", "mar": 0.5,
                                "duration_seconds": 2.0},
                     "head_pose": {"reason": "ok", "confidence": 0.9}}
        model = FakeModel()
        api._yawning_cnn_trackers.clear()
        with patch.object(api, "YAWNING_CNN_DETECTOR_PATH", ARTIFACTS / "models" / "metadata.json"), \
             patch.object(api, "YAWNING_CNN_DETECTOR_SHA256", "0" * 64), \
             patch.object(api, "_yawning_cnn_model", model), \
             patch.object(api, "_yawning_cnn_detector", FakeRoi()):
            first = api._yawning_cnn_evidence("test", {"face_detected": True,
                "reset": True, "yawning_frame": encoded}, attention, 1.0)
            held = api._yawning_cnn_evidence("test", {"face_detected": True}, attention, 1.5)
            expired = api._yawning_cnn_evidence("test", {"face_detected": True}, attention, 2.0)
            lost = api._yawning_cnn_evidence("test", {"face_detected": False}, attention, 2.1)
        self.assertEqual(first["status"], "ACTIVE")
        self.assertEqual(held["status"], "HELD")
        self.assertEqual(held["observation_age_ms"], 500)
        self.assertEqual(expired["status"], "UNAVAILABLE")
        self.assertEqual(lost["reason"], "FACE_NOT_DETECTED")
        self.assertEqual(model.calls, 1)
        self.assertNotIn("test", api._yawning_cnn_trackers)

    def test_missing_detector_fails_closed_and_route_flag_is_additive(self):
        attention = {"attention_state": "YAWNING", "active_signals": ["YAWNING"],
                     "mouth": {"state": "YAWNING", "mar": 0.5, "duration_seconds": 2.0},
                     "head_pose": {"reason": "ok", "confidence": 0.9}}
        payload = {"stream_id": "yawn_stream_01", "timestamp_ms": 1000,
                   "frame_width": 640, "frame_height": 480, "face_detected": True,
                   "landmarks": [], "reset": True}
        with tempfile.TemporaryDirectory() as temp, \
             patch.object(api, "YAWNING_CNN_DETECTOR_PATH", Path(temp) / "absent.tflite"):
            with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a")), \
                 patch.object(api.dms_attention_registry, "analyze", return_value=attention), \
                 patch.object(api, "YAWNING_CNN_ENABLED", True):
                response = api.app.test_client().post("/api/dms/attention", json=payload)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["yawning_cnn"]["status"], "UNAVAILABLE")
        self.assertEqual(response.json["yawning_cnn"]["reason"], "BLAZEFACE_ASSET_MISSING")
        self.assertEqual(response.json["attention_state"], "YAWNING")
        self.assertEqual(response.json["active_signals"], ["YAWNING"])
        self.assertFalse(response.json["yawning_cnn"]["alert_authorized"])

    def test_flag_off_and_failed_load_leave_mar_authoritative(self):
        attention = {"attention_state": "YAWNING", "active_signals": ["YAWNING"],
                     "mouth": {"state": "YAWNING", "mar": 0.5, "duration_seconds": 2.0},
                     "head_pose": {"reason": "ok", "confidence": 0.9}}
        payload = {"stream_id": "yawn_flag_01", "timestamp_ms": 1000,
                   "frame_width": 640, "frame_height": 480, "face_detected": True,
                   "landmarks": [], "reset": True}
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a")), \
             patch.object(api.dms_attention_registry, "analyze", return_value=attention), \
             patch.object(api, "YAWNING_CNN_ENABLED", False):
            disabled = api.app.test_client().post("/api/dms/attention", json=payload)
        self.assertNotIn("yawning_cnn", disabled.json)
        with io.BytesIO() as buffer:
            Image.new("RGB", (320, 240), "gray").save(buffer, format="JPEG")
            payload["yawning_frame"] = base64.b64encode(buffer.getvalue()).decode()
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a")), \
             patch.object(api.dms_attention_registry, "analyze", return_value=attention), \
             patch.object(api, "YAWNING_CNN_ENABLED", True), \
             patch.object(api, "YAWNING_CNN_DETECTOR_PATH", ARTIFACTS / "models" / "metadata.json"), \
             patch.object(api, "YAWNING_CNN_DETECTOR_SHA256", "0" * 64), \
             patch.object(api, "_yawning_cnn_model", None), \
             patch.object(api, "_yawning_cnn_detector", None), \
             patch.object(api, "_yawning_cnn_load_failed", False), \
             patch.object(api.YawningModel, "load", side_effect=RuntimeError("synthetic load error")):
            failed = api.app.test_client().post("/api/dms/attention", json=payload)
        self.assertEqual(failed.status_code, 200)
        self.assertEqual(failed.json["yawning_cnn"]["reason"], "MODEL_UNAVAILABLE")
        self.assertEqual(failed.json["attention_state"], "YAWNING")
        self.assertEqual(failed.json["active_signals"], ["YAWNING"])


if __name__ == "__main__":
    unittest.main()
