"""Candidate CNN contract and fail-closed integration checks (no private images)."""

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
from data.dms.eye_state_cnn import (
    EyeStateModel, HybridEyeEvidence, ModelContractError, crop_quality,
    decode_eye_crop, eye_boxes, letterbox_rgb,
)


def prediction(state, probability=0.95):
    return {"state": state, "closed_probability": probability if state == "CLOSED" else 1 - probability,
            "open_probability": probability if state == "OPEN" else 1 - probability,
            "inference_ms": 1.0}


class FakeSession:
    def run(self, outputs, inputs):
        assert inputs["input"].shape == (1, 3, 96, 96)
        return [np.array([[3.0, 1.0]], dtype=np.float32)]


class TestEyeStateCnn(unittest.TestCase):
    def test_rgb_letterbox_and_softmax(self):
        image = Image.new("RGB", (96, 48), (255, 0, 0))
        image.paste((0, 0, 0), (0, 0, 20, 48))
        tensor = letterbox_rgb(image, np.zeros(3), np.ones(3))
        self.assertEqual(tensor.shape, (1, 3, 96, 96))
        self.assertEqual(tensor.dtype, np.float32)
        self.assertEqual(float(tensor[0, 0, 0, 0]), 0.0)
        self.assertEqual(float(tensor[0, 0, 48, 48]), 1.0)
        model = EyeStateModel(FakeSession(), "input", "logits", np.zeros(3), np.ones(3), "0" * 64)
        result = model.predict(image)
        self.assertEqual(result["state"], "CLOSED")
        self.assertAlmostEqual(result["closed_probability"] + result["open_probability"], 1, places=4)

    def test_hash_and_label_contract_reject_before_loading(self):
        with tempfile.TemporaryDirectory() as temp:
            model = Path(temp) / "eye_state_v1.onnx"
            metadata = Path(temp) / "metadata.json"
            model.write_bytes(b"synthetic-invalid-onnx")
            contract = {
                "input": {"name": "image", "width": 96, "height": 96, "channels": 3,
                          "color": "RGB", "layout": "NCHW", "dtype": "float32",
                          "resize_mode": "aspect_ratio_pad", "resampling": "LANCZOS",
                          "padding_color": [0, 0, 0], "scale": "0_to_1",
                          "mean": [0.5] * 3, "std": [0.5] * 3},
                "output": {"name": "logits", "activation": "softmax",
                           "class_to_idx": {"open": 0, "closed": 1}},
                "sha256": "0" * 64,
            }
            metadata.write_text(json.dumps(contract))
            with self.assertRaisesRegex(ModelContractError, "Closed=0"):
                EyeStateModel.load(model, metadata, pinned_sha256="0" * 64)
            contract["output"]["class_to_idx"] = {"closed": 0, "open": 1}
            metadata.write_text(json.dumps(contract))
            with self.assertRaisesRegex(ModelContractError, "mismatch"):
                EyeStateModel.load(model, metadata, pinned_sha256="0" * 64)

    def test_hybrid_sustained_candidate_never_authorizes_alert(self):
        tracker = HybridEyeEvidence(sustained_seconds=2.0)
        closed = prediction("CLOSED")
        for at in (1.0, 1.5, 2.0, 2.5, 3.0):
            result = tracker.update(at, closed, closed, "CLOSED", True)
        self.assertEqual(result["state"], "CLOSED")
        self.assertTrue(result["candidate_sustained"])
        self.assertFalse(result["alert_authorized"])
        self.assertEqual(tracker.update(3.1, closed, prediction("OPEN"),
                                        "CLOSED", True)["state"], "UNKNOWN")
        self.assertFalse(tracker.update(3.2, closed, closed, "CLOSED", True)["candidate_sustained"])
        self.assertEqual(tracker.update(3.2, closed, closed, "CLOSED", True)["reason"],
                         "STALE_TIMESTAMP")

    def test_invalid_eye_boxes_and_crops_remain_unknown(self):
        self.assertEqual(eye_boxes({}, 640, 480), {"left": None, "right": None})
        with self.assertRaises(ModelContractError):
            decode_eye_crop("not base64")
        self.assertEqual(crop_quality(Image.new("RGB", (40, 20), "black")), "LOW_LIGHT")

    def test_hybrid_rejects_wink_blink_gaps_and_uncalibrated(self):
        tracker = HybridEyeEvidence()
        closed, opened = prediction("CLOSED"), prediction("OPEN")
        self.assertEqual(tracker.update(0, closed, closed, "CLOSED", False)["state"], "UNKNOWN")
        self.assertEqual(tracker.update(0.1, closed, opened, "CLOSED", True)["state"], "UNKNOWN")
        self.assertFalse(tracker.update(0.2, closed, closed, "CLOSED", True)["candidate_sustained"])
        self.assertFalse(tracker.update(0.4, opened, opened, "OPEN", True)["candidate_sustained"])
        self.assertFalse(tracker.update(1.2, closed, closed, "CLOSED", True)["candidate_sustained"])
        self.assertFalse(tracker.update(3.3, closed, closed, "CLOSED", True)["candidate_sustained"])
        self.assertEqual(tracker.update(float("nan"), closed, closed, "CLOSED", True)["state"], "UNKNOWN")

    def test_api_optional_branch_fails_closed_and_never_mutates_legacy(self):
        attention = {"eye_state": "OPEN", "eye_calibration_ready": True,
                     "attention_state": "NORMAL", "active_signals": []}
        with patch.object(api, "EYE_STATE_CNN_SHA256", ""):
            result = api._eye_cnn_evidence("stream", {"face_detected": True,
                                                    "eye_crops": {"left": "x", "right": "x"}},
                                           attention, 1.0)
        self.assertEqual(result["reason"], "SHA256_PIN_MISSING")
        self.assertEqual(attention["attention_state"], "NORMAL")
        self.assertEqual(attention["active_signals"], [])
        self.assertIsNone(result["hybrid"])


if __name__ == "__main__":
    unittest.main()
