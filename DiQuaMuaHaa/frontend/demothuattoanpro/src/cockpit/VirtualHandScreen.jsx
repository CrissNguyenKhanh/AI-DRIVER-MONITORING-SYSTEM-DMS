import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Crosshair,
  Gauge,
  Hand,
  MapPin,
  Music,
  Navigation,
  Phone,
  Settings,
  X,
} from "lucide-react";
import { PANEL_DESTINATIONS, VirtualHandController, VIRTUAL_APPS } from "../dms/virtualHand.js";
import { normalizeHandGestureLabel } from "../dms/handControl.js";
import { dmsAuthHeaders } from "../utils/authApi.js";

const APPS = {
  maps: { icon: MapPin, label: "Bản đồ (Demo)" },
  music: { icon: Music, label: "Nhạc (Demo)" },
  phonecall: { icon: Phone, label: "Điện thoại (Demo)" },
};

const NAV_ICONS = {
  monitor: Gauge,
  diagnostics: Activity,
  calibration: Crosshair,
  analytics: BarChart3,
  simulation: Navigation,
  settings: Settings,
};

function captureHandTaskJpeg(video, maxW = 240) {
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, maxW / video.videoWidth);
  const w = Math.max(120, Math.round(video.videoWidth * scale));
  const h = Math.max(90, Math.round(video.videoHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.72);
}

export default function VirtualHandScreen({
  hand,
  handsRef,
  videoRef = null,
  handTaskEnabled = false,
  contextAuthorizedExternally = false,
  getContext,
  active,
  onNavigateView,
  virtualPointerRef,
  apiBase,
  driverId,
  sessionId,
  alertActive = false,
}) {
  const navigate = useNavigate();
  const latest = useRef(null);
  const machine = useRef(new VirtualHandController());
  const lastSyncRef = useRef(0);
  const [view, setView] = useState({ state: "HAND DETECTED", pointer: null, progress: 0, cooldownRemainingMs: 0 });
  const [activeDestIndex, setActiveDestIndex] = useState(0);
  const [backendStatus, setBackendStatus] = useState(null);

  useEffect(() => {
    latest.current = { hand, handsRef, videoRef, handTaskEnabled, getContext, active, virtualPointerRef, apiBase, driverId, sessionId, alertActive };
  });

  // Fallback context grant if rendered standalone without CockpitView parent lifecycle.
  useEffect(() => {
    if (contextAuthorizedExternally) return undefined;
    const canAuthorize = Boolean(active && hand?.settings?.enabled && hand?.settings?.tracking && apiBase && driverId && sessionId);
    if (!canAuthorize) return undefined;
    const ctrl = new AbortController();
    void fetch(`${apiBase}/api/dms/hand/context`, {
      method: "POST",
      signal: ctrl.signal,
      headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        driver_id: driverId,
        session_id: String(sessionId),
        context: "PARKED_DEMO",
        stationary_demo_confirmed: true,
      }),
    }).catch(() => {});
    return () => {
      ctrl.abort();
      void fetch(`${apiBase}/api/dms/hand/context`, {
        method: "POST",
        headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          driver_id: driverId,
          session_id: String(sessionId),
          context: "DRIVING",
        }),
      }).catch(() => {});
    };
  }, [contextAuthorizedExternally, active, hand?.settings?.enabled, hand?.settings?.tracking, apiBase, driverId, sessionId]);

  useEffect(() => {
    const controller = machine.current;
    const timer = setInterval(() => {
      const v = latest.current;
      if (!v?.hand) return;
      const now = performance.now();
      const context = JSON.stringify(v.getContext());
      const enabled = v.active && v.hand.settings.enabled && v.hand.settings.tracking;
      const next = controller.update({
        observation: v.handsRef?.current,
        context,
        now,
        enabled,
        // Opening still requires a qualified classifier gesture. Once open,
        // fresh one-hand landmarks drive pointer/pinch even if the label changes.
        qualified: v.hand.menuOpen,
        open: v.hand.menuOpen,
        gain: v.hand.settings.sensitivity,
        cooldownMs: v.hand.settings.cooldownMs,
        lostMs: 2500,
      });
      if (v.virtualPointerRef) {
        v.virtualPointerRef.current = {
          active: Boolean(enabled && v.hand.menuOpen && next.pointer),
          pointer: next.pointer,
          progress: next.progress,
          pinchActive: next.pinchActive,
          gestureLabel: normalizeHandGestureLabel(v.hand.gesture?.label),
        };
      }
      if (next.action) v.hand.manualAction(next.action);
      if (next.swipe === "SWIPE_RIGHT") {
        setActiveDestIndex((idx) => (idx + 1) % PANEL_DESTINATIONS.length);
      } else if (next.swipe === "SWIPE_LEFT") {
        setActiveDestIndex((idx) => (idx - 1 + PANEL_DESTINATIONS.length) % PANEL_DESTINATIONS.length);
      }
      setView(next);

      // Throttled non-blocking backend HandGestureEngine (+ optional MediaPipe .task) sync in PARKED_DEMO context.
      if (enabled && v.apiBase && v.driverId && v.sessionId && now - lastSyncRef.current >= 450) {
        lastSyncRef.current = now;
        const obs = v.handsRef?.current;
        const firstHand = obs?.hands?.[0];
        const taskImage = v.handTaskEnabled ? captureHandTaskJpeg(v.videoRef?.current, 240) : null;
        void fetch(`${v.apiBase}/api/dms/hand/gesture`, {
          method: "POST",
          headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            driver_id: v.driverId,
            session_id: String(v.sessionId),
            context: "PARKED_DEMO",
            timestamp_ms: Math.round(now),
            hand_count: obs?.state === "HAND_DETECTED" ? (obs.hands?.length || 0) : 0,
            gesture: normalizeHandGestureLabel(v.hand.gesture?.label),
            confidence: v.hand.gesture?.prob ?? null,
            landmarks: firstHand?.landmarks?.map((p) => [p.x, p.y, p.z || 0]) ?? null,
            hand_id: firstHand?.handedness ?? null,
            ...(taskImage ? { image: taskImage } : {}),
            active_safety_alert: Boolean(v.alertActive),
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.status) setBackendStatus(data);
          })
          .catch(() => {});
      }
    }, 100);
    return () => {
      clearInterval(timer);
      controller.reset();
      if (latest.current?.virtualPointerRef) {
        latest.current.virtualPointerRef.current = { active: false, pointer: null, progress: 0, pinchActive: false };
      }
    };
  }, []);

  if (!hand?.menuOpen || !active || hand.modelState !== "ready" || !hand.settings.enabled || !hand.settings.tracking) {
    return null;
  }

  const progressPct = Math.round((view.progress || 0) * 100);
  const ringCircumference = 2 * Math.PI * 14;
  const ringOffset = ringCircumference * (1 - (view.progress || 0));
  const confidencePct = Number.isFinite(hand.gesture?.prob) ? `${Math.round(hand.gesture.prob * 100)}%` : "—";
  const isLost = view.state.includes("LOST") || view.state.includes("TWO HANDS");
  const cooldownPct = Math.min(100, Math.round(((view.cooldownRemainingMs || 0) / (hand.settings.cooldownMs || 1500)) * 100));

  function openDestination(dest) {
    if (dest.kind === "route" && dest.to) {
      navigate(dest.to);
    } else if (onNavigateView) {
      onNavigateView(dest.id);
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      hand.manualAction("close_menu");
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveDestIndex((idx) => (idx + 1) % PANEL_DESTINATIONS.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveDestIndex((idx) => (idx - 1 + PANEL_DESTINATIONS.length) % PANEL_DESTINATIONS.length);
    } else if (event.key === "Enter") {
      const dest = PANEL_DESTINATIONS[activeDestIndex];
      if (dest) {
        event.preventDefault();
        openDestination(dest);
      }
    }
  }

  return (
    <section
      className={`virtual-hand-screen ${isLost ? "is-lost" : ""}`}
      data-testid="virtual-hand-screen"
      aria-label="Virtual hand controls"
      onKeyDown={handleKeyDown}
    >
      <header>
        <div className="virtual-hand-head-meta">
          <span className="eyebrow">VIRTUAL HAND SCREEN · PARKED DEMO / SIMULATION ONLY</span>
          <p role="status" className="virtual-hand-status">
            <Hand size={14} aria-hidden="true" /> {view.state}
            <span className="virtual-hand-conf">
              Gesture: {normalizeHandGestureLabel(hand.gesture?.label)} ({confidencePct})
              {backendStatus?.status ? ` · Engine: ${backendStatus.status}` : ""}
            </span>
          </p>
        </div>

        <div className="virtual-hand-ring-wrap" title="Tiến độ giữ chọn (Activation progress)">
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="14" fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r="14"
              fill="none"
              stroke={view.pinchActive ? "#22d3ee" : "#82e4d2"}
              strokeWidth="3"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
              transform="rotate(-90 18 18)"
            />
          </svg>
          <span>{progressPct}%</span>
        </div>

        <button
          type="button"
          className="virtual-hand-close"
          onClick={() => hand.manualAction("close_menu")}
          aria-label="Đóng màn hình tay"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      {cooldownPct > 0 && (
        <div className="virtual-hand-cooldown" role="status" aria-label="Cooldown">
          <span>Cooldown {(view.cooldownRemainingMs / 1000).toFixed(1)}s</span>
          <div className="virtual-hand-cooldown-bar"><i style={{ width: `${cooldownPct}%` }} /></div>
        </div>
      )}

      <div className="virtual-hand-surface" data-testid="virtual-hand-surface">
        {VIRTUAL_APPS.map((key) => {
          const AppIcon = APPS[key].icon;
          const hovered = view.hover === key;
          return (
            <button
              key={key}
              type="button"
              className={`${hovered ? "hand-hover" : ""} ${hovered && view.pinchActive ? "hand-pinching" : ""}`}
              data-testid={`virtual-${key}`}
              onClick={() => hand.manualAction(key)}
            >
              <span className="virtual-hand-icon" aria-hidden="true">
                <AppIcon size={18} />
              </span>
              <span>{APPS[key].label}</span>
              <i style={{ width: `${hovered ? progressPct : 0}%` }} />
            </button>
          );
        })}
        {view.pointer && (
          <i
            className={`virtual-hand-pointer ${view.pinchActive ? "is-pinching" : ""}`}
            data-testid="hand-pointer"
            style={{ left: `${view.pointer.x * 100}%`, top: `${view.pointer.y * 100}%` }}
          />
        )}
      </div>

      <div className="virtual-hand-nav-strip" role="group" aria-label="Điều hướng cockpit (chuột / bàn phím / swipe)">
        {PANEL_DESTINATIONS.map((dest, index) => {
          const Icon = NAV_ICONS[dest.id] || Gauge;
          return (
            <button
              key={dest.id}
              type="button"
              className={`virtual-hand-nav-btn ${index === activeDestIndex ? "is-selected" : ""}`}
              onClick={() => {
                setActiveDestIndex(index);
                openDestination(dest);
              }}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{dest.label}</span>
            </button>
          );
        })}
      </div>

      <small className="virtual-hand-guide">
        <strong>Thao tác nhanh:</strong> Trỏ ngón trỏ vào ô (giữ đầy vòng {progressPct}%) → <strong>Chụm ngón cái &amp; trỏ (Pinch)</strong> để mở ứng dụng Demo · <strong>Nắm chặt tay (Closed Fist)</strong> hoặc <code>Esc</code> để đóng · Swipe trái/phải đổi mục. {view.pinchActive ? "Đang nhận Pinch!" : Number.isFinite(view.pinchRatio) ? `Khoảng chụm: ${view.pinchRatio.toFixed(2)}` : ""}
      </small>
      <p aria-live="polite" data-testid="virtual-action" data-action={hand.lastAction?.action || ""}>
        {hand.lastAction && APPS[hand.lastAction.action]
          ? `ACTION COMPLETED · ${APPS[hand.lastAction.action].label} demo`
          : view.swipe
            ? `GESTURE SWIPE · ${view.swipe}`
            : "GESTURE RECOGNIZED · open"}
      </p>
    </section>
  );
}
