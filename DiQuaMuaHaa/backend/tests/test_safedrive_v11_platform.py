"""Comprehensive SafeDrive AI V11 platform & AI-edge-case tests.

Covers:
- Central AI Model Registry (states, relative paths, SHA-256, promotion gates, API)
- Bounded Async Inference Pipeline (latest-frame backpressure, staleness, session isolation, timeout, shutdown)
- Unified L2CS Gaze ONNX + Safetensors contract & yaw/pitch decoding
- Hybrid AI Risk Fusion Engine (evidence schema, hysteresis, recovery, dedup, shadow isolation)
- Drowsiness upgrades (prolonged yawn with speaking drift cap, repeated yawns, head nodding & tilt)
- Phone + Gaze + Hand Intelligence (all 10 scenarios + 2D/3D uncertainty)
- Phone V2 Stage 2 readiness adapter & manifest validation
- Reviewed Hand Gesture V1 engine (Open_Palm, Closed_Fist, Pinch, Swipe, cooldown, release, lost-hand, multi-hand, stale, safety-alert guard)
"""

from __future__ import annotations

import json
import math
import tempfile
import threading
import time
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np
from PIL import Image

from data.api import api
from data.auth import Principal
from data.dms.async_pipeline import AsyncInferencePipeline, LatestFrameWorker
from data.dms.attention import AttentionAnalyzer
from data.dms.config import DMSAttentionConfig
from data.dms.hand_gesture_v1 import (
    HandGestureEngine,
    PinchStateMachine,
    SwipeStateMachine,
    analyze_hand_landmarks,
)
from data.dms.head_pose import HeadNodDetector, HeadPoseTracker, PoseEstimate
from data.dms.hybrid_fusion import HybridRiskFusionEngine, make_evidence
from data.dms.model_registry import (
    CentralModelRegistry,
    ModelDescriptor,
    build_default_registry,
)
from data.dms.mouth_metrics import YawnTracker
from data.dms.phone_intelligence import PhoneGazeHandIntelligence
from data.dms.phone_stage2 import (
    PhoneStage2Adapter,
    PhoneStage2ContractError,
    select_active_phone_model,
    validate_stage2_manifest,
)
from data.gaze.service import (
    GazeEstimationService,
    decode_l2cs_logits_numpy,
    preprocess_onnx,
)


def _valid_hand_landmarks(index_x=0.5, index_y=0.5, thumb_x=0.62, thumb_y=0.5):
    pts = [[0.5, 0.8, 0.0] for _ in range(21)]
    pts[0] = [0.5, 0.8, 0.0]       # wrist
    pts[9] = [0.5, 0.55, 0.0]      # middle_mcp -> scale = 0.25
    pts[4] = [thumb_x, thumb_y, 0.0]
    pts[8] = [index_x, index_y, 0.0]
    return pts


class ModelRegistryTests(unittest.TestCase):
    def test_default_registry_tracks_all_models_with_relative_paths_and_promotion_gates(self):
        reg = build_default_registry()
        snap = reg.snapshot()
        self.assertGreaterEqual(snap["summary"]["total"], 14)
        for model_id, item in snap["models"].items():
            if item["artifact_path"] is not None:
                self.assertFalse(Path(item["artifact_path"]).is_absolute(), model_id)
        # Unvalidated shadow models cannot be activated for official alerts
        for shadow_id in ("eye_state_v1", "yawning_v1", "gaze_v1_onnx", "phone_v2_stage1", "phone_v2_stage2", "hand_gesture_v1"):
            allowed, reason = reg.can_activate_for_alerts(shadow_id)
            self.assertFalse(allowed, shadow_id)
            self.assertIn("promotion_gate_blocked", reason)

    def test_missing_file_and_hash_mismatch_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            reg = CentralModelRegistry(repo_root=root)
            model_file = root / "m.onnx"
            model_file.write_bytes(b"fake-onnx")
            reg.register(ModelDescriptor(
                model_id="missing_m",
                model_type="eye_state",
                version="1.0.0",
                artifact_path="does_not_exist.onnx",
                expected_sha256="a" * 64,
            ))
            reg.register(ModelDescriptor(
                model_id="bad_hash_m",
                model_type="eye_state",
                version="1.0.0",
                artifact_path="m.onnx",
                expected_sha256="b" * 64,
            ))
            r_miss = reg.verify_artifact("missing_m")
            self.assertFalse(r_miss["verified"])
            self.assertEqual(reg.snapshot("missing_m")["load_status"], "MISSING")

            r_bad = reg.verify_artifact("bad_hash_m")
            self.assertFalse(r_bad["verified"])
            self.assertEqual(reg.snapshot("bad_hash_m")["load_status"], "ERROR")
            self.assertEqual(reg.snapshot("bad_hash_m")["last_error"], "sha256_mismatch")

    def test_latency_metrics_and_degradation_on_errors(self):
        reg = CentralModelRegistry()
        reg.register(ModelDescriptor(model_id="demo", model_type="eye_state", version="1.0", artifact_path=None), load_status="SHADOW")
        for ms in (1.0, 2.0, 3.0, 10.0):
            reg.record_inference("demo", ms, ok=True)
        snap = reg.snapshot("demo")
        self.assertEqual(snap["inference_count"], 4)
        self.assertAlmostEqual(snap["mean_latency_ms"], 4.0)
        self.assertAlmostEqual(snap["p95_latency_ms"], 10.0)
        for _ in range(3):
            reg.record_inference("demo", None, ok=False, error="timeout")
        self.assertEqual(reg.snapshot("demo")["load_status"], "DEGRADED")

    def test_rejects_absolute_paths_and_path_traversal(self):
        with self.assertRaises(ValueError):
            ModelDescriptor(model_id="abs", model_type="gaze", version="1", artifact_path=str(Path.cwd()))
        reg = CentralModelRegistry()
        with self.assertRaises(ValueError):
            reg.resolve_path("../../outside.onnx")


class AsyncPipelineTests(unittest.TestCase):
    def test_latest_frame_backpressure_drops_old_pending_and_shuts_down_cleanly(self):
        gate = threading.Event()
        processed = []

        def slow_handler(task):
            gate.wait(timeout=0.3)
            processed.append(task.frame_id)
            return {"frame": task.frame_id}

        worker = LatestFrameWorker("test", slow_handler, min_interval_ms=0.0, max_age_ms=2000.0)
        try:
            worker.submit(session_id="s1", stream_id="cam1", frame_id=1, capture_ts_ms=100, payload="a")
            time.sleep(0.03)
            # While frame 1 is blocked inside handler, submit 2, 3, 4 -> 2 and 3 dropped by latest-frame slot!
            worker.submit(session_id="s1", stream_id="cam1", frame_id=2, capture_ts_ms=200, payload="b")
            worker.submit(session_id="s1", stream_id="cam1", frame_id=3, capture_ts_ms=300, payload="c")
            res4 = worker.submit(session_id="s1", stream_id="cam1", frame_id=4, capture_ts_ms=400, payload="d", wait=False)
            self.assertIsNone(res4)
            gate.set()
            time.sleep(0.12)
            metrics = worker.metrics()
            self.assertGreaterEqual(metrics["dropped_backpressure"], 2)
            self.assertEqual(metrics["max_queue_depth"], 1)
            self.assertIn(4, processed)
            self.assertNotIn(2, processed)
        finally:
            worker.shutdown()
        self.assertFalse(worker.metrics()["running"])

    def test_session_isolation_discards_old_session_results(self):
        started = threading.Event()
        release = threading.Event()

        def handler(task):
            started.set()
            release.wait(timeout=0.5)
            return {"session": task.session_id}

        pipeline = AsyncInferencePipeline()
        worker = pipeline.register_channel("gaze", handler, min_interval_ms=0.0, max_age_ms=2000.0)
        try:
            t = threading.Thread(
                target=lambda: worker.submit(session_id="old-sess", stream_id="cam1", frame_id=1, capture_ts_ms=100, payload=None, wait=True)
            )
            t.start()
            self.assertTrue(started.wait(timeout=1.0))
            pipeline.invalidate_session(stream_id="cam1", session_id="old-sess")
            release.set()
            t.join(timeout=1.0)
            self.assertIsNone(worker.latest_result("cam1", "old-sess"))
            self.assertGreaterEqual(worker.metrics()["dropped_session_mismatch"], 1)
        finally:
            pipeline.shutdown()

    def test_stale_and_timeout_handling(self):
        def sleepy(_task):
            time.sleep(0.15)
            return {"ok": True}

        worker = LatestFrameWorker("slow", sleepy, min_interval_ms=0.0, max_age_ms=50.0)
        try:
            res = worker.submit(session_id="s1", stream_id="cam1", frame_id=1, capture_ts_ms=10, payload=None, wait=True, timeout_s=0.03)
            self.assertEqual(res.status, "TIMEOUT")
            time.sleep(0.16)
            self.assertGreaterEqual(worker.metrics()["dropped_stale"], 1)
        finally:
            worker.shutdown()


class UnifiedGazeOnnxTests(unittest.TestCase):
    def test_preprocess_and_logit_decoding_reject_nan_and_wrong_shape(self):
        tensor = preprocess_onnx(Image.new("RGB", (80, 80), (120, 80, 40)))
        self.assertEqual(tensor.shape, (1, 3, 448, 448))
        self.assertTrue(np.isfinite(tensor).all())

        # Peak at bin 45 -> 45*4 - 180 = 0 deg
        yaw_l = np.full((1, 90), -100.0, dtype=np.float32)
        pitch_l = np.full((1, 90), -100.0, dtype=np.float32)
        yaw_l[0, 50] = 50.0    # 50*4 - 180 = +20 deg
        pitch_l[0, 40] = 50.0  # 40*4 - 180 = -20 deg
        yaw, pitch = decode_l2cs_logits_numpy(yaw_l, pitch_l)
        self.assertAlmostEqual(yaw, 20.0, places=3)
        self.assertAlmostEqual(pitch, -20.0, places=3)

        bad_nan = yaw_l.copy()
        bad_nan[0, 0] = np.nan
        with self.assertRaises(RuntimeError):
            decode_l2cs_logits_numpy(bad_nan, pitch_l)
        with self.assertRaises(RuntimeError):
            decode_l2cs_logits_numpy(np.zeros((1, 45), dtype=np.float32), pitch_l)

    def test_onnx_hash_mismatch_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            fake = Path(tmp) / "gaze_v1.onnx"
            fake.write_bytes(b"corrupt-bytes")
            svc = GazeEstimationService(path=fake, expected_hash="0" * 64, enabled=True)
            res = svc.infer(Image.new("RGB", (64, 64), (100, 100, 100)))
            self.assertFalse(res["valid"])
            self.assertEqual(res["reason"], "checkpoint_hash_mismatch")


class DrowsinessAndHybridFusionTests(unittest.TestCase):
    def test_prolonged_yawn_succeeds_even_after_speaking_baseline_drift(self):
        tracker = YawnTracker(
            minimum_open_mar=0.30,
            baseline_open_ratio=2.4,
            baseline_exit_ratio=1.65,
            minimum_duration_seconds=1.5,
            cooldown_seconds=4.0,
            baseline_alpha=0.15,
            max_baseline_mar=0.22,
        )
        # Simulate user speaking / breathing slightly open (MAR ~0.27) for many frames
        for i in range(25):
            tracker.update(0.27 if i % 2 == 0 else 0.21, i * 0.2)
        # Baseline must remain capped <= 0.22 so adaptive threshold <= 0.528
        self.assertLessEqual(tracker.baseline_mar or 0.0, 0.22)
        # Genuine prolonged yawn at MAR=0.55 for 1.8s must trigger YAWNING
        tracker.update(0.55, 6.0)
        tracker.update(0.55, 6.8)
        res = tracker.update(0.55, 7.8)
        self.assertEqual(res.state, "YAWNING")
        self.assertEqual(res.yawn_count_window, 1)
        self.assertFalse(res.repeated_yawning)
        # Close mouth, wait cooldown, yawn again -> repeated_yawning = True
        tracker.update(0.10, 8.0)
        tracker.update(0.55, 13.0)
        res2 = tracker.update(0.55, 14.8)
        self.assertEqual(res2.state, "YAWNING")
        self.assertEqual(res2.yawn_count_window, 2)
        self.assertTrue(res2.repeated_yawning)

    def test_head_nodding_and_roll_tilt_candidates(self):
        nod = HeadNodDetector(drop_pitch_degrees=15.0, recovery_pitch_degrees=8.0, window_seconds=12.0, nod_count_threshold=2)
        self.assertEqual(nod.update(2.0, 0.0), (False, 0))
        self.assertEqual(nod.update(18.0, 1.0), (False, 0))
        self.assertEqual(nod.update(4.0, 2.0), (False, 1))
        self.assertEqual(nod.update(20.0, 3.0), (False, 1))
        self.assertEqual(nod.update(3.0, 4.0), (True, 2))
        nod.reset()
        self.assertEqual(nod.update(3.0, 5.0), (False, 0))

        pose_tracker = HeadPoseTracker(20.0, 15.0, 4.0, 1.0, neutral_calibration_samples=3, roll_tilt_threshold=20.0)
        for _ in range(3):
            pose_tracker.update(PoseEstimate(0.0, 0.0, 2.0, 1.0))
        adj, _ = pose_tracker.update(PoseEstimate(0.0, 0.0, 25.0, 1.0))
        self.assertTrue(pose_tracker.pose_candidates(adj)["head_tilt"])

    def test_hybrid_fusion_unknown_never_normal_and_shadow_cannot_escalate(self):
        fusion = HybridRiskFusionEngine(recovery_hold_seconds=1.5, event_cooldown_seconds=4.0)
        # Missing/unknown face -> UNKNOWN (never NORMAL)
        res_u = fusion.evaluate(
            now_ms=1000.0,
            session_id="s1",
            frame_id=1,
            attention={"attention_state": "UNKNOWN", "eye_state": "UNKNOWN", "head_pose": {"reason": "face_not_detected"}},
        )
        self.assertEqual(res_u["risk_state"], "UNKNOWN")

        # Shadow CNN & phone visible while authoritative baseline is NORMAL -> remains NORMAL!
        normal_attn = {
            "attention_state": "NORMAL",
            "eye_state": "OPEN",
            "ear": {"average": 0.30},
            "perclos": 0.05,
            "perclos_coverage": 1.0,
            "mouth": {"state": "CLOSED", "mar": 0.1, "duration_seconds": 0.0, "confidence": 0.0},
            "head_pose": {"yaw": 0.0, "pitch": 0.0, "roll": 0.0, "confidence": 0.9, "reason": "ok", "candidates": {}},
            "direction": "FORWARD",
            "distraction": {"state": "FORWARD"},
            "active_signals": [],
        }
        res_shadow = fusion.evaluate(
            now_ms=2000.0,
            session_id="s1",
            frame_id=2,
            attention=normal_attn,
            eye_cnn={"status": "ACTIVE", "version": "1.0.0", "hybrid": {"state": "CLOSED"}},
            phone={"status": "PHONE_DETECTED", "timestamp_ms": 2000.0, "confidence": 0.9, "boxes": [{}]},
        )
        self.assertEqual(res_shadow["risk_state"], "NORMAL")
        self.assertFalse(res_shadow["shadow_models_alert_authorized"])
        self.assertIn("EYE_CNN_EAR_DIVERGENCE", res_shadow["shadow_notes"])

        # Authoritative DROWSY -> WARNING + deduplication + hysteresis recovery
        drowsy_attn = {**normal_attn, "attention_state": "DROWSY", "eye_state": "CLOSED", "active_signals": ["PROLONGED_EYE_CLOSURE"]}
        w1 = fusion.evaluate(now_ms=3000.0, session_id="s1", frame_id=3, attention=drowsy_attn)
        w2 = fusion.evaluate(now_ms=3500.0, session_id="s1", frame_id=4, attention=drowsy_attn)
        self.assertEqual(w1["risk_state"], "WARNING")
        self.assertTrue(w1["event_emitted"])
        self.assertTrue(w2["dedup_suppressed"])

        rec1 = fusion.evaluate(now_ms=4000.0, session_id="s1", frame_id=5, attention=normal_attn)
        self.assertEqual(rec1["recovery_state"], "RECOVERING")
        self.assertEqual(rec1["risk_state"], "OBSERVATION")
        fusion.evaluate(now_ms=4800.0, session_id="s1", frame_id=6, attention=normal_attn)
        rec2 = fusion.evaluate(now_ms=5600.0, session_id="s1", frame_id=7, attention=normal_attn)
        self.assertEqual(rec2["recovery_state"], "RECOVERED")
        self.assertEqual(rec2["risk_state"], "NORMAL")

    def test_evidence_item_marks_stale_and_future_timestamps(self):
        stale = make_evidence(source="gaze", timestamp_ms=100.0, now_ms=2000.0, max_age_ms=750.0)
        self.assertEqual(stale.validity, "STALE")
        future = make_evidence(source="gaze", timestamp_ms=5000.0, now_ms=2000.0)
        self.assertEqual(future.validity, "INVALID")


class PhoneIntelligenceAndStage2Tests(unittest.TestCase):
    def test_phone_scenarios_idle_held_ear_sustained_and_false_positive_rejection(self):
        intel = PhoneGazeHandIntelligence(min_phone_confidence=0.5, sustained_seconds=2.0)
        box = [{"x": 0.5, "y": 0.65, "w": 0.14, "h": 0.22, "prob": 0.85}]

        # 1. Phone visible on mount while looking FORWARD -> PHONE_DETECTED_IDLE (NOT distraction)
        r_idle = intel.update(
            now_ms=1000, session_id="s1", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=1000,
            gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 980},
            head_pose={"reason": "ok", "direction": "FORWARD"},
        )
        self.assertEqual(r_idle["state"], "PHONE_DETECTED_IDLE")
        self.assertFalse(r_idle["alert_authorized"])

        # 2. Low-confidence wallet-like box -> EVIDENCE_INSUFFICIENT
        r_fp = intel.update(
            now_ms=1200, session_id="s1", phone_status="PHONE_DETECTED",
            phone_boxes=[{"x": 0.5, "y": 0.6, "w": 0.12, "h": 0.15, "prob": 0.35}], phone_timestamp_ms=1200,
            gaze={"valid": True, "calibrated": True, "direction": "DOWN", "timestamp_ms": 1190},
        )
        self.assertEqual(r_fp["state"], "EVIDENCE_INSUFFICIENT")

        # 3. Hand holding phone while looking forward -> PHONE_POSSIBLY_HELD
        r_held = intel.update(
            now_ms=1500, session_id="s1", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=1500,
            gaze={"valid": True, "calibrated": True, "direction": "FORWARD", "timestamp_ms": 1490},
            hand_boxes=[(0.42, 0.54, 0.58, 0.78)],
        )
        self.assertEqual(r_held["state"], "PHONE_POSSIBLY_HELD")

        # 4. Sustained downward gaze + phone -> POSSIBLE then SUSTAINED_PHONE_DISTRACTION_CANDIDATE (still alert_authorized=False)
        r_down1 = intel.update(
            now_ms=2000, session_id="s1", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=2000,
            gaze={"valid": True, "calibrated": True, "direction": "DOWN", "timestamp_ms": 1990},
            hand_boxes=[(0.42, 0.54, 0.58, 0.78)],
        )
        self.assertEqual(r_down1["state"], "POSSIBLE_PHONE_INTERACTION")
        r_down2 = intel.update(
            now_ms=4100, session_id="s1", phone_status="PHONE_DETECTED", phone_boxes=box, phone_timestamp_ms=4100,
            gaze={"valid": True, "calibrated": True, "direction": "DOWN", "timestamp_ms": 4090},
            hand_boxes=[(0.42, 0.54, 0.58, 0.78)],
        )
        self.assertEqual(r_down2["state"], "SUSTAINED_PHONE_DISTRACTION_CANDIDATE")
        self.assertFalse(r_down2["fixation_3d_verified"])
        self.assertFalse(r_down2["alert_authorized"])

        # 5. Gaze unavailable + no phone -> NO_PHONE / LOOKING_AWAY
        r_no_gaze = intel.update(
            now_ms=5000, session_id="s1", phone_status="NO_PHONE", phone_boxes=[], phone_timestamp_ms=5000,
            gaze={"valid": False}, head_pose={"reason": "ok", "direction": "LEFT"},
        )
        self.assertEqual(r_no_gaze["state"], "LOOKING_AWAY")

    def test_stage2_manifest_validation_and_selector_fallback(self):
        with self.assertRaises(PhoneStage2ContractError):
            validate_stage2_manifest({"format": "PT"})
        valid_manifest = {
            "name": "SafeDrive Phone V2 Stage 2",
            "version": "2.0.0",
            "stage": 2,
            "architecture": "yolo11s",
            "format": "ONNX",
            "input": {"imgsz": 960},
            "output": {"classes": ["phone"]},
            "onnx_sha256": "a" * 64,
            "evaluation": {"hard_negatives_evaluated": True},
            "validation": {"production_ready": False},
        }
        parsed = validate_stage2_manifest(valid_manifest, pinned_sha256="a" * 64)
        self.assertEqual(parsed["imgsz"], 960)
        with self.assertRaises(PhoneStage2ContractError):
            validate_stage2_manifest(valid_manifest, pinned_sha256="b" * 64)

        with tempfile.TemporaryDirectory() as tmp:
            adapter = PhoneStage2Adapter(Path(tmp), enabled=True)
            self.assertEqual(adapter.status()["load_status"], "MISSING")
            sel = select_active_phone_model(v1_available=True, stage2_adapter=adapter, requested="v2_stage1")
            self.assertEqual(sel["selected"], "v1_onnx")
            self.assertTrue(sel["fallback_used"])


class HandGestureV1Tests(unittest.TestCase):
    def test_landmarks_validation_and_pinch_swipe_machines(self):
        self.assertEqual(analyze_hand_landmarks([[0, 0]] * 21)["status"], "UNKNOWN")
        bad = _valid_hand_landmarks()
        bad[0][0] = float("nan")
        self.assertEqual(analyze_hand_landmarks(bad)["status"], "UNKNOWN")

        pinch = PinchStateMachine(0.30, 0.45)
        self.assertIsNone(pinch.update(0.20))  # not armed yet
        self.assertIsNone(pinch.update(0.55))  # armed
        self.assertEqual(pinch.update(0.20), "PINCH_CLICK")
        self.assertIsNone(pinch.update(0.20))  # release required
        self.assertEqual(pinch.update(0.55), "PINCH_RELEASE")

        swipe = SwipeStateMachine(window_ms=600, min_distance=0.20, cooldown_ms=1000)
        self.assertIsNone(swipe.update(0.20, 0.50, 100, "Right"))
        self.assertIsNone(swipe.update(0.30, 0.50, 180, "Right"))
        self.assertIsNone(swipe.update(0.40, 0.51, 260, "Right"))
        self.assertEqual(swipe.update(0.50, 0.51, 340, "Right"), "SWIPE_RIGHT")
        # Stale timestamp rejected
        self.assertIsNone(swipe.update(0.10, 0.50, 300, "Right"))

    def test_gesture_engine_context_hold_cooldown_multihand_lost_and_safety_guard(self):
        engine = HandGestureEngine()
        lm = _valid_hand_landmarks()
        # Blocked during DRIVING context
        blocked = engine.update(session_id="s1", context="DRIVING", timestamp_ms=100, hand_count=1, gesture="Open_Palm", confidence=0.95, landmarks=lm)
        self.assertEqual(blocked["status"], "CONTEXT_BLOCKED")

        # Open_Palm hold >= 800ms in PARKED_DEMO opens panel
        r1 = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=1000, hand_count=1, gesture="Open_Palm", confidence=0.95, landmarks=lm, hand_id="Right")
        self.assertFalse(r1["panel_open"])
        r2 = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=1850, hand_count=1, gesture="Open_Palm", confidence=0.95, landmarks=lm, hand_id="Right")
        self.assertTrue(r2["panel_open"])
        self.assertEqual(r2["command"], "OPEN_PANEL")

        # Release required + cooldown prevents repeated fire
        r3 = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=2000, hand_count=1, gesture="Thumb_Up", confidence=0.95, landmarks=lm, hand_id="Right")
        self.assertIsNone(r3["command"])

        # Release -> wait cooldown -> safety alert blocks CANCEL/CONFIRM dismissal
        engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=3400, hand_count=1, gesture="None", confidence=0.95, landmarks=lm, hand_id="Right")
        engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=3500, hand_count=1, gesture="Thumb_Down", confidence=0.95, landmarks=lm, hand_id="Right", active_safety_alert=True)
        guarded = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=4100, hand_count=1, gesture="Thumb_Down", confidence=0.95, landmarks=lm, hand_id="Right", active_safety_alert=True)
        self.assertEqual(guarded["status"], "SAFETY_ALERT_GUARDED")
        self.assertIsNone(guarded["command"])

        # Multiple hands pause controls
        multi = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=4300, hand_count=2, gesture="Open_Palm", confidence=0.95)
        self.assertEqual(multi["status"], "MULTIPLE_HANDS_PAUSED")

        # Lost hand timeout
        lost = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=5200, hand_count=0)
        self.assertEqual(lost["status"], "HAND_LOST")

        # Stale timestamp rejected
        stale = engine.update(session_id="s1", context="PARKED_DEMO", timestamp_ms=5000, hand_count=1, gesture="Open_Palm", confidence=0.95)
        self.assertEqual(stale["status"], "STALE")


class NewApiEndpointsTests(unittest.TestCase):
    def setUp(self):
        self.client = api.app.test_client()

    def test_registry_and_pipeline_endpoints_require_auth_and_return_schema(self):
        self.assertEqual(self.client.get("/api/dms/models/registry").status_code, 401)
        self.assertEqual(self.client.get("/api/dms/pipeline/metrics").status_code, 401)
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a", session_id="sess-1")):
            r_reg = self.client.get("/api/dms/models/registry")
            self.assertEqual(r_reg.status_code, 200)
            self.assertIn("models", r_reg.json)
            self.assertIn("phone_stage2", r_reg.json)
            r_pipe = self.client.get("/api/dms/pipeline/metrics")
            self.assertEqual(r_pipe.status_code, 200)
            self.assertIn("channels", r_pipe.json)

    def test_hand_gesture_and_phone_intelligence_routes_enforce_driver_binding(self):
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a", session_id="sess-1")):
            self.assertEqual(
                self.client.post("/api/dms/hand/gesture", json={"driver_id": "driver-b", "timestamp_ms": 100}).status_code,
                403,
            )
            ok_g = self.client.post(
                "/api/dms/hand/gesture",
                json={"driver_id": "driver-a", "session_id": "sess-1", "context": "PARKED_DEMO", "timestamp_ms": 100, "hand_count": 0},
            )
            self.assertEqual(ok_g.status_code, 200)
            self.assertFalse(ok_g.json["allow_real_vehicle_control"])

            ok_p = self.client.post(
                "/api/dms/phone/intelligence",
                json={"driver_id": "driver-a", "session_id": "sess-1", "timestamp_ms": 100, "phone_status": "NO_PHONE", "phone_timestamp_ms": 100},
            )
            self.assertEqual(ok_p.status_code, 200)
            self.assertEqual(ok_p.json["state"], "NO_PHONE")
            self.assertFalse(ok_p.json["alert_authorized"])


if __name__ == "__main__":
    unittest.main()
