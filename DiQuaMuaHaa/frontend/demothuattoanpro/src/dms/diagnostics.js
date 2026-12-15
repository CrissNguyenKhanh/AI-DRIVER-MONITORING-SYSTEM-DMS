const number = value => Number.isFinite(value) ? value : null;
const boolean = value => typeof value === "boolean" ? value : null;
const known = (value, values) => values.includes(value) ? value : "UNAVAILABLE";
const SIGNALS = ["PROLONGED_EYE_CLOSURE", "SUSTAINED_PARTIAL_CLOSURE", "HIGH_PERCLOS", "YAWNING", "DISTRACTED"];
const REASONS = ["ok", "camera_inactive", "video_not_ready", "initializing", "initialization_failed", "no_face",
  "landmarks_stale", "landmark_count", "multiple_faces", "landmarks_invalid", "face_out_of_frame",
  "face_geometry_insufficient", "inference_failed", "confidence_low", "estimate_unavailable", "face_too_small",
  "landmarks_missing", "landmarks_out_of_bounds", "face_not_detected", "solvepnp_failed", "translation_invalid", "solver_exception",
  "angles_invalid", "implausible_rotation", "reprojection_error_high", "unavailable"];

/** Explicit scalar allowlist. Never spread a backend payload into diagnostic exports. */
export function diagnosticSnapshot({ face = {}, observation = {}, processedFps, metrics = {}, phone = {},
  gaze = {}, phoneAttention = {}, socketConnected, modelHealth = {}, pendingAlerts, nowMs }) {
  const models = {};
  for (const key of ["landmark", "hand", "phone"]) {
    const value = modelHealth?.models?.[key];
    models[key] = value ? { enabled: boolean(value.enabled), loaded: boolean(value.loaded),
      artifact_present: boolean(value.artifact_present),
      compatibility: known(value.compatibility?.status, ["VERSION_MISMATCH", "LOADED", "LOAD_FAILED", "NOT_CHECKED"]) } : null;
  }
  return { timestamp_ms: number(nowMs),
    frame_id: number(observation.frameId),
    evidence_timestamp_ms: number(observation.timestampMs ?? observation.observedAtMs),
    evidence_age_ms: number(metrics.transport?.observation_age_ms),
    attention_state: known(metrics.attention_state, ["NORMAL", "DISTRACTED", "DROWSY", "HIGH_RISK", "UNKNOWN"]),
    face_state: known(face.state, ["FACE_DETECTED", "NO_FACE", "FACE_PARTIAL", "FACE_UNRELIABLE", "CAMERA_UNAVAILABLE", "MODEL_UNAVAILABLE"]),
    face_reason: known(face.reason, REASONS), face_tracking_confidence: number(observation.trackingConfidence),
    camera_fps: null, processed_fps: number(processedFps), mediapipe_latency_ms: number(observation.latencyMs),
    ear: number(metrics.ear?.average), ear_baseline: number(metrics.eye_calibration?.baseline),
    eye_calibration_ready: boolean(metrics.eye_calibration_ready),
    eye_state: known(metrics.eye_state, ["OPEN", "PARTIAL", "CLOSED", "UNKNOWN"]),
    mar: number(metrics.mouth?.mar), mar_baseline: number(metrics.mouth?.baseline_mar),
    yawn_state: known(metrics.mouth?.state, ["CLOSED", "MOUTH_OPEN", "YAWNING", "COOLDOWN", "UNKNOWN"]),
    yawn_duration_s: number(metrics.mouth?.duration_seconds),
    closed_duration_s: number(metrics.eye_closed_duration_seconds),
    partial_duration_s: number(metrics.partial_eye_closure_duration_seconds),
    observation_duration_s: number(metrics.perclos_observed_seconds), perclos_ratio: number(metrics.perclos),
    pitch: number(metrics.head_pose?.pitch), yaw: number(metrics.head_pose?.yaw), roll: number(metrics.head_pose?.roll),
    head_pose_reason: known(metrics.head_pose?.reason, REASONS),
    phone_state: known(phone.status, ["PHONE_DETECTED", "NO_PHONE", "TRACKING", "LOW_CONFIDENCE", "MODEL_UNAVAILABLE", "STREAM_ERROR", "AWAITING_FRAME"]),
    phone_confidence: ["PHONE_DETECTED", "LOW_CONFIDENCE", "TRACKING"].includes(phone.status) ? number(phone.prob) : null,
    gaze_method: known(gaze.method, ["iris_relative_geometry_v1"]),
    gaze_direction: known(gaze.direction, ["FORWARD", "AWAY", "LOOKING_DOWN", "UNKNOWN"]),
    gaze_valid: boolean(gaze.valid), gaze_calibrated: boolean(gaze.calibrated),
    gaze_quality: known(gaze.quality, ["BINOCULAR_GEOMETRY", "UNAVAILABLE"]),
    iris_horizontal_offset: number(gaze.horizontal), iris_vertical_offset: number(gaze.vertical),
    gaze_reason: known(gaze.reason, ["gaze_stale", "iris_unavailable", "gaze_uncalibrated", "relative_iris_only_no_target_model", "camera_inactive"]),
    phone_attention_state: known(phoneAttention.state, ["NO_PHONE", "PHONE_VISIBLE", "GAZE_EVALUATING", "GAZE_TARGET_UNKNOWN", "GAZE_AT_PHONE_CONFIRMED", "PHONE_DISTRACTION_WARNING"]),
    gaze_to_phone: known(phoneAttention.gazeToPhone, ["CONFIRMED", "UNCONFIRMED", "UNKNOWN"]),
    phone_attention_reason: known(phoneAttention.reason, ["phone_unavailable_or_stale", "no_phone_detection", "phone_detection_uncertain", "phone_detection_invalid", "ambiguous_phone_targets", "face_unavailable", "gaze_calibrating", "gaze_unavailable", "sources_not_synchronized", "forward_not_phone_distraction", "target_adapter_unavailable", "target_adapter_failed", "target_evidence_invalid", "out_of_order_evidence", "cooldown", "qualified_target_evidence"]),
    phone_attention_duration_s: number(phoneAttention.durationSeconds), phone_warning: boolean(phoneAttention.warning),
    backend_round_trip_ms: number(metrics.transport?.latency_ms),
    socket_connected: boolean(socketConnected), model_health: models,
    pending_alerts: number(pendingAlerts), last_alert_reason: (metrics.active_signals || []).filter(s => SIGNALS.includes(s)),
  };
}
