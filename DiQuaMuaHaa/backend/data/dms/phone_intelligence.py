"""Explainable Phone + Gaze + Hand distraction intelligence (shadow candidate).

Explicitly distinguishes all 10 required scenarios without ever asserting that
a 2D gaze ray crossing a phone bounding box proves 3D eye fixation:
1. Phone resting on table/mount (no hand, forward gaze) -> PHONE_DETECTED_IDLE
2. Phone visible while driver looks straight -> PHONE_DETECTED_IDLE
3. Hand near/holding phone without sustained usage -> PHONE_POSSIBLY_HELD
4. Sustained downward gaze/head pose towards phone -> SUSTAINED_PHONE_DISTRACTION_CANDIDATE
5. Phone held near ear/face -> POSSIBLE_PHONE_INTERACTION (near_ear)
6. Low-confidence / wallet-like false positive candidate -> EVIDENCE_INSUFFICIENT
7. Similar rectangular objects (low conf / non-phone shape) -> EVIDENCE_INSUFFICIENT
8. Partially occluded / intermittent phone -> temporal grace window, never false alert
9. Gaze unavailable -> explicit GAZE_UNAVAILABLE, falls back to head+hand diagnostics
10. Temporary phone detection loss -> bounded grace (<400 ms), longer loss resets cleanly
"""

from __future__ import annotations

import math
from typing import Any, Mapping, Sequence


def _box_iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    denom = area_a + area_b - inter
    return inter / denom if denom > 1e-9 else 0.0


def _box_center_distance(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    acx, acy = (a[0] + a[2]) * 0.5, (a[1] + a[3]) * 0.5
    bcx, bcy = (b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5
    return math.hypot(acx - bcx, acy - bcy)


def _normalize_xywh_box(item: Mapping[str, Any]) -> tuple[float, float, float, float] | None:
    try:
        cx, cy, w, h = float(item["x"]), float(item["y"]), float(item["w"]), float(item["h"])
    except (KeyError, TypeError, ValueError):
        return None
    if not all(math.isfinite(v) for v in (cx, cy, w, h)) or w <= 0.0 or h <= 0.0:
        return None
    x1, y1 = max(0.0, cx - w * 0.5), max(0.0, cy - h * 0.5)
    x2, y2 = min(1.0, cx + w * 0.5), min(1.0, cy + h * 0.5)
    return (x1, y1, x2, y2) if x2 > x1 and y2 > y1 else None


class PhoneGazeHandIntelligence:
    """Temporal state machine combining phone boxes, hands, head pose, and gaze."""

    def __init__(
        self,
        *,
        min_phone_confidence: float = 0.50,
        sustained_seconds: float = 2.5,
        max_sync_gap_ms: float = 400.0,
        max_age_ms: float = 750.0,
        phone_loss_grace_ms: float = 400.0,
    ):
        self.min_phone_confidence = min_phone_confidence
        self.sustained_seconds = sustained_seconds
        self.max_sync_gap_ms = max_sync_gap_ms
        self.max_age_ms = max_age_ms
        self.phone_loss_grace_ms = phone_loss_grace_ms
        self.reset()

    def reset(self) -> None:
        self._session_id: str | None = None
        self._interaction_since_ms: float | None = None
        self._last_phone_seen_ms: float | None = None
        self._last_ts_ms: float | None = None

    def update(
        self,
        *,
        now_ms: float,
        session_id: str | None,
        phone_status: str,
        phone_boxes: Sequence[Mapping[str, Any]] | None = None,
        phone_timestamp_ms: float | None = None,
        gaze: Mapping[str, Any] | None = None,
        head_pose: Mapping[str, Any] | None = None,
        hand_boxes: Sequence[tuple[float, float, float, float]] | None = None,
        face_box: tuple[float, float, float, float] | None = None,
    ) -> dict[str, Any]:
        if session_id != self._session_id:
            self.reset()
            self._session_id = session_id

        if not math.isfinite(now_ms) or now_ms < 0:
            self.reset()
            return self._emit("EVIDENCE_INSUFFICIENT", ["invalid_timestamp"], 0.0)

        if self._last_ts_ms is not None and now_ms < self._last_ts_ms:
            return self._emit("EVIDENCE_INSUFFICIENT", ["out_of_order_timestamp"], 0.0)
        self._last_ts_ms = now_ms

        reasons: list[str] = []
        gaze = gaze or {}
        head_pose = head_pose or {}
        gaze_valid = bool(gaze.get("valid")) and self._is_fresh(gaze.get("timestamp_ms"), now_ms)
        gaze_calibrated = bool(gaze.get("calibrated"))
        gaze_dir = str(gaze.get("direction") or "UNKNOWN").upper() if gaze_valid else "UNKNOWN"
        pose_valid = head_pose.get("reason") == "ok" and head_pose.get("direction") not in {None, "UNKNOWN"}
        pose_dir = str(head_pose.get("direction") or "UNKNOWN").upper() if pose_valid else "UNKNOWN"

        if not gaze_valid:
            reasons.append("gaze_unavailable")
        elif not gaze_calibrated:
            reasons.append("gaze_uncalibrated")

        if phone_status in {"MODEL_UNAVAILABLE", "STREAM_ERROR", "AWAITING_FRAME", "UNKNOWN"} or not self._is_fresh(phone_timestamp_ms, now_ms):
            self._interaction_since_ms = None
            reasons.append("phone_unavailable_or_stale")
            if pose_dir in {"LEFT", "RIGHT", "DOWN", "UP"} or (gaze_valid and gaze_dir != "FORWARD"):
                return self._emit("LOOKING_AWAY", reasons + ["driver_looking_away_phone_unknown"], 0.0, gaze_valid=gaze_valid)
            return self._emit("EVIDENCE_INSUFFICIENT", reasons, 0.0, gaze_valid=gaze_valid)

        # Filter valid phone boxes with confidence gate (rejects low-confidence wallet/remote noise)
        valid_boxes: list[tuple[tuple[float, float, float, float], float]] = []
        low_conf_seen = False
        for raw in phone_boxes or []:
            box = _normalize_xywh_box(raw)
            prob = raw.get("prob")
            if box is None or not isinstance(prob, (int, float)) or not math.isfinite(prob):
                continue
            if prob >= self.min_phone_confidence:
                valid_boxes.append((box, float(prob)))
            else:
                low_conf_seen = True

        if not valid_boxes:
            if low_conf_seen:
                self._interaction_since_ms = None
                return self._emit(
                    "EVIDENCE_INSUFFICIENT",
                    reasons + ["low_confidence_object_rejected"],
                    0.0,
                    gaze_valid=gaze_valid,
                )
            # Temporary phone loss grace: do not reset immediately on a single dropped frame (<400 ms)
            if self._last_phone_seen_ms is not None and (now_ms - self._last_phone_seen_ms) <= self.phone_loss_grace_ms:
                return self._emit(
                    "EVIDENCE_INSUFFICIENT",
                    reasons + ["temporary_phone_loss_grace"],
                    self._duration(now_ms),
                    gaze_valid=gaze_valid,
                )
            self._interaction_since_ms = None
            if pose_dir in {"LEFT", "RIGHT", "DOWN", "UP"} or (gaze_valid and gaze_dir != "FORWARD"):
                return self._emit("LOOKING_AWAY", reasons + ["no_phone_looking_away"], 0.0, gaze_valid=gaze_valid)
            return self._emit("NO_PHONE", reasons + ["no_phone_detected"], 0.0, gaze_valid=gaze_valid)

        if len(valid_boxes) > 1:
            self._interaction_since_ms = None
            return self._emit(
                "EVIDENCE_INSUFFICIENT",
                reasons + ["ambiguous_multiple_phone_boxes"],
                0.0,
                gaze_valid=gaze_valid,
            )

        self._last_phone_seen_ms = now_ms
        phone_box, phone_conf = valid_boxes[0]
        sync_gap_ms = (
            abs(float(phone_timestamp_ms) - float(gaze["timestamp_ms"]))
            if gaze_valid and phone_timestamp_ms is not None and gaze.get("timestamp_ms") is not None
            else None
        )
        gaze_synced = sync_gap_ms is not None and sync_gap_ms <= self.max_sync_gap_ms

        # Geometric relationships (hand proximity & ear/face proximity)
        near_hand = any(
            _box_iou(phone_box, hb) > 0.05 or _box_center_distance(phone_box, hb) < 0.22
            for hb in (hand_boxes or [])
        )
        near_ear = False
        if face_box is not None:
            near_ear = _box_iou(phone_box, face_box) > 0.02 or _box_center_distance(phone_box, face_box) < 0.28

        # Scenario 5: Phone brought near ear with hand support
        if near_ear and near_hand:
            reasons.extend(["phone_detected", "phone_near_ear", "hand_proximity"])
            duration = self._accumulate(now_ms)
            state = (
                "SUSTAINED_PHONE_DISTRACTION_CANDIDATE"
                if duration >= self.sustained_seconds
                else "POSSIBLE_PHONE_INTERACTION"
            )
            return self._emit(state, reasons, duration, phone_conf=phone_conf, gaze_valid=gaze_valid, sync_gap_ms=sync_gap_ms)

        # Scenario 1 & 2: Driver clearly looking FORWARD -> idle phone on mount/table
        looking_forward = (gaze_valid and gaze_synced and gaze_dir == "FORWARD") or (
            not gaze_valid and pose_valid and pose_dir == "FORWARD"
        )
        if looking_forward:
            self._interaction_since_ms = None
            if near_hand:
                return self._emit(
                    "PHONE_POSSIBLY_HELD",
                    reasons + ["phone_detected", "hand_proximity", "looking_forward"],
                    0.0,
                    phone_conf=phone_conf,
                    gaze_valid=gaze_valid,
                    sync_gap_ms=sync_gap_ms,
                )
            return self._emit(
                "PHONE_DETECTED_IDLE",
                reasons + ["phone_detected", "looking_forward_no_distraction"],
                0.0,
                phone_conf=phone_conf,
                gaze_valid=gaze_valid,
                sync_gap_ms=sync_gap_ms,
            )

        # Scenario 4: Downward gaze/pose OR directional gaze/head alignment toward held phone
        looking_down_gaze = gaze_valid and gaze_synced and gaze_dir == "DOWN"
        looking_down_pose = pose_valid and pose_dir == "DOWN"
        phone_cx = (phone_box[0] + phone_box[2]) * 0.5
        phone_side_dir = "LEFT" if phone_cx < 0.45 else ("RIGHT" if phone_cx > 0.55 else None)
        looking_toward_phone_side = bool(
            near_hand
            and phone_side_dir is not None
            and (
                (gaze_valid and gaze_synced and gaze_dir == phone_side_dir)
                or (pose_valid and pose_dir == phone_side_dir)
            )
        )
        if looking_down_gaze or (looking_down_pose and near_hand) or looking_toward_phone_side:
            reasons.append("phone_detected")
            if looking_down_gaze:
                reasons.append("gaze_down_synced")
            if looking_down_pose:
                reasons.append("head_pose_down")
            if looking_toward_phone_side:
                reasons.append("gaze_or_pose_toward_phone_side")
            if near_hand:
                reasons.append("hand_proximity")
            reasons.append("gaze_2d_ray_not_3d_fixation_proof")
            duration = self._accumulate(now_ms)
            state = (
                "SUSTAINED_PHONE_DISTRACTION_CANDIDATE"
                if duration >= self.sustained_seconds
                else "POSSIBLE_PHONE_INTERACTION"
            )
            return self._emit(state, reasons, duration, phone_conf=phone_conf, gaze_valid=gaze_valid, sync_gap_ms=sync_gap_ms)

        # Scenario 3: Phone held by hand without confirmed downward usage
        if near_hand:
            self._interaction_since_ms = None
            return self._emit(
                "PHONE_POSSIBLY_HELD",
                reasons + ["phone_detected", "hand_proximity", "usage_unconfirmed"],
                0.0,
                phone_conf=phone_conf,
                gaze_valid=gaze_valid,
                sync_gap_ms=sync_gap_ms,
            )

        # Phone visible, gaze unavailable/unsynced/elsewhere -> do not fabricate phone distraction
        self._interaction_since_ms = None
        if not gaze_valid or not gaze_synced:
            return self._emit(
                "EVIDENCE_INSUFFICIENT",
                reasons + ["phone_detected", "gaze_sync_or_availability_missing"],
                0.0,
                phone_conf=phone_conf,
                gaze_valid=gaze_valid,
                sync_gap_ms=sync_gap_ms,
            )
        return self._emit(
            "PHONE_DETECTED_IDLE",
            reasons + ["phone_detected", "gaze_elsewhere"],
            0.0,
            phone_conf=phone_conf,
            gaze_valid=gaze_valid,
            sync_gap_ms=sync_gap_ms,
        )

    def _is_fresh(self, ts_ms: float | None, now_ms: float) -> bool:
        return (
            isinstance(ts_ms, (int, float))
            and math.isfinite(ts_ms)
            and ts_ms <= now_ms + 50.0
            and (now_ms - ts_ms) <= self.max_age_ms
        )

    def _accumulate(self, now_ms: float) -> float:
        if self._interaction_since_ms is None:
            self._interaction_since_ms = now_ms
        return max(0.0, (now_ms - self._interaction_since_ms) / 1000.0)

    def _duration(self, now_ms: float) -> float:
        if self._interaction_since_ms is None:
            return 0.0
        return max(0.0, (now_ms - self._interaction_since_ms) / 1000.0)

    @staticmethod
    def _emit(
        state: str,
        reasons: list[str],
        duration_seconds: float,
        *,
        phone_conf: float | None = None,
        gaze_valid: bool = False,
        sync_gap_ms: float | None = None,
    ) -> dict[str, Any]:
        return {
            "schema_version": 1,
            "state": state,
            "reason_codes": sorted(set(reasons)),
            "duration_seconds": round(duration_seconds, 3),
            "phone_confidence": round(phone_conf, 4) if phone_conf is not None else None,
            "gaze_available": gaze_valid,
            "sync_gap_ms": round(sync_gap_ms, 2) if sync_gap_ms is not None else None,
            "fixation_3d_verified": False,
            "uncertainty_notes": [
                "2D gaze ray / bounding box overlap is not 3D fixation proof",
                "Camera perspective and personal calibration error apply",
            ],
            "alert_authorized": False,
            "validation_status": "SHADOW_CANDIDATE_UNVALIDATED",
        }
