import {
  Activity,
  AlertTriangle,
  CigaretteOff,
  Compass,
  Eye,
  EyeOff,
  Hand,
  Moon,
  Phone,
  ScanFace,
  ShieldCheck,
  Smile,
  UserRound,
} from "lucide-react";

const finite = (value, suffix = "") => (Number.isFinite(value) ? `${value.toFixed(1)}${suffix}` : "—");

function SegmentedBar({ label, valueLabel, percent = 0, tone = "cyan" }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const segments = 12;
  const activeCount = Math.round((clamped / 100) * segments);

  return (
    <div className="hud-seg-row">
      <div className="hud-seg-head">
        <span>{label}</span>
        <strong>{valueLabel}</strong>
      </div>
      <div className="hud-seg-track" aria-hidden="true">
        {Array.from({ length: segments }).map((_, idx) => (
          <span
            key={idx}
            className={`hud-seg-pip ${idx < activeCount ? `is-on tone-${tone}` : ""}`}
          />
        ))}
      </div>
    </div>
  );
}

export function LeftDriverHud({
  driverName,
  sessionActive,
  cameraOn,
  attention,
  attentionError,
  faceState,
  phoneStatus,
  phoneAttention,
  hand,
  l2csGaze,
}) {
  const eyeState = attention?.eye_state || "UNKNOWN";
  const mouthState = attention?.mouth?.state || "UNKNOWN";
  const distractionState = attention?.distraction?.state || "UNKNOWN";
  const attentionState = attention?.attention_state || "UNKNOWN";
  const headNodding = Boolean(attention?.head_pose?.candidates?.head_nodding);
  const perclosPct = Number.isFinite(attention?.perclos) ? attention.perclos * 100 : 0;
  const phoneRatioPct = Number.isFinite(phoneAttention?.durationSeconds)
    ? (phoneAttention.durationSeconds / (phoneAttention.thresholdSeconds || 2.5)) * 100
    : 0;
  const distractionPct =
    distractionState === "DISTRACTED"
      ? 90
      : distractionState === "SHORT_GLANCE"
        ? 45
        : distractionState === "FORWARD" && cameraOn
          ? 12
          : 0;

  const phoneActive = phoneStatus === "PHONE_DETECTED" || Boolean(phoneAttention?.warning);
  const eyesClosed = eyeState === "CLOSED";
  const yawning = mouthState === "YAWNING";
  const distracted = distractionState === "DISTRACTED";
  const drowsyOrHigh = attentionState === "DROWSY" || attentionState === "HIGH_RISK" || headNodding;
  const handActive = hand?.state === "HAND_DETECTED";
  const gazeValid = Boolean(l2csGaze?.valid);

  return (
    <aside className="cockpit-left-hud" aria-label="In-cabin driver telemetry">
      {/* 1. Driver Profile Strip */}
      <section className="hud-card hud-driver-strip">
        <div className="hud-driver-id">
          <span className={`hud-avatar ${sessionActive ? "is-verified" : ""}`}>
            <UserRound size={20} aria-hidden="true" />
          </span>
          <div>
            <span className="hud-eyebrow">DRIVER</span>
            <strong>{driverName}</strong>
          </div>
          <span className={`hud-pill ${sessionActive ? "is-ok" : ""}`}>
            {sessionActive ? "VERIFIED" : "STANDBY"}
          </span>
        </div>

        <div className="hud-icon-strip">
          <div className={`hud-chip-icon ${sessionActive ? "is-active" : ""}`}>
            <ScanFace size={16} aria-hidden="true" />
            <span>Face ID</span>
          </div>
          <div className={`hud-chip-icon ${cameraOn && eyeState === "OPEN" ? "is-active" : eyesClosed ? "is-alert" : ""}`}>
            <Eye size={16} aria-hidden="true" />
            <span>Eyes</span>
          </div>
          <div className={`hud-chip-icon ${handActive ? "is-active" : ""}`}>
            <Hand size={16} aria-hidden="true" />
            <span>Hands</span>
          </div>
          <div className={`hud-chip-icon ${gazeValid ? "is-active" : ""}`}>
            <Compass size={16} aria-hidden="true" />
            <span>Gaze</span>
          </div>
        </div>
      </section>

      {/* 2. Driver Status Segmented Bars */}
      <section className="hud-card">
        <div className="hud-card-title">
          <Activity size={14} aria-hidden="true" />
          <span>DRIVER STATUS</span>
        </div>

        <div className="hud-seg-list">
          <SegmentedBar
            label="Head Distraction"
            valueLabel={cameraOn ? distractionState : "IDLE"}
            percent={distractionPct}
            tone={distracted ? "red" : distractionState === "SHORT_GLANCE" ? "amber" : "blue"}
          />
          <SegmentedBar
            label="Drowsiness (PERCLOS)"
            valueLabel={Number.isFinite(attention?.perclos) ? `${perclosPct.toFixed(0)}%` : "—"}
            percent={perclosPct}
            tone={perclosPct >= 35 ? "red" : perclosPct >= 18 ? "amber" : "violet"}
          />
          <SegmentedBar
            label="Phone Attention"
            valueLabel={
              Number.isFinite(phoneAttention?.durationSeconds)
                ? `${phoneAttention.durationSeconds.toFixed(1)}s`
                : "0.0s"
            }
            percent={phoneRatioPct}
            tone={phoneActive ? "red" : "cyan"}
          />
        </div>

        <div className="hud-circle-row">
          <div className={`hud-circle-stat ${eyesClosed ? "is-alert" : eyeState === "OPEN" ? "is-ok" : ""}`}>
            <span className="hud-circle-ring">
              {eyesClosed ? <EyeOff size={15} /> : <Eye size={15} />}
            </span>
            <small>Mắt: {eyeState}</small>
          </div>
          <div className={`hud-circle-stat ${yawning ? "is-warn" : ""}`}>
            <span className="hud-circle-ring">
              <Smile size={15} />
            </span>
            <small>Ngáp: {mouthState}</small>
          </div>
          <div className={`hud-circle-stat ${drowsyOrHigh ? "is-alert" : attentionState === "NORMAL" && sessionActive ? "is-ok" : ""}`}>
            <span className="hud-circle-ring">
              <Moon size={15} />
            </span>
            <small>{cameraOn ? attentionState : "STANDBY"}</small>
          </div>
        </div>
        {cameraOn && attentionState === "UNKNOWN" && (
          <p className="hud-status-reason" role="status">
            Chưa đủ dữ liệu: {attentionError || attention?.reason || faceState?.reason || "đang chờ quan sát mới"}.
          </p>
        )}
      </section>

      {/* 3. Behavior Detection Grid */}
      <section className="hud-card">
        <div className="hud-card-title">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>BEHAVIOR DETECTION</span>
          <span className={`hud-mini-tag ${cameraOn ? "is-on" : ""}`}>{cameraOn ? "ON" : "OFF"}</span>
        </div>

        <div className="hud-behavior-grid">
          <div className={`hud-behavior-item ${phoneActive ? "is-alert" : ""}`}>
            <Phone size={16} aria-hidden="true" />
            <span>Calling / Phone</span>
          </div>
          <div className={`hud-behavior-item ${eyesClosed ? "is-alert" : ""}`}>
            <EyeOff size={16} aria-hidden="true" />
            <span>Eye Closed</span>
          </div>
          <div className={`hud-behavior-item ${yawning ? "is-warn" : ""}`}>
            <Smile size={16} aria-hidden="true" />
            <span>Yawning</span>
          </div>
          <div className={`hud-behavior-item ${distracted || headNodding ? "is-warn" : ""}`}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{headNodding ? "Head Nodding" : "Distracted"}</span>
          </div>
          <div className={`hud-behavior-item ${handActive ? "is-active" : ""}`}>
            <Hand size={16} aria-hidden="true" />
            <span>Hand Gesture</span>
          </div>
          <div className="hud-behavior-item is-disabled" title="Smoking model disabled (fail-closed)">
            <CigaretteOff size={16} aria-hidden="true" />
            <span>Smoking (Off)</span>
          </div>
        </div>
      </section>

      {/* 4. Health & Eye Metrics Rings */}
      <section className="hud-card">
        <div className="hud-card-title">
          <Eye size={14} aria-hidden="true" />
          <span>OCULAR TELEMETRY</span>
        </div>
        <div className="hud-ring-row">
          <div className="hud-ring-metric">
            <strong>{Number.isFinite(attention?.perclos) ? `${perclosPct.toFixed(0)}%` : "—"}</strong>
            <span>PERCLOS</span>
          </div>
          <div className="hud-ring-metric">
            <strong>
              {Number.isFinite(attention?.blink?.count_last_minute)
                ? attention.blink.count_last_minute
                : "—"}
            </strong>
            <span>BLINK / M</span>
          </div>
          <div className="hud-ring-metric">
            <strong>{finite(attention?.eye_closed_duration_seconds, "s")}</strong>
            <span>CLOSED</span>
          </div>
        </div>
      </section>
    </aside>
  );
}

export function GazeWindshieldHud({ gaze, l2csGaze, attention, cameraOn, faceReady, onCalibrate }) {
  const dir = (l2csGaze?.valid ? l2csGaze.direction : gaze?.direction || "UNKNOWN").toUpperCase();
  const isLeft = dir.includes("LEFT");
  const isRight = dir.includes("RIGHT");
  const isCenter = dir === "FORWARD" || dir === "CENTER";
  const isDown = dir.includes("DOWN");

  return (
    <section className="hud-card hud-windshield-card" aria-label="Gaze detection windshield view">
      <div className="hud-card-title">
        <Compass size={14} aria-hidden="true" />
        <span>GAZE DETECTION</span>
        <span className={`hud-mini-tag ${l2csGaze?.valid ? "is-on" : ""}`}>{dir}</span>
      </div>

      <div className="hud-windshield-stage">
        <svg viewBox="0 0 260 110" className="hud-windshield-svg" aria-hidden="true">
          <defs>
            <linearGradient id="windshieldGlow" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.45" />
              <stop offset="50%" stopColor="#8b5cf6" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.45" />
            </linearGradient>
          </defs>
          <path
            d="M 28 24 L 232 24 L 210 76 L 50 76 Z"
            fill="rgba(15, 23, 42, 0.85)"
            stroke="#2a3952"
            strokeWidth="1.5"
          />
          {isLeft && <path d="M 28 24 L 96 24 L 96 76 L 50 76 Z" fill="url(#windshieldGlow)" />}
          {isCenter && <path d="M 96 24 L 164 24 L 164 76 L 96 76 Z" fill="url(#windshieldGlow)" />}
          {isRight && <path d="M 164 24 L 232 24 L 210 76 L 164 76 Z" fill="url(#windshieldGlow)" />}
          {isDown && <rect x="92" y="76" width="76" height="16" rx="4" fill="rgba(245, 158, 11, 0.4)" />}
          <rect x="112" y="29" width="36" height="9" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
          <circle cx="72" cy="92" r="14" fill="none" stroke="#475569" strokeWidth="2.5" />
          <line x1="58" y1="92" x2="86" y2="92" stroke="#475569" strokeWidth="2" />
          <line x1="72" y1="92" x2="72" y2="105" stroke="#475569" strokeWidth="2" />
        </svg>
      </div>

      <div className="hud-windshield-meta">
        <span>
          Yaw: <b>{finite(l2csGaze?.valid ? l2csGaze.yaw : attention?.head_pose?.yaw, "°")}</b>
        </span>
        <span>
          Pitch: <b>{finite(l2csGaze?.valid ? l2csGaze.pitch : attention?.head_pose?.pitch, "°")}</b>
        </span>
        <span>
          Iris: <b>{gaze?.direction || "UNKNOWN"}</b>
        </span>
      </div>
      <div className="hud-gaze-calibration" role="status">
        <span>{gaze?.calibrating ? `Đang hiệu chuẩn (${gaze.calibrationSamples || 0}/12)`
          : gaze?.valid ? "Iris đã hiệu chuẩn · hướng nhìn tương đối"
            : !cameraOn ? "Bật camera để đo hướng nhìn."
              : !faceReady ? "Cần thấy rõ một khuôn mặt và hai mắt."
                : "Nhìn thẳng, rồi hiệu chuẩn iris để hiển thị hướng nhìn."}</span>
        {cameraOn && faceReady && !gaze?.valid && !gaze?.calibrating && (
          <button type="button" className="hud-mini-btn" onClick={onCalibrate}>Hiệu chuẩn nhìn thẳng</button>
        )}
      </div>
    </section>
  );
}
