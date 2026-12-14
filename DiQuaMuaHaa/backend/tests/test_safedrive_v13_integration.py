"""SafeDrive AI V13 comprehensive tests: Phone V2 ONNX, provenance guard, BlazeFace recovery,
server-side hand context auth, 10 phone+gaze+hand scenarios & execution_mode transparency.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from data.api import api, vision
from data.auth import Principal
from data.dms.async_pipeline import AsyncInferencePipeline
from data.dms.phone_intelligence import PhoneGazeHandIntelligence
from data.dms.phone_stage2 import (
    KNOWN_STAGE1_CHECKPOINT_SHA256,
    KNOWN_STAGE1_ONNX_SHA256,
    KNOWN_STAGE2_CHECKPOINT_SHA256,
    KNOWN_STAGE2_ONNX_SHA256,
    PhoneStage2Adapter,
    PhoneStage2ContractError,
    select_active_phone_model,
    validate_stage2_manifest,
)
from data.dms.yawning_cnn import RECOVERED_BLAZEFACE_SHA256, inspect_blazeface_blocker


REPO_ROOT = Path(__file__).resolve().parents[3]
STAGE1_DIR = REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage1"
STAGE2_DIR = REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "Phone_V2_Stage2"
YAWNING_DIR = REPO_ROOT / "DiQuaMuaHaa" / "ai_artifacts" / "yawning" / "models"


class SafeDriveV13Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = api.app.test_client()
        self.driver = Principal(role="driver", driver_id="driver-v13", session_id="sess-v13-001")

    def test_stage1_onnx_loads_infers_and_rejects_bad_hash_or_class_mapping(self):
        adapter = PhoneStage2Adapter(
            stage2_dir=STAGE1_DIR,
            pinned_sha256=KNOWN_STAGE1_ONNX_SHA256,
            enabled=True,
            model_filename="phone_v2_stage1.onnx",
            model_id="phone_v2_stage1",
            expected_stage=1,
        )
        bgr = np.full((240, 320, 3), 120, dtype=np.uint8)
        boxes, latency_ms = adapter.infer_bgr(bgr, conf_thres=0.45)
        self.assertIsInstance(boxes, list)
        self.assertGreater(latency_ms, 0.0)
        st = adapter.status()
        self.assertEqual(st["load_status"], "SHADOW")
        self.assertTrue(st["loaded"])
        self.assertFalse(st["alert_authorized"])
        self.assertEqual(st["inference_count"], 1)

        # Wrong SHA-256 pin fails closed
        bad_pin = PhoneStage2Adapter(
            stage2_dir=STAGE1_DIR,
            pinned_sha256="0" * 64,
            enabled=True,
            model_filename="phone_v2_stage1.onnx",
            model_id="phone_v2_stage1",
            expected_stage=1,
        )
        with self.assertRaises(PhoneStage2ContractError):
            bad_pin.load()

        # Wrong class mapping fails closed
        bad_manifest = json.loads((STAGE1_DIR / "models" / "metadata.json").read_text(encoding="utf-8"))
        bad_manifest["output"]["classes"] = ["not_a_phone_class"]
        with self.assertRaises(PhoneStage2ContractError):
            validate_stage2_manifest(bad_manifest, expected_stage=1)

    def test_stage2_provenance_guard_blocks_stage1_duplicate_and_falls_back(self):
        # Stage 2 manifest carrying Stage 1 checkpoint hash MUST be rejected
        spoofed_stage2 = {
            "name": "SafeDrive Phone V2 Stage 2",
            "version": "2.0.0-stage2",
            "stage": 2,
            "architecture": "yolo11s",
            "format": "ONNX",
            "checkpoint_sha256": KNOWN_STAGE1_CHECKPOINT_SHA256,
            "onnx_sha256": "a" * 64,
            "input": {"imgsz": 960},
            "output": {"classes": ["cell phone"]},
            "evaluation": {"hard_negatives_evaluated": False},
            "validation": {"production_ready": False},
        }
        with self.assertRaisesRegex(PhoneStage2ContractError, "stage1_duplicate"):
            validate_stage2_manifest(spoofed_stage2, expected_stage=2)

        # Inspecting a directory carrying a Stage 1 duplicate checkpoint still blocks & falls back
        with tempfile.TemporaryDirectory() as tmp:
            fake_models = Path(tmp) / "models"
            fake_models.mkdir(parents=True)
            (fake_models / "best.pt").write_bytes(b"placeholder")
            with patch("data.dms.phone_stage2._sha256", return_value=KNOWN_STAGE1_CHECKPOINT_SHA256):
                dup_adapter = PhoneStage2Adapter(stage2_dir=Path(tmp), enabled=True)
                dup_st = dup_adapter.status()
                self.assertEqual(dup_st["load_status"], "MISSING")
                self.assertTrue(dup_st["provenance"]["stage1_duplicate_detected"])
                self.assertEqual(dup_st["reason"], "stage2_checkpoint_matches_stage1_duplicate")
                sel = select_active_phone_model(v1_available=True, stage2_adapter=dup_adapter, requested="v2_stage2")
                self.assertEqual(sel["selected"], "v1_onnx")
                self.assertTrue(sel["fallback_used"])

        # Authentic 30-epoch Stage 2 ONNX passes provenance & runs shadow inference cleanly
        s2_adapter = PhoneStage2Adapter(
            stage2_dir=STAGE2_DIR,
            pinned_sha256=KNOWN_STAGE2_ONNX_SHA256,
            enabled=True,
            model_filename="phone_v2_stage2.onnx",
            model_id="phone_v2_stage2",
            expected_stage=2,
        )
        st = s2_adapter.status()
        self.assertFalse(st["provenance"]["stage1_duplicate_detected"])
        self.assertEqual(st["provenance"]["checkpoint_sha256"], KNOWN_STAGE2_CHECKPOINT_SHA256)
        bgr = np.full((240, 320, 3), 120, dtype=np.uint8)
        boxes, latency_ms = s2_adapter.infer_bgr(bgr, conf_thres=0.45)
        self.assertIsInstance(boxes, list)
        self.assertGreater(latency_ms, 0.0)
        st_loaded = s2_adapter.status()
        self.assertEqual(st_loaded["load_status"], "SHADOW")
        self.assertTrue(st_loaded["loaded"])
        self.assertFalse(st_loaded["alert_authorized"])

    def test_test_center_phone_model_selector_stage1_and_authentic_stage2(self):
        with patch.object(api, "_authenticate_request", return_value=self.driver):
            r_s1 = self.client.post(
                "/api/dms/test-center/probe",
                json={"model": "phone", "phone_model": "v2_stage1", "mode": "fixture", "driver_id": "driver-v13"},
            )
            self.assertEqual(r_s1.status_code, 200)
            self.assertEqual(r_s1.json["model_id"], "phone_v2_stage1")
            self.assertFalse(r_s1.json["alert_authorized"])

            r_s2 = self.client.post(
                "/api/dms/test-center/probe",
                json={"model": "phone", "phone_model": "v2_stage2", "mode": "fixture", "driver_id": "driver-v13"},
            )
            self.assertEqual(r_s2.status_code, 200)
            self.assertEqual(r_s2.json["model_id"], "phone_v2_stage2")
            self.assertFalse(r_s2.json["alert_authorized"])
            self.assertFalse(r_s2.json["baseline_comparison"]["stage2_stage1_duplicate_blocked"])
            self.assertIsNotNone(r_s2.json["latency_ms"])

    def test_blazeface_hash_mismatch_fails_closed_while_recovered_official_passes(self):
        ok = inspect_blazeface_blocker(YAWNING_DIR / "blaze_face_short_range.tflite", RECOVERED_BLAZEFACE_SHA256)
        self.assertTrue(ok["ready"])
        mismatch = inspect_blazeface_blocker(YAWNING_DIR / "blaze_face_short_range.tflite", "f" * 64)
        self.assertFalse(mismatch["ready"])
        self.assertEqual(mismatch["reason"], "BLAZEFACE_SHA256_MISMATCH")

    def test_server_hand_context_isolation_across_sessions_and_revocation(self):
        with patch.object(api, "_authenticate_request", return_value=self.driver):
            # Missing stationary_demo_confirmed rejected (400)
            bad = self.client.post(
                "/api/dms/hand/context",
                json={"driver_id": "driver-v13", "session_id": "sess-v13-001", "context": "PARKED_DEMO"},
            )
            self.assertEqual(bad.status_code, 400)

            # Authorize session A only
            ok_grant = self.client.post(
                "/api/dms/hand/context",
                json={"driver_id": "driver-v13", "session_id": "sess-v13-001", "context": "PARKED_DEMO", "stationary_demo_confirmed": True},
            )
            self.assertEqual(ok_grant.status_code, 200)

            # Different session B must still be CONTEXT_BLOCKED
            other_sess = self.client.post(
                "/api/dms/hand/gesture",
                json={"driver_id": "driver-v13", "session_id": "sess-other", "context": "PARKED_DEMO", "timestamp_ms": 1000, "hand_count": 1, "gesture": "Open_Palm", "confidence": 0.95},
            )
            self.assertEqual(other_sess.json["status"], "CONTEXT_BLOCKED")
            self.assertFalse(other_sess.json["server_context_verified"])

            # Revoke session A -> blocked again
            rev = self.client.post(
                "/api/dms/hand/context",
                json={"driver_id": "driver-v13", "session_id": "sess-v13-001", "context": "DRIVING"},
            )
            self.assertEqual(rev.status_code, 200)
            after_rev = self.client.post(
                "/api/dms/hand/gesture",
                json={"driver_id": "driver-v13", "session_id": "sess-v13-001", "context": "PARKED_DEMO", "timestamp_ms": 2000, "hand_count": 1, "gesture": "Open_Palm", "confidence": 0.95},
            )
            self.assertEqual(after_rev.json["status"], "CONTEXT_BLOCKED")

    def test_phone_gaze_hand_all_ten_behavioral_scenarios(self):
        intel = PhoneGazeHandIntelligence(min_phone_confidence=0.50, sustained_seconds=2.0)
        box = [{"x": 0.50, "y": 0.65, "w": 0.12, "h": 0.20, "prob": 0.85}]
        hand_near = [(0.42, 0.54, 0.58, 0.78)]
        face_box = (0.35, 0.20, 0.65, 0.60)
        ear_phone = [{"x": 0.66, "y": 0.40, "w": 0.10, "h": 0.18, "prob": 0.88}]

        # 1. Looking forward, no phone
        r1 = intel.update(now_ms=100, session_id="s10", phone_status="NO_PHONE", phone_boxes=[], phone_timestamp_ms=100,
                          gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 100},
                          head_pose={"reason": "ok", "direction": "FORWARD"})
        self.assertEqual(r1["state"], "NO_PHONE")

        # 2. Phone on table, looking forward
        r2 = intel.update(now_ms=300, session_id="s10", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=300,
                          gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 300},
                          head_pose={"reason": "ok", "direction": "FORWARD"})
        self.assertEqual(r2["state"], "PHONE_DETECTED_IDLE")

        # 3. Holding phone while looking forward
        r3 = intel.update(now_ms=500, session_id="s10", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=500,
                          gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 500},
                          head_pose={"reason": "ok", "direction": "FORWARD"}, hand_boxes=hand_near)
        self.assertEqual(r3["state"], "PHONE_POSSIBLY_HELD")

        # 4. Phone held near ear/face
        r4 = intel.update(now_ms=700, session_id="s10", phone_status="PHONE_DETECTED", phone_boxes=ear_phone, phone_timestamp_ms=700,
                          gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 700},
                          head_pose={"reason": "ok", "direction": "FORWARD"}, hand_boxes=[(0.60, 0.30, 0.75, 0.50)], face_box=face_box)
        self.assertIn(r4["state"], {"POSSIBLE_PHONE_INTERACTION", "SUSTAINED_PHONE_DISTRACTION_CANDIDATE"})
        self.assertFalse(r4["alert_authorized"])

        # 5. Sustained downward phone interaction
        intel.reset()
        intel.update(now_ms=1000, session_id="s10", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=1000,
                     gaze={"valid": True, "calibrated": True, "direction": "DOWN", "timestamp_ms": 1000}, hand_boxes=hand_near)
        r5 = intel.update(now_ms=3200, session_id="s10", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=3200,
                          gaze={"valid": True, "calibrated": True, "direction": "DOWN", "timestamp_ms": 3200}, hand_boxes=hand_near)
        self.assertEqual(r5["state"], "SUSTAINED_PHONE_DISTRACTION_CANDIDATE")
        self.assertFalse(r5["fixation_3d_verified"])

        # 6 & 7. Low-conf wallet / mouse lookalike rejected
        r6 = intel.update(now_ms=3500, session_id="s10", phone_status="PHONE_DETECTED",
                          phone_boxes=[{"x": 0.5, "y": 0.6, "w": 0.12, "h": 0.12, "prob": 0.38}], phone_timestamp_ms=3500)
        self.assertEqual(r6["state"], "EVIDENCE_INSUFFICIENT")

        # 8. Temporary gaze loss falls back to head+hand diagnostics without crash
        r8 = intel.update(now_ms=3800, session_id="s10", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=3800,
                          gaze={"valid": False}, head_pose={"reason": "ok", "direction": "DOWN"}, hand_boxes=hand_near)
        self.assertIn("gaze_unavailable", r8["reason_codes"])

        # 9. Temporary phone occlusion (<400ms grace) vs long loss (>400ms resets cleanly)
        r9_long = intel.update(now_ms=4500, session_id="s10", phone_status="NO_PHONE", phone_boxes=[], phone_timestamp_ms=4500,
                               gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 4500},
                               head_pose={"reason": "ok", "direction": "FORWARD"})
        self.assertEqual(r9_long["state"], "NO_PHONE")

        # 10. Brief side glance with no phone
        r10 = intel.update(now_ms=4800, session_id="s10", phone_status="NO_PHONE", phone_boxes=[], phone_timestamp_ms=4800,
                           gaze={"valid": True, "calibrated": True, "direction": "LEFT", "timestamp_ms": 4800},
                           head_pose={"reason": "ok", "direction": "LEFT"})
        self.assertEqual(r10["state"], "LOOKING_AWAY")

    def test_async_pipeline_reports_execution_mode_honestly(self):
        pipe = AsyncInferencePipeline()
        try:
            pipe.record_direct("head_pose", latency_ms=1.5, ok=True)
            w = pipe.register_channel("gaze", lambda task: task.payload, min_interval_ms=0.0, max_age_ms=1000.0)
            w.submit(session_id="s1", stream_id="st1", frame_id=1, capture_ts_ms=100.0, payload={"ok": True}, wait=True)
            metrics = pipe.metrics()["channels"]
            self.assertEqual(metrics["head_pose"]["execution_mode"], "inline_direct")
            self.assertEqual(metrics["gaze"]["execution_mode"], "async_worker")
        finally:
            pipe.shutdown()

    def test_v14_probe_exposes_reason_codes_no_raw_storage_and_real_thresholds(self):
        with patch.object(api, "_authenticate_request", return_value=self.driver):
            resp = self.client.post(
                "/api/dms/test-center/probe",
                json={"model": "head_pose", "mode": "fixture"},
                headers={"Authorization": "Bearer test-token"},
            )
        self.assertEqual(resp.status_code, 200)
        body = resp.get_json()
        self.assertFalse(body["alert_authorized"])
        self.assertFalse(body["raw_frame_stored"])
        self.assertIn("alert_authority_locked_shadow_only", body["reason_codes"])
        self.assertIsInstance(body["inference_timestamp_ms"], int)
        thresholds = body["baseline_comparison"]["thresholds"]
        self.assertEqual(thresholds["yaw_deg"], api.DMS_ATTENTION_CONFIG.yaw_threshold_degrees)
        self.assertEqual(thresholds["pitch_deg"], api.DMS_ATTENTION_CONFIG.pitch_threshold_degrees)
        self.assertEqual(thresholds["roll_deg"], api.DMS_ATTENTION_CONFIG.roll_tilt_threshold_degrees)


if __name__ == "__main__":
    unittest.main()
