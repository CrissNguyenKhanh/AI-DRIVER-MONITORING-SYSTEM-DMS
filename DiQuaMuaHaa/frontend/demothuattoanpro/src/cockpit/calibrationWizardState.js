/** Pure state machine & quality gates for Adaptive Driver Calibration Wizard. */

export const CALIBRATION_STEPS = Object.freeze([
  {
    id: "face_positioning",
    title: "Định vị khuôn mặt",
    instruction: "Ngồi ngay ngắn trước camera, giữ khuôn mặt đủ sáng và ở giữa khung hình.",
    optional: false,
    requiredSamples: 5,
    timeoutMs: 20000,
  },
  {
    id: "neutral_pose",
    title: "Tư thế đầu trung tính",
    instruction: "Nhìn thẳng về phía trước, giữ đầu ổn định trong 2 giây.",
    optional: false,
    requiredSamples: 6,
    timeoutMs: 20000,
  },
  {
    id: "natural_eyes",
    title: "Mở mắt & chớp mắt tự nhiên",
    instruction: "Mở mắt tự nhiên và chớp mắt bình thường để xác nhận chuẩn EAR.",
    optional: false,
    requiredSamples: 6,
    timeoutMs: 20000,
  },
  {
    id: "mouth_baseline",
    title: "Miệng tự nhiên (tùy chọn)",
    instruction: "Giữ miệng khép tự nhiên để ghi nhận chuẩn MAR, hoặc bỏ qua bước này.",
    optional: true,
    requiredSamples: 4,
    timeoutMs: 15000,
  },
  {
    id: "gaze_reference",
    title: "Tham chiếu hướng nhìn (tùy chọn)",
    instruction: "Nếu đã bật L2CS-Net, hoàn tất thu mẫu nhìn thẳng hoặc nhấn Hoàn tất.",
    optional: true,
    requiredSamples: 1,
    timeoutMs: 20000,
  },
]);

const UNSAFE_CALIBRATION_STATES = new Set(["DROWSY", "DISTRACTED", "HIGH_RISK", "YAWNING"]);

export function evaluateCalibrationQuality(stepId, { cameraOn, faceState, attention, l2csGaze }) {
  if (!cameraOn) {
    return { pass: false, blocked: false, reason: "camera_off", message: "Hãy bật camera trước khi hiệu chuẩn." };
  }
  const attnState = attention?.attention_state || "UNKNOWN";
  if (UNSAFE_CALIBRATION_STATES.has(attnState)) {
    return {
      pass: false,
      blocked: true,
      reason: "unsafe_driver_state",
      message: `Tạm chặn hiệu chuẩn khi trạng thái là ${attnState}. Hãy tỉnh táo và nhìn thẳng rồi thử lại.`,
    };
  }
  if (faceState?.state !== "FACE_DETECTED") {
    return { pass: false, blocked: false, reason: "face_missing", message: "Chưa thấy rõ một khuôn mặt ổn định." };
  }

  const pose = attention?.head_pose || {};
  const poseOk = pose.reason === "ok" && Number.isFinite(pose.confidence) && pose.confidence >= 0.4;
  if (stepId === "face_positioning") {
    return poseOk
      ? { pass: true, blocked: false, reason: "ok", message: "Vị trí khuôn mặt đạt chuẩn." }
      : { pass: false, blocked: false, reason: "pose_low_quality", message: "Giữ mặt trong khung và đủ ánh sáng." };
  }
  if (stepId === "neutral_pose") {
    const yaw = pose.yaw;
    const pitch = pose.pitch;
    const centered =
      poseOk &&
      attention?.direction === "FORWARD" &&
      Number.isFinite(yaw) &&
      Number.isFinite(pitch) &&
      Math.abs(yaw) <= 12 &&
      Math.abs(pitch) <= 12;
    if (centered) {
      return { pass: true, blocked: false, reason: "ok", message: "Góc đầu thẳng đạt chuẩn." };
    }
    const plausibleCameraOffset =
      poseOk &&
      pose.calibration?.source !== "explicit" &&
      Number.isFinite(yaw) &&
      Number.isFinite(pitch) &&
      Math.abs(yaw) <= 28 &&
      Math.abs(pitch) <= 22;
    if (plausibleCameraOffset) {
      return {
        pass: false,
        blocked: false,
        reason: "camera_offset_needs_neutral",
        message: `Camera lệch tâm (${yaw.toFixed(1)}° / ${pitch.toFixed(1)}°). Nhìn thẳng màn hình rồi bấm "Đặt góc thẳng này làm 0°".`,
      };
    }
    return { pass: false, blocked: false, reason: "head_not_neutral", message: "Nhìn thẳng về phía trước (|Yaw| & |Pitch| ≤ 12°)." };
  }
  if (stepId === "natural_eyes") {
    const ear = attention?.ear?.average;
    const quality = attention?.eye_calibration_quality || "COLLECTING";
    if (String(quality).startsWith("INVALID")) {
      return { pass: false, blocked: false, reason: "eye_quality_invalid", message: "Độ mở mắt không ổn định, vui lòng giữ mắt mở tự nhiên." };
    }
    const ok = attention?.eye_state === "OPEN" && Number.isFinite(ear) && ear >= 0.21;
    return ok
      ? { pass: true, blocked: false, reason: "ok", message: "Chuẩn mở mắt tự nhiên đạt yêu cầu." }
      : { pass: false, blocked: false, reason: "eyes_not_open", message: "Mở mắt tự nhiên để hoàn tất chuẩn EAR." };
  }
  if (stepId === "mouth_baseline") {
    const mar = attention?.mouth?.mar;
    const ok = Number.isFinite(mar) && attention?.mouth?.state === "CLOSED";
    return ok
      ? { pass: true, blocked: false, reason: "ok", message: "Chuẩn MAR miệng khép đạt yêu cầu." }
      : { pass: false, blocked: false, reason: "mouth_not_neutral", message: "Giữ miệng khép tự nhiên." };
  }
  if (stepId === "gaze_reference") {
    if (!l2csGaze?.settings?.enabled) {
      return { pass: true, blocked: false, reason: "l2cs_optional_off", message: "L2CS chưa bật — có thể bỏ qua hoặc hoàn tất." };
    }
    return l2csGaze.valid
      ? { pass: true, blocked: false, reason: "ok", message: "Tín hiệu hướng nhìn L2CS ổn định." }
      : { pass: false, blocked: false, reason: "gaze_unavailable", message: "Chờ L2CS-Net trả về hướng nhìn hợp lệ." };
  }
  return { pass: false, blocked: false, reason: "unknown_step", message: "Bước hiệu chuẩn không hợp lệ." };
}

const CALIBRATION_STORAGE_PREFIX = "dms_scalar_calibration_v2:";

function calibrationStorageKey(driverId, sessionId = null, deviceScope = null) {
  if (!driverId) return null;
  const scope = sessionId ? String(sessionId) : "pre_session";
  const dev = deviceScope ? `:${String(deviceScope)}` : "";
  return `${CALIBRATION_STORAGE_PREFIX}${driverId}:${scope}${dev}`;
}

/** Save scalar-only driver+session+orientation isolated calibration profile (never stores images or biometric vectors). */
export function saveCalibrationProfile(
  driverId,
  profile,
  storage = globalThis.sessionStorage,
  sessionId = null,
  deviceScope = null,
) {
  const key = calibrationStorageKey(driverId, sessionId, deviceScope);
  if (!key || !storage || typeof profile !== "object" || !profile) return false;
  const safe = {
    schemaVersion: 2,
    driverId: String(driverId),
    sessionId: sessionId ? String(sessionId) : "pre_session",
    deviceScope: deviceScope ? String(deviceScope) : null,
    calibratedAt: Number.isFinite(profile.calibratedAt) ? profile.calibratedAt : Date.now(),
    earBaseline: Number.isFinite(profile.earBaseline) ? Number(profile.earBaseline.toFixed(4)) : null,
    marBaseline: Number.isFinite(profile.marBaseline) ? Number(profile.marBaseline.toFixed(4)) : null,
    neutralYawDeg: Number.isFinite(profile.neutralYawDeg) ? Number(profile.neutralYawDeg.toFixed(2)) : null,
    neutralPitchDeg: Number.isFinite(profile.neutralPitchDeg) ? Number(profile.neutralPitchDeg.toFixed(2)) : null,
    neutralRollDeg: Number.isFinite(profile.neutralRollDeg) ? Number(profile.neutralRollDeg.toFixed(2)) : null,
    gazeCalibrated: Boolean(profile.gazeCalibrated),
  };
  try {
    storage.setItem(key, JSON.stringify(safe));
    return true;
  } catch {
    return false;
  }
}

export function loadCalibrationProfile(
  driverId,
  storage = globalThis.sessionStorage,
  sessionId = null,
  deviceScope = null,
) {
  const key = calibrationStorageKey(driverId, sessionId, deviceScope);
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const expectedSession = sessionId ? String(sessionId) : "pre_session";
    const expectedDev = deviceScope ? String(deviceScope) : null;
    if (
      !parsed ||
      parsed.driverId !== String(driverId) ||
      parsed.sessionId !== expectedSession ||
      (expectedDev !== null && parsed.deviceScope !== expectedDev) ||
      parsed.schemaVersion !== 2
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearCalibrationProfile(
  driverId,
  storage = globalThis.sessionStorage,
  sessionId = null,
  deviceScope = null,
) {
  const key = calibrationStorageKey(driverId, sessionId, deviceScope);
  if (!key || !storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
