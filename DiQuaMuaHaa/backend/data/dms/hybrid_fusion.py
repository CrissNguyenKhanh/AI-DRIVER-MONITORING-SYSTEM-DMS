"""Explainable Hybrid AI Risk Fusion Engine with unified evidence schema.

Design guarantees:
- Unified EvidenceItem schema distinguishing VALID, INVALID, UNKNOWN, STALE, UNAVAILABLE.
- Explainable risk state machine: NORMAL, OBSERVATION, CAUTION, WARNING, CRITICAL, UNKNOWN.
- Hysteresis, temporal confirmation, explicit recovery, and event deduplication.
- Never maps UNKNOWN or model failure into NORMAL.
- Shadow-only evidence (unvalidated CNN/gaze/phone candidates) is surfaced in
  diagnostics and divergence logs but NEVER escalates official alert authority.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Mapping


EVIDENCE_VALIDITIES = frozenset({"VALID", "INVALID", "UNKNOWN", "STALE", "UNAVAILABLE"})
RISK_STATES = ("NORMAL", "OBSERVATION", "CAUTION", "WARNING", "CRITICAL", "UNKNOWN")
RISK_ORDER = {
    "NORMAL": 0,
    "OBSERVATION": 1,
    "CAUTION": 2,
    "WARNING": 3,
    "CRITICAL": 4,
    "UNKNOWN": -1,
}


@dataclass(frozen=True)
class EvidenceItem:
    source: str
    timestamp_ms: float | None
    frame_id: int | None
    session_id: str | None
    confidence: float | None
    validity: str
    freshness_ms: float | None
    reason_code: str
    model_version: str
    value: Any = None
    shadow_only: bool = False

    def __post_init__(self) -> None:
        if self.validity not in EVIDENCE_VALIDITIES:
            raise ValueError(f"invalid evidence validity: {self.validity}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "source": self.source,
            "timestamp_ms": self.timestamp_ms,
            "frame_id": self.frame_id,
            "session_id": self.session_id,
            "confidence": round(self.confidence, 4) if isinstance(self.confidence, (int, float)) and math.isfinite(self.confidence) else None,
            "validity": self.validity,
            "freshness_ms": round(self.freshness_ms, 2) if isinstance(self.freshness_ms, (int, float)) and math.isfinite(self.freshness_ms) else None,
            "reason_code": self.reason_code,
            "model_version": self.model_version,
            "value": self.value,
            "shadow_only": self.shadow_only,
        }


def make_evidence(
    *,
    source: str,
    timestamp_ms: float | None,
    now_ms: float,
    frame_id: int | None = None,
    session_id: str | None = None,
    confidence: float | None = None,
    validity: str = "VALID",
    max_age_ms: float = 750.0,
    reason_code: str = "ok",
    model_version: str = "baseline",
    value: Any = None,
    shadow_only: bool = False,
) -> EvidenceItem:
    freshness: float | None = None
    effective_validity = validity
    effective_reason = reason_code
    if timestamp_ms is None or not math.isfinite(timestamp_ms) or timestamp_ms < 0:
        if effective_validity == "VALID":
            effective_validity = "INVALID"
            effective_reason = "invalid_timestamp"
    else:
        freshness = now_ms - timestamp_ms
        if freshness < -50.0:
            effective_validity = "INVALID"
            effective_reason = "future_timestamp"
        elif freshness > max_age_ms and effective_validity == "VALID":
            effective_validity = "STALE"
            effective_reason = "stale_observation"
        else:
            freshness = max(0.0, freshness)
    if confidence is not None and (not isinstance(confidence, (int, float)) or not math.isfinite(confidence)):
        effective_validity = "INVALID"
        effective_reason = "non_finite_confidence"
        confidence = None
    return EvidenceItem(
        source=source,
        timestamp_ms=timestamp_ms,
        frame_id=frame_id,
        session_id=session_id,
        confidence=float(confidence) if confidence is not None else None,
        validity=effective_validity,
        freshness_ms=freshness,
        reason_code=effective_reason,
        model_version=model_version,
        value=value,
        shadow_only=shadow_only,
    )


class HybridRiskFusionEngine:
    """Explainable multi-signal risk state machine with hysteresis, recovery & dedup."""

    def __init__(
        self,
        *,
        recovery_hold_seconds: float = 1.5,
        event_cooldown_seconds: float = 4.0,
        max_sample_gap_seconds: float = 1.0,
    ):
        self.recovery_hold_seconds = recovery_hold_seconds
        self.event_cooldown_seconds = event_cooldown_seconds
        self.max_sample_gap_seconds = max_sample_gap_seconds
        self.reset()

    def reset(self) -> None:
        self._state = "UNKNOWN"
        self._last_ts_ms: float | None = None
        self._normal_since_ms: float | None = None
        self._active_event_key: str | None = None
        self._last_event_emitted_ms: dict[str, float] = {}
        self._event_sequence = 0
        self._was_at_risk = False

    def evaluate(
        self,
        *,
        now_ms: float,
        session_id: str | None,
        frame_id: int | None,
        attention: Mapping[str, Any],
        eye_cnn: Mapping[str, Any] | None = None,
        yawning_cnn: Mapping[str, Any] | None = None,
        gaze: Mapping[str, Any] | None = None,
        phone: Mapping[str, Any] | None = None,
        hand: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        if not math.isfinite(now_ms) or now_ms < 0:
            self.reset()
            return self._output(
                state="UNKNOWN",
                reason_codes=["INVALID_TIMESTAMP"],
                evidence=[],
                shadow_notes=[],
                recovery="NONE",
                event_emitted=False,
                event_id=None,
                dedup_suppressed=False,
            )

        if self._last_ts_ms is not None and (now_ms - self._last_ts_ms) > self.max_sample_gap_seconds * 1000.0:
            self._normal_since_ms = None
        self._last_ts_ms = now_ms

        evidence: list[EvidenceItem] = []
        shadow_notes: list[str] = []

        # 1. Core authoritative evidence from attention analyzer
        eye_state = attention.get("eye_state", "UNKNOWN")
        ear_avg = (attention.get("ear") or {}).get("average")
        evidence.append(
            make_evidence(
                source="ear_eye_state",
                timestamp_ms=now_ms,
                now_ms=now_ms,
                frame_id=frame_id,
                session_id=session_id,
                confidence=1.0 if eye_state != "UNKNOWN" else 0.0,
                validity="VALID" if eye_state != "UNKNOWN" else "UNKNOWN",
                reason_code="ok" if eye_state != "UNKNOWN" else str(attention.get("reason") or "eye_unavailable"),
                model_version="ear_adaptive_v2",
                value={"eye_state": eye_state, "ear": ear_avg},
                shadow_only=False,
            )
        )

        perclos_val = attention.get("perclos")
        evidence.append(
            make_evidence(
                source="perclos",
                timestamp_ms=now_ms,
                now_ms=now_ms,
                frame_id=frame_id,
                session_id=session_id,
                confidence=attention.get("perclos_coverage"),
                validity="VALID" if perclos_val is not None else "UNKNOWN",
                reason_code="ok" if perclos_val is not None else "insufficient_observation_coverage",
                model_version="timestamp_perclos_v2",
                value=perclos_val,
                shadow_only=False,
            )
        )

        mouth = attention.get("mouth") or {}
        mouth_state = mouth.get("state", "UNKNOWN")
        evidence.append(
            make_evidence(
                source="mar_yawn",
                timestamp_ms=now_ms,
                now_ms=now_ms,
                frame_id=frame_id,
                session_id=session_id,
                confidence=mouth.get("confidence"),
                validity="VALID" if mouth_state != "UNKNOWN" else "UNKNOWN",
                reason_code="ok" if mouth_state != "UNKNOWN" else "mouth_unavailable",
                model_version="mar_yawn_v2",
                value={
                    "state": mouth_state,
                    "mar": mouth.get("mar"),
                    "duration_seconds": mouth.get("duration_seconds"),
                    "yawn_count_window": mouth.get("yawn_count_window", 0),
                },
                shadow_only=False,
            )
        )

        pose = attention.get("head_pose") or {}
        pose_ok = pose.get("reason") == "ok" and pose.get("yaw") is not None
        pose_candidates = pose.get("candidates") or {}
        evidence.append(
            make_evidence(
                source="head_pose_pnp",
                timestamp_ms=now_ms,
                now_ms=now_ms,
                frame_id=frame_id,
                session_id=session_id,
                confidence=pose.get("confidence"),
                validity="VALID" if pose_ok else "UNKNOWN",
                reason_code="ok" if pose_ok else str(pose.get("reason") or "pose_unavailable"),
                model_version="head_pose_pnp_v1",
                value={
                    "direction": attention.get("direction", "UNKNOWN"),
                    "yaw": pose.get("yaw"),
                    "pitch": pose.get("pitch"),
                    "roll": pose.get("roll"),
                    "candidates": pose_candidates,
                },
                shadow_only=False,
            )
        )

        # 2. Shadow-only optional evidence (NEVER escalates official alert authority)
        if eye_cnn is not None:
            cnn_status = eye_cnn.get("status", "UNAVAILABLE")
            hybrid_eye = eye_cnn.get("hybrid") or {}
            evidence.append(
                make_evidence(
                    source="eye_state_cnn",
                    timestamp_ms=now_ms,
                    now_ms=now_ms,
                    frame_id=frame_id,
                    session_id=session_id,
                    confidence=None,
                    validity="VALID" if cnn_status == "ACTIVE" else "UNAVAILABLE",
                    reason_code=str(eye_cnn.get("reason") or cnn_status.lower()),
                    model_version=str(eye_cnn.get("version") or "eye_state_v1"),
                    value=hybrid_eye.get("state", "UNKNOWN"),
                    shadow_only=True,
                )
            )
            if hybrid_eye.get("state") in {"OPEN", "CLOSED"} and eye_state in {"OPEN", "CLOSED"} and hybrid_eye["state"] != eye_state:
                shadow_notes.append("EYE_CNN_EAR_DIVERGENCE")

        if yawning_cnn is not None:
            y_status = yawning_cnn.get("status", "UNAVAILABLE")
            y_hybrid = yawning_cnn.get("hybrid") or {}
            evidence.append(
                make_evidence(
                    source="yawning_cnn",
                    timestamp_ms=now_ms,
                    now_ms=now_ms,
                    frame_id=frame_id,
                    session_id=session_id,
                    confidence=(yawning_cnn.get("cnn") or {}).get("confidence"),
                    validity="VALID" if y_status == "ACTIVE" else "UNAVAILABLE",
                    reason_code=str(yawning_cnn.get("reason") or y_status.lower()),
                    model_version=str(yawning_cnn.get("version") or "yawning_v1"),
                    value=y_hybrid.get("state", "UNKNOWN"),
                    shadow_only=True,
                )
            )
            if y_hybrid.get("state") == "YAWN_CANDIDATE":
                shadow_notes.append("YAWNING_CNN_SHADOW_CANDIDATE")

        if gaze is not None:
            g_valid = bool(gaze.get("valid"))
            g_ts = gaze.get("timestamp_ms") if gaze.get("timestamp_ms") is not None else now_ms
            evidence.append(
                make_evidence(
                    source="l2cs_gaze",
                    timestamp_ms=g_ts,
                    now_ms=now_ms,
                    frame_id=frame_id,
                    session_id=session_id,
                    confidence=gaze.get("confidence"),
                    validity="VALID" if g_valid else "UNAVAILABLE",
                    reason_code=str(gaze.get("reason") or "gaze_unavailable"),
                    model_version=str(gaze.get("model") or "gaze_v1"),
                    value={"yaw": gaze.get("yaw"), "pitch": gaze.get("pitch"), "direction": gaze.get("direction")},
                    shadow_only=True,
                )
            )

        if phone is not None:
            p_status = phone.get("status", "UNAVAILABLE")
            p_ts = phone.get("timestamp_ms") if phone.get("timestamp_ms") is not None else now_ms
            evidence.append(
                make_evidence(
                    source="phone_detector",
                    timestamp_ms=p_ts,
                    now_ms=now_ms,
                    frame_id=frame_id,
                    session_id=session_id,
                    confidence=phone.get("confidence"),
                    validity="VALID" if p_status in {"PHONE_DETECTED", "NO_PHONE"} else "UNAVAILABLE",
                    reason_code=str(phone.get("reason") or p_status.lower()),
                    model_version=str(phone.get("model_version") or "phone_yolo_v1_onnx"),
                    value={"status": p_status, "box_count": len(phone.get("boxes") or [])},
                    shadow_only=True,
                )
            )
            if p_status == "PHONE_DETECTED":
                shadow_notes.append("PHONE_VISIBLE_SHADOW")

        if hand is not None:
            h_state = hand.get("state", "UNAVAILABLE")
            evidence.append(
                make_evidence(
                    source="hand_tracking",
                    timestamp_ms=hand.get("timestamp_ms", now_ms),
                    now_ms=now_ms,
                    frame_id=frame_id,
                    session_id=session_id,
                    confidence=hand.get("confidence"),
                    validity="VALID" if h_state in {"HAND_DETECTED", "NO_HANDS"} else "UNAVAILABLE",
                    reason_code=str(hand.get("reason") or h_state.lower()),
                    model_version=str(hand.get("model_version") or "hand_gesture_v1"),
                    value={"state": h_state, "gesture": hand.get("gesture")},
                    shadow_only=True,
                )
            )

        # 3. Determine target risk state strictly from authoritative valid evidence
        active_signals = list(attention.get("active_signals") or [])
        attn_state = attention.get("attention_state", "UNKNOWN")
        repeated_yawn = bool(mouth.get("repeated_yawning"))
        head_nodding = bool(pose_candidates.get("head_nodding"))
        head_tilt = bool(pose_candidates.get("head_tilt"))
        short_glance = (attention.get("distraction") or {}).get("state") == "SHORT_GLANCE"
        mouth_opening = mouth_state == "MOUTH_OPEN"

        reason_codes: list[str] = list(active_signals)
        if repeated_yawn:
            reason_codes.append("REPEATED_YAWNING")
        if head_nodding:
            reason_codes.append("HEAD_NODDING_CANDIDATE")
        if head_tilt:
            reason_codes.append("HEAD_TILT_CANDIDATE")

        if attn_state == "HIGH_RISK" or (
            "PROLONGED_EYE_CLOSURE" in active_signals and ("DISTRACTED" in active_signals or head_nodding)
        ):
            raw_state = "CRITICAL"
        elif attn_state in {"DROWSY", "YAWNING", "DISTRACTED"} or (repeated_yawn and head_nodding):
            raw_state = "WARNING"
        elif attn_state == "UNKNOWN" or eye_state == "UNKNOWN" or not pose_ok:
            raw_state = "UNKNOWN"
            reason_codes.append(str(attention.get("reason") or "CORE_OBSERVATION_UNAVAILABLE"))
        elif head_nodding or repeated_yawn or head_tilt or eye_state == "PARTIAL":
            raw_state = "CAUTION"
        elif short_glance or mouth_opening:
            raw_state = "OBSERVATION"
            if short_glance:
                reason_codes.append("SHORT_GLANCE")
            if mouth_opening:
                reason_codes.append("MOUTH_OPENING")
        else:
            raw_state = "NORMAL"

        # 4. Hysteresis & explicit recovery transition
        recovery = "NONE"
        if raw_state in {"WARNING", "CRITICAL"}:
            self._state = raw_state
            self._normal_since_ms = None
            self._was_at_risk = True
        elif raw_state == "UNKNOWN":
            self._state = "UNKNOWN"
            self._normal_since_ms = None
            if self._was_at_risk:
                recovery = "AWAITING_CLEAR_EVIDENCE"
        elif raw_state == "NORMAL":
            if self._was_at_risk:
                if self._normal_since_ms is None:
                    self._normal_since_ms = now_ms
                held_s = (now_ms - self._normal_since_ms) / 1000.0
                if held_s >= self.recovery_hold_seconds:
                    self._state = "NORMAL"
                    self._was_at_risk = False
                    self._active_event_key = None
                    recovery = "RECOVERED"
                else:
                    # Hysteresis holds OBSERVATION until sustained alert recovery passes.
                    self._state = "OBSERVATION"
                    recovery = "RECOVERING"
            else:
                self._state = "NORMAL"
                self._normal_since_ms = None
        else:
            self._normal_since_ms = None
            self._state = raw_state
            if raw_state == "CAUTION":
                self._was_at_risk = True

        # 5. Event deduplication for WARNING / CRITICAL transitions
        event_emitted = False
        event_id: str | None = None
        dedup_suppressed = False
        if self._state in {"WARNING", "CRITICAL"}:
            event_key = f"{self._state}:{','.join(sorted(set(reason_codes)))}"
            last_emitted = self._last_event_emitted_ms.get(event_key, -math.inf)
            if self._active_event_key == event_key or (now_ms - last_emitted) < self.event_cooldown_seconds * 1000.0:
                dedup_suppressed = True
            else:
                self._event_sequence += 1
                event_id = f"evt-{self._event_sequence}"
                self._active_event_key = event_key
                self._last_event_emitted_ms[event_key] = now_ms
                event_emitted = True
        elif self._state == "NORMAL":
            self._active_event_key = None

        return self._output(
            state=self._state,
            reason_codes=sorted(set(reason_codes)),
            evidence=evidence,
            shadow_notes=shadow_notes,
            recovery=recovery,
            event_emitted=event_emitted,
            event_id=event_id,
            dedup_suppressed=dedup_suppressed,
        )

    @staticmethod
    def _output(
        *,
        state: str,
        reason_codes: list[str],
        evidence: list[EvidenceItem],
        shadow_notes: list[str],
        recovery: str,
        event_emitted: bool,
        event_id: str | None,
        dedup_suppressed: bool,
    ) -> dict[str, Any]:
        return {
            "schema_version": 1,
            "risk_state": state,
            "reason_codes": reason_codes,
            "evidence_summary": [item.to_dict() for item in evidence],
            "model_versions": {item.source: item.model_version for item in evidence},
            "shadow_notes": shadow_notes,
            "recovery_state": recovery,
            "event_emitted": event_emitted,
            "event_id": event_id,
            "dedup_suppressed": dedup_suppressed,
            "authoritative_alert_source": "EAR_MAR_PNP_BASELINE",
            "shadow_models_alert_authorized": False,
        }
