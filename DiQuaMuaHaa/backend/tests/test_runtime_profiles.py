"""Unit & API tests for AI Runtime Profiles, concurrency guard, and Phone+Gaze side alignment."""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from data.dms.model_registry import build_default_registry
from data.dms.phone_intelligence import PhoneGazeHandIntelligence
from data.dms.runtime_profiles import (
    MAX_CONCURRENCY_WEIGHT,
    RuntimeProfileError,
    RuntimeProfileManager,
    reset_runtime_profile_manager,
)


class RuntimeProfilesUnitTests(unittest.TestCase):
    def setUp(self) -> None:
        self.registry = build_default_registry()
        self.mgr = RuntimeProfileManager()

    def test_profiles_eco_standard_advanced_demo_enforce_shadow_authority(self) -> None:
        eco = self.mgr.apply("eco", registry=self.registry)
        self.assertEqual(eco["active_profile"], "eco")
        self.assertEqual(eco["phone_detector"], "off")
        self.assertEqual(eco["concurrency_guard"]["active_weight"], 0)
        self.assertFalse(eco["alert_authority_policy"]["unvalidated_models_can_alert"])

        std = self.mgr.apply("standard", registry=self.registry)
        self.assertEqual(std["active_profile"], "standard")
        self.assertEqual(std["phone_detector"], "v1_onnx")
        self.assertTrue(std["models"]["phone_yolo_v1_onnx"])
        self.assertTrue(std["models"]["hand_gesture_v1"])
        self.assertFalse(std["models"]["gaze_v1_onnx"])

        adv = self.mgr.apply("advanced_demo", registry=self.registry)
        self.assertEqual(adv["active_profile"], "advanced_demo")
        self.assertTrue(adv["models"]["eye_state_v1"])
        self.assertTrue(adv["models"]["yawning_v1"])
        self.assertTrue(adv["models"]["gaze_v1_onnx"])
        self.assertTrue(adv["models"]["hand_gesture_v1"])
        self.assertTrue(adv["models"]["phone_yolo_v1_onnx"])
        self.assertLessEqual(adv["concurrency_guard"]["active_weight"], MAX_CONCURRENCY_WEIGHT)
        self.assertEqual(adv["schedule"]["l2cs_max_fps"], 2)
        for mid in ("eye_state_v1", "yawning_v1", "gaze_v1_onnx", "hand_gesture_v1", "phone_yolo_v1_onnx"):
            self.assertFalse(adv["model_evidence"][mid]["authoritative_for_alerts"])

    def test_custom_mode_blocks_uncontrolled_heavy_concurrency(self) -> None:
        with self.assertRaises(RuntimeProfileError) as ctx:
            self.mgr.apply(
                "custom",
                models={
                    "eye_state_v1": True,
                    "yawning_v1": True,
                    "gaze_v1_onnx": True,
                    "hand_gesture_v1": True,
                },
                phone_detector="v2_stage2",
                registry=self.registry,
                phone_stage2_status={"artifact_present": True, "provenance": {"stage1_duplicate_detected": False}},
            )
        self.assertEqual(ctx.exception.code, "concurrency_guard_exceeded")

    def test_custom_mode_blocks_stage2_when_provenance_fails(self) -> None:
        with self.assertRaises(RuntimeProfileError) as ctx:
            self.mgr.apply(
                "custom",
                models={"eye_state_v1": False, "yawning_v1": False, "gaze_v1_onnx": False, "hand_gesture_v1": False},
                phone_detector="v2_stage2",
                registry=self.registry,
                phone_stage2_status={"artifact_present": True, "provenance": {"stage1_duplicate_detected": True}},
            )
        self.assertEqual(ctx.exception.code, "phone_stage2_provenance_blocked")

    def test_custom_mode_allows_verified_stage2_within_budget_and_tracks_real_counters(self) -> None:
        snap0 = self.mgr.apply(
            "custom",
            models={"eye_state_v1": True, "yawning_v1": False, "gaze_v1_onnx": True, "hand_gesture_v1": False},
            phone_detector="v2_stage2",
            registry=self.registry,
            phone_stage2_status={"artifact_present": True, "provenance": {"stage1_duplicate_detected": False}},
        )
        self.assertEqual(snap0["phone_detector"], "v2_stage2")
        self.assertEqual(snap0["schedule"]["l2cs_max_fps"], 1)
        self.assertEqual(snap0["model_evidence"]["phone_v2_stage2"]["runs_since_switch"], 0)

        # Counters only increment when genuine inference is recorded in CentralModelRegistry.
        self.registry.record_inference("phone_v2_stage2", 312.5, ok=True)
        self.registry.record_inference("eye_state_v1", 4.2, ok=True)
        snap1 = self.mgr.snapshot(registry=self.registry)
        self.assertEqual(snap1["model_evidence"]["phone_v2_stage2"]["runs_since_switch"], 1)
        self.assertEqual(snap1["model_evidence"]["eye_state_v1"]["runs_since_switch"], 1)
        self.assertEqual(snap1["model_evidence"]["yawning_v1"]["runs_since_switch"], 0)

    def test_phone_intelligence_side_held_phone_candidate_never_authorizes_alert(self) -> None:
        intel = PhoneGazeHandIntelligence(min_phone_confidence=0.5, sustained_seconds=2.5)
        box = [{"x": 0.25, "y": 0.50, "w": 0.16, "h": 0.28, "prob": 0.88}]
        hand_boxes = [(0.16, 0.40, 0.34, 0.68)]
        gaze = {"valid": True, "calibrated": True, "direction": "LEFT", "timestamp_ms": 1000.0}
        pose = {"reason": "ok", "direction": "LEFT", "pitch": -4.0, "yaw": -22.0}

        r1 = intel.update(
            now_ms=1000.0,
            session_id="s1",
            phone_status="PHONE_DETECTED",
            phone_boxes=box,
            phone_timestamp_ms=950.0,
            gaze=gaze,
            head_pose=pose,
            hand_boxes=hand_boxes,
        )
        self.assertEqual(r1["state"], "POSSIBLE_PHONE_INTERACTION")
        self.assertIn("gaze_or_pose_toward_phone_side", r1["reason_codes"])
        self.assertFalse(r1["alert_authorized"])

        r2 = intel.update(
            now_ms=3600.0,
            session_id="s1",
            phone_status="PHONE_DETECTED",
            phone_boxes=box,
            phone_timestamp_ms=3550.0,
            gaze={**gaze, "timestamp_ms": 3600.0},
            head_pose=pose,
            hand_boxes=hand_boxes,
        )
        self.assertEqual(r2["state"], "SUSTAINED_PHONE_DISTRACTION_CANDIDATE")
        self.assertFalse(r2["alert_authorized"])


class RuntimeProfilesApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        from data.api import api as api_module

        cls.api = api_module
        cls.client = api_module.app.test_client()

    def tearDown(self) -> None:
        reset_runtime_profile_manager()

    def test_runtime_profile_requires_auth_and_switches_cleanly(self) -> None:
        unauth = self.client.get("/api/dms/runtime-profile")
        self.assertEqual(unauth.status_code, 401)

        principal = self.api.Principal(role="driver", driver_id="Driver_001", session_id="sess-rp-1")
        with patch.object(self.api, "_authenticate_request", return_value=principal):
            res_get = self.client.get("/api/dms/runtime-profile")
            self.assertEqual(res_get.status_code, 200)
            data = res_get.get_json()
            self.assertEqual(data["active_profile"], "standard")
            self.assertEqual(len(data["profiles"]), 4)

            res_post = self.client.post(
                "/api/dms/runtime-profile",
                json={"profile": "advanced_demo"},
            )
            self.assertEqual(res_post.status_code, 200)
            adv = res_post.get_json()
            self.assertEqual(adv["active_profile"], "advanced_demo")
            self.assertTrue(adv["models"]["eye_state_v1"])
            self.assertTrue(adv["models"]["yawning_v1"])
            self.assertTrue(adv["models"]["gaze_v1_onnx"])

            res_bad = self.client.post(
                "/api/dms/runtime-profile",
                json={"profile": "does_not_exist"},
            )
            self.assertEqual(res_bad.status_code, 400)


if __name__ == "__main__":
    unittest.main()
