import { lazy, Suspense, useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Compass,
  Cpu,
  Crosshair,
  Eye,
  EyeOff,
  Hand,
  Layers,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  ScanLine,
  Smartphone,
  Smile,
  Square,
  UserRound,
  Volume2,
} from "lucide-react";
import StatusBadge from "../design-system/StatusBadge.jsx";
import { resolveBehaviorTone } from "../design-system/semantics.js";

const DriverHead3D = lazy(() => import("../dms/DriverHead3D.jsx"));

const EYE_VI = { OPEN: "Mở", PARTIAL: "Lim dim", CLOSED: "Đang nhắm", UNKNOWN: "—" };
const MOUTH_VI = { CLOSED: "Bình thường", MOUTH_OPEN: "Há miệng", TALKING: "Đang nói", YAWNING: "Ngáp", UNKNOWN: "—" };
const GAZE_VI = { FORWARD: "Thẳng", CENTER: "Thẳng", LEFT: "Trái", RIGHT: "Phải", UP: "Lên", DOWN: "Xuống", UNKNOWN: "—" };

function formatClock(ms) {
  return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export function AutomotiveTopBar({
  driverName,
  sessionActive,
  cameraOn,
  presentation,
  runtimeProfile,
  isFullscreen,
  onToggleFullscreen,
  onExit,
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const activeProfile = runtimeProfile?.snapshot?.active_profile || "standard";

  return (
    <header className="sd-auto-topbar" data-testid="automotive-display-topbar" aria-label="SafeDrive Automotive Display Header">
      <div className="sd-auto-brand">
        <span className="sd-auto-brand-icon" aria-hidden="true">
          <ScanLine size={17} />
        </span>
        <div className="sd-auto-brand-text">
          <strong>SafeDrive Cockpit</strong>
          <span>STATIONARY DEMO DISPLAY</span>
        </div>
      </div>

      <div className="sd-auto-top-status">
        <span className="sd-auto-clock sd-tabular">{formatClock(now)}</span>
        <StatusBadge
          status={sessionActive ? "NORMAL" : "UNKNOWN"}
          label={sessionActive ? `${driverName} · Xác minh` : `${driverName} · Chờ xác minh`}
          size="sm"
          dot
        />
        <span className="sd-auto-chip" data-active={cameraOn}>
          <Camera size={12} aria-hidden="true" /> {cameraOn ? "CAM ON" : "CAM OFF"}
        </span>
        <span className="sd-auto-chip">
          <Cpu size={12} aria-hidden="true" /> {activeProfile.toUpperCase()}
        </span>
        {presentation?.level && presentation.level !== "normal" && presentation.level !== "idle" && (
          <StatusBadge
            status={presentation.level === "critical" ? "CRITICAL" : presentation.level === "warning" ? "WARNING" : "UNKNOWN"}
            label={presentation.label}
            size="sm"
          />
        )}
      </div>

      <div className="sd-auto-top-actions">
        <button
          type="button"
          className="sd-auto-btn"
          data-testid="automotive-fullscreen-btn"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
          title={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
        >
          {isFullscreen ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="sd-auto-exit-btn"
          data-testid="automotive-exit-btn"
          onClick={onExit}
        >
          <LogOut size={15} aria-hidden="true" />
          <span>Thoát Ô tô</span>
        </button>
      </div>
    </header>
  );
}

export function AutomotiveInfotainmentCluster({
  runtime,
  cameraOn,
  sessionActive,
  duration,
  presentation,
  liveWarning,
  phoneStatus,
  prefs,
  product,
  demoAllowed,
  handStatus,
  showHead,
  privatePreview,
}) {
  const [subTab, setSubTab] = useState("overview"); // overview | head3d | hand | profile
  const attention = runtime.attention || {};
  const eyeState = cameraOn ? attention.eye_state || "UNKNOWN" : "UNKNOWN";
  const mouthState = cameraOn ? attention.mouth?.state || "UNKNOWN" : "UNKNOWN";
  const attentionState = cameraOn ? attention.attention_state || "UNKNOWN" : "UNKNOWN";
  const gazeDir = runtime.l2csGaze?.valid
    ? runtime.l2csGaze.direction
    : runtime.gaze?.valid
      ? runtime.gaze.direction
      : "UNKNOWN";
  const phoneConfirmed = Boolean(runtime.phoneAttention?.warning);
  const phoneVisible = cameraOn && phoneStatus === "PHONE_DETECTED" && !phoneConfirmed;
  const activeProfile = runtime.runtimeProfile?.snapshot?.active_profile || "standard";
  const canRenderHead3D = showHead && !prefs.lowPower && !privatePreview && activeProfile !== "eco";

  const signalCards = [
    {
      id: "eye",
      icon: eyeState === "CLOSED" ? EyeOff : Eye,
      label: "Mắt",
      value: EYE_VI[eyeState] || "—",
      tone: resolveBehaviorTone({
        kind: "eyes",
        confirmedAlert: attentionState === "HIGH_RISK" && eyeState === "CLOSED",
        warning: eyeState === "CLOSED" || eyeState === "PARTIAL",
        activeOk: cameraOn && eyeState === "OPEN",
        unavailable: !cameraOn || eyeState === "UNKNOWN",
      }).tone,
    },
    {
      id: "drowsy",
      icon: Moon,
      label: "Buồn ngủ",
      value:
        attentionState === "HIGH_RISK"
          ? "Nguy cơ cao"
          : attentionState === "DROWSY"
            ? "Buồn ngủ"
            : attentionState === "NORMAL"
              ? "Tỉnh táo"
              : "—",
      tone: resolveBehaviorTone({
        kind: "drowsiness",
        confirmedAlert: attentionState === "HIGH_RISK",
        warning: attentionState === "DROWSY",
        activeOk: cameraOn && attentionState === "NORMAL",
        unavailable: !cameraOn || attentionState === "UNKNOWN",
      }).tone,
    },
    {
      id: "yawn",
      icon: Smile,
      label: "Ngáp",
      value: MOUTH_VI[mouthState] || "—",
      tone: resolveBehaviorTone({
        kind: "yawn",
        warning: mouthState === "YAWNING",
        analyzing: mouthState === "MOUTH_OPEN" || mouthState === "TALKING",
        activeOk: cameraOn && mouthState === "CLOSED",
        unavailable: !cameraOn || mouthState === "UNKNOWN",
      }).tone,
    },
    {
      id: "gaze",
      icon: Compass,
      label: "Hướng nhìn",
      value: GAZE_VI[String(gazeDir || "UNKNOWN").toUpperCase()] || "—",
      tone: resolveBehaviorTone({
        kind: "gaze",
        shadowOnly: Boolean(runtime.l2csGaze?.valid),
        activeOk: Boolean(cameraOn && runtime.gaze?.valid),
        unavailable: !cameraOn || (!runtime.l2csGaze?.valid && !runtime.gaze?.valid),
      }).tone,
    },
    {
      id: "phone",
      icon: Smartphone,
      label: "Điện thoại",
      value: phoneConfirmed ? "Cảnh báo" : phoneVisible ? "Trong khung" : phoneStatus === "NO_PHONE" && cameraOn ? "Không" : "—",
      tone: resolveBehaviorTone({
        kind: "phone",
        confirmedAlert: phoneConfirmed,
        objectVisible: phoneVisible,
        activeOk: Boolean(cameraOn && phoneStatus === "NO_PHONE"),
        unavailable: !cameraOn || ["MODEL_UNAVAILABLE", "STREAM_ERROR", "AWAITING_FRAME"].includes(phoneStatus),
      }).tone,
    },
  ];

  const heroTone =
    liveWarning
      ? presentation?.level === "critical"
        ? "critical"
        : "warning"
      : sessionActive && attentionState === "NORMAL"
        ? "normal"
        : "unknown";

  return (
    <section className="sd-auto-cluster" data-testid="automotive-infotainment-cluster" aria-label="Cụm thông số Màn hình Ô tô">
      {/* Large readable hero status & active safety warning */}
      <div className={`sd-auto-hero tone-${heroTone}`} role="status" aria-live="polite">
        <div className="sd-auto-hero-head">
          <span className="sd-auto-hero-kicker">
            {liveWarning ? "CẢNH BÁO AN TOÀN ĐANG KÍCH HOẠT" : "TRẠNG THÁI GIÁM SÁT TÀI XẾ"}
          </span>
          <span className="sd-auto-duration sd-tabular">{duration || "00:00"}</span>
        </div>
        <div className="sd-auto-hero-main">
          {liveWarning && <AlertTriangle size={24} className="sd-auto-alert-icon" aria-hidden="true" />}
          <div>
            <h2>{presentation?.label || "Chưa đủ dữ liệu"}</h2>
            <p>{presentation?.detail || "Giữ khuôn mặt rõ trong khung camera để bắt đầu giám sát."}</p>
          </div>
        </div>
      </div>

      {/* 5 core automotive telemetry tiles */}
      <div className="sd-auto-signals" data-testid="automotive-signal-strip">
        {signalCards.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.id} className="sd-auto-signal" data-tone={item.tone}>
              <span className="sd-auto-signal-label">
                <Icon size={13} aria-hidden="true" />
                {item.label}
              </span>
              <strong>{item.value}</strong>
            </div>
          );
        })}
      </div>

      {/* Switchable touch sub-deck for 3D Head, Virtual Hand, and AI Profile */}
      <div className="sd-auto-subtabs" role="tablist" aria-label="Tiện ích Màn hình Ô tô">
        {[
          { id: "overview", label: "Tổng quan", icon: Compass },
          { id: "head3d", label: "Đầu 3D", icon: UserRound },
          { id: "hand", label: "Cử chỉ tay", icon: Hand },
          { id: "profile", label: "AI Profile", icon: Cpu },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`automotive-tab-${tab.id}`}
              className={`sd-auto-subtab ${active ? "is-active" : ""}`}
              onClick={() => setSubTab(tab.id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="sd-auto-subpanel">
        {subTab === "overview" && (
          <div className="sd-auto-overview-grid">
            <div className="sd-auto-kpi">
              <span>Tư thế đầu (Yaw / Pitch)</span>
              <strong className="sd-tabular">
                {Number.isFinite(attention.head_pose?.yaw) ? `${attention.head_pose.yaw.toFixed(1)}°` : "—"} /{" "}
                {Number.isFinite(attention.head_pose?.pitch) ? `${attention.head_pose.pitch.toFixed(1)}°` : "—"}
              </strong>
            </div>
            <div className="sd-auto-kpi">
              <span>PERCLOS / EAR</span>
              <strong className="sd-tabular">
                {Number.isFinite(attention.perclos) ? `${Math.round(attention.perclos * 100)}%` : "—"} ·{" "}
                {Number.isFinite(attention.ear?.average) ? attention.ear.average.toFixed(2) : "—"}
              </strong>
            </div>
            <div className="sd-auto-kpi">
              <span>Bàn tay &amp; Cử chỉ</span>
              <strong>{runtime.hand?.menuOpen ? "Bảng ảo đang mở" : handStatus?.code === "READY" ? "Sẵn sàng" : "Demo đứng yên"}</strong>
            </div>
            <div className="sd-auto-kpi">
              <span>Ghi chú an toàn</span>
              <strong>Chỉ dùng khi ngồi yên (Demo)</strong>
            </div>
          </div>
        )}

        {subTab === "head3d" && (
          <div className="sd-auto-head3d-wrap">
            {canRenderHead3D ? (
              <Suspense fallback={<p className="hud-loading">Đang nạp đầu 3D…</p>}>
                <DriverHead3D
                  reducedMotion={prefs.reducedMotion}
                  engineeringMode={prefs.mode === "engineering"}
                  observationRef={runtime.observationRef}
                  metricsRef={runtime.vision.metricsRef}
                  gazeRef={runtime.l2csGaze?.gazeRef}
                />
              </Suspense>
            ) : (
              <p className="sd-auto-muted">
                Mô hình đầu 3D đang tạm tắt để tối ưu hiệu năng ({activeProfile === "eco" ? "Eco Mode" : "Low Power / Privacy"}).
              </p>
            )}
          </div>
        )}

        {subTab === "hand" && (
          <div className="sd-auto-hand-panel">
            <p className="sd-auto-muted">{handStatus?.message || "Bật Demo đứng yên để dùng cử chỉ tay."}</p>
            <div className="sd-auto-hand-toggles">
              <label className="sd-toggle">
                <input
                  type="checkbox"
                  checked={Boolean(product.stationaryDemo)}
                  onChange={(e) => {
                    if (e.target.checked && prefs.mode !== "engineering") {
                      product.update({ mode: "engineering" });
                    }
                    product.setStationaryDemo(e.target.checked);
                  }}
                />
                <span>Xe dừng yên (Demo)</span>
              </label>
              <label className="sd-toggle">
                <input
                  type="checkbox"
                  disabled={!demoAllowed}
                  checked={Boolean(runtime.hand?.settings?.enabled)}
                  onChange={(e) =>
                    runtime.hand?.updateSettings((s) => ({
                      ...s,
                      enabled: e.target.checked,
                      ...(e.target.checked ? { tracking: true } : {}),
                    }))
                  }
                />
                <span>Bật bảng ảo (Open Palm)</span>
              </label>
            </div>
          </div>
        )}

        {subTab === "profile" && (
          <div className="sd-auto-profile-panel">
            <div className="sd-auto-profile-pills">
              {[
                { id: "eco", label: "Eco (Nhẹ nhất)" },
                { id: "standard", label: "Standard" },
                { id: "advanced_demo", label: "Advanced AI Demo" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`sd-auto-pill-btn ${activeProfile === p.id ? "is-active" : ""}`}
                  onClick={() => void runtime.runtimeProfile?.applyProfile?.(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="sd-auto-muted">
              Khuyến nghị chọn <strong>Eco</strong> hoặc <strong>Standard</strong> trên điện thoại để giữ mượt camera và tiết kiệm pin.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

export function AutomotiveBottomDock({
  cameraOn,
  openingCamera,
  onStartCamera,
  onStopCamera,
  onAudioTest,
  onToggleOverlay,
  onOpenCalibration,
  onToggleFullscreen,
  isFullscreen,
  onExit,
}) {
  return (
    <footer className="sd-auto-dock" data-testid="automotive-bottom-dock" aria-label="Thanh điều khiển cảm ứng Màn hình Ô tô">
      <button
        type="button"
        className={cameraOn ? "sd-auto-dock-btn is-danger" : "sd-auto-dock-btn is-primary"}
        disabled={openingCamera}
        onClick={cameraOn ? onStopCamera : onStartCamera}
      >
        {cameraOn ? <Square size={17} aria-hidden="true" /> : <Camera size={17} aria-hidden="true" />}
        <span>{cameraOn ? "Dừng Cam" : "Bật Cam"}</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onAudioTest}>
        <Volume2 size={17} aria-hidden="true" />
        <span>Âm thanh</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onToggleOverlay}>
        <Layers size={17} aria-hidden="true" />
        <span>Lớp AI</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onOpenCalibration}>
        <Crosshair size={17} aria-hidden="true" />
        <span>Hiệu chuẩn</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onToggleFullscreen}>
        {isFullscreen ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
        <span>{isFullscreen ? "Thu nhỏ" : "Toàn MH"}</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onExit}>
        <LogOut size={17} aria-hidden="true" />
        <span>Thoát</span>
      </button>
    </footer>
  );
}
