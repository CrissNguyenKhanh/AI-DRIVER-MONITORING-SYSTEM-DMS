// Webcam DMS contract. Simulation consumes these states without defining them.
export const DMS_STATES = Object.freeze({
  NORMAL: "NORMAL", DROWSY: "DROWSY", YAWNING: "YAWNING",
  DISTRACTED: "DISTRACTED", HIGH_RISK: "HIGH_RISK", UNKNOWN: "UNKNOWN",
});

export const ATTENTION_LANDMARK_INDICES = Object.freeze([
  1, 13, 14, 33, 61, 82, 87, 133, 144, 152, 153, 158, 160, 263, 291,
  312, 317, 362, 373, 380, 385, 387,
]);

export function emptyAttentionMetrics(reason = "waiting_for_face") {
  return {
    ear: { left: null, right: null, average: null }, eye_state: "UNKNOWN",
    drowsiness: { stage: "UNKNOWN", reason_codes: [], continuous_open_seconds: 0, recent_6s_perclos: null, perclos_suppressed_by_recovery: false },
    perclos: null, perclos_observed_seconds: 0, perclos_window_seconds: 30,
    eye_closed_duration_seconds: 0, partial_eye_closure_duration_seconds: 0,
    blink: { count_last_minute: 0, last_duration_seconds: 0 },
    mouth: { mar: null, baseline_mar: null, open_threshold: null,
      state: "UNKNOWN", duration_seconds: 0, confidence: 0 },
    head_pose: { yaw: null, pitch: null, roll: null, confidence: 0 },
    direction: "UNKNOWN", distraction: { state: "UNKNOWN", duration_seconds: 0 },
    attention_state: "UNKNOWN", active_signals: [], confidence: 0, reason,
  };
}

export function compactAttentionLandmarks(landmarks) {
  if (!Array.isArray(landmarks)) return [];
  return ATTENTION_LANDMARK_INDICES.flatMap((index) => {
    const point = landmarks[index];
    if (!point || ![point.x, point.y, point.z].every(Number.isFinite)) return [];
    return [{ index, x: point.x, y: point.y, z: point.z }];
  });
}

export function createAttentionStreamId() {
  const random = globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  return `dms_${random}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function attentionSample(observation, now, lastSent, maxAgeMs = 750) {
  const capturedAt = observation?.timestampMs;
  const fresh = Number.isFinite(capturedAt) && capturedAt <= now && now - capturedAt <= maxAgeMs;
  // A duplicate callback is not a new observation. Never give cached landmarks
  // a new timestamp and accumulate closure/yawn time while FaceMesh is frozen.
  if (fresh && capturedAt <= lastSent) return null;
  const reliable = !observation?.state || observation.state === "FACE_DETECTED";
  const landmarks = fresh && reliable ? compactAttentionLandmarks(observation.landmarks) : [];
  return {
    timestamp_ms: fresh ? capturedAt : now,
    face_detected: landmarks.length === ATTENTION_LANDMARK_INDICES.length,
    landmarks,
  };
}
