import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { createCockpitApi } from "./cockpitApi.js";
import { createDriverFlow, backendExpiry } from "./driverFlow.js";
import { captureFreshFrames, QUALITY_MESSAGES } from "./capture.js";
import { alertSignalMessage, attentionPresentation, cockpitLifecycle, pendingMonitorPresentation, systemHealthState } from "./cockpitState.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";
import "./cockpit.css";
import "./restoration.css";
import VisionOverlay from "../dms/VisionOverlay.jsx";
import HandControlPanel from "./HandControlPanel.jsx";
import GazePanel from "./GazePanel.jsx";
import GazeDirectionOverlay from "../dms/GazeDirectionOverlay.jsx";
import ValidationPanel from "./ValidationPanel.jsx";
import PhoneStudyPanel from "./PhoneStudyPanel.jsx";
import VirtualHandScreen from "./VirtualHandScreen.jsx";
import SessionHistoryPanel from "./SessionHistoryPanel.jsx";
import DemoAppWorkspace from "./DemoAppWorkspace.jsx";
import {
  Activity, AlertTriangle, ArrowRight, Camera, ChevronDown, CircleCheck, Clock3, Eye, EyeOff,
  LogOut, Phone, Square, UserRound, Volume2,
} from "lucide-react";
import CockpitNavigation from "./CockpitNavigation.jsx";
import { useDmsSessionContext } from "../auth/DmsSessionContext.js";
import {useProduct} from "./ProductContext.js";
import {useLocale} from "./useLocale.js";
import {demoControlsAllowed} from "./productPreferences.js";
import {ProductSettings,PrivacyWorkspace,ProductDiagnostics} from "./V7Workspace.jsx";
import EvidencePanel from "./EvidencePanel.jsx";
import { LeftDriverHud, GazeWindshieldHud } from "./InCabinHudPanels.jsx";
import "./v7.css";
const SessionReports=lazy(()=>import('./SessionReports.jsx'));
const DriverHead3D=lazy(()=>import("../dms/DriverHead3D.jsx"));

const FACE_MESSAGES = {
  FACE_DETECTED: "cameraFaceDetected",
  NO_FACE: "cameraFaceMissing",
  FACE_PARTIAL: "cameraFacePartial",
  FACE_UNRELIABLE: "cameraFaceUnclear",
};
const EYE_MESSAGES = { OPEN: "eyesOpen", PARTIAL: "eyesPartial", CLOSED: "eyesClosed" };
const PHONE_MESSAGES = { PHONE_DETECTED: "phoneDetected", NO_PHONE: "phoneNotDetected" };
const PHONE_LABELS = { PHONE_DETECTED: "Phát hiện điện thoại", NO_PHONE: "Không có detection xác nhận",
  TRACKING: "Đang theo dõi", LOW_CONFIDENCE: "Cần xác nhận thêm", MODEL_UNAVAILABLE: "AI không khả dụng",
  STREAM_ERROR: "Mất kết quả inference", AWAITING_FRAME: "Đang chờ khung hình" };
const finite = (value, suffix = "") => Number.isFinite(value) ? `${value.toFixed(2)}${suffix}` : "—";
const EYE_LABELS = { OPEN: "Mở", PARTIAL: "Lim dim", CLOSED: "Nhắm", UNKNOWN: "Chưa xác định" };
const PHONE_REASONS = {
  phone_unavailable_or_stale: "Chưa có kết quả điện thoại mới đáng tin cậy.", no_phone_detection: "Không có detection điện thoại ở khung mới.",
  phone_detection_uncertain: "Detection điện thoại chưa đủ chắc chắn.", phone_detection_invalid: "Kết quả điện thoại không hợp lệ.",
  ambiguous_phone_targets: "Có nhiều điện thoại; chưa xác định được mục tiêu nhìn.", face_unavailable: "Cần một khuôn mặt đủ rõ.",
  gaze_calibrating: "Đang hiệu chuẩn; giữ mắt nhìn thẳng.", gaze_unavailable: "Chưa có hướng mắt đáng tin cậy; cần hiệu chuẩn.",
  sources_not_synchronized: "Các kết quả chưa đồng bộ thời gian.", forward_not_phone_distraction: "Hướng mắt tương đối về trước; chưa xác nhận nhìn điện thoại.",
  target_adapter_unavailable: "Chưa có mô hình được đánh giá để xác nhận điểm nhìn trên điện thoại.",
  cooldown: "Đang chờ trước lần cảnh báo tiếp theo.", qualified_target_evidence: "Bằng chứng điểm nhìn đã đủ điều kiện.",
};

function Metric({ label, value, detail, tone = "neutral" }) {
  return <div className={`cockpit-metric ${tone}`}><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>;
}

function SessionCloseStatus({ status, active, retry }) {
  const { t } = useLocale();
  if (!status.pending && (!status.revision || active)) return null;

  const message = !status.pending ? 'closeSynced'
    : status.needsSignIn ? 'closeSignIn'
    : status.sending ? 'closeSending'
    : status.rejected ? 'closeRejected' : 'closePending';
  return <section className="session-close-status" data-testid="session-close-status" data-pending={status.pending > 0}>
    <div role="status">
      <strong>{t(message, { count: status.pending })}</strong>
      {status.memoryOnly > 0 && <p>{t('closeKeepOpen')}</p>}
    </div>
    {status.pending > 0 && !status.needsSignIn &&
      <button className="button-secondary" onClick={retry} disabled={status.sending}>{t('closeRetry')}</button>}
  </section>;
}

function CameraControls({ cameraOn, opening, error, ready, sessionId, start, stop, pause }) {
  const { t } = useLocale();
  return <div className="toolbar-actions">
    {cameraOn && sessionId && <button className="button-secondary" onClick={pause}>{t("pauseSession")}</button>}
    <button key="camera-toggle" className={cameraOn ? "button-secondary camera-stop" : "button-primary"}
      onClick={cameraOn ? stop : start} disabled={!cameraOn && (opening || !ready)}>
      {cameraOn && <Square size={14} aria-hidden="true" />}
      {t(cameraOn ? "stop" : opening ? "cameraOpening" : error ? "retryCamera" : "enableCamera")}
      {!cameraOn && !opening && <ArrowRight size={18} aria-hidden="true" />}
    </button>
  </div>;
}

function LiveMonitorStatus({ presentation, sessionActive, duration, eye, phone }) {
  const { t } = useLocale();
  const { level, label, detail } = presentation;
  const warn = ["critical", "warning", "caution"].includes(level);

  return <section className={`cockpit-card attention-card ${level}`} aria-labelledby="driver-attention-title">
    <div className="monitor-card-heading"><Activity size={17} aria-hidden="true" />{t("attentionTitle")}</div>
    <div className="live-attention" role="status">
      <span className="monitor-state-icon">
        {warn ? <AlertTriangle size={23} aria-hidden="true" />
          : level === "normal" ? <CircleCheck size={23} aria-hidden="true" />
          : <Clock3 size={23} aria-hidden="true" />}
      </span>
      <div><h2 id="driver-attention-title">{label}</h2><p>{detail}</p></div>
    </div>
    {sessionActive && <dl className="monitor-readings">
      <div><dt><Clock3 size={16} aria-hidden="true" />{t("duration")}</dt><dd className="monitor-duration">{duration}</dd></div>
      <div><dt><Eye size={16} aria-hidden="true" />{t("eyes")}</dt><dd>{t(EYE_MESSAGES[eye] || "unknown")}</dd></div>
      <div><dt><Phone size={16} aria-hidden="true" />{t("phoneInFrame")}</dt><dd>{t(PHONE_MESSAGES[phone] || "unknown")}</dd></div>
    </dl>}
  </section>;
}

function useDriverEntry(runtime) {
  const { apiBase, driverId, status, videoRef, faceState, pause, sessionId } = runtime;
  const latest = useRef(runtime), controller = useRef(null), attemptedStream = useRef(null);
  const previousStatus = useRef(null);
  const [flow, setFlow] = useState({ step: "INITIALIZING", enrollment: "NOT_ENROLLED", profile: null });
  useEffect(() => { latest.current = runtime; });
  useEffect(() => {
    const api = createCockpitApi(apiBase, driverId);
    const owner = createDriverFlow({ api, onChange: setFlow,
      capture: signal => captureFreshFrames({ getVideo: () => latest.current.videoRef.current,
        getObservation: () => latest.current.observationRef.current, signal }),
      onAuthorized: detail => latest.current.authorize(detail),
      onUnauthorized: () => latest.current.onAuthExpired(),
      onIdentityLost: () => latest.current.pause("Danh tính chưa được xác minh. Phiên đã tạm dừng."),
    });
    controller.current = owner;
    void owner.load();
    return () => { controller.current = null; void owner.dispose(); };
  }, [apiBase, driverId]);
  useEffect(() => {
    const stream = videoRef.current?.srcObject;
    const wasRunning = ["auth", "locked", "active", "loading"].includes(previousStatus.current);
    previousStatus.current = status;
    if (["idle", "error"].includes(status)) {
      attemptedStream.current = null;
      if (wasRunning && flow.step !== "INITIALIZING") void controller.current?.cancel();
      return;
    }
    if (status === "active" && attemptedStream.current && stream !== attemptedStream.current) {
      void controller.current?.cancel(); pause("Camera đã thay đổi. Cần xác minh lại."); return;
    }
    if (status !== "auth" || faceState.state !== "FACE_DETECTED" || !stream) return;
    if (!flow.profile?.has_registered || flow.profile.enrollment_status !== "active") return;
    if (!["CAMERA_READY", "DRIVER_READY"].includes(flow.step)) return;
    if (attemptedStream.current === stream && flow.step !== "DRIVER_READY") return;
    attemptedStream.current = stream;
    void controller.current?.verify();
  }, [status, faceState, videoRef, pause, flow.profile, flow.step]);
  useEffect(() => {
    if (status !== "active" || !sessionId || flow.authorizationSource === "owner_approval") return;
    const timer = setInterval(() => { if (!controller.current?.isBusy()) void controller.current?.checkIdentity(); }, 15000);
    return () => clearInterval(timer);
  }, [status, sessionId, flow.authorizationSource]);
  useEffect(() => {
    if (status !== "active" || faceState.state === "FACE_DETECTED") return;
    const timer = setTimeout(() => {
      void controller.current?.cancel(); pause("Không còn khuôn mặt đủ tin cậy. Phiên đã tạm dừng.");
    }, 2000);
    return () => clearTimeout(timer);
  }, [status, faceState.state, pause]);
  return { flow, controller };
}

export default function CockpitView({ runtime, setupOnly }) {
  const product=useProduct(),{prefs,update}=product,{t,locale,localeTag}=useLocale();
  const dmsSession = useDmsSessionContext();
  const [view,setView]=useState(setupOnly?'driver':'monitor');
  const [toolsOpen,setToolsOpen]=useState(false);
  const contentRef = useRef(null);
  const monitorVisible=['monitor','driver','calibration'].includes(view),privatePreview=prefs.hidePreview || prefs.mode==='privacy';
  const demoAllowed=demoControlsAllowed(prefs,product.stationaryDemo);
  const { flow, controller } = useDriverEntry(runtime);
  const settings = view === "driver";
  const [replace, setReplace] = useState(false);
  const [health, setHealth] = useState(null), [clock, setClock] = useState(Date.now());
  const [healthFailed,setHealthFailed]=useState(false),[healthRetry,setHealthRetry]=useState(0);
  const [timeline, setTimeline] = useState([]), [binding, setBinding] = useState(false);
  const [bindCommand, setBindCommand] = useState(""), [localError, setLocalError] = useState("");
  const overlayMode=prefs.overlayMode,phoneBoxes=prefs.phoneBoxes,showGaze=prefs.showIris,showHands=prefs.showHands,showHead=prefs.showHead;
  const setOverlayMode=value=>update({overlayMode:value}),setPhoneBoxes=value=>update({phoneBoxes:value}),setShowGaze=value=>update({showIris:value});
  const setShowHands=value=>update({showHands:value}),setShowHead=value=>update({showHead:value});
  const [showDebug,setShowDebug]=useState(false);
  const bindBusy = useRef(false), bindAbort = useRef(null);
  const cameraOn = ["auth", "locked", "active"].includes(runtime.status);
  const lifecycle = cockpitLifecycle(runtime.status, flow, runtime.sessionId);
  const openingCamera = runtime.status === "loading";
  const cameraError = runtime.status === "error";
  const sessionActive = lifecycle === "MONITORING";
  const healthState=systemHealthState(health,healthFailed),backendReady=healthState==="READY";
  const healthLabel = t({
    READY: "connected",
    INITIALIZING: "connecting",
    DATABASE_UNAVAILABLE: "databaseUnavailable",
    BACKEND_DISCONNECTED: "backendDisconnected",
  }[healthState]);
  const attention = runtime.attention;
  const phoneStatus = !cameraOn ? "AWAITING_FRAME" : runtime.phoneAttention?.available === false
    ? runtime.phone.status === "MODEL_UNAVAILABLE" ? "MODEL_UNAVAILABLE" : "STREAM_ERROR" : runtime.phone.status;
  const busy = ["VERIFYING", "ENROLLMENT_PREPARING", "CAPTURING", "VALIDATING", "PENDING_APPROVAL"].includes(flow.step);
  const registered = Boolean(flow.profile?.has_registered);
  const presentation = sessionActive
    ? attentionPresentation(attention, runtime.phone, cameraOn, runtime.phoneAttention, backendReady, t)
    : pendingMonitorPresentation(lifecycle, cameraOn, registered, backendReady, t);
  const liveWarning = sessionActive && ["warning", "critical"].includes(presentation.level);
  const wizard = Boolean(flow.profile && (!registered || replace || ["ENROLLMENT_PREPARING", "CAPTURING", "VALIDATING"].includes(flow.step)));
  const activeKey = sessionActive && backendReady ? (attention.active_signals || []).join(",") : "";
  const totalAlerts = Object.values(runtime.alertCounts).reduce((sum, count) => sum + count, 0);
  const showClock = sessionActive || Boolean(flow.challenge);

  useEffect(() => {
    if (!showClock) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [showClock]);
  useEffect(() => {
    let stopped = false, timer, request;
    async function refresh() {
      request = new AbortController();
      try {
        const result = await requestIdentityJson(`${runtime.apiBase}/health`, {}, { signal: request.signal, timeoutMs: 5000 });
        if (!stopped){setHealth(result.data);setHealthFailed(!result.ok && !result.data?.database);}
      } catch { if (!stopped){setHealth(null);setHealthFailed(true);} }
      if (!stopped) timer = setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); request?.abort(); };
  }, [runtime.apiBase,healthRetry]);
  useEffect(() => () => bindAbort.current?.abort(), []);
  useEffect(() => {
    if (!activeKey) return;
    setTimeline(items => [{ id: crypto.randomUUID(), time: Date.now(), signals: activeKey.split(",") }, ...items].slice(0, 8));
  }, [activeKey]);
  async function telegramBind() {
    if (bindBusy.current) return;
    bindBusy.current = true; setBinding(true); setLocalError("");
    const request = new AbortController(); bindAbort.current = request;
    try {
      const result = await createCockpitApi(runtime.apiBase, runtime.driverId).bind(request.signal);
      if (!request.signal.aborted) {
        if (result.ok) setBindCommand(result.data.command || "");
        else setLocalError(result.data.error || "Bot chưa được cấu hình. Dùng phê duyệt quản trị.");
      }
    } catch { if (!request.signal.aborted) setLocalError("Không thể liên kết bot lúc này."); }
    finally { bindBusy.current = false; if (!request.signal.aborted) setBinding(false); }
  }
  function start() {
    if (!monitorVisible) navigateView("monitor");
    if (flow.profile) void controller.current?.cancel();
    runtime.startCamera();
  }
  function stop() { controller.current?.end(); runtime.stopCamera(); }
  function pause() { void controller.current?.cancel(); runtime.pause("Phiên được người dùng tạm dừng."); }
  const started = backendExpiry(runtime.sessionStartedAt);
  const elapsed = runtime.sessionId && Number.isFinite(started) ? Math.max(0, Math.floor((clock - started) / 1000)) : 0;
  const duration = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const model = health?.models?.phone;
  const countdown = Number.isFinite(flow.challenge?.expiresAt) ? Math.max(0, Math.ceil((flow.challenge.expiresAt - clock) / 1000)) : null;
  const fallbackSession = runtime.sessionId && flow.authorizationSource === "owner_approval";
  const driverName = flow.profile?.registered_name || (registered ? runtime.driverId : t("driverProfile"));
  const driverStatus = sessionActive ? fallbackSession ? "driverApproved" : "driverVerified"
    : !flow.profile ? flow.step === "ERROR" ? "driverProfileError" : "driverProfileLoading"
    : registered ? "notVerified" : "notEnrolled";
  const stage = flow.step === "PENDING_APPROVAL" || flow.step === "ENROLLMENT_PREPARING" ? 1 :
    flow.step === "CAPTURING" ? 2 : flow.step === "VALIDATING" ? 3 : flow.enrollment === "ENROLLED" ? 4 : 1;
  const cameraStatusLabel = t(cameraOn ? privatePreview ? "cameraStatusPrivate" : "cameraOn" : openingCamera ? "cameraOpening" : "cameraOff");
  const cameraControls = <CameraControls cameraOn={cameraOn} opening={openingCamera} error={cameraError}
    ready={backendReady} sessionId={runtime.sessionId} start={start} stop={stop} pause={pause} />;

  function navigateView(next) {
    setView(next);
    if (next !== "driver") setReplace(false);
    if (next === 'calibration') setToolsOpen(true);
    if (!['monitor', 'calibration'].includes(next)) product.setStationaryDemo(false);
    if (next !== view) {
      contentRef.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  return <main className={`cockpit v7-cockpit mode-${prefs.mode}${privatePreview?' private-preview':''}${prefs.reducedMotion?' reduced-motion':''}`} data-testid="smart-cockpit" data-view={view} data-authorized={Boolean(runtime.sessionId)} lang={locale} style={{'--text-scale':prefs.textScale}}>
    <a className="v7-skip" href="#v7-content">{t('skip')}</a>
    <CockpitNavigation view={view} onNavigate={navigateView} restricted={prefs.mode === "driving" && cameraOn} />
    <div className="cockpit-body">
      <header className="cockpit-header">
        <div className="cockpit-page-title">
          <h1>{t(view === "monitor" ? "dashboardTitle" : view === "driver" ? "manageDriver" : view)}</h1>
          <p className="system-status" role="status" data-health={healthState}>
            <span className={`status-dot ${backendReady ? "normal" : "unknown"}`} aria-hidden="true" />
            {healthLabel}
          </p>
        </div>
        <div className="cockpit-preferences">
          <label className="v7-language">{t('mode')}<select data-testid="product-mode" value={prefs.mode} onChange={e=>update({mode:e.target.value})}>
            <option value="driving">{t('driving')}</option><option value="engineering">{t('engineering')}</option><option value="privacy">{t('privateMode')}</option>
          </select></label>
          <label className="v7-language">{t('language')}<select data-testid="product-language" value={locale} onChange={e=>update({locale:e.target.value})}><option value="vi">Tiếng Việt</option><option value="en">English</option><option value="ko">한국어</option></select></label>
          {dmsSession?.logout && <button className="button-secondary cockpit-logout" onClick={dmsSession.logout}
            aria-label={t(dmsSession.logoutLoading ? "loggingOutDms" : "logoutDms")} title={t("logoutDms")}
            disabled={dmsSession.logoutLoading}><LogOut size={18} aria-hidden="true" /></button>}
        </div>
      </header>

      {!backendReady && healthState !== "INITIALIZING" && <div className="cockpit-connection">
        <button className="button-secondary" onClick={() => setHealthRetry(n => n + 1)}>{t("retryConnection")}</button>
        <p>{t("monitorOfflineDetail")}</p>
      </div>}
      {!monitorVisible && <section className="cockpit-toolbar" aria-label={t("camera")}>
        <div><Camera size={20} aria-hidden="true" /><strong>{t("cameraFeed")}</strong><span>{cameraStatusLabel}</span></div>
        {cameraControls}
      </section>}
      <SessionCloseStatus status={runtime.sessionClose} active={sessionActive} retry={runtime.retrySessionClose} />
      {!monitorVisible && runtime.error && <p className="cockpit-error camera-error" role="alert">{runtime.error}</p>}
      <div ref={contentRef} id="v7-content" tabIndex={-1} className="v7-content">
      {view==='settings' && <ProductSettings runtime={runtime} />}
      {view==='privacy' && <PrivacyWorkspace profile={flow.profile} />}
      {view==='diagnostics' && <ProductDiagnostics runtime={runtime} health={health} />}
      {['sessions','analytics'].includes(view) && <Suspense fallback={<p role="status">{t('loading')}</p>}><SessionReports key={runtime.driverId} apiBase={runtime.apiBase} driverId={runtime.driverId}
        onAuthExpired={runtime.onAuthExpired} view={view} closeRevision={runtime.sessionClose.revision} /></Suspense>}
      {view==='calibration' && <section className="cockpit-card v7-studio-guide"><p>{t('calibrationIntro')}</p><p>{t('targetUnknown')}</p></section>}
      <div className="v7-monitor-workspace" hidden={!monitorVisible}>
      <div className="cockpit-grid">
        <LeftDriverHud
          driverName={driverName}
          sessionActive={sessionActive}
          cameraOn={cameraOn}
          attention={attention}
          phoneStatus={phoneStatus}
          phoneAttention={runtime.phoneAttention}
          hand={runtime.hand}
          l2csGaze={runtime.l2csGaze}
        />

        <div className="cockpit-center">
          <section className="monitor-camera-card" aria-labelledby="camera-feed-title">
            <header className="camera-card-header">
              <span className="camera-card-icon"><Camera size={18} aria-hidden="true" /></span>
              <h2 id="camera-feed-title">IN-CABIN CAMERA</h2>
              <span className="camera-state" data-running={cameraOn} role="status">
                <span className="status-dot" aria-hidden="true" />{cameraStatusLabel}
              </span>
            </header>
            <div className="camera-stage" data-running={cameraOn}>
              <video ref={runtime.videoRef} autoPlay playsInline muted aria-label="Live driver camera" />
              {privatePreview && cameraOn && <div className="v7-private-screen" role="status">
                <EyeOff size={28} aria-hidden="true" /><strong>{t("privateMode")}</strong><p>{t(sessionActive ? "privatePreview" : "privatePreviewWaiting")}</p>
                {!sessionActive && <p>{t(FACE_MESSAGES[runtime.faceState.state] || "cameraTrackingUnavailable")}</p>}
              </div>}
              {cameraOn && <VisionOverlay videoRef={runtime.videoRef} {...runtime.vision} mode={overlayMode} boxes={phoneBoxes} showGaze={showGaze} showHands={showHands} />}
              {cameraOn && runtime.l2csGaze && <GazeDirectionOverlay videoRef={runtime.videoRef} observationRef={runtime.observationRef}
                gazeRef={runtime.l2csGaze.gazeRef} enabled={runtime.l2csGaze.settings.arrow} />}
              {cameraOn && !runtime.sessionId && <div className={`face-guide ${runtime.faceState.state === "FACE_DETECTED" ? "ready" : ""}`} aria-hidden="true"><i /><i /><i /><i /></div>}
              {!cameraOn && <div className="camera-welcome">
                <div className="camera-placeholder-icon"><Camera size={28} strokeWidth={1.6} aria-hidden="true" /></div>
                <h3>{t(openingCamera ? "cameraOpening" : cameraError ? "cameraAccessError" : "cameraIdleHeading")}</h3>
                <p>{t(openingCamera ? "cameraPermission" : backendReady ? "previewInstruction" : "previewNeedsBackend")}</p>
              </div>}
              {cameraOn && !privatePreview && (!sessionActive || runtime.faceState.state !== "FACE_DETECTED") &&
                <div className="camera-caption"><span>{t(FACE_MESSAGES[runtime.faceState.state] || "cameraTrackingUnavailable")}</span></div>}
              {liveWarning && <div className={`camera-warning ${presentation.level}`} aria-hidden="true">
                <AlertTriangle size={17} /><strong>{presentation.label}</strong>
              </div>}
            </div>
            {runtime.error && <p className="cockpit-error camera-error" role="alert">{runtime.error}</p>}
            <div className="camera-card-actions">
              <button type="button" className="button-secondary cockpit-audio-test" onClick={runtime.audio?.test}
                aria-label={t("audioTest")} title={t("audioTest")}><Volume2 size={18} aria-hidden="true" /><span>{t("audioTest")}</span></button>
              {monitorVisible && cameraControls}
            </div>
          </section>

          <div className="vision-controls hud-overlay-strip" aria-label="Camera overlay controls">
            <label>Overlay <select aria-label="Face overlay mode" value={overlayMode} onChange={event => setOverlayMode(event.target.value)}>
              <option value="full">Full Face Mesh</option><option value="eyes">Eyes &amp; Iris</option><option value="mouth">Mouth</option>
              <option value="pose">Head Pose</option><option value="hide">Hide Overlay</option></select></label>
            <label><input type="checkbox" checked={phoneBoxes} onChange={event => setPhoneBoxes(event.target.checked)} /> Phone boxes</label>
            <label><input type="checkbox" checked={showGaze} onChange={event => setShowGaze(event.target.checked)} /> Iris direction</label>
            {runtime.l2csGaze && <label><input type="checkbox" disabled={prefs.lowPower} checked={runtime.l2csGaze.settings.enabled} onChange={e=>runtime.l2csGaze.updateSettings(s=>({...s,enabled:e.target.checked}))} /> L2CS gaze</label>}
            <label><input type="checkbox" checked={showHands} onChange={event => setShowHands(event.target.checked)} /> Hand landmarks</label>
            <label><input type="checkbox" checked={showHead} onChange={event => setShowHead(event.target.checked)} /> 3D head</label>
            <label><input type="checkbox" checked={showDebug} onChange={event => setShowDebug(event.target.checked)} /> Debug AI</label>
            {prefs.mode === 'engineering' && (
              <label title={t('demoGate')}>
                <input type="checkbox" checked={product.stationaryDemo} onChange={e=>product.setStationaryDemo(e.target.checked)} />
                <span>Xe dừng yên (Demo)</span>
              </label>
            )}
            <label title={!demoAllowed ? "Cần bật chế độ Demo/kỹ thuật và tick Xe dừng yên (Demo)" : ""}>
              <input type="checkbox" disabled={!demoAllowed} checked={Boolean(runtime.hand?.settings.enabled)} onChange={e=>runtime.hand?.updateSettings(s=>({...s,enabled:e.target.checked}))} />
              <span>Virtual controls</span>
            </label>
          </div>

          <div className="cockpit-center-subgrid">
            <GazeWindshieldHud gaze={runtime.gaze} l2csGaze={runtime.l2csGaze} attention={attention} />
            <section className="hud-card driver-visual hud-head3d-card">
              <div className="hud-card-title">
                <span>3D HEAD &amp; POSE</span>
                <span className={`hud-mini-tag ${cameraOn && runtime.faceState.state === "FACE_DETECTED" ? "is-on" : ""}`}>
                  {cameraOn ? runtime.faceState.state : "NO FACE"}
                </span>
              </div>
              {showHead && !prefs.lowPower && !privatePreview ? (
                <Suspense fallback={<p className="hud-loading">Đang nạp 3D…</p>}>
                  <DriverHead3D reducedMotion={prefs.reducedMotion} observationRef={runtime.observationRef} metricsRef={runtime.vision.metricsRef} gazeRef={runtime.l2csGaze?.gazeRef} />
                </Suspense>
              ) : (
                <p className="hud-loading">3D Head đang tắt hoặc ở chế độ riêng tư.</p>
              )}
              <div className="hud-windshield-meta">
                <span>Pose: <b>{attention.direction || "UNKNOWN"}</b></span>
                <span>Roll: <b>{finite(attention.head_pose?.roll, "°")}</b></span>
              </div>
            </section>
          </div>

          {demoAllowed && runtime.hand?.menuOpen && runtime.hand.settings.enabled && runtime.hand.settings.tracking && runtime.sessionId && cameraOn ?
            <VirtualHandScreen hand={runtime.hand} handsRef={runtime.vision.handsRef} getContext={runtime.getVisionContext} active /> : null}
          {demoAllowed && runtime.sessionId && runtime.status==="active" && runtime.hand?.settings.enabled && runtime.hand.settings.tracking &&
            <DemoAppWorkspace key={`${runtime.sessionId}:${runtime.hand.app}`} app={runtime.hand.app} close={runtime.hand.closeApp} alerting={liveWarning} />}
        </div>

        <aside className="cockpit-status-stack">
          <LiveMonitorStatus presentation={presentation} sessionActive={sessionActive} duration={duration}
            eye={backendReady ? attention.eye_state : null} phone={backendReady ? phoneStatus : null} />
          <section className="cockpit-card entry-card" aria-labelledby="cockpit-driver-profile">
            <header className="entry-profile">
              <span className="entry-avatar"><UserRound size={22} aria-hidden="true" /></span>
              <div><h2 id="cockpit-driver-profile">{driverName}</h2><p className="entry-state" role="status" data-verified={sessionActive}>{t(driverStatus)}</p></div>
            </header>
            {wizard && <ol className="wizard-steps">{["Chuẩn bị", "Lấy mẫu", "Kiểm tra", "Hoàn tất"].map((label, index) => <li key={label} className={stage >= index + 1 ? "current" : ""} aria-current={stage === index + 1 ? "step" : undefined}><b>{index + 1}</b>{label}</li>)}</ol>}
            {flow.step === "PENDING_APPROVAL" ? <div className="approval-state"><h3>Đang chờ chủ xe / quản trị viên</h3>
              <p>{flow.challenge?.delivery === "telegram_owner" ? "Xác nhận yêu cầu trong Telegram để tiếp tục." : "Telegram chưa sẵn sàng. Quản trị viên có thể duyệt yêu cầu bằng phiên quản trị hợp lệ."}</p>
              <p>Mã yêu cầu: <code>{flow.challenge?.id}</code><br />Còn {countdown ?? "—"} giây theo thời hạn server.</p>
              <button className="button-secondary" onClick={() => controller.current?.cancel()}>Hủy yêu cầu</button>
              <Link to="/dms/admin/enrollment" target="_blank" rel="noreferrer">Mở khu vực quản trị</Link></div> : <>
              {!registered && cameraOn && flow.profile && <p>{t("driverEnrollDetail")}</p>}
              <div className="entry-actions">
                {!registered && cameraOn && flow.profile &&
                  <button className="button-primary" disabled={busy} onClick={() => controller.current?.enroll()}>{t("driverEnroll")}</button>}
                {registered && cameraOn && !runtime.sessionId && <button className="button-primary" disabled={busy || lifecycle === "AUTHORIZED"}
                  onClick={() => controller.current?.verify()}>{t(busy ? "monitorVerify" : "driverRetry")}</button>}
                {!runtime.sessionId && cameraOn && registered && <button className="button-secondary" disabled={busy || lifecycle === "AUTHORIZED"}
                  onClick={() => controller.current?.fallback()}>{t("driverFallback")}</button>}
                {settings && registered && !runtime.sessionId && !replace && <button className="button-secondary" disabled={busy} onClick={() => setReplace(true)}>Thay khuôn mặt…</button>}
                {settings && replace && registered && !runtime.sessionId && <div className="replace-confirm"><p>Thay khuôn mặt cần phê duyệt mới. Hồ sơ cũ được giữ nếu yêu cầu thất bại.</p><button className="button-secondary" disabled={!cameraOn || busy} onClick={() => { setReplace(false); void controller.current?.enroll("replace"); }}>Yêu cầu thay khuôn mặt</button><button className="button-secondary" onClick={() => setReplace(false)}>Bỏ qua</button></div>}
                {busy && <button className="button-secondary" onClick={() => controller.current?.cancel()}>Hủy</button>}
                {flow.step === "ERROR" && <button className="button-secondary" onClick={() => controller.current?.load()}>{t("driverReload")}</button>}
              </div>
            </>}
            {(flow.error || localError) && <p className="cockpit-error" role="alert">{QUALITY_MESSAGES[flow.errorCode] || flow.error || localError}</p>}
            {settings && <details className="setup-help"><summary>Liên kết Telegram và trợ giúp đăng ký</summary><p>Admin cấp mã truy cập trước. Đăng ký và thay mặt luôn cần phê duyệt riêng. Nếu bot chưa cấu hình, chuyển mã yêu cầu cho quản trị viên.</p><button className="button-secondary" disabled={binding || busy} onClick={telegramBind}>{binding ? "Đang tạo mã…" : "Tạo lệnh liên kết Telegram"}</button>{bindCommand && <code className="bind-command">{bindCommand}</code>}</details>}
          </section>
          <EvidencePanel runtime={runtime} />
        </aside>
      </div>

      <details className="cockpit-card cockpit-tools" open={toolsOpen} onToggle={event => setToolsOpen(event.currentTarget.open)}>
        <summary><span>{t('inspectionTools')}</span><ChevronDown size={18} aria-hidden="true" /></summary>
        {prefs.mode === 'engineering' && <div className="v7-modebar">
          <label><input data-testid="stationary-demo" type="checkbox" checked={product.stationaryDemo} onChange={e=>product.setStationaryDemo(e.target.checked)} />{t('parked')}</label>
          <small>{t('demoGate')}</small>
        </div>}
          <div className="vision-controls" aria-label="Camera overlay controls">
            <label>Overlay <select aria-label="Face overlay mode" value={overlayMode} onChange={event => setOverlayMode(event.target.value)}>
              <option value="full">Full Face Mesh</option><option value="eyes">Eyes &amp; Iris</option><option value="mouth">Mouth</option>
              <option value="pose">Head Pose</option><option value="hide">Hide Overlay</option></select></label>
            <label><input type="checkbox" checked={phoneBoxes} onChange={event => setPhoneBoxes(event.target.checked)} /> Phone boxes</label>
            <label><input type="checkbox" checked={showGaze} onChange={event => setShowGaze(event.target.checked)} /> Iris direction</label>
            {runtime.l2csGaze && <label><input type="checkbox" disabled={prefs.lowPower} checked={runtime.l2csGaze.settings.enabled} onChange={e=>runtime.l2csGaze.updateSettings(s=>({...s,enabled:e.target.checked}))} /> L2CS gaze</label>}
            <label><input type="checkbox" checked={showHands} onChange={e=>setShowHands(e.target.checked)} /> Hand landmarks</label>
            <label><input type="checkbox" checked={showHead} onChange={e=>setShowHead(e.target.checked)} /> 3D head model</label>
            <label><input type="checkbox" checked={showDebug} onChange={e=>setShowDebug(e.target.checked)} /> Debug AI</label>
            <span className="hand-control-shortcut">Hands: {runtime.hand?.state || "UNKNOWN"} · {runtime.hand?.gesture?.label || "UNKNOWN"}</span>
            <label><input type="checkbox" disabled={!demoAllowed} checked={Boolean(runtime.hand?.settings.enabled)} onChange={e=>runtime.hand?.updateSettings(s=>({...s,enabled:e.target.checked}))} /> Virtual controls</label>
          </div>
        <div className="cockpit-technical-grid">
          <section className="cockpit-card driver-visual"><div className="card-label">DRIVER 3D <span>{cameraOn ? runtime.faceState.state : "NO FACE"}</span></div>
            {toolsOpen && showHead && !prefs.lowPower && !privatePreview && <Suspense fallback={<p>Đang nạp 3D…</p>}><DriverHead3D reducedMotion={prefs.reducedMotion} observationRef={runtime.observationRef} metricsRef={runtime.vision.metricsRef} gazeRef={runtime.l2csGaze?.gazeRef} /></Suspense>}
            <Metric label="Mắt" value={EYE_LABELS[attention.eye_state] || "Chưa xác định"} />
            <Metric label="Ngáp" value={attention.mouth?.state || "UNKNOWN"} detail={`Thời gian mở miệng ${finite(attention.mouth?.duration_seconds, "s")}`} />
            <Metric label="Thời gian nhắm mắt" value={finite(attention.eye_closed_duration_seconds, "s")} detail={`Lim dim ${finite(attention.partial_eye_closure_duration_seconds, "s")}`} />
            <Metric label="Head pose" value={attention.direction || "UNKNOWN"} detail={`Yaw ${finite(attention.head_pose?.yaw,"°")} · Pitch ${finite(attention.head_pose?.pitch,"°")} · Roll ${finite(attention.head_pose?.roll,"°")}`} />
            <Metric label="L2CS gaze" value={runtime.l2csGaze?.valid ? runtime.l2csGaze.direction : "UNKNOWN"} />
          </section>
          <section className="cockpit-card identity-card"><div className="card-label">01 <span>DRIVER PROFILE</span></div>
            <div className="driver-avatar">{registered ? "D" : "?"}</div>
            <h2>{fallbackSession ? "Tài xế được phê duyệt" : registered ? flow.profile.registered_name || runtime.driverId : "Thiết lập tài xế"}</h2>
            <span className={`badge ${runtime.sessionId ? "normal" : "caution"}`}>{runtime.sessionId ? "SESSION AUTHORIZED" : "DRIVER NOT VERIFIED"}</span>
            <p>{runtime.sessionId ? "Quyền monitoring của ứng dụng đã được cấp." : registered ? "Hồ sơ đã lưu. Nhìn thẳng để hệ thống nhận diện." : "Đăng ký một lần sau khi có phê duyệt hợp lệ."}</p>
            <div className="identity-footnote">{registered ? "Driver registered · " : ""}{fallbackSession ? "Phê duyệt dự phòng; mặt chưa khớp hồ sơ" : "App session hợp lệ · FaceMesh prototype"}<br />Liveness / PAD chưa kiểm chứng</div>
          </section>
        </div>
        <div className="cockpit-technical-grid"><section data-testid="phone-attention-panel" className={`cockpit-card ${runtime.phoneAttention?.warning ? "phone-danger" : ""}`}><div className="card-label"><span>Điện thoại và hướng nhìn</span></div>
          <Metric label="PERCLOS" value={finite(Number.isFinite(attention.perclos)?attention.perclos*100:null,"%")} />
          <Metric label="Blink rate" value={Number.isFinite(attention.blink?.count_last_minute)?`${attention.blink.count_last_minute} / phút`:"UNKNOWN"} />
          <Metric label="Head distraction" value={attention.distraction?.state || "UNKNOWN"} />
          <h2>{PHONE_LABELS[phoneStatus] || "Chưa có dữ liệu"}</h2><p>{["PHONE_DETECTED", "LOW_CONFIDENCE", "TRACKING"].includes(phoneStatus) ? `Confidence ${finite(runtime.phone.confidence * 100, "%")}` : "Chỉ hiển thị kết luận khi có inference mới."}</p>
          <Metric label="Gaze status" value={runtime.gaze?.direction || "UNKNOWN"} detail="Ước lượng iris tương đối; không phải gaze-to-phone." />
          <Metric label="Gaze-to-phone" value={runtime.phoneAttention?.gazeToPhone || "UNKNOWN"} detail={PHONE_REASONS[runtime.phoneAttention?.reason] || "Chưa xác nhận được điểm nhìn trên điện thoại."} />
          <Metric label="Attention duration" value={`${finite(runtime.phoneAttention?.durationSeconds, "s")} / ${finite(runtime.phoneAttention?.thresholdSeconds ?? 2.5,"s")}`} />
          <Metric label="Phone / L2CS fusion" value={runtime.l2csGaze?.fusion?.state || "GAZE_TARGET_UNKNOWN"} detail={runtime.l2csGaze?.fusion?.reason || "target_mapping_unvalidated"} />
          <Metric label="Alert status" value={runtime.phoneAttention?.warning ? "PHONE DISTRACTION WARNING" : "Chưa có cảnh báo điện thoại xác nhận"} />
          <p>Điện thoại xuất hiện không đồng nghĩa mất tập trung. Ngưỡng 2,5 giây đang thử nghiệm.</p>
          <button className="button-secondary" disabled={!cameraOn || runtime.faceState.state !== "FACE_DETECTED"} onClick={runtime.calibrateGaze}>Hiệu chuẩn nhìn thẳng</button>
          <p>{runtime.gaze?.calibrating ? `Giữ mắt nhìn thẳng · ${runtime.gaze.calibrationSamples}/12 mẫu` : runtime.gaze?.calibrated ? "Iris đã hiệu chuẩn; target điện thoại chưa được xác minh." : "Nhìn thẳng, mở mắt và giữ đầu ổn định trước khi hiệu chuẩn."}</p>
          <div className="subtle-row"><span>Inference</span><b>{finite(runtime.phone.inferenceMs, " ms")}</b></div></section>
          <HandControlPanel hand={runtime.hand} active={Boolean(runtime.sessionId) && demoAllowed} allowed={demoAllowed && !prefs.lowPower} lowPower={prefs.lowPower} />
           <GazePanel gaze={runtime.l2csGaze} cameraOn={cameraOn} blocked={prefs.lowPower} />
          <section className="cockpit-card"><div className="card-label"><span>Kết nối và mô hình</span></div>
            <Metric label="Kết nối realtime" value={runtime.wsConnected ? "Connected" : "Disconnected"} tone={runtime.wsConnected ? "normal" : "unknown"} />
            <Metric label="Face tracking" value={runtime.faceState.state === "MODEL_UNAVAILABLE" ? "Chưa sẵn sàng" : cameraOn ? runtime.faceState.state : "Chưa bật camera"} />
            <Metric label="FaceMesh throughput" value={cameraOn ? `${finite(runtime.faceMeshFps)} results/s` : "—"} detail="Cửa sổ 3 giây; không phải độ chính xác" />
            <Metric label="Phone model" value={!model ? "Chưa xác nhận" : !model.enabled ? "Disabled" : model.loaded ? "Loaded" : "Chưa nạp (lazy)"} />
            <Metric label="Âm thanh" value={runtime.audio?.state || "UNINITIALIZED"} detail="Trạng thái AudioContext; cần nghe thử thật." />
            <Metric label="Hàng đợi cảnh báo" value={runtime.alertSyncError ? "Chờ đồng bộ" : runtime.sessionId ? "Đang đồng bộ" : "Chưa có phiên ghi lịch sử"} />
            {(runtime.attentionError || runtime.alertSyncError) && <p className="cockpit-error">{runtime.attentionError || runtime.alertSyncError}</p>}
          </section></div>

      <ValidationPanel runtime={runtime} />
      <PhoneStudyPanel runtime={runtime} enabled={prefs.mode==='engineering' && monitorVisible} />
      <section className="cockpit-card performance-strip" aria-label="Pipeline measurements">
        <span>Camera: {cameraOn ? "ON" : "OFF"} · {finite(runtime.cameraFps)} processed fps</span>
        <span>FaceMesh {finite(runtime.faceMeshFps)} / Hands {finite(runtime.hand?.fps)} / L2CS {finite(runtime.l2csGaze?.fps)} results/s</span>
        <span>YOLO TX/RX {runtime.phone.sendFps || 0}/{runtime.phone.receiveFps || 0} fps · {finite(runtime.phone.inferenceMs," ms")}</span>
        <span>Attention age {finite(attention.transport?.observation_age_ms," ms")} · Gaze HTTP {finite(runtime.l2csGaze?.performance?.medianMs," ms")}</span>
      </section>
      </details>
      <footer className="cockpit-footer">
        <section className="session-counter">
          <div>{t('savedAlerts')}</div><strong>{sessionActive || totalAlerts > 0 ? totalAlerts : "—"}</strong>
          {runtime.alertCounts.high_risk > 0 && <small>{t('savedHighRisk', { count: runtime.alertCounts.high_risk })}</small>}
        </section>
        <section className="event-timeline"><div>{t("monitorSignals")}</div>{timeline.length ? <ol>{timeline.slice(0,3).map(event => <li key={event.id}>
          <time dateTime={new Date(event.time).toISOString()}>{new Date(event.time).toLocaleTimeString(localeTag)}</time>
          <span>{event.signals.map(signal => t(alertSignalMessage(signal))).join(" · ")}</span>
        </li>)}</ol> : <p>{t(sessionActive ? "noSignals" : "noSession")}</p>}</section>
        <p className="prototype-note">Chỉ phục vụ nghiên cứu & demo.<br />Không điều khiển xe thật.</p>
      </footer>
      {showDebug && toolsOpen && prefs.mode !== "driving" && runtime.diagnostics}
      <SessionHistoryPanel apiBase={runtime.apiBase} driverId={runtime.driverId} onAuthExpired={runtime.onAuthExpired} />
      </div>
      </div>
      {locale!=='vi' && <small className="v7-localization-note">{t('legacyCopy')}</small>}
    </div>
  </main>;
}
