import {
  Activity,
  AlertTriangle,
  Compass,
  Eye,
  EyeOff,
  Hand,
  Moon,
  ShieldCheck,
  Smartphone,
  Smile,
  Sparkles,
  UserCheck,
} from "lucide-react";
import StatusBadge from "../design-system/StatusBadge.jsx";
import { resolveBehaviorTone } from "../design-system/semantics.js";
import { normalizeHandGestureLabel } from "../dms/handControl.js";

const finite = (value, suffix = "") => (Number.isFinite(value) ? `${value.toFixed(1)}${suffix}` : "—");

const EYE_VI = {
  OPEN: "Đang mở",
  PARTIAL: "Lim dim",
  CLOSED: "Đang nhắm",
  UNKNOWN: "Chưa đủ dữ liệu",
};

const MOUTH_VI = {
  CLOSED: "Khép tự nhiên",
  MOUTH_OPEN: "Há miệng",
  TALKING: "Đang nói",
  YAWNING: "Phát hiện ngáp",
  UNKNOWN: "Chưa đủ dữ liệu",
};

const HEAD_VI = {
  FORWARD: "Nhìn thẳng",
  SHORT_GLANCE: "Liếc ngắn",
  DISTRACTED: "Rời hướng trước",
  UNKNOWN: "Chưa đủ dữ liệu",
};

const GAZE_VI = {
  FORWARD: "Hướng trước",
  CENTER: "Hướng trước",
  LEFT: "Nhìn trái",
  RIGHT: "Nhìn phải",
  UP: "Nhìn lên",
  DOWN: "Nhìn xuống",
  UNKNOWN: "Chưa hiệu chuẩn",
};

function translateGazeDir(dir) {
  const key = String(dir || "UNKNOWN").toUpperCase().trim();
  return GAZE_VI[key] || key;
}

/**
 * 8-item Behavioral Monitoring panel built on SafeDrive semantic rules:
 * Eyes, Drowsiness, Yawning, Gaze, Head Pose, Phone, Hand, Gesture.
 * Never colors phone or hand visibility red without a confirmed safety alert.
 */
const PHONE_INTEL_BRIEF_VI = {
  PHONE_DETECTED_IDLE: "Điện thoại đặt yên · mắt nhìn thẳng (Thử nghiệm)",
  PHONE_POSSIBLY_HELD: "Tay gần/cầm điện thoại · chưa xác nhận nhìn",
  POSSIBLE_PHONE_INTERACTION: "Ứng viên tương tác điện thoại (CANDIDATE ONLY)",
  SUSTAINED_PHONE_DISTRACTION_CANDIDATE: "Ứng viên mất tập trung ≥2,5s (Chưa cảnh báo chính thức)",
  LOOKING_AWAY: "Nhìn lệch hướng · không xác nhận điện thoại",
  EVIDENCE_INSUFFICIENT: "Thiếu dữ liệu hướng nhìn/điện thoại (UNKNOWN)",
};

export function BehavioralMonitoringPanel({
  cameraOn,
  attention,
  phoneStatus,
  phoneAttention,
  phoneIntelligence = null,
  hand,
  l2csGaze,
  gaze,
  engineeringMode = false,
  lowPower = false,
}) {
  const eyeState = cameraOn ? attention?.eye_state || "UNKNOWN" : "UNKNOWN";
  const mouthState = cameraOn ? attention?.mouth?.state || "UNKNOWN" : "UNKNOWN";
  const distractionState = cameraOn ? attention?.distraction?.state || "UNKNOWN" : "UNKNOWN";
  const attentionState = cameraOn ? attention?.attention_state || "UNKNOWN" : "UNKNOWN";
  const headNodding = Boolean(cameraOn && attention?.head_pose?.candidates?.head_nodding);
  const perclosPct = Number.isFinite(attention?.perclos) ? attention.perclos * 100 : null;
  const rawGazeDir = l2csGaze?.valid ? l2csGaze.direction : gaze?.valid ? gaze.direction : "UNKNOWN";

  const phoneConfirmedAlert = Boolean(phoneAttention?.warning);
  const phoneVisibleOnly = cameraOn && phoneStatus === "PHONE_DETECTED" && !phoneConfirmedAlert;
  const phoneUnavailable = !cameraOn || ["MODEL_UNAVAILABLE", "STREAM_ERROR", "AWAITING_FRAME"].includes(phoneStatus);
  const phoneIntelState = cameraOn ? phoneIntelligence?.state || null : null;
  const phoneCandidateActive =
    phoneIntelState === "POSSIBLE_PHONE_INTERACTION" ||
    phoneIntelState === "SUSTAINED_PHONE_DISTRACTION_CANDIDATE";
  const phoneMetaText = phoneConfirmedAlert
    ? `Xác nhận ${finite(phoneAttention?.durationSeconds, "s")}`
    : phoneIntelState && PHONE_INTEL_BRIEF_VI[phoneIntelState]
      ? `${PHONE_INTEL_BRIEF_VI[phoneIntelState]}${
          Number.isFinite(phoneIntelligence?.duration_seconds) && phoneIntelligence.duration_seconds > 0
            ? ` · ${phoneIntelligence.duration_seconds.toFixed(1)}s`
            : ""
        }`
      : phoneVisibleOnly
        ? "Chỉ phát hiện vật thể · chưa đủ bằng chứng cảnh báo"
        : "Không cảnh báo nhầm khi chỉ thấy vật thể";

  const handDisabled = lowPower || !hand?.settings?.tracking;
  const handDetected = Boolean(cameraOn && !handDisabled && hand?.state === "HAND_DETECTED");
  const normalizedGesture = normalizeHandGestureLabel(hand?.gesture?.label);
  const gestureActive = Boolean(handDetected && normalizedGesture && normalizedGesture !== "UNKNOWN" && normalizedGesture !== "None");

  const items = [
    {
      id: "eyes",
      label: "Mắt",
      icon: eyeState === "CLOSED" ? EyeOff : Eye,
      value: EYE_VI[eyeState] || "Chưa đủ dữ liệu",
      meta: engineeringMode && Number.isFinite(attention?.eye_closed_duration_seconds)
        ? `Nhắm ${finite(attention.eye_closed_duration_seconds, "s")} · EAR ${Number.isFinite(attention?.ear?.average) ? attention.ear.average.toFixed(2) : "—"}`
        : eyeState === "OPEN" ? "Quan sát ổn định" : eyeState === "CLOSED" ? "Theo dõi thời lượng nhắm" : "Cần thấy rõ hai mắt",
      semantic: resolveBehaviorTone({
        kind: "eyes",
        confirmedAlert: attentionState === "HIGH_RISK" && eyeState === "CLOSED",
        warning: eyeState === "CLOSED" || eyeState === "PARTIAL",
        activeOk: cameraOn && eyeState === "OPEN",
        unavailable: !cameraOn || eyeState === "UNKNOWN",
      }),
    },
    {
      id: "drowsiness",
      label: "Buồn ngủ",
      icon: Moon,
      value:
        attentionState === "HIGH_RISK"
          ? "Cảnh báo kết hợp"
          : attentionState === "DROWSY"
            ? "Có dấu hiệu buồn ngủ"
            : attentionState === "NORMAL"
              ? "Tỉnh táo"
              : "Chưa đủ dữ liệu",
      meta: engineeringMode && perclosPct !== null
        ? `PERCLOS ${perclosPct.toFixed(0)}% · ${attention?.drowsiness?.stage || attentionState} · Chớp ${attention?.blink?.count_last_minute ?? "—"}/phút`
        : attention?.drowsiness?.stage === "BLINK_TRANSIENT"
          ? "Chớp mắt tự nhiên (không phải buồn ngủ)"
          : attention?.drowsiness?.stage === "RECOVERED"
            ? "Đã mở mắt tỉnh táo trở lại"
            : attentionState === "DROWSY"
              ? "Khuyến nghị dừng nghỉ an toàn"
              : "Tổng hợp từ mắt & thời gian",
      semantic: resolveBehaviorTone({
        kind: "drowsiness",
        confirmedAlert: attentionState === "HIGH_RISK",
        warning: attentionState === "DROWSY",
        activeOk: cameraOn && attentionState === "NORMAL",
        unavailable: !cameraOn || attentionState === "UNKNOWN",
      }),
    },
    {
      id: "yawn",
      label: "Ngáp",
      icon: Smile,
      value: MOUTH_VI[mouthState] || "Chưa đủ dữ liệu",
      meta: engineeringMode && Number.isFinite(attention?.mouth?.mar)
        ? `MAR ${attention.mouth.mar.toFixed(2)} · Lặp ${attention?.mouth?.yawn_count_window ?? 0}`
        : mouthState === "YAWNING" ? "Ghi nhận hành vi ngáp" : "Phân biệt ngáp & nói chuyện",
      semantic: resolveBehaviorTone({
        kind: "yawn",
        warning: mouthState === "YAWNING",
        analyzing: mouthState === "MOUTH_OPEN" || mouthState === "TALKING",
        activeOk: cameraOn && mouthState === "CLOSED",
        unavailable: !cameraOn || mouthState === "UNKNOWN",
      }),
    },
    {
      id: "gaze",
      label: "Hướng nhìn",
      icon: Compass,
      value: cameraOn ? translateGazeDir(rawGazeDir) : "Chưa bật camera",
      meta: l2csGaze?.valid
        ? engineeringMode
          ? `L2CS Yaw ${finite(l2csGaze.yaw, "°")} · Pitch ${finite(l2csGaze.pitch, "°")}`
          : "Theo dõi L2CS-Net đang hoạt động"
        : gaze?.valid
          ? "Iris tương đối đã hiệu chuẩn"
          : "Cần hiệu chuẩn hướng nhìn",
      semantic: resolveBehaviorTone({
        kind: "gaze",
        shadowOnly: Boolean(l2csGaze?.valid),
        activeOk: Boolean(cameraOn && gaze?.valid),
        unavailable: !cameraOn || (!l2csGaze?.valid && !gaze?.valid),
      }),
    },
    {
      id: "head",
      label: "Tư thế đầu",
      icon: UserCheck,
      value: headNodding ? "Gật đầu (buồn ngủ)" : HEAD_VI[distractionState] || "Chưa đủ dữ liệu",
      meta: engineeringMode && Number.isFinite(attention?.head_pose?.yaw)
        ? `Yaw ${finite(attention.head_pose.yaw, "°")} · Pitch ${finite(attention.head_pose.pitch, "°")}`
        : distractionState === "FORWARD" ? "Đầu ổn định hướng trước" : "SolvePnP 3D pose",
      semantic: resolveBehaviorTone({
        kind: "head",
        warning: distractionState === "DISTRACTED" || headNodding,
        analyzing: distractionState === "SHORT_GLANCE",
        activeOk: cameraOn && distractionState === "FORWARD",
        unavailable: !cameraOn || distractionState === "UNKNOWN",
      }),
    },
    {
      id: "phone",
      label: "Điện thoại",
      icon: Smartphone,
      value: phoneConfirmedAlert
        ? "Cảnh báo nhìn điện thoại"
        : phoneCandidateActive
          ? "Ứng viên tương tác (Thử nghiệm)"
          : phoneVisibleOnly
            ? "Phát hiện trong khung"
            : phoneStatus === "NO_PHONE" && cameraOn
              ? "Không phát hiện"
              : phoneStatus === "MODEL_UNAVAILABLE"
                ? "Model đang tắt / không khả dụng"
                : "Chưa đủ dữ liệu",
      meta: phoneMetaText,
      semantic: resolveBehaviorTone({
        kind: "phone",
        confirmedAlert: phoneConfirmedAlert,
        shadowOnly: phoneCandidateActive && !phoneConfirmedAlert,
        objectVisible: phoneVisibleOnly && !phoneCandidateActive,
        activeOk: Boolean(cameraOn && phoneStatus === "NO_PHONE"),
        unavailable: phoneUnavailable,
      }),
    },
    {
      id: "hand",
      label: "Bàn tay",
      icon: Hand,
      value: handDisabled
        ? "Đang tắt"
        : !cameraOn
          ? "Chờ camera"
          : handDetected
            ? `${hand.hands?.length || 1} bàn tay trong khung`
            : "Không phát hiện",
      meta: handDisabled
        ? lowPower ? "Tạm tắt bởi chế độ tiết kiệm" : "Bật trong Lớp hiển thị"
        : handDetected
          ? "Theo dõi 21 landmarks thời gian thực"
          : "Giơ bàn tay vào khung hình",
      semantic: resolveBehaviorTone({
        kind: "hand",
        disabled: handDisabled,
        objectVisible: handDetected,
        unavailable: !cameraOn,
      }),
    },
    {
      id: "gesture",
      label: "Cử chỉ",
      icon: Sparkles,
      value: handDisabled
        ? "Đang tắt"
        : hand?.menuOpen
          ? "Bảng điều khiển ảo mở"
          : gestureActive
            ? normalizedGesture
            : "Chưa kích hoạt",
      meta: hand?.settings?.enabled
        ? "Chỉ hoạt động trong mô phỏng đứng yên"
        : "Điều khiển cử chỉ Demo đang tắt",
      semantic: resolveBehaviorTone({
        kind: "gesture",
        disabled: handDisabled,
        activeOk: Boolean(hand?.menuOpen),
        analyzing: gestureActive,
        unavailable: !cameraOn,
      }),
    },
  ];

  return (
    <section className="sd-behavior-section" data-testid="behavioral-monitoring-panel" aria-label="Giám sát hành vi tài xế">
      <header className="sd-section-head">
        <span className="sd-section-title">
          <ShieldCheck size={16} aria-hidden="true" />
          Giám sát hành vi thời gian thực
        </span>
        <StatusBadge
          status={cameraOn ? "ACTIVE" : "STANDBY"}
          label={cameraOn ? "Đang quan sát" : "Chờ camera"}
          size="sm"
          dot
        />
      </header>

      <div className="sd-behavior-grid-8">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <article
              key={item.id}
              className="sd-behavior-tile"
              data-behavior={item.id}
              data-tone={item.semantic.tone}
            >
              <div className="sd-behavior-tile-top">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Icon size={14} aria-hidden="true" />
                  {item.label}
                </span>
                <StatusBadge
                  status={
                    item.semantic.tone === "critical"
                      ? "CONFIRMED_ALERT"
                      : item.semantic.tone === "warning"
                        ? "WARNING"
                        : item.semantic.tone === "shadow"
                          ? "SHADOW"
                          : item.semantic.tone === "info"
                            ? "DETECTED"
                            : item.semantic.tone === "normal"
                              ? "ACTIVE"
                              : item.semantic.tone === "disabled"
                                ? "DISABLED"
                                : "UNKNOWN"
                  }
                  label={item.semantic.stateLabel}
                  size="sm"
                  showIcon={false}
                />
              </div>
              <div className="sd-behavior-tile-value">{item.value}</div>
              <div className="sd-behavior-tile-meta" title={item.meta}>
                {item.meta}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Clean Automotive Windshield Gaze Visualization (Engineering Mode).
 * Preserves Codex's explicit Iris Calibration button and real unavailable states.
 */
export function GazeWindshieldHud({ gaze, l2csGaze, attention, cameraOn, faceReady, onCalibrate }) {
  const rawDir = (l2csGaze?.valid ? l2csGaze.direction : gaze?.valid ? gaze.direction : "UNKNOWN").toUpperCase();
  const isLeft = rawDir.includes("LEFT");
  const isRight = rawDir.includes("RIGHT");
  const isCenter = rawDir === "FORWARD" || rawDir === "CENTER";
  const isDown = rawDir.includes("DOWN");

  return (
    <section className="cockpit-card hud-windshield-card" aria-label="Phân tích hướng nhìn qua kính lái">
      <div className="sd-section-head">
        <span className="sd-section-title">
          <Compass size={15} aria-hidden="true" />
          Hướng nhìn &amp; Kính lái
        </span>
        <StatusBadge
          status={l2csGaze?.valid ? "SHADOW" : gaze?.valid ? "ACTIVE" : "UNKNOWN"}
          label={translateGazeDir(rawDir)}
          size="sm"
        />
      </div>

      <div className="hud-windshield-stage">
        <svg viewBox="0 0 260 104" className="hud-windshield-svg" aria-hidden="true">
          <defs>
            <linearGradient id="sdWindshieldActive" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#55D6BE" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.34" />
            </linearGradient>
          </defs>
          <path
            d="M 28 20 L 232 20 L 210 72 L 50 72 Z"
            fill="#0D141F"
            stroke="#283544"
            strokeWidth="1.5"
          />
          {isLeft && <path d="M 28 20 L 96 20 L 96 72 L 50 72 Z" fill="url(#sdWindshieldActive)" />}
          {isCenter && <path d="M 96 20 L 164 20 L 164 72 L 96 72 Z" fill="url(#sdWindshieldActive)" />}
          {isRight && <path d="M 164 20 L 232 20 L 210 72 L 164 72 Z" fill="url(#sdWindshieldActive)" />}
          {isDown && <rect x="92" y="74" width="76" height="14" rx="4" fill="rgba(251, 191, 36, 0.35)" />}
          <rect x="112" y="25" width="36" height="8" rx="3" fill="#192431" stroke="#3A4B5E" strokeWidth="1" />
          <circle cx="72" cy="88" r="12" fill="none" stroke="#3A4B5E" strokeWidth="2.2" />
          <line x1="60" y1="88" x2="84" y2="88" stroke="#3A4B5E" strokeWidth="2" />
          <line x1="72" y1="88" x2="72" y2="99" stroke="#3A4B5E" strokeWidth="2" />
        </svg>
      </div>

      <div className="sd-head3d-metrics">
        <div className="sd-head3d-metric">
          <span>Yaw</span>
          <strong>{finite(l2csGaze?.valid ? l2csGaze.yaw : attention?.head_pose?.yaw, "°")}</strong>
        </div>
        <div className="sd-head3d-metric">
          <span>Pitch</span>
          <strong>{finite(l2csGaze?.valid ? l2csGaze.pitch : attention?.head_pose?.pitch, "°")}</strong>
        </div>
        <div className="sd-head3d-metric">
          <span>Iris</span>
          <strong>{translateGazeDir(gaze?.valid ? gaze.direction : "UNKNOWN")}</strong>
        </div>
      </div>

      <div className="hud-gaze-calibration" role="status">
        <span>
          {gaze?.calibrating
            ? `Đang hiệu chuẩn (${gaze.calibrationSamples || 0}/12)`
            : gaze?.valid
              ? "Iris đã hiệu chuẩn · hướng nhìn tương đối"
              : !cameraOn
                ? "Bật camera để đo hướng nhìn."
                : !faceReady
                  ? "Cần thấy rõ một khuôn mặt và hai mắt."
                  : "Nhìn thẳng, rồi hiệu chuẩn iris để hiển thị hướng nhìn."}
        </span>
        {cameraOn && faceReady && !gaze?.valid && !gaze?.calibrating && (
          <button type="button" className="hud-mini-btn" onClick={onCalibrate}>
            Hiệu chuẩn nhìn thẳng
          </button>
        )}
      </div>
    </section>
  );
}

/** Legacy alias preserved for any external consumer importing LeftDriverHud. */
export const LeftDriverHud = BehavioralMonitoringPanel;

export { Activity, AlertTriangle };
