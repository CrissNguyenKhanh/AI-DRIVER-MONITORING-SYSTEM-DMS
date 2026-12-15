import { lazy, Suspense, useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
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
  RefreshCw,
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
const GAZE_VI = {
  FORWARD: "Thẳng",
  CENTER: "Thẳng",
  LEFT: "Trái",
  RIGHT: "Phải",
  UP: "Lên",
  DOWN: "Xuống",
  LOOKING_DOWN: "Nhìn xuống",
  AWAY: "Lệch hướng",
  CAMERA_LEFT: "Trái",
  CAMERA_RIGHT: "Phải",
  UNKNOWN: "Chưa chuẩn",
};

const ORIENTATION_LABEL_VI = {
  portrait: "Dọc (Portrait)",
  "landscape-left": "Ngang · Cam trái",
  "landscape-right": "Ngang · Cam phải",
  landscape: "Ngang (Landscape)",
};

function formatClock(ms) {
  return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export function AutomotiveTopBar({
  driverName,
  sessionActive,
  cameraOn,
  presentation,
  runtimeProfile,
  orientation,
  fullscreenSupported = true,
  isFullscreen,
  immersiveExpand = false,
  isIPhone = false,
  onToggleExpand,
  onExit,
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const activeProfile = runtimeProfile?.snapshot?.active_profile || "standard";
  const expandActive = fullscreenSupported ? isFullscreen : immersiveExpand;
  const expandLabel = expandActive ? "Thu gọn" : fullscreenSupported ? "Toàn MH" : "Mở rộng";

  return (
    <header className="sd-auto-topbar" data-testid="automotive-display-topbar" aria-label="SafeDrive Automotive Display Header">
      <div className="sd-auto-brand">
        <span className="sd-auto-brand-icon" aria-hidden="true">
          <ScanLine size={15} />
        </span>
        <div className="sd-auto-brand-text">
          <strong>{isIPhone ? "iPhone Automotive" : "SafeDrive Display"}</strong>
          <span>STATIONARY DEMO</span>
        </div>
      </div>

      <div className="sd-auto-top-status">
        <span className="sd-auto-clock sd-tabular">{formatClock(now)}</span>
        <StatusBadge
          status={sessionActive ? "NORMAL" : "UNKNOWN"}
          label={sessionActive ? `${driverName}` : `${driverName} · Chờ`}
          size="sm"
          dot
        />
        <span className="sd-auto-chip" data-active={cameraOn}>
          <Camera size={11} aria-hidden="true" /> {cameraOn ? "CAM ON" : "CAM OFF"}
        </span>
        <span className="sd-auto-chip">
          <Cpu size={11} aria-hidden="true" /> {activeProfile.toUpperCase()}
        </span>
        {orientation && !expandActive && (
          <span className="sd-auto-chip" data-testid="automotive-orientation-chip">
            {ORIENTATION_LABEL_VI[orientation] || orientation}
          </span>
        )}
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
          className={`sd-auto-btn ${expandActive ? "is-active" : ""}`}
          data-testid="automotive-expand-btn"
          aria-pressed={expandActive}
          onClick={onToggleExpand}
          aria-label={expandLabel}
          title={expandLabel}
        >
          {expandActive ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
          <span className="sd-auto-btn-text">{expandLabel}</span>
        </button>
        <button
          type="button"
          className="sd-auto-exit-btn"
          data-testid="automotive-exit-btn"
          onClick={onExit}
        >
          <LogOut size={14} aria-hidden="true" />
          <span>Thoát</span>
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
  handContextStatus,
  showHead,
  privatePreview,
  orientation = "landscape",
  immersiveExpand = false,
  isIPhone = false,
  isStandalone = false,
  activeTab,
  onChangeTab,
  onQuickCalibrate,
  onResetNeutralPose,
  calibrationBusy = false,
  calibrationFeedback = "",
  onApplyMobileDemoPreset,
  mobilePresetBusy = false,
}) {
  const [internalTab, setInternalTab] = useState("overview");
  const subTab = activeTab || internalTab;
  const setSubTab = onChangeTab || setInternalTab;

  const attention = runtime.attention || {};
  const eyeState = cameraOn ? attention.eye_state || "UNKNOWN" : "UNKNOWN";
  const mouthState = cameraOn ? attention.mouth?.state || "UNKNOWN" : "UNKNOWN";
  const attentionState = cameraOn ? attention.attention_state || "UNKNOWN" : "UNKNOWN";
  const headPoseCal = attention.head_pose?.calibration || {};
  const rawYaw = headPoseCal.raw_yaw;
  const rawPitch = headPoseCal.raw_pitch;
  const gazeDir = runtime.l2csGaze?.valid
    ? runtime.l2csGaze.direction
    : runtime.gaze?.valid
      ? runtime.gaze.direction
      : "UNKNOWN";
  const gazeCalibrated = Boolean(runtime.gaze?.calibrated || runtime.l2csGaze?.calibration?.complete);
  const phoneConfirmed = Boolean(runtime.phoneAttention?.warning);
  const phoneVisible = cameraOn && phoneStatus === "PHONE_DETECTED" && !phoneConfirmed;
  const activeProfile = runtime.runtimeProfile?.snapshot?.active_profile || "standard";
  const canRenderHead3D = showHead && !prefs.lowPower && !privatePreview && activeProfile !== "eco";
  const openProgressPct =
    handStatus?.code === "OPEN_PROGRESS" && runtime.hand?.settings?.debounceMs
      ? Math.min(100, Math.round((100 * (runtime.hand.durationMs || 0)) / runtime.hand.settings.debounceMs))
      : 0;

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
      value: runtime.gaze?.calibrating
        ? `Chuẩn ${runtime.gaze.calibrationSamples || 0}/12`
        : GAZE_VI[String(gazeDir || "UNKNOWN").toUpperCase()] || "Chưa chuẩn",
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

  const heroTone = liveWarning
    ? presentation?.level === "critical"
      ? "critical"
      : "warning"
    : sessionActive && attentionState === "NORMAL"
      ? "normal"
      : "unknown";

  return (
    <section
      className="sd-auto-cluster"
      data-testid="automotive-infotainment-cluster"
      data-subtab={subTab}
      aria-label="Cụm thông số Màn hình Ô tô"
    >
      {/* Large readable hero status & active safety warning */}
      <div className={`sd-auto-hero tone-${heroTone}`} role="status" aria-live="polite">
        <div className="sd-auto-hero-head">
          <span className="sd-auto-hero-kicker">
            {liveWarning ? "CẢNH BÁO AN TOÀN" : "GIÁM SÁT TÀI XẾ"}
          </span>
          <span className="sd-auto-duration sd-tabular">{duration || "00:00"}</span>
        </div>
        <div className="sd-auto-hero-main">
          {liveWarning && <AlertTriangle size={20} className="sd-auto-alert-icon" aria-hidden="true" />}
          <div>
            <h2>{presentation?.label || "Chưa đủ dữ liệu"}</h2>
            <p>
              {attention?.drowsiness?.stage === "BLINK_TRANSIENT" && attentionState !== "DROWSY"
                ? "Chớp mắt tự nhiên · hệ thống loại trừ buồn ngủ giả."
                : presentation?.detail || "Giữ khuôn mặt rõ trong khung camera."}
            </p>
          </div>
        </div>
      </div>

      {/* 5 core automotive telemetry tiles — 3+2 grid guarantees zero text clipping on iPhone 15 Pro Max */}
      <div className="sd-auto-signals" data-testid="automotive-signal-strip">
        {signalCards.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.id} className="sd-auto-signal" data-signal-id={item.id} data-tone={item.tone}>
              <span className="sd-auto-signal-label">
                <Icon size={12} aria-hidden="true" />
                {item.label}
              </span>
              <strong>{item.value}</strong>
            </div>
          );
        })}
      </div>

      {/* In Immersive Expand mode, replace subtabs with a clean live telemetry strip */}
      {immersiveExpand ? (
        <div className="sd-auto-overview-grid sd-auto-immersive-metrics" data-testid="automotive-immersive-metrics">
          <div className="sd-auto-kpi">
            <span>Đầu (Yaw / Pitch)</span>
            <strong className="sd-tabular">
              {Number.isFinite(attention.head_pose?.yaw) ? `${attention.head_pose.yaw.toFixed(1)}°` : "—"} /{" "}
              {Number.isFinite(attention.head_pose?.pitch) ? `${attention.head_pose.pitch.toFixed(1)}°` : "—"}
            </strong>
          </div>
          <div className="sd-auto-kpi">
            <span>EAR / PERCLOS</span>
            <strong className="sd-tabular">
              {Number.isFinite(attention.ear?.average) ? attention.ear.average.toFixed(2) : "—"} ·{" "}
              {Number.isFinite(attention.perclos) ? `${Math.round(attention.perclos * 100)}%` : "—"}
            </strong>
          </div>
        </div>
      ) : (
        <>
          {/* Switchable touch sub-deck */}
          <div className="sd-auto-subtabs" role="tablist" aria-label="Tiện ích Màn hình Ô tô">
        {[
          { id: "overview", label: "Tổng quan", icon: Compass },
          { id: "head3d", label: "Đầu 3D", icon: UserRound },
          { id: "hand", label: "Cử chỉ", icon: Hand },
          { id: "profile", label: "Chuẩn & AI", icon: Cpu },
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
              <Icon size={13} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="sd-auto-subpanel">
        {subTab === "overview" && (
          <div className="sd-auto-overview-grid">
            <div className="sd-auto-kpi">
              <span>Đầu (Yaw / Pitch)</span>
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
              <span>Chuẩn gốc ({ORIENTATION_LABEL_VI[orientation] || orientation})</span>
              <strong>
                {headPoseCal.source === "explicit"
                  ? `Đã bù (${headPoseCal.neutral_yaw ?? 0}° / ${headPoseCal.neutral_pitch ?? 0}°)`
                  : gazeCalibrated
                    ? "Đã chuẩn hướng nhìn"
                    : "Chạm Hiệu chuẩn khi nhìn thẳng"}
              </strong>
            </div>
            <div className="sd-auto-kpi">
              <span>Cử chỉ tay</span>
              <strong>
                {runtime.hand?.menuOpen
                  ? "Bảng ảo đang mở"
                  : handStatus?.code === "OPEN_PROGRESS"
                    ? `Đang mở ${openProgressPct}%`
                    : handStatus?.code === "AWAITING_OPEN"
                      ? "Giơ lòng bàn tay mở"
                      : "Vào tab Cử chỉ để bật"}
              </strong>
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
                Đầu 3D đang tạm tắt ({activeProfile === "eco" ? "Eco Mode" : "Low Power / Privacy"}).
              </p>
            )}
          </div>
        )}

        {subTab === "hand" && (
          <div className="sd-auto-hand-panel" data-testid="automotive-hand-panel">
            <div className="sd-auto-hand-steps">
              <div className="sd-auto-hand-step-row">
                <span>1. Chế độ Demo / kỹ thuật</span>
                <strong style={{ color: prefs.mode === "engineering" ? "var(--sd-normal)" : "var(--sd-warning)" }}>
                  {prefs.mode === "engineering" ? "ĐÃ BẬT" : "CHƯA BẬT"}
                </strong>
              </div>
              <div className="sd-auto-hand-step-row">
                <span>2. Phiên tài xế &amp; Model tay</span>
                <strong style={{ color: sessionActive && runtime.hand?.modelState === "ready" ? "var(--sd-normal)" : "var(--sd-warning)" }}>
                  {!sessionActive
                    ? "Chờ xác minh mặt"
                    : runtime.hand?.modelState === "ready"
                      ? `Sẵn sàng (${(runtime.hand?.fps || 0).toFixed(1)} fps)`
                      : runtime.hand?.modelState || "Đang tải…"}
                </strong>
              </div>
              <div className="sd-auto-hand-step-row">
                <span>3. Cấp quyền PARKED_DEMO (Server)</span>
                <strong
                  data-testid="hand-context-server-status"
                  style={{
                    color:
                      handContextStatus?.state === "authorized"
                        ? "var(--sd-normal)"
                        : handContextStatus?.state === "denied"
                          ? "var(--sd-critical)"
                          : "var(--sd-text-secondary)",
                  }}
                >
                  {handContextStatus?.state === "authorized"
                    ? "ĐÃ CẤP QUYỀN"
                    : handContextStatus?.state === "authorizing"
                      ? "Đang xin quyền…"
                      : handContextStatus?.state === "denied"
                        ? `Bị chặn (${handContextStatus.reason || "denied"})`
                        : "Chờ xác nhận xe dừng"}
                </strong>
              </div>
              <div className="sd-auto-hand-step-row">
                <span>4. Trạng thái cử chỉ live</span>
                <strong data-testid="automotive-hand-readiness" data-state={handStatus?.code}>
                  {runtime.hand?.gesture?.label
                    ? `${runtime.hand.gesture.label} (${Number.isFinite(runtime.hand.gesture.prob) ? Math.round(runtime.hand.gesture.prob * 100) : 0}%)`
                    : handStatus?.code || "STANDBY"}
                </strong>
              </div>
            </div>

            <p className="sd-auto-muted">
              <strong>Lý do / Hướng dẫn:</strong> {handStatus?.message || "Xác nhận Xe dừng yên và bật Bảng ảo để dùng Open Palm."}
            </p>

            {activeProfile === "eco" && (
              <button
                type="button"
                className="sd-auto-pill-btn is-active"
                onClick={() => void runtime.runtimeProfile?.applyProfile?.("standard")}
              >
                Eco đang tắt Hand Tracking — Chuyển sang Standard
              </button>
            )}

            <div className="sd-auto-hand-toggles">
              <label className="sd-toggle">
                <input
                  type="checkbox"
                  data-testid="auto-stationary-confirm"
                  checked={Boolean(product.stationaryDemo)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (checked && prefs.mode !== "engineering") {
                      product.update({ mode: "engineering", lowPower: false });
                    }
                    product.setStationaryDemo(checked);
                    if (checked && runtime.hand) {
                      runtime.hand.updateSettings((s) => ({ ...s, tracking: true }));
                    }
                  }}
                />
                <span>Tôi xác nhận xe đang dừng yên (PARKED_DEMO)</span>
              </label>
              <label className="sd-toggle">
                <input
                  type="checkbox"
                  data-testid="auto-virtual-hand-enable"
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
                <span>Bật bảng ảo (Giơ lòng bàn tay mở 0,6s)</span>
              </label>
            </div>
          </div>
        )}

        {subTab === "profile" && (
          <div className="sd-auto-profile-panel" data-testid="automotive-profile-cal-panel">
            {/* Orientation-aware Quick Calibration directly inside Automotive Display */}
            <div className="sd-auto-cal-panel">
              <p className="sd-auto-muted">
                <strong>Hiệu chuẩn góc camera ({ORIENTATION_LABEL_VI[orientation] || orientation}):</strong>{" "}
                Trên iPhone xoay ngang, ống kính trước nằm lệch bên nên nhìn thẳng tâm màn hình có thể lệch góc Yaw ~15–20°.
                Nhìn thẳng vào <strong>tâm màn hình</strong>, giữ đầu tự nhiên 2 giây rồi nhấn nút bên dưới để đặt chuẩn 0° &amp; hướng nhìn.
              </p>
              <div className="sd-auto-hand-toggles">
                <button
                  type="button"
                  className="sd-auto-pill-btn is-active"
                  data-testid="auto-quick-calibrate-btn"
                  disabled={!cameraOn || calibrationBusy}
                  onClick={onQuickCalibrate}
                >
                  <Crosshair size={13} aria-hidden="true" style={{ marginRight: 4, verticalAlign: "-2px" }} />
                  {calibrationBusy ? "Đang hiệu chuẩn…" : "Đặt góc thẳng & Hướng nhìn"}
                </button>
                {headPoseCal.source === "explicit" && (
                  <button
                    type="button"
                    className="sd-auto-pill-btn"
                    data-testid="auto-reset-neutral-btn"
                    onClick={onResetNeutralPose}
                  >
                    <RefreshCw size={13} aria-hidden="true" style={{ marginRight: 4, verticalAlign: "-2px" }} />
                    Đặt lại 0° gốc
                  </button>
                )}
              </div>
              {(Number.isFinite(rawYaw) || Number.isFinite(rawPitch)) && (
                <p className="sd-auto-muted sd-tabular">
                  Góc gốc camera: Yaw {Number.isFinite(rawYaw) ? `${rawYaw.toFixed(1)}°` : "—"} · Pitch{" "}
                  {Number.isFinite(rawPitch) ? `${rawPitch.toFixed(1)}°` : "—"} · Đã bù:{" "}
                  {Number.isFinite(headPoseCal.neutral_yaw) ? `${headPoseCal.neutral_yaw.toFixed(1)}°` : "0°"}
                </p>
              )}
              {calibrationFeedback && (
                <p className="sd-auto-muted" data-testid="auto-calibration-feedback" style={{ color: "var(--sd-accent)" }}>
                  <CheckCircle2 size={12} aria-hidden="true" style={{ marginRight: 4, verticalAlign: "-2px" }} />
                  {calibrationFeedback}
                </p>
              )}
            </div>

            {/* Mobile Demo Preset + AI Profile Selector */}
            <div className="sd-auto-profile-pills">
              {onApplyMobileDemoPreset && (
                <button
                  type="button"
                  className={`sd-auto-pill-btn ${activeProfile === "standard" && prefs.mode === "engineering" ? "is-active" : ""}`}
                  data-testid="auto-mobile-demo-preset-btn"
                  disabled={mobilePresetBusy}
                  onClick={onApplyMobileDemoPreset}
                >
                  {mobilePresetBusy ? "Đang áp dụng…" : "Preset Demo Di động (Standard)"}
                </button>
              )}
              {[
                { id: "eco", label: "Eco" },
                { id: "standard", label: "Standard" },
                { id: "advanced_demo", label: "Advanced AI" },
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
              Mặc định khuyến nghị <strong>Standard</strong> trên iPhone để vừa chạy FaceMesh + Phone V1 + Cử chỉ tay mà không quá tải.
            </p>
            {isIPhone && !isStandalone && (
              <p className="sd-auto-muted" data-testid="iphone-pwa-tip" style={{ color: "var(--sd-accent)" }}>
                <strong>Mẹo iPhone toàn màn hình:</strong> Bấm Chia sẻ (Share) → <strong>Thêm vào MH chính</strong> để ẩn hoàn toàn thanh Safari khi demo.
              </p>
            )}
          </div>
        )}
      </div>
        </>
      )}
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
  onQuickCalibrate,
  onFocusHandTab,
  onToggleExpand,
  handActive = false,
  expandActive = false,
  fullscreenSupported = true,
  calibrationBusy = false,
}) {
  return (
    <footer className="sd-auto-dock" data-testid="automotive-bottom-dock" aria-label="Thanh điều khiển cảm ứng Màn hình Ô tô">
      <button
        type="button"
        className={cameraOn ? "sd-auto-dock-btn is-danger" : "sd-auto-dock-btn is-primary"}
        disabled={openingCamera}
        onClick={cameraOn ? onStopCamera : onStartCamera}
      >
        {cameraOn ? <Square size={15} aria-hidden="true" /> : <Camera size={15} aria-hidden="true" />}
        <span>{cameraOn ? "Dừng Cam" : "Bật Cam"}</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onAudioTest}>
        <Volume2 size={15} aria-hidden="true" />
        <span>Âm thanh</span>
      </button>
      <button type="button" className="sd-auto-dock-btn" onClick={onToggleOverlay}>
        <Layers size={15} aria-hidden="true" />
        <span>Lớp AI</span>
      </button>
      <button
        type="button"
        className="sd-auto-dock-btn"
        data-testid="automotive-dock-calibrate"
        disabled={calibrationBusy}
        onClick={onQuickCalibrate}
      >
        <Crosshair size={15} aria-hidden="true" />
        <span>Hiệu chuẩn</span>
      </button>
      <button
        type="button"
        className={`sd-auto-dock-btn ${handActive ? "is-active" : ""}`}
        data-testid="automotive-dock-hand"
        onClick={onFocusHandTab}
      >
        <Hand size={15} aria-hidden="true" />
        <span>Cử chỉ</span>
      </button>
      <button
        type="button"
        className={`sd-auto-dock-btn ${expandActive ? "is-active" : ""}`}
        data-testid="automotive-dock-expand"
        aria-pressed={expandActive}
        onClick={onToggleExpand}
      >
        {expandActive ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
        <span>{expandActive ? "Thu gọn" : fullscreenSupported ? "Toàn MH" : "Mở rộng"}</span>
      </button>
    </footer>
  );
}
