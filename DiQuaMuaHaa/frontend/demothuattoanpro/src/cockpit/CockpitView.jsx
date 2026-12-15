import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { createCockpitApi } from "./cockpitApi.js";
import { createDriverFlow, backendExpiry } from "./driverFlow.js";
import { captureFreshFrames, QUALITY_MESSAGES } from "./capture.js";
import { alertSignalMessage, attentionPresentation, cockpitLifecycle, pendingMonitorPresentation, systemHealthState } from "./cockpitState.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";
import { dmsAuthHeaders } from "../utils/authApi.js";
import "./cockpit.css";
import "./restoration.css";
import VisionOverlay from "../dms/VisionOverlay.jsx";
import HandControlPanel from "./HandControlPanel.jsx";
import { handReadiness } from "./handReadiness.js";
import {SCENARIO_NAMES,syntheticScenario,replayScenario} from "../dms/scenarioLab.js";
import {modelHealthFromFeatures} from "../dms/modelHealth.js";
import {WHAT_IF_KINDS} from "../dms/counterfactual.js";
import GazePanel from "./GazePanel.jsx";
import GazeDirectionOverlay from "../dms/GazeDirectionOverlay.jsx";
import ValidationPanel from "./ValidationPanel.jsx";
import PhoneStudyPanel from "./PhoneStudyPanel.jsx";
import ActiveLearningStudio from "./ActiveLearningStudio.jsx";
import VirtualHandScreen from "./VirtualHandScreen.jsx";
import SessionHistoryPanel from "./SessionHistoryPanel.jsx";
import DemoAppWorkspace from "./DemoAppWorkspace.jsx";
import {
  Activity, AlertTriangle, ArrowRight, BookOpen, Camera, ChevronDown, CircleCheck, Clock3, Eye, EyeOff,
  Hand, Layers, LogOut, Maximize2, Minimize2, MonitorSmartphone, Phone, QrCode, Settings, Square, UserRound, Volume2, X,
} from "lucide-react";
import CockpitNavigation from "./CockpitNavigation.jsx";
import { useDmsSessionContext } from "../auth/DmsSessionContext.js";
import {useProduct} from "./ProductContext.js";
import {useLocale} from "./useLocale.js";
import {demoControlsAllowed} from "./productPreferences.js";
import {ProductSettings,PrivacyWorkspace,ProductDiagnostics} from "./V7Workspace.jsx";
import EvidencePanel from "./EvidencePanel.jsx";
import { BehavioralMonitoringPanel, GazeWindshieldHud } from "./InCabinHudPanels.jsx";
import StatusBadge from "../design-system/StatusBadge.jsx";
import CalibrationWizard from "./CalibrationWizard.jsx";
import ModelRegistryPanel from "./ModelRegistryPanel.jsx";
import AIEngineeringTestCenter from "./AIEngineeringTestCenter.jsx";
import AIRuntimeProfilePanel from "./AIRuntimeProfilePanel.jsx";
import GestureGuideModal from "./GestureGuideModal.jsx";
import MobileConnectModal from "./MobileConnectModal.jsx";
import MobileDemoPresetModal from "./MobileDemoPresetModal.jsx";
import { AutomotiveBottomDock, AutomotiveInfotainmentCluster, AutomotiveTopBar } from "./AutomotiveDisplayMode.jsx";
import { useVisualViewport } from "../utils/useVisualViewport.js";
import "./v7.css";
import "./cockpitRedesign.css";
import "./automotiveDisplay.css";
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
const PHONE_CANDIDATE_LABELS = {
  UNKNOWN:"Không đủ dữ liệu", NO_PHONE:"Không thấy điện thoại", LOOKING_DOWN_NO_PHONE:"Nhìn xuống, không thấy điện thoại",
  PHONE_VISIBLE_GAZE_FORWARD:"Có điện thoại, mắt hướng về trước",
  PHONE_VISIBLE_GAZE_OTHER:"Có điện thoại, mắt hướng nơi khác",
  POSSIBLE_PHONE_TARGET:"Có điện thoại + nhìn xuống; ứng viên chưa xác minh",
};
const finite = (value, suffix = "") => Number.isFinite(value) ? `${value.toFixed(2)}${suffix}` : "—";
const EYE_LABELS = { OPEN: "Mở", PARTIAL: "Lim dim", CLOSED: "Nhắm", UNKNOWN: "Chưa xác định" };
const PHONE_INTEL_STATE_VI = {
  NO_PHONE: "Không phát hiện điện thoại",
  PHONE_DETECTED_IDLE: "Điện thoại đặt yên / nhìn thẳng (không mất tập trung)",
  PHONE_POSSIBLY_HELD: "Đang cầm điện thoại — chưa xác nhận nhìn",
  POSSIBLE_PHONE_INTERACTION: "Nghi vấn tương tác điện thoại (Thử nghiệm · Candidate)",
  SUSTAINED_PHONE_DISTRACTION_CANDIDATE: "Ứng viên mất tập trung điện thoại ≥2,5s (Chưa cảnh báo chính thức)",
  LOOKING_AWAY: "Tài xế nhìn lệch hướng — không xác nhận điện thoại",
  EVIDENCE_INSUFFICIENT: "Chưa đủ bằng chứng đồng bộ (UNKNOWN)",
};
const PHONE_INTEL_REASON_VI = {
  phone_detected: "Đã thấy điện thoại",
  phone_near_ear: "Gần vùng mặt/tai",
  hand_proximity: "Bàn tay gần/cầm điện thoại",
  looking_forward: "Mắt/đầu hướng thẳng",
  looking_forward_no_distraction: "Mắt hướng thẳng phía trước",
  gaze_down_synced: "Hướng nhìn đi xuống đồng bộ",
  head_pose_down: "Đầu cúi xuống",
  gaze_or_pose_toward_phone_side: "Mắt/đầu hướng về phía điện thoại đang cầm",
  gaze_2d_ray_not_3d_fixation_proof: "Chỉ là phân tích 2D — chưa chứng minh 3D",
  gaze_unavailable: "Thiếu hướng nhìn hợp lệ",
  gaze_uncalibrated: "Hướng nhìn chưa hiệu chuẩn",
  phone_unavailable_or_stale: "Dữ liệu điện thoại cũ hoặc chưa có",
  low_confidence_object_rejected: "Loại vật thể độ tin cậy thấp (ví/chuột/vật chữ nhật)",
  ambiguous_multiple_phone_boxes: "Nhiều khung điện thoại — không kết luận",
  temporary_phone_loss_grace: "Che khuất tạm thời (<400ms)",
  usage_unconfirmed: "Chưa đủ bằng chứng sử dụng",
  no_phone_detected: "Không có điện thoại trong khung",
  no_phone_looking_away: "Nhìn lệch, không thấy điện thoại",
  gaze_sync_or_availability_missing: "Chưa đồng bộ thời gian mắt & điện thoại",
  gaze_elsewhere: "Mắt hướng vị trí khác",
};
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
  const canStop = cameraOn || opening;
  return <div className="toolbar-actions">
    {cameraOn && sessionId && <button className="button-secondary" onClick={pause}>{t("pauseSession")}</button>}
    <button key="camera-toggle" className={canStop ? "button-secondary camera-stop" : "button-primary"}
      onClick={canStop ? stop : start} disabled={!canStop && !ready}>
      {canStop && <Square size={14} aria-hidden="true" />}
      {opening ? "Hủy yêu cầu camera" : t(cameraOn ? "stop" : error ? "retryCamera" : "enableCamera")}
      {!canStop && <ArrowRight size={18} aria-hidden="true" />}
    </button>
  </div>;
}

function LiveMonitorStatus({ presentation, sessionActive, duration, eye, phone, unknownReason }) {
  const { t } = useLocale();
  const { level, label, detail } = presentation;
  const warn = ["critical", "warning", "caution"].includes(level);

  return <section className={`cockpit-card attention-card ${level}`} aria-labelledby="driver-attention-title">
    <div className="monitor-card-heading"><Activity size={16} aria-hidden="true" />{t("attentionTitle")}</div>
    <div className="live-attention" role="status">
      <span className="monitor-state-icon">
        {warn ? <AlertTriangle size={22} aria-hidden="true" />
          : level === "normal" ? <CircleCheck size={22} aria-hidden="true" />
          : <Clock3 size={22} aria-hidden="true" />}
      </span>
      <div>
        <h2 id="driver-attention-title">{label}</h2>
        <p>{detail}</p>
        {unknownReason && <p className="hud-status-reason">{unknownReason}</p>}
      </div>
    </div>
    {sessionActive && <dl className="monitor-readings">
      <div><dt><Clock3 size={15} aria-hidden="true" />{t("duration")}</dt><dd className="monitor-duration">{duration}</dd></div>
      <div><dt><Eye size={15} aria-hidden="true" />{t("eyes")}</dt><dd>{t(EYE_MESSAGES[eye] || "unknown")}</dd></div>
      <div><dt><Phone size={15} aria-hidden="true" />{t("phoneInFrame")}</dt><dd>{t(PHONE_MESSAGES[phone] || "unknown")}</dd></div>
    </dl>}
  </section>;
}

function useDriverEntry(runtime) {
  const { apiBase, driverId, status, videoRef, faceState, pause, sessionId } = runtime;
  const latest = useRef(runtime), controller = useRef(null), attemptedStream = useRef(null);
  const previousStatus = useRef(null), autoRetryCount = useRef(0), manualPause = useRef(false), skippedIdentityTicks = useRef(0);
  const [flow, setFlow] = useState({ step: "INITIALIZING", enrollment: "NOT_ENROLLED", profile: null });
  useEffect(() => { latest.current = runtime; });
  useEffect(() => {
    const api = createCockpitApi(apiBase, driverId);
    const owner = createDriverFlow({ api, onChange: setFlow,
      capture: signal => captureFreshFrames({ getVideo: () => latest.current.videoRef.current,
        getObservation: () => latest.current.observationRef.current, signal }),
      onAuthorized: detail => { autoRetryCount.current = 0; manualPause.current = false; latest.current.authorize(detail); },
      onUnauthorized: () => latest.current.onAuthExpired(),
      onIdentityLost: () => latest.current.pause("Danh tính chưa được xác minh. Đưa khuôn mặt rõ vào khung để tự động xác minh lại."),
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
      autoRetryCount.current = 0;
      manualPause.current = false;
      skippedIdentityTicks.current = 0;
      if (wasRunning && flow.step !== "INITIALIZING") void controller.current?.cancel();
      return;
    }
    if (status === "active") {
      autoRetryCount.current = 0;
      manualPause.current = false;
      skippedIdentityTicks.current = 0;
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
  // Auto-reverify smoothly when face returns after a transient failed/paused verification (without manual click),
  // strictly respecting real server face verification, skipping explicit user pauses, and NEVER auto-retrying explicit impostor mismatches.
  useEffect(() => {
    const stream = videoRef.current?.srcObject;
    if (manualPause.current || !stream || faceState.state !== "FACE_DETECTED") return;
    if (!["auth", "locked"].includes(status)) return;
    if (!flow.profile?.has_registered || flow.profile.enrollment_status !== "active") return;
    if (!["UNVERIFIED", "CAMERA_READY", "DRIVER_READY"].includes(flow.step)) return;
    if (["face_not_recognized", "owner_mismatch"].includes(flow.errorCode)) return;
    if (autoRetryCount.current >= 5) return;
    const timer = setTimeout(() => {
      if (manualPause.current || controller.current?.isBusy()) return;
      if (latest.current.faceState?.state !== "FACE_DETECTED") return;
      autoRetryCount.current += 1;
      void controller.current?.verify();
    }, 2500);
    return () => clearTimeout(timer);
  }, [status, faceState.state, videoRef, flow.profile, flow.step, flow.errorCode]);
  useEffect(() => {
    if (status !== "active" || !sessionId || flow.authorizationSource === "owner_approval") return;
    const timer = setInterval(() => {
      if (controller.current?.isBusy()) return;
      if (latest.current.faceState?.state !== "FACE_DETECTED") return;
      const yaw = latest.current.attention?.head_pose?.yaw;
      // Defer at most 1 periodic tick (<=30s ceiling) during brief head turns so nobody can evade checks by looking sideways.
      if (Number.isFinite(yaw) && Math.abs(yaw) > 25 && skippedIdentityTicks.current < 1) {
        skippedIdentityTicks.current += 1;
        return;
      }
      skippedIdentityTicks.current = 0;
      void controller.current?.checkIdentity();
    }, 15000);
    return () => clearInterval(timer);
  }, [status, sessionId, flow.authorizationSource]);
  useEffect(() => {
    if (status !== "active" || faceState.state === "FACE_DETECTED") return;
    const timer = setTimeout(() => {
      void controller.current?.cancel(); pause("Không còn khuôn mặt đủ tin cậy. Nhìn thẳng vào camera để tự động xác minh lại.");
    }, 3500);
    return () => clearTimeout(timer);
  }, [status, faceState.state, pause]);
  return { flow, controller, markManualPause: (v) => { manualPause.current = Boolean(v); if (!v) autoRetryCount.current = 0; } };
}

export default function CockpitView({ runtime, setupOnly }) {
  const product=useProduct(),{prefs,update}=product,{t,locale,localeTag}=useLocale();
  const dmsSession = useDmsSessionContext();
  const [view,setView]=useState(setupOnly?'driver':'monitor');
  const [sidebarCollapsed,setSidebarCollapsed]=useState(() => (typeof window !== "undefined" ? window.innerWidth < 1400 : false));
  const [toolsOpen,setToolsOpen]=useState(false);
  const [overlayMenuOpen,setOverlayMenuOpen]=useState(false);
  const [gestureGuideOpen,setGestureGuideOpen]=useState(false);
  const [mobileConnectOpen,setMobileConnectOpen]=useState(false);
  const [mobileDemoPresetOpen,setMobileDemoPresetOpen]=useState(false);
  const [mobilePresetBusy,setMobilePresetBusy]=useState(false);
  const [mobilePresetMessage,setMobilePresetMessage]=useState("");
  const [automotiveMode,setAutomotiveMode]=useState(false);
  const [immersiveExpand,setImmersiveExpand]=useState(false);
  const [autoSubTab,setAutoSubTab]=useState("overview");
  const [calibrationBusy,setCalibrationBusy]=useState(false);
  const [calibrationFeedback,setCalibrationFeedback]=useState("");
  const [handContextStatus,setHandContextStatus]=useState({ state: "idle", reason: "" });
  const [landscapePromptDismissed,setLandscapePromptDismissed]=useState(false);
  const [isFullscreen,setIsFullscreen]=useState(false);
  const viewport = useVisualViewport();
  const landscapePromptVisible = viewport.isCompactLandscape;
  const cockpitMainRef = useRef(null);
  const cameraCardRef = useRef(null);
  const contentRef = useRef(null);
  const monitorVisible=['monitor','driver','calibration','handControl'].includes(view),privatePreview=prefs.hidePreview || prefs.mode==='privacy';
  const demoAllowed=demoControlsAllowed(prefs,product.stationaryDemo);
  const { flow, controller, markManualPause } = useDriverEntry(runtime);
  const settings = view === "driver";
  const [replace, setReplace] = useState(false);
  const [health, setHealth] = useState(null), [clock, setClock] = useState(Date.now());
  const [healthFailed,setHealthFailed]=useState(false),[healthRetry,setHealthRetry]=useState(0);
  const [timeline, setTimeline] = useState([]), [binding, setBinding] = useState(false);
  const [bindCommand, setBindCommand] = useState(""), [localError, setLocalError] = useState("");
  const overlayMode=prefs.overlayMode,phoneBoxes=prefs.phoneBoxes,showGaze=prefs.showIris,showHands=prefs.showHands,showHead=prefs.showHead;
  const showFaceBox=prefs.showFaceBox,showHandBoxes=prefs.showHandBoxes,showVirtualPointer=prefs.showVirtualPointer;
  const setOverlayMode=value=>update({overlayMode:value}),setPhoneBoxes=value=>update({phoneBoxes:value}),setShowGaze=value=>update({showIris:value});
  const setShowHands=value=>update({showHands:value}),setShowHead=value=>update({showHead:value});
  const setShowFaceBox=value=>update({showFaceBox:value}),setShowHandBoxes=value=>update({showHandBoxes:value}),setShowVirtualPointer=value=>update({showVirtualPointer:value});
  const virtualPointerRef = useRef({ active: false, pointer: null, progress: 0, pinchActive: false });
  const [showDebug,setShowDebug]=useState(false);
  const [scenarioName,setScenarioName]=useState(SCENARIO_NAMES[0]);
  const [scenarioReport,setScenarioReport]=useState(null);
  const [whatIfKind,setWhatIfKind]=useState(WHAT_IF_KINDS[0]);
  const [whatIfReport,setWhatIfReport]=useState(null);
  const bindBusy = useRef(false), bindAbort = useRef(null);
  const cameraOn = ["auth", "locked", "active"].includes(runtime.status);
  const lifecycle = cockpitLifecycle(runtime.status, flow, runtime.sessionId);
  const openingCamera = runtime.status === "loading";
  const cameraError = runtime.status === "error";
  const handStatus = handReadiness({cameraOn,sessionId:runtime.sessionId,status:runtime.status,
    prefs,stationaryDemo:product.stationaryDemo,hand:runtime.hand});

  // Pre-authorize server-side PARKED_DEMO context BEFORE the driver raises Open_Palm,
  // and immediately revoke to DRIVING whenever stationary demo, hand controls, or session ends.
  const handContextReady = Boolean(
    demoAllowed &&
    runtime.hand?.settings?.enabled &&
    runtime.hand?.settings?.tracking &&
    runtime.apiBase &&
    runtime.driverId &&
    runtime.sessionId &&
    runtime.status === "active"
  );
  useEffect(() => {
    if (!handContextReady) {
      setHandContextStatus({ state: "idle", reason: "" });
      return undefined;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    const requestGrant = async () => {
      if (!cancelled) setHandContextStatus((prev) => (prev.state === "authorized" ? prev : { state: "authorizing", reason: "" }));
      try {
        const res = await fetch(`${runtime.apiBase}/api/dms/hand/context`, {
          method: "POST",
          signal: ctrl.signal,
          headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            driver_id: runtime.driverId,
            session_id: String(runtime.sessionId),
            context: "PARKED_DEMO",
            stationary_demo_confirmed: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) {
          if (res.ok && data?.authorized) {
            setHandContextStatus({ state: "authorized", reason: "" });
          } else {
            setHandContextStatus({ state: "denied", reason: data?.code || `HTTP ${res.status}` });
          }
        }
      } catch {
        if (!cancelled) setHandContextStatus({ state: "denied", reason: "network_error" });
      }
    };
    void requestGrant();
    // Renew server PARKED_DEMO TTL (300s) every 180s while stationary demo stays explicitly enabled.
    const keepalive = setInterval(() => {
      void requestGrant();
    }, 180000);
    return () => {
      cancelled = true;
      clearInterval(keepalive);
      ctrl.abort();
      setHandContextStatus({ state: "idle", reason: "" });
      void fetch(`${runtime.apiBase}/api/dms/hand/context`, {
        method: "POST",
        headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          driver_id: runtime.driverId,
          session_id: String(runtime.sessionId),
          context: "DRIVING",
        }),
      }).catch(() => {});
    };
  }, [handContextReady, runtime.apiBase, runtime.driverId, runtime.sessionId]);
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
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);
  // Lock underlying html/body scroll during Automotive Display Mode so iOS Safari never rubber-bands behind it.
  useEffect(() => {
    if (!automotiveMode || typeof document === "undefined") return undefined;
    document.documentElement.classList.add("sd-auto-body-locked");
    document.body.classList.add("sd-auto-body-locked");
    return () => {
      document.documentElement.classList.remove("sd-auto-body-locked");
      document.body.classList.remove("sd-auto-body-locked");
    };
  }, [automotiveMode]);
  function toggleCameraFullscreen() {
    if (!viewport.fullscreenSupported) return;
    const el = automotiveMode ? cockpitMainRef.current : cameraCardRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }
  function toggleAutomotiveExpand() {
    if (viewport.fullscreenSupported) {
      toggleCameraFullscreen();
      setImmersiveExpand((prev) => !prev);
      return;
    }
    setImmersiveExpand((prev) => !prev);
    try {
      window.scrollTo({ top: 1, behavior: "instant" });
    } catch {
      /* Ignore browsers that disallow instant scroll */
    }
  }
  function toggleAutomotiveMode() {
    setAutomotiveMode((prev) => {
      const next = !prev;
      if (next && !monitorVisible) setView("monitor");
      if (!next) setImmersiveExpand(false);
      return next;
    });
  }
  async function handleQuickCalibrate() {
    setAutoSubTab("profile");
    if (!cameraOn) {
      setCalibrationFeedback("Hãy bật camera trước rồi nhìn thẳng vào tâm màn hình.");
      return;
    }
    if (calibrationBusy) return;
    setCalibrationBusy(true);
    setCalibrationFeedback("Đang đặt chuẩn 0° góc đầu và thu 12 mẫu hướng nhìn thẳng…");
    try {
      const res = await runtime.calibrateNeutralHeadPose?.();
      runtime.calibrateGaze?.();
      if (res?.ok) {
        const cal = res.calibration || {};
        setCalibrationFeedback(
          `Đã chuẩn 0° theo chiều xoay hiện tại (bù Yaw ${cal.neutral_yaw ?? 0}° / Pitch ${cal.neutral_pitch ?? 0}°). Giữ mắt nhìn thẳng 1,5 giây để hoàn tất Iris Gaze.`,
        );
      } else {
        setCalibrationFeedback(
          res?.error || "Chưa đặt được chuẩn góc đầu — mở mắt, nhìn thẳng tâm màn hình 2 giây rồi thử lại.",
        );
      }
    } finally {
      setCalibrationBusy(false);
    }
  }
  async function handleResetNeutralPose() {
    await runtime.resetNeutralHeadPose?.();
    setCalibrationFeedback("Đã đặt lại chuẩn góc đầu về 0° gốc của camera.");
  }
  async function handleApplyMobileDemoPreset() {
    if (mobilePresetBusy) return;
    setMobilePresetBusy(true);
    setMobilePresetMessage("");
    try {
      // Explicitly keeps stationaryDemo untouched — user MUST confirm PARKED_DEMO manually.
      update({ mode: "engineering", lowPower: false });
      const res = await runtime.runtimeProfile?.applyProfile?.("standard");
      runtime.hand?.updateSettings?.((s) => ({ ...s, tracking: true }));
      if (res?.ok) {
        setMobilePresetMessage("Đã bật Standard AI Profile + Hand Tracking. Xác nhận xe dừng yên để mở bảng cử chỉ.");
      } else {
        setMobilePresetMessage(res?.error || "Đã chuyển chế độ Demo / kỹ thuật (Standard).");
      }
    } finally {
      setMobilePresetBusy(false);
    }
  }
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
    markManualPause(false);
    if (flow.profile) void controller.current?.cancel();
    runtime.startCamera();
  }
  function stop() { markManualPause(false); controller.current?.end(); runtime.stopCamera(); }
  function pause() { markManualPause(true); void controller.current?.cancel(); runtime.pause("Phiên được người dùng tạm dừng."); }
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
    if (next === 'calibration' || next === 'handControl') setToolsOpen(true);
    if (!['monitor', 'calibration', 'handControl'].includes(next)) product.setStationaryDemo(false);
    if (next !== view) {
      contentRef.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  return <main ref={cockpitMainRef} className={`cockpit v7-cockpit sd-cockpit mode-${prefs.mode}${privatePreview?' private-preview':''}${prefs.reducedMotion?' reduced-motion':''}`} data-testid="smart-cockpit" data-view={view} data-authorized={Boolean(runtime.sessionId)} data-sidebar-collapsed={sidebarCollapsed} data-automotive-mode={automotiveMode} data-immersive-expand={automotiveMode && (immersiveExpand || isFullscreen)} lang={locale} style={{'--text-scale':prefs.textScale}}>
    <a className="v7-skip" href="#v7-content">{t('skip')}</a>
    <CockpitNavigation
      view={view}
      onNavigate={navigateView}
      restricted={prefs.mode === "driving" && cameraOn}
      collapsed={sidebarCollapsed}
      onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      automotiveMode={automotiveMode}
      onToggleAutomotive={toggleAutomotiveMode}
      onOpenMobileConnect={() => setMobileConnectOpen(true)}
      onOpenMobileDemoPreset={() => setMobileDemoPresetOpen(true)}
    />
    <div className="cockpit-body">
      {automotiveMode && (
        <AutomotiveTopBar
          driverName={driverName}
          sessionActive={sessionActive}
          cameraOn={cameraOn}
          presentation={presentation}
          runtimeProfile={runtime.runtimeProfile}
          orientation={viewport.orientation}
          fullscreenSupported={viewport.fullscreenSupported}
          isFullscreen={isFullscreen}
          immersiveExpand={immersiveExpand}
          isIPhone={viewport.isIPhone}
          onToggleExpand={toggleAutomotiveExpand}
          onExit={() => {
            setImmersiveExpand(false);
            setAutomotiveMode(false);
          }}
        />
      )}
      {!automotiveMode && landscapePromptVisible && !landscapePromptDismissed && (
        <div className="sd-landscape-prompt" data-testid="landscape-automotive-prompt" role="status">
          <span>Đã xoay ngang — Mở <strong>Màn hình Ô tô</strong> để xem toàn khung camera?</span>
          <div className="sd-landscape-prompt-actions">
            <button type="button" className="button-primary sd-btn-sm" onClick={() => setAutomotiveMode(true)}>
              <MonitorSmartphone size={14} aria-hidden="true" /> Mở Ô tô
            </button>
            <button type="button" className="button-secondary sd-btn-sm" onClick={() => setMobileDemoPresetOpen(true)}>
              Demo Di động
            </button>
            <button type="button" className="button-secondary sd-btn-sm" onClick={() => setLandscapePromptDismissed(true)}>
              Ẩn
            </button>
          </div>
        </div>
      )}
      <header className="cockpit-header sd-cockpit-header">
        <div className="cockpit-page-title sd-header-left">
          <h1>{t(view === "monitor" ? "dashboardTitle" : view === "driver" ? "manageDriver" : view)}</h1>
          <div className="sd-header-pills">
            <span className="sd-header-pill system-status" role="status" data-health={healthState} data-tone={backendReady ? "normal" : "warning"}>
              <span className={`status-dot ${backendReady ? "normal" : "unknown"}`} aria-hidden="true" />
              {healthLabel}
            </span>
            <span className="sd-header-pill" data-tone={sessionActive ? "normal" : "unknown"}>
              <UserRound size={13} aria-hidden="true" />
              {driverName} · {t(driverStatus)}
            </span>
            <span className="sd-header-pill" data-tone={cameraOn ? "accent" : "unknown"}>
              <Camera size={13} aria-hidden="true" />
              {cameraStatusLabel}
            </span>
          </div>
        </div>
        <div className="cockpit-preferences sd-header-controls">
          <label className="v7-language sd-header-select-wrap">
            <span>{t('mode')}</span>
            <select data-testid="product-mode" aria-label={t('mode')} value={prefs.mode} onChange={e=>update({mode:e.target.value})}>
              <option value="driving">{t('driving')}</option>
              <option value="engineering">{t('engineering')}</option>
              <option value="privacy">{t('privateMode')}</option>
            </select>
          </label>
          <label className="v7-language sd-header-select-wrap">
            <span>{t('language')}</span>
            <select data-testid="product-language" aria-label={t('language')} value={locale} onChange={e=>update({locale:e.target.value})}>
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
              <option value="ko">한국어</option>
            </select>
          </label>
          <button
            type="button"
            className={`button-secondary sd-btn-sm ${automotiveMode ? "is-active" : ""}`}
            data-testid="automotive-display-toggle"
            aria-pressed={automotiveMode}
            title="Chế độ Màn hình Ô tô (Stationary Infotainment Display)"
            onClick={toggleAutomotiveMode}
          >
            <MonitorSmartphone size={15} aria-hidden="true" />
            <span>Màn hình Ô tô</span>
          </button>
          <button
            type="button"
            className="button-secondary sd-header-icon-btn"
            data-testid="mobile-connect-toggle"
            aria-label="Mở trên điện thoại (QR)"
            title="Mở trên điện thoại (Wi-Fi LAN QR)"
            onClick={() => setMobileConnectOpen(true)}
          >
            <QrCode size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="button-secondary sd-header-icon-btn"
            aria-label={t("settings")}
            title={t("settings")}
            onClick={() => navigateView("settings")}
          >
            <Settings size={17} aria-hidden="true" />
          </button>
          {dmsSession?.logout && <button className="button-secondary cockpit-logout sd-header-icon-btn" onClick={dmsSession.logout}
            aria-label={t(dmsSession.logoutLoading ? "loggingOutDms" : "logoutDms")} title={t("logoutDms")}
            disabled={dmsSession.logoutLoading}><LogOut size={17} aria-hidden="true" /></button>}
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
      {view==='testCenter' && <AIEngineeringTestCenter runtime={runtime} cameraOn={cameraOn} />}
      {['sessions','analytics'].includes(view) && <Suspense fallback={<p role="status">{t('loading')}</p>}><SessionReports key={runtime.driverId} apiBase={runtime.apiBase} driverId={runtime.driverId}
        onAuthExpired={runtime.onAuthExpired} view={view} closeRevision={runtime.sessionClose.revision} /></Suspense>}
      {view==='calibration' && <CalibrationWizard runtime={runtime} cameraOn={cameraOn} />}
      {view==='handControl' && (
        <section className="cockpit-card" data-testid="hand-control-workspace" aria-label={t("handControl")} style={{ marginBottom: 14, display: "grid", gap: 10 }}>
          <div className="sd-section-head">
            <span className="sd-section-title">
              <Hand size={16} aria-hidden="true" />
              Không gian Điều khiển bằng cử chỉ tay (Mô phỏng đứng yên)
            </span>
            <button type="button" className="button-secondary sd-btn-sm" onClick={() => setGestureGuideOpen(true)}>
              <BookOpen size={14} aria-hidden="true" /> {t("gestureGuide")}
            </button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--sd-text-secondary)", flex: "1 1 280px" }}>
              <strong>Trạng thái hiện tại:</strong> {handStatus.message}{" "}
              {handContextStatus.state === "authorized"
                ? "(Server đã cấp quyền PARKED_DEMO)"
                : handContextStatus.state === "denied"
                  ? `(Server từ chối: ${handContextStatus.reason})`
                  : ""}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              {prefs.mode !== "engineering" && (
                <button
                  type="button"
                  className="button-primary sd-btn-sm"
                  onClick={() => update({ mode: "engineering", lowPower: false })}
                >
                  1. Bật Demo / kỹ thuật
                </button>
              )}
              <label className="sd-toggle" style={{ fontSize: "0.8rem" }}>
                <input
                  type="checkbox"
                  checked={Boolean(product.stationaryDemo)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (checked && prefs.mode !== "engineering") update({ mode: "engineering", lowPower: false });
                    product.setStationaryDemo(checked);
                    if (checked) runtime.hand?.updateSettings((s) => ({ ...s, tracking: true }));
                  }}
                />
                <span>2. Xác nhận xe dừng yên (PARKED_DEMO)</span>
              </label>
              <label className="sd-toggle" style={{ fontSize: "0.8rem" }}>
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
                <span>3. Bật bảng ảo (Open Palm)</span>
              </label>
            </div>
          </div>
        </section>
      )}
      <div className="v7-monitor-workspace" hidden={!monitorVisible}>
      <div className="sd-cockpit-primary-grid">
        <div className="sd-cockpit-main-col">
          <section ref={cameraCardRef} className="monitor-camera-card" aria-labelledby="camera-feed-title">
            <header className="camera-card-header">
              <span className="camera-card-icon"><Camera size={17} aria-hidden="true" /></span>
              <h2 id="camera-feed-title">{t("cameraFeed")}</h2>
              <div className="sd-camera-header-tools">
                {prefs.mode !== "driving" && (
                  <div className="sd-overlay-menu-wrap">
                    <button
                      type="button"
                      className="button-secondary sd-btn-sm"
                      data-testid="overlay-controls-toggle"
                      aria-expanded={overlayMenuOpen}
                      aria-controls="cockpit-overlay-popover"
                      onClick={() => setOverlayMenuOpen((open) => !open)}
                    >
                      <Layers size={14} aria-hidden="true" />
                      <span>{t("overlayControls")}</span>
                    </button>
                  </div>
                )}
                {viewport.fullscreenSupported && (
                  <button
                    type="button"
                    className="sd-header-icon-btn"
                    aria-label={t(isFullscreen ? "exitFullscreen" : "fullscreen")}
                    title={t(isFullscreen ? "exitFullscreen" : "fullscreen")}
                    onClick={toggleCameraFullscreen}
                  >
                    {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                  </button>
                )}
                <span className="camera-state" data-running={cameraOn} role="status">
                  <span className="status-dot" aria-hidden="true" />{cameraStatusLabel}
                </span>
              </div>
            </header>
            {prefs.mode !== "driving" && overlayMenuOpen && (
              <div
                id="cockpit-overlay-popover"
                className="sd-overlay-popover vision-controls"
                role="dialog"
                aria-label={t("overlayControls")}
              >
                <div className="sd-overlay-popover-head">
                  <span>{t("overlayControls")}</span>
                  <button
                    type="button"
                    className="sd-header-icon-btn"
                    aria-label="Đóng menu lớp hiển thị"
                    onClick={() => setOverlayMenuOpen(false)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
                <label className="sd-overlay-select-row">
                  <span>Lưới khuôn mặt (FaceMesh)</span>
                  <select aria-label="Face overlay mode" value={overlayMode} onChange={event => setOverlayMode(event.target.value)}>
                    <option value="full">Đầy đủ (Full Face Mesh)</option>
                    <option value="eyes">Mắt &amp; Mống mắt</option>
                    <option value="mouth">Miệng &amp; Ngáp</option>
                    <option value="pose">Tư thế đầu</option>
                    <option value="hide">Ẩn lưới</option>
                  </select>
                </label>
                <div className="sd-overlay-grid">
                  <label><input type="checkbox" checked={showFaceBox} onChange={event => setShowFaceBox(event.target.checked)} /> Khung khuôn mặt</label>
                  <label><input type="checkbox" checked={phoneBoxes} onChange={event => setPhoneBoxes(event.target.checked)} /> Khung điện thoại</label>
                  <label><input type="checkbox" checked={showGaze} onChange={event => setShowGaze(event.target.checked)} /> Hướng nhìn Iris</label>
                  {runtime.l2csGaze && (
                    <label>
                      <input type="checkbox" disabled={prefs.lowPower} checked={runtime.l2csGaze.settings.enabled} onChange={e=>runtime.l2csGaze.updateSettings(s=>({...s,enabled:e.target.checked}))} />
                      L2CS-Net Gaze
                    </label>
                  )}
                  <label><input type="checkbox" checked={showHands} onChange={event => setShowHands(event.target.checked)} /> Khớp bàn tay</label>
                  <label><input type="checkbox" checked={showHandBoxes} onChange={event => setShowHandBoxes(event.target.checked)} /> Khung bàn tay</label>
                  <label><input type="checkbox" checked={showVirtualPointer} onChange={event => setShowVirtualPointer(event.target.checked)} /> Con trỏ tay ảo</label>
                  <label>
                    <input type="checkbox" disabled={prefs.lowPower} checked={Boolean(runtime.hand?.settings.tracking)}
                      onChange={event=>runtime.hand?.updateSettings(settings=>({...settings,tracking:event.target.checked}))} />
                    Theo dõi bàn tay
                  </label>
                  <label><input type="checkbox" checked={showHead} onChange={event => setShowHead(event.target.checked)} /> Mô hình đầu 3D</label>
                  <label><input type="checkbox" checked={showDebug} onChange={event => setShowDebug(event.target.checked)} /> Debug AI</label>
                  {prefs.mode === 'engineering' && (
                    <label title={t('demoGate')}>
                      <input type="checkbox" checked={product.stationaryDemo} onChange={e=>product.setStationaryDemo(e.target.checked)} />
                      <span>Xe dừng yên (Demo)</span>
                    </label>
                  )}
                  <label title={!demoAllowed ? "Cần bật chế độ Demo/kỹ thuật và tick Xe dừng yên (Demo)" : ""}>
                    <input type="checkbox" disabled={!demoAllowed} checked={Boolean(runtime.hand?.settings.enabled)} onChange={e=>runtime.hand?.updateSettings(s=>({...s,enabled:e.target.checked,...(e.target.checked?{tracking:true}:{})}))} />
                    <span>Điều khiển cử chỉ</span>
                  </label>
                </div>
                {prefs.mode === 'engineering' && (
                  <button
                    type="button"
                    className="button-secondary sd-btn-sm"
                    onClick={() => { setOverlayMenuOpen(false); setAutomotiveMode(false); navigateView("testCenter"); }}
                  >
                    Mở Trung tâm AI →
                  </button>
                )}
              </div>
            )}
            <div className="camera-stage" data-running={cameraOn}>
              <video ref={runtime.videoRef} autoPlay playsInline muted aria-label="Live driver camera" />
              {privatePreview && cameraOn && <div className="v7-private-screen" role="status">
                <EyeOff size={28} aria-hidden="true" /><strong>{t("privateMode")}</strong><p>{t(sessionActive ? "privatePreview" : "privatePreviewWaiting")}</p>
                {!sessionActive && <p>{t(FACE_MESSAGES[runtime.faceState.state] || "cameraTrackingUnavailable")}</p>}
              </div>}
              {cameraOn && (
                <VisionOverlay
                  videoRef={runtime.videoRef}
                  {...runtime.vision}
                  virtualPointerRef={virtualPointerRef}
                  mode={prefs.mode === "driving" ? "hide" : overlayMode}
                  boxes={prefs.mode === "driving" ? false : phoneBoxes}
                  showGaze={prefs.mode === "driving" ? false : showGaze}
                  showHands={prefs.mode === "driving" ? false : showHands}
                  showFaceBox={prefs.mode === "driving" ? false : showFaceBox}
                  showHandBoxes={prefs.mode === "driving" ? false : showHandBoxes}
                  showVirtualPointer={prefs.mode === "driving" ? false : showVirtualPointer}
                />
              )}
              {cameraOn && runtime.l2csGaze && <GazeDirectionOverlay videoRef={runtime.videoRef} observationRef={runtime.observationRef}
                gazeRef={runtime.l2csGaze.gazeRef} enabled={prefs.mode !== "driving" && runtime.l2csGaze.settings.arrow} />}
              {cameraOn && !runtime.sessionId && <div className={`face-guide ${runtime.faceState.state === "FACE_DETECTED" ? "ready" : ""}`} aria-hidden="true"><i /><i /><i /><i /></div>}
              {!cameraOn && <div className="camera-welcome">
                <div className="camera-placeholder-icon"><Camera size={28} strokeWidth={1.6} aria-hidden="true" /></div>
                <h3>{t(openingCamera ? "cameraOpening" : cameraError ? "cameraAccessError" : "cameraIdleHeading")}</h3>
                <p>{t(openingCamera ? "cameraPermission" : backendReady ? "previewInstruction" : "previewNeedsBackend")}</p>
              </div>}
              {cameraOn && !privatePreview && (!sessionActive || runtime.faceState.state !== "FACE_DETECTED") &&
                <div className="camera-caption"><span>{t(FACE_MESSAGES[runtime.faceState.state] || "cameraTrackingUnavailable")}</span></div>}
              {cameraOn && handStatus.code === "OPEN_PROGRESS" && (
                <div className="sd-camera-hand-pill" data-testid="camera-hand-open-progress" role="status">
                  <Hand size={14} aria-hidden="true" />
                  <span>{handStatus.message}</span>
                </div>
              )}
              {liveWarning && <div className={`camera-warning ${presentation.level}`} aria-hidden="true">
                <AlertTriangle size={17} /><strong>{presentation.label}</strong>
              </div>}
            </div>
            {runtime.error && <p className="cockpit-error camera-error" role="alert">{runtime.error}</p>}
            <div className="camera-card-actions">
              <button type="button" className="button-secondary cockpit-audio-test" onClick={runtime.audio?.test}
                aria-label={t("audioTest")} title={t("audioTest")}><Volume2 size={17} aria-hidden="true" /><span>{t("audioTest")}</span></button>
              {monitorVisible && cameraControls}
            </div>
          </section>

          {(() => {
            const showVirtualHand = Boolean(
              demoAllowed &&
                runtime.hand?.menuOpen &&
                runtime.hand.modelState === "ready" &&
                runtime.hand.settings.enabled &&
                runtime.hand.settings.tracking &&
                runtime.sessionId &&
                runtime.status === "active" &&
                cameraOn,
            );
            const virtualHandNode = showVirtualHand ? (
              <VirtualHandScreen
                hand={runtime.hand}
                handsRef={runtime.vision.handsRef}
                videoRef={runtime.videoRef}
                handTaskEnabled={Boolean(runtime.runtimeProfile?.snapshot?.models?.hand_gesture_v1)}
                contextAuthorizedExternally={handContextReady}
                getContext={runtime.getVisionContext}
                active
                onNavigateView={navigateView}
                virtualPointerRef={virtualPointerRef}
                apiBase={runtime.apiBase}
                driverId={runtime.driverId}
                sessionId={runtime.sessionId}
                alertActive={liveWarning}
              />
            ) : null;
            if (!virtualHandNode) return null;
            if (automotiveMode && typeof document !== "undefined") {
              return createPortal(
                <div className="sd-virtual-hand-portal" data-testid="virtual-hand-portal">
                  {virtualHandNode}
                </div>,
                document.body,
              );
            }
            return virtualHandNode;
          })()}
          {(() => {
            const showDemoApp = Boolean(
              demoAllowed &&
                runtime.sessionId &&
                runtime.status === "active" &&
                runtime.hand?.settings.enabled &&
                runtime.hand.settings.tracking &&
                runtime.hand?.app,
            );
            const demoAppNode = showDemoApp ? (
              <DemoAppWorkspace
                key={`${runtime.sessionId}:${runtime.hand.app}`}
                app={runtime.hand.app}
                close={runtime.hand.closeApp}
                alerting={liveWarning}
              />
            ) : null;
            if (!demoAppNode) return null;
            if (automotiveMode && typeof document !== "undefined") {
              return createPortal(
                <div className="sd-demo-workspace-portal" data-testid="demo-workspace-portal">
                  {demoAppNode}
                </div>,
                document.body,
              );
            }
            return demoAppNode;
          })()}

          <BehavioralMonitoringPanel
            cameraOn={cameraOn}
            attention={attention}
            phoneStatus={phoneStatus}
            phoneAttention={runtime.phoneAttention}
            phoneIntelligence={runtime.phoneIntelligence}
            hand={runtime.hand}
            l2csGaze={runtime.l2csGaze}
            gaze={runtime.gaze}
            engineeringMode={prefs.mode === "engineering"}
            lowPower={prefs.lowPower}
          />

          {prefs.mode === "engineering" && runtime.runtimeProfile && (
            <AIRuntimeProfilePanel runtimeProfile={runtime.runtimeProfile} compact />
          )}

          {prefs.mode !== "driving" && (
            <GazeWindshieldHud
              gaze={runtime.gaze}
              l2csGaze={runtime.l2csGaze}
              attention={attention}
              cameraOn={cameraOn}
              faceReady={runtime.faceState.state === "FACE_DETECTED"}
              onCalibrate={runtime.calibrateGaze}
            />
          )}
        </div>

        {automotiveMode && (
          <AutomotiveInfotainmentCluster
            runtime={runtime}
            cameraOn={cameraOn}
            sessionActive={sessionActive}
            duration={duration}
            presentation={presentation}
            liveWarning={liveWarning}
            phoneStatus={phoneStatus}
            prefs={prefs}
            product={product}
            demoAllowed={demoAllowed}
            handStatus={handStatus}
            handContextStatus={handContextStatus}
            showHead={showHead}
            privatePreview={privatePreview}
            orientation={viewport.orientation}
            immersiveExpand={immersiveExpand || isFullscreen}
            isIPhone={viewport.isIPhone}
            isStandalone={viewport.isStandalone}
            activeTab={autoSubTab}
            onChangeTab={setAutoSubTab}
            onQuickCalibrate={handleQuickCalibrate}
            onResetNeutralPose={handleResetNeutralPose}
            calibrationBusy={calibrationBusy}
            calibrationFeedback={calibrationFeedback}
            onApplyMobileDemoPreset={handleApplyMobileDemoPreset}
            mobilePresetBusy={mobilePresetBusy}
          />
        )}

        <aside className="cockpit-status-stack sd-cockpit-side-col">
          <LiveMonitorStatus
            presentation={presentation}
            sessionActive={sessionActive}
            duration={duration}
            eye={backendReady ? attention.eye_state : null}
            phone={backendReady ? phoneStatus : null}
            unknownReason={
              cameraOn && attention?.attention_state === "UNKNOWN"
                ? `Lý do: ${runtime.attentionError || attention?.reason || runtime.faceState?.reason || "đang chờ quan sát khuôn mặt mới"}`
                : ""
            }
          />

          <EvidencePanel runtime={runtime} />

          {/* Elevated 3D Driver Head Card — directly visible in primary viewport */}
          <section className="cockpit-card driver-visual sd-head3d-card" aria-label={t("head3dTitle")}>
            <div className="sd-section-head">
              <span className="sd-section-title">
                <UserRound size={15} aria-hidden="true" />
                {t("head3dTitle")}
              </span>
              <StatusBadge
                status={cameraOn && runtime.faceState.state === "FACE_DETECTED" ? "ACTIVE" : "UNKNOWN"}
                label={cameraOn && runtime.faceState.state === "FACE_DETECTED" ? "Đang theo dõi" : "NO FACE"}
                size="sm"
                dot
              />
            </div>
            <div className="sd-head3d-stage">
              {showHead && !prefs.lowPower && !privatePreview ? (
                <Suspense fallback={<p className="hud-loading">Đang nạp mô hình 3D…</p>}>
                  <DriverHead3D
                    reducedMotion={prefs.reducedMotion}
                    engineeringMode={prefs.mode === "engineering"}
                    observationRef={runtime.observationRef}
                    metricsRef={runtime.vision.metricsRef}
                    gazeRef={runtime.l2csGaze?.gazeRef}
                  />
                </Suspense>
              ) : (
                <p className="hud-loading" style={{ padding: "24px 12px", textAlign: "center" }}>
                  {privatePreview
                    ? "Mô hình 3D ẩn trong chế độ riêng tư."
                    : prefs.lowPower
                      ? "Mô hình 3D tạm tắt trong chế độ tiết kiệm tài nguyên."
                      : "Mô hình 3D đang tắt; bật lại trong Lớp hiển thị."}
                </p>
              )}
            </div>
            <div className="sd-head3d-metrics">
              <div className="sd-head3d-metric">
                <span>Yaw</span>
                <strong>{Number.isFinite(attention.head_pose?.yaw) ? `${attention.head_pose.yaw.toFixed(1)}°` : "—"}</strong>
              </div>
              <div className="sd-head3d-metric">
                <span>Pitch</span>
                <strong>{Number.isFinite(attention.head_pose?.pitch) ? `${attention.head_pose.pitch.toFixed(1)}°` : "—"}</strong>
              </div>
              <div className="sd-head3d-metric">
                <span>Roll</span>
                <strong>{Number.isFinite(attention.head_pose?.roll) ? `${attention.head_pose.roll.toFixed(1)}°` : "—"}</strong>
              </div>
            </div>
          </section>

          {/* Dedicated Virtual Hand Control Entry Card */}
          <section className="cockpit-card sd-hand-entry-card" aria-label={t("handControl")}>
            <div className="sd-section-head">
              <span className="sd-section-title">
                <Hand size={15} aria-hidden="true" />
                {t("handControl")}
              </span>
              <StatusBadge
                status={
                  handStatus.code === "READY"
                    ? "NORMAL"
                    : handStatus.code === "OPEN_PROGRESS"
                      ? "ACTIVE"
                      : ["MODEL_UNAVAILABLE", "CLASSIFIER_UNAVAILABLE"].includes(handStatus.code)
                        ? "UNAVAILABLE"
                        : "STANDBY"
                }
                label={handStatus.code === "READY" ? "Sẵn sàng" : handStatus.code === "OPEN_PROGRESS" ? "Đang giữ tay" : "Demo đứng yên"}
                size="sm"
              />
            </div>
            <p className="sd-hand-status-line hand-control-shortcut" data-testid="hand-readiness" data-state={handStatus.code} role="status">
              {handStatus.message}
            </p>
            <div className="sd-hand-entry-actions">
              {prefs.mode === "engineering" && (
                <>
                  <label className="sd-toggle" style={{ fontSize: "0.78rem" }}>
                    <input
                      type="checkbox"
                      checked={product.stationaryDemo}
                      onChange={(e) => product.setStationaryDemo(e.target.checked)}
                    />
                    <span>Xe dừng yên (Demo)</span>
                  </label>
                  <label className="sd-toggle" style={{ fontSize: "0.78rem" }} title={!demoAllowed ? "Cần bật chế độ Kỹ thuật và xác nhận xe dừng yên" : ""}>
                    <input
                      type="checkbox"
                      disabled={!demoAllowed}
                      checked={Boolean(runtime.hand?.settings.enabled)}
                      onChange={(e) => runtime.hand?.updateSettings((s) => ({ ...s, enabled: e.target.checked, ...(e.target.checked ? { tracking: true } : {}) }))}
                    />
                    <span>Bật bảng ảo</span>
                  </label>
                </>
              )}
              <button
                type="button"
                className="hud-mini-btn"
                data-testid="open-gesture-guide"
                onClick={() => setGestureGuideOpen(true)}
                style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 5 }}
              >
                <BookOpen size={13} aria-hidden="true" />
                {t("gestureGuide")}
              </button>
            </div>
          </section>

          <section className="cockpit-card entry-card" aria-labelledby="cockpit-driver-profile">
            <header className="entry-profile">
              <span className="entry-avatar"><UserRound size={20} aria-hidden="true" /></span>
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
        </aside>
      </div>

      {prefs.mode !== "driving" && <details className="cockpit-card cockpit-tools" open={toolsOpen} onToggle={event => setToolsOpen(event.currentTarget.open)}>
        <summary><span>{t('inspectionTools')}</span><ChevronDown size={18} aria-hidden="true" /></summary>
        {prefs.mode === 'engineering' && <div className="v7-modebar">
          <label><input data-testid="stationary-demo" type="checkbox" checked={product.stationaryDemo} onChange={e=>product.setStationaryDemo(e.target.checked)} />{t('parked')}</label>
          <small>{t('demoGate')}</small>
        </div>}
        {prefs.mode === 'engineering' && <ModelRegistryPanel apiBase={runtime.apiBase} />}
        <div className="cockpit-technical-grid">
          <section className="cockpit-card driver-visual"><div className="card-label">BIOMETRIC TELEMETRY <span>{cameraOn ? runtime.faceState.state : "NO FACE"}</span></div>
            <Metric label="Mắt" value={EYE_LABELS[attention.eye_state] || "Chưa xác định"} />
            <Metric label="Eye baseline quality" value={attention.eye_calibration_quality || "UNKNOWN"}
              detail="INVALID cần hiệu chuẩn lại; chỉ lưu scalar trong phiên hiện tại." />
            <Metric label="Ngáp" value={attention.mouth?.state || "UNKNOWN"} detail={`Mở miệng ${finite(attention.mouth?.duration_seconds, "s")} · Lặp lại: ${attention.mouth?.yawn_count_window ?? 0}`} />
            <Metric label="Thời gian nhắm mắt" value={finite(attention.eye_closed_duration_seconds, "s")} detail={`Lim dim ${finite(attention.partial_eye_closure_duration_seconds, "s")}`} />
            <Metric label="Head pose" value={attention.direction || "UNKNOWN"} detail={`Yaw ${finite(attention.head_pose?.yaw,"°")} · Pitch ${finite(attention.head_pose?.pitch,"°")} · Roll ${finite(attention.head_pose?.roll,"°")} · Nods ${attention.head_pose?.candidates?.nod_count ?? 0}`} />
            <Metric label="Hybrid Risk Fusion" value={attention.hybrid_fusion?.risk_state || "UNKNOWN"} detail={`Recovery: ${attention.hybrid_fusion?.recovery_state || "NONE"} · Shadow alerts OFF`} />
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
        {prefs.mode === "engineering" && <details className="cockpit-card" data-testid="eye-cnn-diagnostics">
          <summary>Eye State V1 · AI Diagnostics · CANDIDATE ONLY</summary>
          <p>CNN không cấp quyền cảnh báo; EAR/PERCLOS hiện tại vẫn quyết định DMS.</p>
          <div className="cockpit-technical-grid">
            <Metric label="CNN status" value={attention.eye_cnn?.status || "DISABLED"}
              detail={attention.eye_cnn?.reason || "Bật cả backend và client flag để thử nghiệm đứng yên."} />
            <Metric label="Model version" value={attention.eye_cnn?.version || "--"} />
            <Metric label="Left / Right" value={`${attention.eye_cnn?.left?.state || "UNKNOWN"} / ${attention.eye_cnn?.right?.state || "UNKNOWN"}`} />
            <Metric label="Closed confidence L / R" value={[attention.eye_cnn?.left?.closed_probability, attention.eye_cnn?.right?.closed_probability]
              .map(value => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "--").join(" / ")} />
            <Metric label="EAR / Hybrid" value={`${attention.eye_state || "UNKNOWN"} / ${attention.eye_cnn?.hybrid?.state || "UNKNOWN"}`}
              detail={attention.eye_cnn?.hybrid?.reason || "No validated hybrid decision"} />
            <Metric label="PERCLOS" value={finite(Number.isFinite(attention.perclos) ? attention.perclos * 100 : null, "%")} />
            <Metric label="Closure duration" value={finite(attention.eye_cnn?.hybrid?.closed_duration_seconds, " s")} />
            <Metric label="Inference L / R" value={[attention.eye_cnn?.left?.inference_ms, attention.eye_cnn?.right?.inference_ms]
              .map(value => Number.isFinite(value) ? `${value.toFixed(1)} ms` : "--").join(" / ")} />
            <Metric label="Camera FPS" value={finite(runtime.cameraFps)} />
            <Metric label="Evidence quality" value={["OPEN", "CLOSED"].includes(attention.eye_cnn?.hybrid?.state) ? "CANDIDATE" : "INSUFFICIENT"} />
          </div>
        </details>}
        {prefs.mode === "engineering" && <details className="cockpit-card" data-testid="yawning-cnn-diagnostics">
          <summary>Yawning V1 · AI Diagnostics · SHADOW ONLY</summary>
          <p>MAR hiện tại quyết định cảnh báo. CNN và hybrid chỉ là bằng chứng thử nghiệm.</p>
          <div className="cockpit-technical-grid">
            <Metric label="Model status / version" value={`${attention.yawning_cnn?.status || "DISABLED"} / ${attention.yawning_cnn?.version || "--"}`}
              detail={attention.yawning_cnn?.reason || "Cần bật cả backend và client flag; BlazeFace asset phải có."} />
            <Metric label="Face ROI" value={attention.yawning_cnn?.roi_status || "UNKNOWN"} />
            <Metric label="Yawn / No Yawn" value={[attention.yawning_cnn?.cnn?.yawn_probability, attention.yawning_cnn?.cnn?.no_yawn_probability]
              .map(value => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "--").join(" / ")} />
            <Metric label="CNN state / confidence" value={`${attention.yawning_cnn?.cnn?.state || "UNKNOWN"} / ${finite(attention.yawning_cnn?.cnn?.confidence)}`} />
            <Metric label="MAR / state" value={`${finite(attention.yawning_cnn?.mar)} / ${attention.mouth?.state || "UNKNOWN"}`} />
            <Metric label="Hybrid candidate" value={attention.yawning_cnn?.hybrid?.state || "UNKNOWN"}
              detail={attention.yawning_cnn?.hybrid?.reason || attention.yawning_cnn?.reason || "No fresh candidate evidence"} />
            <Metric label="Duration / events" value={`${finite(attention.yawning_cnn?.hybrid?.duration_seconds, " s")} / ${attention.yawning_cnn?.hybrid?.event_count ?? 0}`} />
            <Metric label="Inference latency" value={finite(attention.yawning_cnn?.cnn?.inference_ms, " ms")} />
            <Metric label="MAR baseline" value={attention.mouth?.state || "UNKNOWN"} />
          </div>
        </details>}
        <section className="cockpit-card" data-testid="driver-intelligence-panel" aria-label="Driver state evidence">
          <div className="card-label">AI STATE · BASELINE SYNTHETIC ONLY</div>
          <Metric label="What AI sees" value={runtime.driverIntelligence?.features?.eyeState || "UNKNOWN"}
            detail={`Head ${runtime.driverIntelligence?.features?.headDirection || "UNKNOWN"} · Phone ${typeof runtime.driverIntelligence?.features?.phoneVisible !== "boolean" ? "UNKNOWN" : runtime.driverIntelligence.features.phoneVisible ? "VISIBLE" : "NOT DETECTED"} · Gaze ${runtime.driverIntelligence?.features?.gazeDirection || "UNKNOWN"}`} />
          <Metric label="What AI understands" value={runtime.driverIntelligence?.state || "UNKNOWN"}
            detail={`Recovery ${runtime.driverIntelligence?.recoveryState || "NONE"} · ${runtime.driverIntelligence?.validationStatus || "UNAVAILABLE"}`} />
          <details data-testid="object-recognition-panel"><summary>Object recognition · phone-only model</summary>
            {Object.entries(runtime.driverIntelligence?.objectCandidates?.classes || {}).map(([name,result])=><p key={name}>
              {name}: {result.status} · {result.boxes.length} box(es)
            </p>)}
          </details>
          <Metric label="Action candidate" value={runtime.driverIntelligence?.actionCandidate?.action || "UNKNOWN"}
            detail="RULE CANDIDATE / NOT VALIDATED · không tự tạo cảnh báo" />
          <Metric label="Temporal sequence" value={runtime.driverIntelligence?.temporalSequence?.modelStatus || "UNAVAILABLE"}
            detail={`10s eye coverage ${finite((runtime.driverIntelligence?.temporalSequence?.windows?.medium?.coverage?.ear ?? 0)*100,"%")} · no temporal model inference`} />
          <Metric label="Gaze reference zone" value={runtime.driverIntelligence?.gazeZone?.zone || "UNKNOWN"}
            detail="Vùng tương đối với camera; không xác nhận nhìn điện thoại hoặc gương" />
          <details data-testid="gaze-reference-heatmap"><summary>Gaze reference heatmap · camera-relative</summary>
            <p>Calibrated reference dwell only; no screen or phone fixation claim.</p>
            {Object.entries(runtime.driverIntelligence?.gazeZone?.referenceHeatmap?.timeSpentMs || {}).map(([zone,ms])=><p key={zone}>
              {zone}: {finite(ms/1000,"s")}
            </p>)}
            <p>UNKNOWN coverage {finite((runtime.driverIntelligence?.gazeZone?.referenceHeatmap?.unknownCoverage ?? 1)*100,"%")}</p>
          </details>
          <Metric label="Personal baseline" value={cameraOn?runtime.personalBaseline?.status||"GLOBAL_FALLBACK":"GLOBAL_FALLBACK"}
            detail={`${runtime.personalBaseline?.reason||"calibration_not_requested"} · Không thay đổi ngưỡng cảnh báo backend`} />
          <Metric label="Evidence quality" value={runtime.driverIntelligence?.insights?.quality?.status || "INSUFFICIENT"}
            detail={(runtime.driverIntelligence?.insights?.quality?.reasons || ["NO_OBSERVATION"]).join(" · ")} />
          <Metric label="Session anomaly candidate" value={runtime.driverIntelligence?.insights?.anomaly?.status || "INSUFFICIENT_BASELINE"}
            detail="Robust session reference · UNVALIDATED · không tự tạo cảnh báo" />
          <Metric label="Distribution shift" value={runtime.driverIntelligence?.insights?.distributionShift?.status || "UNKNOWN"}
            detail="Session reference heuristic only; no trained OOD detector or error probability" />
          <Metric label="Observed fatigue trend" value={runtime.driverIntelligence?.insights?.trend?.status || "UNKNOWN"}
            detail="Chỉ mô tả PERCLOS đã quan sát; không dự báo rủi ro tương lai" />
          <button type="button" className="button-secondary" disabled={!cameraOn||!runtime.sessionId}
            onClick={runtime.calibratePersonalBaseline}>Hiệu chuẩn baseline phiên này</button>
          <Metric label="Why AI state" value={(runtime.driverIntelligence?.evidenceSources || []).map(item => item.code).join(", ") || "NO CONFIRMED RISK EVIDENCE"}
            detail={[...(runtime.driverIntelligence?.evidenceSources || []).map(item =>
              `${item.source} ${finite(item.ageMs,"ms")} ago${Number.isFinite(item.observedDurationSeconds) ? ` · ${finite(item.observedDurationSeconds,"s")} observed` : ""}`),
              ...(runtime.driverIntelligence?.reasonCodes || [])].join(" · ") ||
              "Chỉ giải thích bằng dữ liệu quan sát được; safety alerts dùng logic hiện tại."} />
          <p>{runtime.driverIntelligence?.insights?.event?.current?.explanation?.vi || "Chưa có bằng chứng quan sát"} / {runtime.driverIntelligence?.insights?.event?.current?.explanation?.en || "No observation yet"}</p>
          <details><summary>Driver state transitions</summary><ol>
            {(runtime.driverIntelligence?.insights?.event?.timeline || []).map((item,index)=><li key={`${item.observedAtMs}-${index}`}>
              {finite(item.observedAtMs,"ms")} · {item.transitionFrom} → {item.state} · {item.reasonCode} · {item.quality}
            </li>)}
          </ol></details>
          <details data-testid="scenario-lab"><summary>Scenario Lab · SYNTHETIC DEMO</summary>
            <p>Replay fixture cố định; kết quả không đo accuracy trên người thật và không gửi cảnh báo production.</p>
            <label htmlFor="scenario-lab-select">Tình huống </label>
            <select id="scenario-lab-select" value={scenarioName} onChange={event=>setScenarioName(event.target.value)}>
              {SCENARIO_NAMES.map(name=><option key={name} value={name}>{name}</option>)}
            </select>
            <button type="button" className="button-secondary" onClick={()=>setScenarioReport(replayScenario(syntheticScenario(scenarioName),{measurePerformance:true}))}>Replay</button>
            {scenarioReport&&<div role="status">
              <p>{scenarioReport.validationStatus} · {scenarioReport.timeline.length} frames · simulated warnings {scenarioReport.warningCount}</p>
              <p>Final: {scenarioReport.timeline.at(-1)?.state} · Action {scenarioReport.timeline.at(-1)?.action} · Gaze {scenarioReport.timeline.at(-1)?.gazeZone}</p>
              <p>Compared labels {scenarioReport.errorAnalysis.compared} · FP {scenarioReport.errorAnalysis.falsePositive} · FN {scenarioReport.errorAnalysis.falseNegative}</p>
              <p>Output {scenarioReport.modelOutputSource} · Candidate {scenarioReport.candidateModel} · Replay {finite(scenarioReport.processingMs,"ms")} ({scenarioReport.performanceScope})</p>
              <p>Expected {scenarioReport.timeline.at(-1)?.expectedState || "UNLABELED"} · Quality {scenarioReport.timeline.at(-1)?.quality} · Anomaly {scenarioReport.timeline.at(-1)?.anomaly} · Trend {scenarioReport.timeline.at(-1)?.trend}</p>
              <p>Unavailable: {scenarioReport.timeline.at(-1)?.modelUnavailable?.join(", ") || "none observed"}</p>
              <details><summary>Simulated alert transitions ({scenarioReport.alertEvents.length})</summary><ol>
                {scenarioReport.alertEvents.map((item,index)=><li key={`${item.timestampMs}-${index}`}>
                  {finite(item.timestampMs/1000,"s")} · {item.from} → {item.to} · {item.reason} · {item.severity}
                </li>)}
              </ol></details>
              <details><summary>Event timeline ({scenarioReport.timeline.length} frames)</summary>
                <ol>{scenarioReport.timeline.map(row=><li key={row.timestampMs}>
                  {finite(row.timestampMs/1000,"s")} · {row.state} · {row.action} · {row.gazeZone} · {row.alertPhase} · {row.reason} · {row.quality}
                </li>)}</ol>
              </details>
              <pre>{JSON.stringify(scenarioReport.confusionMatrix,null,2)}</pre>
            </div>}
          </details>
          <details data-testid="counterfactual-panel"><summary>What-if · hypothetical rule replay</summary>
            <p>Uses a copy of the latest scalar features. No real event, model prediction, or alert is changed.</p>
            <select aria-label="What-if condition" value={whatIfKind} onChange={event=>setWhatIfKind(event.target.value)}>
              {WHAT_IF_KINDS.map(kind=><option key={kind}>{kind}</option>)}
            </select>
            <button type="button" className="button-secondary" disabled={!cameraOn}
              onClick={()=>{try{setWhatIfReport(runtime.analyzeWhatIf(whatIfKind));}
                catch(error){setWhatIfReport({status:error.message});}}}>Run what-if</button>
            {whatIfReport&&<p role="status">{whatIfReport.status} · {whatIfReport.before?.state||"UNKNOWN"} → {whatIfReport.after?.state||"UNKNOWN"}
              · {whatIfReport.after?.reason||"NO_EVIDENCE"}</p>}
          </details>
          <details data-testid="model-health"><summary>Model Health · runtime status</summary>
            {modelHealthFromFeatures({window:runtime.driverIntelligence?.measurementWindow,
              modelAvailability:runtime.driverIntelligence?.modelAvailability},
              {phoneInferenceMs:runtime.phone?.inferenceMs}).models.map(model=><p key={model.name}>
                {model.name}: {model.availability} · {model.validationStatus} · latency {finite(model.inferenceLatencyMs,"ms")}
              </p>)}
          </details>
        </section>
        <div className="cockpit-technical-grid"><section data-testid="phone-attention-panel" className={`cockpit-card ${runtime.phoneAttention?.warning ? "phone-danger" : ""}`}><div className="card-label"><span>Điện thoại và hướng nhìn</span></div>
          <Metric label="PERCLOS" value={finite(Number.isFinite(attention.perclos)?attention.perclos*100:null,"%")} />
          <Metric label="Blink rate" value={Number.isFinite(attention.blink?.count_last_minute)?`${attention.blink.count_last_minute} / phút`:"UNKNOWN"} />
          <Metric label="Head distraction" value={attention.distraction?.state || "UNKNOWN"} />
          <h2>{PHONE_LABELS[phoneStatus] || "Chưa có dữ liệu"}</h2><p>{["PHONE_DETECTED", "LOW_CONFIDENCE", "TRACKING"].includes(phoneStatus) ? `Confidence ${finite(runtime.phone.confidence * 100, "%")}` : "Chỉ hiển thị kết luận khi có inference mới."}</p>
          <Metric label="Gaze status" value={runtime.gaze?.direction || "UNKNOWN"} detail="Ước lượng iris tương đối; không phải gaze-to-phone." />
          <Metric label="Gaze-to-phone" value={runtime.phoneAttention?.gazeToPhone || "UNKNOWN"} detail={PHONE_REASONS[runtime.phoneAttention?.reason] || "Chưa xác nhận được điểm nhìn trên điện thoại."} />
          <Metric label="Attention duration" value={`${finite(runtime.phoneAttention?.durationSeconds, "s")} / ${finite(runtime.phoneAttention?.thresholdSeconds ?? 2.5,"s")}`} />
          <Metric label="Phone / L2CS fusion" value={runtime.l2csGaze?.fusion?.state || "GAZE_TARGET_UNKNOWN"} detail={runtime.l2csGaze?.fusion?.reason || "target_mapping_unvalidated"} />
          <Metric
            label="Phone+Gaze+Hand Engine (Shadow · Candidate Only)"
            value={PHONE_INTEL_STATE_VI[runtime.phoneIntelligence?.state] || runtime.phoneIntelligence?.state || "UNKNOWN"}
            detail={
              (runtime.phoneIntelligence?.reason_codes || runtime.phoneIntelligence?.reasons || [])
                .map((code) => PHONE_INTEL_REASON_VI[code] || code)
                .join(" · ") || "Chờ dữ liệu đồng bộ từ backend · Không phát cảnh báo chính thức"
            }
          />
          <Metric
            label="Thời lượng ứng viên Phone+Gaze"
            value={`${finite(runtime.phoneIntelligence?.duration_seconds, "s")} / 2.50s`}
            detail={`Gaze sẵn sàng: ${runtime.phoneIntelligence?.gaze_available ? "Có" : "Không"} · Lệch đồng bộ: ${finite(runtime.phoneIntelligence?.sync_gap_ms, " ms")} · Alert Authority: OFF`}
          />
          <p data-testid="phone-candidate-label"><strong>EXPERIMENTAL / NOT VALIDATED</strong> · {PHONE_CANDIDATE_LABELS[runtime.l2csGaze?.candidate?.state] || "Không đủ dữ liệu"}</p>
          <Metric label="Candidate evidence" value={finite(runtime.l2csGaze?.candidate?.durationSeconds,"s")}
            detail={runtime.l2csGaze?.candidate?.reason || "L2CS chưa bật hoặc chưa có frame đồng bộ."} />
          <Metric label="Phone / gaze sync" value={finite(runtime.l2csGaze?.synchronization?.gapMs," ms")}
            detail={runtime.l2csGaze?.synchronization?.matchedHistory ? "Đã ghép frame cùng stream" : "Chưa ghép được frame cùng stream"} />
          <Metric label="Alert status" value={runtime.phoneAttention?.warning ? "PHONE DISTRACTION WARNING" : "Chưa có cảnh báo điện thoại xác nhận"} />
          <p>Ứng viên 2D và thời gian quan sát không chứng minh mắt nhìn điện thoại; không phát cảnh báo thật. Điện thoại xuất hiện không đồng nghĩa mất tập trung. Ngưỡng 2,5 giây đang thử nghiệm.</p>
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
      <ActiveLearningStudio runtime={runtime} enabled={prefs.mode==='engineering' && monitorVisible} />
      <section className="cockpit-card performance-strip" aria-label="Pipeline measurements">
        <span>Camera: {cameraOn ? "ON" : "OFF"} · {finite(runtime.cameraFps)} processed fps</span>
        <span>FaceMesh {finite(runtime.faceMeshFps)} / Hands {finite(runtime.hand?.fps)} / L2CS {finite(runtime.l2csGaze?.fps)} results/s</span>
        <span>YOLO TX/RX {runtime.phone.sendFps || 0}/{runtime.phone.receiveFps || 0} fps · {finite(runtime.phone.inferenceMs," ms")}</span>
        <span>Attention age {finite(attention.transport?.observation_age_ms," ms")} · Gaze HTTP {finite(runtime.l2csGaze?.performance?.medianMs," ms")}</span>
      </section>
      </details>}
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
      {automotiveMode && (
        <AutomotiveBottomDock
          cameraOn={cameraOn}
          openingCamera={openingCamera}
          onStartCamera={start}
          onStopCamera={stop}
          onAudioTest={runtime.audio?.test}
          onToggleOverlay={() => {
            if (prefs.mode === "driving") update({ mode: "engineering" });
            setOverlayMenuOpen((o) => !o);
          }}
          onQuickCalibrate={() => {
            setImmersiveExpand(false);
            if (cameraOn) {
              void handleQuickCalibrate();
            } else {
              setAutoSubTab("profile");
              setCalibrationFeedback("Hãy bật camera rồi nhìn thẳng vào tâm màn hình trước khi hiệu chuẩn.");
            }
          }}
          onFocusHandTab={() => {
            setImmersiveExpand(false);
            setAutoSubTab("hand");
          }}
          onToggleExpand={toggleAutomotiveExpand}
          handActive={Boolean(runtime.hand?.menuOpen || (demoAllowed && runtime.hand?.settings?.enabled))}
          expandActive={viewport.fullscreenSupported ? isFullscreen : immersiveExpand}
          fullscreenSupported={viewport.fullscreenSupported}
          calibrationBusy={calibrationBusy}
        />
      )}
      {locale!=='vi' && <small className="v7-localization-note">{t('legacyCopy')}</small>}
      <GestureGuideModal open={gestureGuideOpen} onClose={() => setGestureGuideOpen(false)} />
      <MobileConnectModal open={mobileConnectOpen} onClose={() => setMobileConnectOpen(false)} />
      <MobileDemoPresetModal
        open={mobileDemoPresetOpen}
        onClose={() => setMobileDemoPresetOpen(false)}
        cameraOn={cameraOn}
        sessionActive={sessionActive}
        orientation={viewport.orientation}
        activeProfile={runtime.runtimeProfile?.snapshot?.active_profile || "standard"}
        prefs={prefs}
        product={product}
        demoAllowed={demoAllowed}
        hand={runtime.hand}
        handStatus={handStatus}
        handContextStatus={handContextStatus}
        presetBusy={mobilePresetBusy}
        presetMessage={mobilePresetMessage}
        onApplyStandardPreset={handleApplyMobileDemoPreset}
        onOpenAutomotive={() => setAutomotiveMode(true)}
        onCalibrateNow={handleQuickCalibrate}
        calibrationBusy={calibrationBusy}
        calibrationFeedback={calibrationFeedback}
      />
    </div>
  </main>;
}
