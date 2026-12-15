import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  CirclePause,
  CirclePlay,
  Cpu,
  Crosshair,
  Download,
  Film,
  Hand,
  HelpCircle,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  MonitorSmartphone,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import VisionOverlay from "../dms/VisionOverlay.jsx";
import GazeDirectionOverlay from "../dms/GazeDirectionOverlay.jsx";
import { createCockpitApi } from "../cockpit/cockpitApi.js";
import { createDriverFlow } from "../cockpit/driverFlow.js";
import { captureFreshFrames } from "../cockpit/capture.js";
import { useProduct } from "../cockpit/ProductContext.js";
import AIRuntimeProfilePanel from "../cockpit/AIRuntimeProfilePanel.jsx";
import { dmsAuthHeaders } from "../utils/authApi.js";
import { useVisualViewport } from "../utils/useVisualViewport.js";
import { AudioAlertManager } from "../simulation/AudioAlertManager.js";
import { RUN_STATES } from "../simulation/constants.js";
import { eventsFromSimulationTransition } from "../simulation/RoadPerceptionAdapter.js";
import { SimulationController } from "../simulation/roadSimulation.js";
import { downloadTextFile } from "../simulation/SimulationReport.js";
import { createSimulationLoop } from "../simulation/simulationLoop.js";
import VirtualRoadScene from "../simulation/VirtualRoadScene.jsx";
import {
  ADAS_CAPTURE_MAX_WIDTH,
  decisionLabel,
  shouldSubmitAdasFrame,
} from "../adas/adasFrameScheduler.js";
import { isCurrentAdasResult } from "../adas/adasPresentation.js";
import {
  PROVENANCE,
  RISK_LEVELS,
  SIM_INTERVENTIONS,
  SMART_DRIVING_MODES,
  SmartDrivingRiskTracker,
  evaluateSmartDrivingGestureGate,
  extractLiveDriverEvidence,
  extractRoadEvidence,
} from "./combinedRiskEngine.js";
import {
  SMART_DRIVING_SCENARIOS,
  SMART_DRIVING_SCENARIO_MAP,
  buildOfflineDriverEvidence,
  evaluateScenarioRunOutcome,
} from "./smartDrivingScenarios.js";
import SmartDrivingVirtualHand from "./SmartDrivingVirtualHand.jsx";
import "./smartDriving.css";

const SMART_DEMO_SEED = 20261215;
const CAMERA_MODES = ["CHASE", "DRIVER", "REAR", "CINEMATIC"];
const CAMERA_MODE_LABEL = {
  CHASE: "Theo xe",
  DRIVER: "Khoang lái",
  REAR: "Góc sau",
  CINEMATIC: "Toàn cảnh",
};
const DEMO_VIDEO_PATH = "/samples/road_demo.mp4";

const RISK_LABEL_VI = {
  NORMAL: "Bình thường",
  INFO: "Thông tin",
  CAUTION: "Lưu ý",
  WARNING: "Cảnh báo",
  CRITICAL: "Khẩn cấp",
  UNKNOWN: "UNKNOWN",
};

const INTERVENTION_LABEL_VI = {
  NONE: "Giữ hành trình",
  DRIVER_REMINDER: "Nhắc nhở tài xế",
  CONTROLLED_SLOWDOWN: "Giảm tốc mô phỏng",
  LANE_CENTER_ASSIST: "Giảm tốc & căn làn",
  EMERGENCY_STOP: "Phanh khẩn cấp mô phỏng",
  HOLD_STOP: "Giữ dừng chờ hồi phục",
};

function badgeClass(level) {
  const key = String(level || "unknown").toLowerCase();
  return `sd-smart-badge sd-badge-${key}`;
}

function provenanceClass(prov) {
  if (prov === PROVENANCE.LIVE) return "sd-smart-badge sd-badge-live";
  if (prov === PROVENANCE.SIMULATED) return "sd-smart-badge sd-badge-sim";
  if (prov === PROVENANCE.SHADOW) return "sd-smart-badge sd-badge-shadow";
  return "sd-smart-badge sd-badge-unknown";
}

function createScenarioController(scenarioId) {
  const scenario = SMART_DRIVING_SCENARIO_MAP[scenarioId] || SMART_DRIVING_SCENARIOS[0];
  const controller = new SimulationController(scenario.id, {
    customScenario: scenario.simScenario,
    seed: SMART_DEMO_SEED,
  });
  controller.pause();
  return controller;
}

function fmtNum(value, digits = 2) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : "—";
}

function useSmartDriverVerification(runtime) {
  const { apiBase, driverId, status, videoRef, faceState, pause } = runtime;
  const latest = useRef(runtime);
  const controller = useRef(null);
  const attemptedStream = useRef(null);
  const [flow, setFlow] = useState({ step: "INITIALIZING", enrollment: "NOT_ENROLLED", profile: null });

  useEffect(() => {
    latest.current = runtime;
  });

  useEffect(() => {
    const api = createCockpitApi(apiBase, driverId);
    const owner = createDriverFlow({
      api,
      onChange: setFlow,
      capture: (signal) =>
        captureFreshFrames({
          getVideo: () => latest.current.videoRef.current,
          getObservation: () => latest.current.observationRef.current,
          signal,
        }),
      onAuthorized: (detail) => latest.current.authorize(detail),
      onUnauthorized: () => latest.current.onAuthExpired(),
      onIdentityLost: () =>
        latest.current.pause("Danh tính chưa được xác minh. Nhìn thẳng vào khung hình để tự động xác minh lại."),
    });
    controller.current = owner;
    void owner.load();
    return () => {
      controller.current = null;
      void owner.dispose();
    };
  }, [apiBase, driverId]);

  useEffect(() => {
    const stream = videoRef.current?.srcObject;
    if (["idle", "error"].includes(status)) {
      attemptedStream.current = null;
      return;
    }
    if (status === "active" && attemptedStream.current && stream !== attemptedStream.current) {
      void controller.current?.cancel();
      pause("Camera đã thay đổi. Cần xác minh lại.");
      return;
    }
    if (status !== "auth" || faceState?.state !== "FACE_DETECTED" || !stream) return;
    if (!flow.profile?.has_registered || flow.profile.enrollment_status !== "active") return;
    if (!["CAMERA_READY", "DRIVER_READY", "UNVERIFIED"].includes(flow.step)) return;
    if (attemptedStream.current === stream && flow.step !== "DRIVER_READY") return;
    attemptedStream.current = stream;
    void controller.current?.verify();
  }, [status, faceState?.state, videoRef, pause, flow.profile, flow.step]);

  return {
    flow,
    retryVerify: () => void controller.current?.verify(),
  };
}

export default function SmartDrivingCockpit({ runtime }) {
  const product = useProduct();
  const { prefs, update } = product;
  const viewport = useVisualViewport();
  const rootRef = useRef(null);
  const virtualPointerRef = useRef(null);
  const { flow, retryVerify } = useSmartDriverVerification(runtime);

  // Primary defaults: Mode 2 (Live DMS + Virtual Road) + SD12 Combined High Risk ready to test
  const [mode, setMode] = useState(SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD);
  const [scenarioId, setScenarioId] = useState("SD12");
  const [playing, setPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [cameraMode, setCameraMode] = useState("CHASE");
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [lowerTab, setLowerTab] = useState("scenarios");
  const [timelineFilter, setTimelineFilter] = useState("ALL");
  const [automotiveMode, setAutomotiveMode] = useState(false);
  const [immersiveExpand, setImmersiveExpand] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [scenarioModalOpen, setScenarioModalOpen] = useState(false);
  const [showOverlays, setShowOverlays] = useState(true);
  const [virtualHandOpen, setVirtualHandOpen] = useState(false);
  const [handGrant, setHandGrant] = useState({ state: "idle", reason: "" });
  const [rendererStatus, setRendererStatus] = useState("STARTING");
  const [calibrating, setCalibrating] = useState(false);

  // Mode 3: Live DMS + Real Road Video ADAS state
  const roadVideoRef = useRef(null);
  const roadCaptureCanvasRef = useRef(null);
  const roadVideoObjectUrlRef = useRef(null);
  const adasAbortRef = useRef(null);
  const adasInFlightRef = useRef(false);
  const adasLastSubmitRef = useRef(0);
  const adasStreamIdRef = useRef("");
  const adasResetNextRef = useRef(true);
  const [roadVideoUrl, setRoadVideoUrl] = useState("");
  const [roadVideoName, setRoadVideoName] = useState("Chưa chọn video đường đi");
  const [adasStatus, setAdasStatus] = useState("IDLE");
  const [adasAnalysis, setAdasAnalysis] = useState(null);
  const [adasError, setAdasError] = useState("");

  // Deterministic simulator + temporal risk tracker + timeline
  const controllerRef = useRef(null);
  if (!controllerRef.current) controllerRef.current = createScenarioController("SD12");
  const riskTrackerRef = useRef(null);
  if (!riskTrackerRef.current) riskTrackerRef.current = new SmartDrivingRiskTracker();
  const audioManagerRef = useRef(null);
  if (!audioManagerRef.current) audioManagerRef.current = new AudioAlertManager();

  const snapshotRef = useRef(controllerRef.current.getState());
  const loopRef = useRef(null);
  const runtimeRef = useRef(runtime);
  const modeRef = useRef(mode);
  const scenarioIdRef = useRef(scenarioId);
  const adasAnalysisRef = useRef(adasAnalysis);
  const audioEnabledRef = useRef(audioEnabled);
  const runStatsRef = useRef({
    elapsedSeconds: 0,
    initialSpeedKph: Math.round(snapshotRef.current.ego.speed * 3.6),
    minSpeedKph: Math.round(snapshotRef.current.ego.speed * 3.6),
    observedReasons: new Set(),
    observedRecovery: false,
    sawLiveDriverFrame: false,
  });

  const [snapshot, setSnapshot] = useState(snapshotRef.current);
  const [timeline, setTimeline] = useState([]);
  const [runOutcome, setRunOutcome] = useState(() =>
    evaluateScenarioRunOutcome(SMART_DRIVING_SCENARIO_MAP.SD12, null, SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD),
  );
  const [riskView, setRiskView] = useState(() =>
    riskTrackerRef.current.update(
      extractLiveDriverEvidence({ cameraOn: false }),
      extractRoadEvidence({ mode: SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD, simSnapshot: snapshotRef.current }),
      Date.now(),
    ),
  );

  useEffect(() => {
    runtimeRef.current = runtime;
    modeRef.current = mode;
    scenarioIdRef.current = scenarioId;
    adasAnalysisRef.current = adasAnalysis;
    audioEnabledRef.current = audioEnabled;
  });

  const activeScenario = SMART_DRIVING_SCENARIO_MAP[scenarioId] || SMART_DRIVING_SCENARIOS[0];
  const cameraOn = ["auth", "locked", "active"].includes(runtime.status);
  const openingCamera = runtime.status === "loading";
  const sessionActive = Boolean(runtime.sessionId && runtime.status === "active");
  const speedKph = Math.round((snapshot?.ego?.speed || 0) * 3.6);
  const isBraking = Number(snapshot?.ego?.acceleration || 0) < -0.35;

  const appendTimelineEntry = useCallback((entry) => {
    setTimeline((prev) => {
      const next = [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          at: new Date().toLocaleTimeString("vi-VN"),
          ...entry,
        },
        ...prev,
      ];
      return next.slice(0, 120);
    });
  }, []);

  const syncRiskAndSim = useCallback(
    (nextSnap, previousSnap = null) => {
      const curRuntime = runtimeRef.current;
      const curMode = modeRef.current;
      const curScenario = SMART_DRIVING_SCENARIO_MAP[scenarioIdRef.current] || SMART_DRIVING_SCENARIOS[0];
      const camActive = ["auth", "locked", "active"].includes(curRuntime.status);
      const phoneStatus = !camActive
        ? "AWAITING_FRAME"
        : curRuntime.phoneAttention?.available === false
          ? curRuntime.phone?.status === "MODEL_UNAVAILABLE"
            ? "MODEL_UNAVAILABLE"
            : "STREAM_ERROR"
          : curRuntime.phone?.status;

      const driverEv =
        curMode === SMART_DRIVING_MODES.OFFLINE_SIMULATION
          ? buildOfflineDriverEvidence(curScenario, nextSnap.time)
          : extractLiveDriverEvidence({
              cameraOn: camActive,
              faceState: curRuntime.faceState,
              attention: curRuntime.attention,
              phoneStatus,
              phone: curRuntime.phone,
              phoneAttention: curRuntime.phoneAttention,
              phoneIntelligence: curRuntime.phoneIntelligence,
              l2csGaze: curRuntime.l2csGaze,
              runtimeProfile: curRuntime.runtimeProfile,
              nowMs: Date.now(),
            });

      const roadEv = extractRoadEvidence({
        mode: curMode,
        simSnapshot: nextSnap,
        adasAnalysis: adasAnalysisRef.current,
      });

      const nowMs =
        curMode === SMART_DRIVING_MODES.OFFLINE_SIMULATION
          ? Math.round(nextSnap.time * 1000)
          : Date.now();
      const risk = riskTrackerRef.current.update(driverEv, roadEv, nowMs);

      // Drive real deterministic simulator interventions (never fake animations!)
      const ctrl = controllerRef.current;
      if (curMode !== SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO && ctrl) {
        if (nextSnap.driver.attention !== driverEv.state) {
          ctrl.setDriverState(driverEv.state);
        }
        if (risk.simAction === SIM_INTERVENTIONS.EMERGENCY_STOP) {
          ctrl.setExternalIntervention({
            mode: "EMERGENCY_STOP",
            reason: risk.primaryReasonCode,
            holdUntilRecovered: true,
          });
        } else if (risk.simAction === SIM_INTERVENTIONS.HOLD_STOP) {
          ctrl.setExternalIntervention({
            mode: "HOLD_STOP",
            reason: "WAITING_RECOVERY_GUARD",
            holdUntilRecovered: true,
          });
        } else if (risk.simAction === SIM_INTERVENTIONS.LANE_CENTER_ASSIST) {
          ctrl.setExternalIntervention({
            mode: "LANE_CENTER_ASSIST",
            targetSpeed: 10.5,
            reason: risk.primaryReasonCode,
            holdUntilRecovered: false,
          });
        } else if (risk.simAction === SIM_INTERVENTIONS.CONTROLLED_SLOWDOWN) {
          ctrl.setExternalIntervention({
            mode: "CONTROLLED_SLOWDOWN",
            targetSpeed: 9.0,
            reason: risk.primaryReasonCode,
            holdUntilRecovered: false,
          });
        } else {
          ctrl.setExternalIntervention(null);
        }
      }

      // Track real run statistics for honest scenario evaluation
      const stats = runStatsRef.current;
      stats.elapsedSeconds = nextSnap.time;
      const curKph = Math.round((nextSnap.ego?.speed || 0) * 3.6);
      stats.minSpeedKph = Math.min(stats.minSpeedKph, curKph);
      if (driverEv.provenance === PROVENANCE.LIVE && driverEv.available) {
        stats.sawLiveDriverFrame = true;
      }
      risk.reasonCodes.forEach((code) => stats.observedReasons.add(code));
      if (risk.recovered) {
        stats.observedRecovery = true;
        stats.observedReasons.add("RECOVERY_GUARD_CONFIRMED");
      }

      if (risk.emittedEvent) {
        appendTimelineEntry({
          severity: risk.emittedEvent.severity,
          provenance: `${risk.driverProvenance}/${risk.roadProvenance}`,
          reasonCode: risk.emittedEvent.reasonCode,
          message: risk.emittedEvent.headlineVi,
          detail: risk.emittedEvent.explanationVi,
        });
        if (audioEnabledRef.current && risk.emittedEvent.shouldPlayAudio) {
          audioManagerRef.current.play({
            severity: risk.emittedEvent.severity,
            type: risk.emittedEvent.reasonCode,
          });
        }
      }

      if (previousSnap) {
        const simEvents = eventsFromSimulationTransition(previousSnap, nextSnap).filter(
          (ev) => !ev.eventType.startsWith("DRIVER_") && ev.eventType !== "CAMERA_UNAVAILABLE",
        );
        simEvents.forEach((ev) => {
          appendTimelineEntry({
            severity: ev.severity,
            provenance: PROVENANCE.SIMULATED,
            reasonCode: ev.eventType,
            message: ev.reason,
            detail: `Sim t=${Number(nextSnap.time).toFixed(1)}s · ${curKph} km/h`,
          });
        });
      }

      setRiskView(risk);
      setRunOutcome(
        evaluateScenarioRunOutcome(
          curScenario,
          {
            ...stats,
            observedReasons: [...stats.observedReasons],
          },
          curMode,
        ),
      );
    },
    [appendTimelineEntry],
  );

  // Simulation animation loop
  useEffect(() => {
    const loop = createSimulationLoop({
      onFrame: (elapsedSeconds) => {
        const prev = snapshotRef.current;
        const next = controllerRef.current.advance(elapsedSeconds);
        snapshotRef.current = next;
        setSnapshot(next);
        syncRiskAndSim(next, prev);
        if (next.runState === RUN_STATES.COMPLETE) {
          setPlaying(false);
        }
      },
    });
    loopRef.current = loop;
    return () => {
      loop.stop();
      loopRef.current = null;
    };
  }, [syncRiskAndSim]);

  // Keep live DMS risk card fresh even while simulation is paused!
  useEffect(() => {
    if (playing) return undefined;
    const id = setInterval(() => {
      syncRiskAndSim(snapshotRef.current, null);
    }, 350);
    return () => clearInterval(id);
  }, [playing, syncRiskAndSim]);

  useEffect(() => {
    if (playing) {
      if (mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO) {
        controllerRef.current.pause();
        loopRef.current?.stop();
      } else {
        controllerRef.current.resume();
        loopRef.current?.start();
      }
    } else {
      controllerRef.current.pause();
      loopRef.current?.stop();
      roadVideoRef.current?.pause();
    }
  }, [playing, mode]);

  // Mode 3: Real Road Video ADAS polling loop (/api/adas/process-frame)
  const submitRoadVideoFrame = useCallback(async () => {
    const video = roadVideoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const canvas = roadCaptureCanvasRef.current || document.createElement("canvas");
    roadCaptureCanvasRef.current = canvas;
    const scale = Math.min(1, ADAS_CAPTURE_MAX_WIDTH / video.videoWidth);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    adasStreamIdRef.current ||= crypto.randomUUID?.() || `sd-adas-${Date.now()}`;
    const ctrl = new AbortController();
    adasAbortRef.current = ctrl;
    adasInFlightRef.current = true;
    setAdasStatus("PROCESSING");
    try {
      const res = await fetch(`${runtime.apiBase}/api/adas/process-frame`, {
        method: "POST",
        headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          image: canvas.toDataURL("image/jpeg", 0.72),
          reset: adasResetNextRef.current,
          stream_id: adasStreamIdRef.current,
          timestamp_s: video.currentTime,
        }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        runtime.onAuthExpired?.();
        setPlaying(false);
        return;
      }
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      adasResetNextRef.current = false;
      if (!isCurrentAdasResult(data, video.currentTime)) {
        setAdasStatus("STALE_FRAME");
        return;
      }
      setAdasAnalysis(data);
      setAdasError("");
      setAdasStatus("RUNNING");
    } catch (err) {
      if (err?.name !== "AbortError") {
        setAdasError(err?.message || "Không phân tích được khung video ADAS");
        setAdasStatus("ERROR");
      }
    } finally {
      adasInFlightRef.current = false;
    }
  }, [runtime]);

  useEffect(() => {
    if (!playing || mode !== SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO || !roadVideoUrl) {
      adasAbortRef.current?.abort();
      return undefined;
    }
    let rafId = 0;
    const tick = () => {
      const now = performance.now();
      const video = roadVideoRef.current;
      if (
        video &&
        !video.paused &&
        shouldSubmitAdasFrame({
          inFlight: adasInFlightRef.current,
          nowMs: now,
          lastSubmittedAtMs: adasLastSubmitRef.current,
        })
      ) {
        adasLastSubmitRef.current = now;
        void submitRoadVideoFrame();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      adasAbortRef.current?.abort();
    };
  }, [playing, mode, roadVideoUrl, submitRoadVideoFrame]);

  // Strict server-backed PARKED_DEMO grant lifecycle (REVOKED immediately whenever car moves or plays!)
  const parkedGrantEligible = Boolean(
    !playing &&
      speedKph <= 0.5 &&
      prefs.mode === "engineering" &&
      product.stationaryDemo &&
      sessionActive &&
      runtime.apiBase &&
      runtime.driverId &&
      runtime.sessionId,
  );

  useEffect(() => {
    if (!parkedGrantEligible) {
      setHandGrant({ state: "idle", reason: "" });
      return undefined;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    const requestGrant = async () => {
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
            setHandGrant({ state: "authorized", reason: "" });
          } else {
            setHandGrant({ state: "denied", reason: data?.code || `HTTP ${res.status}` });
          }
        }
      } catch {
        if (!cancelled) setHandGrant({ state: "denied", reason: "network_error" });
      }
    };
    void requestGrant();
    const keepalive = setInterval(() => void requestGrant(), 180000);
    return () => {
      cancelled = true;
      clearInterval(keepalive);
      ctrl.abort();
      setHandGrant({ state: "idle", reason: "" });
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
  }, [parkedGrantEligible, runtime.apiBase, runtime.driverId, runtime.sessionId]);

  const gestureGate = useMemo(
    () =>
      evaluateSmartDrivingGestureGate({
        simRunning: playing,
        speedKph,
        engineeringMode: prefs.mode === "engineering",
        stationaryDemoConfirmed: Boolean(product.stationaryDemo),
        sessionAuthorized: sessionActive,
        serverGrantAuthorized: handGrant.state === "authorized",
      }),
    [playing, speedKph, prefs.mode, product.stationaryDemo, sessionActive, handGrant.state],
  );

  // Immediately lock/close Virtual Hand panel whenever simulated vehicle starts moving!
  useEffect(() => {
    if (!gestureGate.allowed && virtualHandOpen) {
      setVirtualHandOpen(false);
    }
  }, [gestureGate.allowed, virtualHandOpen]);

  // Open virtual panel from real Open Palm gesture when parked & server-authorized
  useEffect(() => {
    if (gestureGate.allowed && runtime.hand?.menuOpen && !virtualHandOpen) {
      setVirtualHandOpen(true);
    }
  }, [gestureGate.allowed, runtime.hand?.menuOpen, virtualHandOpen]);

  // Body scroll lock during Automotive Display Mode (iPhone 15 Pro Max Safari safe)
  useEffect(() => {
    if (!automotiveMode || typeof document === "undefined") return undefined;
    document.documentElement.classList.add("sd-auto-body-locked");
    document.body.classList.add("sd-auto-body-locked");
    return () => {
      document.documentElement.classList.remove("sd-auto-body-locked");
      document.body.classList.remove("sd-auto-body-locked");
    };
  }, [automotiveMode]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  useEffect(
    () => () => {
      if (roadVideoObjectUrlRef.current) URL.revokeObjectURL(roadVideoObjectUrlRef.current);
      audioManagerRef.current?.dispose?.();
    },
    [],
  );

  const resetRunStats = useCallback((snap) => {
    const initKph = Math.round((snap?.ego?.speed || 0) * 3.6);
    runStatsRef.current = {
      elapsedSeconds: 0,
      initialSpeedKph: initKph,
      minSpeedKph: initKph,
      observedReasons: new Set(),
      observedRecovery: false,
      sawLiveDriverFrame: false,
    };
  }, []);

  const selectScenario = useCallback(
    (nextId) => {
      const target = SMART_DRIVING_SCENARIO_MAP[nextId];
      if (!target) return;
      setPlaying(false);
      setScenarioId(nextId);
      riskTrackerRef.current.reset();
      controllerRef.current = createScenarioController(nextId);
      controllerRef.current.setPlaybackRate(playbackRate);
      const snap = controllerRef.current.getState();
      snapshotRef.current = snap;
      setSnapshot(snap);
      resetRunStats(snap);
      setTimeline([]);
      setRunOutcome(evaluateScenarioRunOutcome(target, null, modeRef.current));
      syncRiskAndSim(snap, null);
    },
    [playbackRate, resetRunStats, syncRiskAndSim],
  );

  const handleReset = useCallback(() => {
    selectScenario(scenarioIdRef.current);
    if (roadVideoRef.current) roadVideoRef.current.currentTime = 0;
  }, [selectScenario]);

  const handleTogglePlay = useCallback(async () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO) {
      if (!roadVideoUrl) {
        setAdasError("Hãy nạp video mẫu hoặc chọn video đường đi (.mp4/.webm) trước khi chạy.");
        return;
      }
      try {
        await roadVideoRef.current?.play();
        setPlaying(true);
      } catch {
        setAdasError("Trình duyệt không phát được video đường đi.");
      }
      return;
    }
    if (snapshotRef.current.runState === RUN_STATES.COMPLETE) {
      handleReset();
    }
    setPlaying(true);
  }, [playing, mode, roadVideoUrl, handleReset]);

  const handleLoadSampleRoadVideo = useCallback(async () => {
    setAdasError("");
    try {
      const res = await fetch(DEMO_VIDEO_PATH, { method: "HEAD" });
      if (!res.ok) throw new Error("Không tìm thấy video mẫu /samples/road_demo.mp4");
      adasResetNextRef.current = true;
      setRoadVideoUrl(DEMO_VIDEO_PATH);
      setRoadVideoName("road_demo.mp4 (Sample)");
      setAdasStatus("READY");
    } catch {
      setAdasError("Không có sẵn video mẫu /samples/road_demo.mp4; hãy tải lên tệp video đường đi từ máy.");
      setAdasStatus("UNAVAILABLE");
    }
  }, []);

  const handleUploadRoadVideo = useCallback((event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (roadVideoObjectUrlRef.current) URL.revokeObjectURL(roadVideoObjectUrlRef.current);
    const url = URL.createObjectURL(file);
    roadVideoObjectUrlRef.current = url;
    adasResetNextRef.current = true;
    setRoadVideoUrl(url);
    setRoadVideoName(file.name);
    setAdasError("");
    setAdasStatus("READY");
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (!audioEnabled) {
      audioManagerRef.current.unlock();
      audioManagerRef.current.setEnabled(true);
      setAudioEnabled(true);
    } else {
      audioManagerRef.current.setEnabled(false);
      setAudioEnabled(false);
    }
  }, [audioEnabled]);

  const handleQuickCalibrate = useCallback(async () => {
    if (!cameraOn || calibrating) return;
    setCalibrating(true);
    try {
      await runtime.calibrateNeutralHeadPose?.();
      runtime.calibrateGaze?.();
    } finally {
      setCalibrating(false);
    }
  }, [cameraOn, calibrating, runtime]);

  const handleToggleExpand = useCallback(() => {
    setImmersiveExpand((prev) => {
      const next = !prev;
      if (viewport.fullscreenSupported && rootRef.current) {
        if (!next && document.fullscreenElement) {
          void document.exitFullscreen?.().catch(() => {});
        } else if (next && !document.fullscreenElement) {
          void rootRef.current.requestFullscreen?.().catch(() => {});
        }
      }
      return next;
    });
  }, [viewport.fullscreenSupported]);

  const handleCycleCameraAngle = useCallback(() => {
    setCameraMode((cur) => CAMERA_MODES[(CAMERA_MODES.indexOf(cur) + 1) % CAMERA_MODES.length]);
  }, []);

  const handleVirtualHandAction = useCallback(
    (actionId) => {
      const idx = SMART_DRIVING_SCENARIOS.findIndex((s) => s.id === scenarioIdRef.current);
      if (actionId === "next_scenario") {
        const next = SMART_DRIVING_SCENARIOS[(idx + 1) % SMART_DRIVING_SCENARIOS.length];
        selectScenario(next.id);
      } else if (actionId === "prev_scenario") {
        const prev = SMART_DRIVING_SCENARIOS[(idx - 1 + SMART_DRIVING_SCENARIOS.length) % SMART_DRIVING_SCENARIOS.length];
        selectScenario(prev.id);
      } else if (actionId === "cycle_camera") {
        handleCycleCameraAngle();
      } else if (actionId === "toggle_explain") {
        setLowerTab("scenarios");
        setVirtualHandOpen(false);
      }
    },
    [selectScenario, handleCycleCameraAngle],
  );

  const handleExportTimelineCsv = useCallback(() => {
    const header = "time,severity,provenance,reason_code,message";
    const rows = timeline.map((row) =>
      [row.at, row.severity, row.provenance, row.reasonCode, `"${String(row.message || "").replace(/"/g, '""')}"`].join(","),
    );
    downloadTextFile(`safedrive-smart-driving-${scenarioId}.csv`, [header, ...rows].join("\n"), "text/csv;charset=utf-8");
  }, [timeline, scenarioId]);

  const filteredTimeline = useMemo(
    () => timeline.filter((row) => timelineFilter === "ALL" || row.severity === timelineFilter),
    [timeline, timelineFilter],
  );

  const earDisplay = fmtNum(runtime.attention?.ear?.average ?? runtime.attention?.ear, 2);
  const perclosDisplay = Number.isFinite(Number(runtime.attention?.perclos))
    ? `${Math.round(Number(runtime.attention.perclos) * 100)}%`
    : "—";
  const marDisplay = fmtNum(runtime.attention?.mar, 2);
  const headPoseDisplay =
    runtime.attention?.head_pose?.valid !== false && Number.isFinite(Number(runtime.attention?.head_pose?.yaw))
      ? `Y ${Math.round(Number(runtime.attention.head_pose.yaw))}° · P ${Math.round(Number(runtime.attention.head_pose.pitch))}°`
      : "—";
  const activeProfileName = runtime.runtimeProfile?.snapshot?.active_profile || "standard";
  const expandActive = isFullscreen || immersiveExpand;

  return (
    <div
      ref={rootRef}
      className="sd-smart-root"
      data-testid="smart-driving-cockpit"
      data-smart-automotive={automotiveMode}
      data-immersive-expand={immersiveExpand}
    >
      {/* ── Automotive Display Top Strip (visible only in Automotive Mode) ── */}
      <header className="sd-smart-auto-bar" data-testid="smart-auto-topbar">
        <div className="sd-smart-auto-bar-left">
          <Sparkles size={14} color="#55d6be" aria-hidden="true" />
          <strong>{viewport.isIPhone ? "iPhone Smart" : "SafeDrive Smart"}</strong>
          <span className="sd-smart-badge sd-badge-sim sd-smart-auto-hide-sm">SIM ONLY</span>
          <span className="sd-smart-badge sd-badge-live sd-tabular">{speedKph} km/h</span>
          <span className={`${badgeClass(riskView.combinedRisk)} sd-smart-auto-hide-sm`}>
            {RISK_LABEL_VI[riskView.combinedRisk] || riskView.combinedRisk}
          </span>
        </div>
        <div className="sd-smart-auto-bar-right">
          <button
            type="button"
            className={`sd-smart-btn ${expandActive ? "is-active" : ""}`}
            style={{ minHeight: 28, padding: "0 8px", fontSize: "0.7rem" }}
            data-testid="smart-auto-expand-btn"
            onClick={handleToggleExpand}
          >
            {expandActive ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span className="sd-smart-auto-hide-sm">{expandActive ? "Thu gọn" : viewport.fullscreenSupported ? "Toàn MH" : "Mở rộng"}</span>
          </button>
          <button
            type="button"
            className="sd-smart-btn is-danger"
            style={{ minHeight: 28, padding: "0 8px", fontSize: "0.7rem" }}
            data-testid="smart-auto-exit-btn"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
              setImmersiveExpand(false);
              setAutomotiveMode(false);
            }}
          >
            <X size={13} /> Thoát
          </button>
        </div>
      </header>

      {/* ── Desktop / Standard Header ── */}
      <header className="sd-smart-header">
        <div className="sd-smart-brand-wrap">
          <Link to="/test3" className="sd-smart-back-link" data-testid="smart-back-to-dms">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>DMS Cockpit</span>
          </Link>
          <div className="sd-smart-title-group">
            <div className="sd-smart-title-row">
              <h1>Lái xe thông minh — Smart Driving Cockpit</h1>
              <span className="sd-smart-badge sd-badge-sim" data-testid="smart-sim-only-badge">SIMULATION ONLY</span>
              <span className={provenanceClass(riskView.driverProvenance)}>DMS: {riskView.driverProvenance}</span>
            </div>
            <p className="sd-smart-subtitle">
              Liên kết trực tiếp webcam DMS thật với môi trường giao thông mô phỏng 3D &amp; phân tích rủi ro kết hợp
            </p>
          </div>
        </div>

        <div className="sd-smart-mode-tabs" role="tablist" aria-label="Chế độ mô phỏng Smart Driving">
          <button
            type="button"
            role="tab"
            aria-selected={mode === SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD}
            className={`sd-smart-mode-btn ${mode === SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD ? "is-active" : ""}`}
            data-testid="mode-live-virtual"
            onClick={() => {
              setPlaying(false);
              setMode(SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD);
              riskTrackerRef.current.reset();
            }}
          >
            <Camera size={14} aria-hidden="true" />
            <span>Live DMS + Đường ảo</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION}
            className={`sd-smart-mode-btn ${mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION ? "is-active" : ""}`}
            data-testid="mode-offline-sim"
            onClick={() => {
              setPlaying(false);
              setMode(SMART_DRIVING_MODES.OFFLINE_SIMULATION);
              riskTrackerRef.current.reset();
            }}
          >
            <Cpu size={14} aria-hidden="true" />
            <span>Mô phỏng Offline</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO}
            className={`sd-smart-mode-btn ${mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO ? "is-active" : ""}`}
            data-testid="mode-live-video"
            onClick={() => {
              setPlaying(false);
              setMode(SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO);
              riskTrackerRef.current.reset();
            }}
          >
            <Film size={14} aria-hidden="true" />
            <span>Live DMS + Video ADAS</span>
          </button>
        </div>

        <div className="sd-smart-header-actions">
          <span className={sessionActive ? "sd-smart-badge sd-badge-live" : "sd-smart-badge sd-badge-unknown"}>
            {runtime.driverId || "Driver"} · {sessionActive ? "Đã xác minh" : cameraOn ? flow.step : "Chưa bật cam"}
          </span>
          <button
            type="button"
            className={`sd-smart-btn ${automotiveMode ? "is-active" : ""}`}
            data-testid="smart-automotive-toggle"
            onClick={() => setAutomotiveMode((v) => !v)}
          >
            <MonitorSmartphone size={15} aria-hidden="true" />
            <span>Chế độ Ô tô</span>
          </button>
        </div>
      </header>

      {/* ── Main Split Stage: Single Mounted Live Camera (Left) + Virtual 3D Road / ADAS Video (Right) ── */}
      <section className="sd-smart-stage" aria-label="Không gian giám sát và mô phỏng đường đi">
        {/* LEFT: LIVE DMS CAMERA PANEL */}
        <article className="sd-smart-panel" data-testid="smart-dms-panel">
          <header className="sd-smart-panel-head">
            <div className="sd-smart-panel-title">
              <Camera size={15} color="#55d6be" aria-hidden="true" />
              <span>Camera tài xế (Live DMS)</span>
            </div>
            <div className="sd-smart-panel-meta">
              <span className={provenanceClass(riskView.driverProvenance)}>
                {mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION ? "OFFLINE FIXTURE" : riskView.driverProvenance}
              </span>
              <span className="sd-smart-badge sd-badge-unknown">
                AI: {activeProfileName.toUpperCase()}
              </span>
            </div>
          </header>

          <div className="sd-smart-camera-stage">
            {/* Single mounted <video> — NEVER unmounted when switching Automotive Mode or scenarios */}
            <video ref={runtime.videoRef} autoPlay playsInline muted aria-label="Live driver monitoring camera" />
            {cameraOn && (
              <VisionOverlay
                videoRef={runtime.videoRef}
                {...runtime.vision}
                virtualPointerRef={virtualPointerRef}
                mode={showOverlays ? "full" : "hide"}
                boxes={showOverlays}
                showGaze={showOverlays}
                showHands={showOverlays}
                showFaceBox={showOverlays}
                showHandBoxes={showOverlays}
                showVirtualPointer={showOverlays && virtualHandOpen}
              />
            )}
            {cameraOn && runtime.l2csGaze && (
              <GazeDirectionOverlay
                videoRef={runtime.videoRef}
                observationRef={runtime.observationRef}
                gazeRef={runtime.l2csGaze.gazeRef}
                enabled={showOverlays && runtime.l2csGaze.settings.arrow}
              />
            )}

            {mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION && (
              <div className="sd-smart-offline-ribbon" role="status">
                CHẾ ĐỘ OFFLINE — Dữ liệu tài xế lấy từ kịch bản mô phỏng ({activeScenario.id}), KHÔNG PHẢI webcam thật
              </div>
            )}

            {!cameraOn && mode !== SMART_DRIVING_MODES.OFFLINE_SIMULATION && (
              <div className="sd-smart-camera-empty">
                <Camera size={28} color="#55d6be" aria-hidden="true" />
                <h3>{openingCamera ? "Đang khởi động camera..." : "Bật camera thật để kết nối Live DMS"}</h3>
                <p>
                  Dùng chung pipeline FaceMesh, EAR/PERCLOS, Ngáp, Head Pose, Gaze và Phone Detection hiện có — không tạo luồng camera trùng lặp.
                </p>
                <button
                  type="button"
                  className="sd-smart-btn is-primary"
                  data-testid="smart-start-camera-inline"
                  disabled={openingCamera}
                  onClick={() => runtime.startCamera?.()}
                >
                  <Camera size={15} aria-hidden="true" />
                  <span>{openingCamera ? "Đang mở..." : "Bật camera DMS"}</span>
                </button>
              </div>
            )}
          </div>

          <div className="sd-smart-cam-actions">
            <div className="sd-smart-btn-group">
              {cameraOn ? (
                <button
                  type="button"
                  className="sd-smart-btn is-danger"
                  data-testid="smart-stop-camera-btn"
                  onClick={() => runtime.stopCamera?.()}
                >
                  <CameraOff size={14} aria-hidden="true" />
                  <span>Dừng Cam</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="sd-smart-btn is-primary"
                  data-testid="smart-start-camera-btn"
                  disabled={openingCamera}
                  onClick={() => runtime.startCamera?.()}
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>{openingCamera ? "Đang mở..." : "Bật Cam"}</span>
                </button>
              )}
              <button
                type="button"
                className={`sd-smart-btn ${showOverlays ? "is-active" : ""}`}
                onClick={() => setShowOverlays((v) => !v)}
              >
                <Layers size={14} aria-hidden="true" />
                <span>Lớp AI</span>
              </button>
              <button
                type="button"
                className="sd-smart-btn"
                disabled={!cameraOn || calibrating}
                onClick={handleQuickCalibrate}
              >
                <Crosshair size={14} aria-hidden="true" />
                <span>{calibrating ? "Đang chuẩn..." : "Hiệu chuẩn"}</span>
              </button>
              {cameraOn && !sessionActive && (
                <button type="button" className="sd-smart-btn" onClick={retryVerify}>
                  <span>Xác minh lại</span>
                </button>
              )}
            </div>
            {viewport.isMobile && activeProfileName === "advanced_demo" && (
              <button
                type="button"
                className="sd-smart-btn"
                onClick={() => runtime.runtimeProfile?.applyProfile?.("standard")}
              >
                <span>Ưu tiên Standard Mobile</span>
              </button>
            )}
          </div>

          <div className="sd-smart-telemetry-strip">
            <div className="sd-smart-metric-cell">
              <span>EAR / PERCLOS</span>
              <strong className="sd-tabular">
                {mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION ? "SIM FIXTURE" : `${earDisplay} · ${perclosDisplay}`}
              </strong>
            </div>
            <div className="sd-smart-metric-cell">
              <span>Ngáp / MAR</span>
              <strong className="sd-tabular">
                {mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION
                  ? `SIM (${riskView.repeatedYawnCount} lần)`
                  : `${marDisplay} (${riskView.repeatedYawnCount} lần)`}
              </strong>
            </div>
            <div className="sd-smart-metric-cell">
              <span>Tư thế đầu</span>
              <strong className="sd-tabular">{mode === SMART_DRIVING_MODES.OFFLINE_SIMULATION ? "SIMULATED" : headPoseDisplay}</strong>
            </div>
            <div className="sd-smart-metric-cell">
              <span>Giai đoạn mắt</span>
              <strong>{runtime.attention?.drowsiness?.stage || (cameraOn ? runtime.faceState?.state : "CAMERA_OFF")}</strong>
            </div>
            <div className="sd-smart-metric-cell">
              <span>Điện thoại</span>
              <strong>
                {riskView.phoneCandidateOnly
                  ? "Candidate (Shadow)"
                  : riskView.phoneVisibilityOnly
                    ? "Trong khung (Visibility)"
                    : "Chưa phát hiện"}
              </strong>
            </div>
            <div className="sd-smart-metric-cell">
              <span>Cử chỉ tay</span>
              <strong>{gestureGate.allowed ? "Sẵn sàng (Parked)" : "Khóa khi xe chạy"}</strong>
            </div>
          </div>
        </article>

        {/* RIGHT: 3D VIRTUAL ROAD OR REAL ROAD VIDEO ADAS */}
        <article className="sd-smart-panel" data-testid="smart-road-panel">
          <header className="sd-smart-panel-head">
            <div className="sd-smart-panel-title">
              <Sparkles size={15} color="#60a5fa" aria-hidden="true" />
              <span>
                {mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO
                  ? "Phân tích Video Đường đi (ADAS)"
                  : `Môi trường giao thông 3D · ${activeScenario.titleVi}`}
              </span>
            </div>
            <div className="sd-smart-panel-meta">
              <span className="sd-smart-badge sd-badge-sim">SIMULATION ONLY</span>
              <span className="sd-smart-badge sd-badge-unknown">
                {mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO ? `ADAS: ${adasStatus}` : `3D: ${rendererStatus}`}
              </span>
            </div>
          </header>

          <div className="sd-smart-road-stage">
            {mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO ? (
              <div className="sd-smart-video-adas">
                {roadVideoUrl ? (
                  <video ref={roadVideoRef} src={roadVideoUrl} playsInline muted controls />
                ) : (
                  <div className="sd-smart-camera-empty">
                    <Film size={28} color="#60a5fa" aria-hidden="true" />
                    <h3>Live DMS + Video ADAS đường thực</h3>
                    <p>Sử dụng endpoint /api/adas/process-frame hiện có để kết hợp rủi ro video đường đi với Live DMS.</p>
                    <div className="sd-smart-btn-group">
                      <button type="button" className="sd-smart-btn is-primary" onClick={handleLoadSampleRoadVideo}>
                        <Film size={14} /> Nạp video mẫu
                      </button>
                      <label className="sd-smart-btn">
                        <Upload size={14} /> Chọn video (.mp4)
                        <input type="file" accept="video/*" hidden onChange={handleUploadRoadVideo} />
                      </label>
                    </div>
                    {adasError && <p style={{ color: "#fca5a5" }}>{adasError}</p>}
                  </div>
                )}
              </div>
            ) : (
              <VirtualRoadScene
                snapshot={snapshot}
                cameraMode={cameraMode}
                onRendererStatus={setRendererStatus}
              />
            )}

            {/* Floating Simulation HUD */}
            <div className="sd-smart-road-hud-top">
              <div className="sd-smart-speedometer" data-testid="smart-speedometer">
                <strong className="sd-tabular">
                  {mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO ? "VIDEO" : speedKph}
                </strong>
                <span>{mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO ? decisionLabel(adasAnalysis?.decision) : "km/h"}</span>
              </div>
              <div className="sd-smart-road-hud-pills">
                <span className="sd-smart-hud-pill sd-tabular">
                  Làn {(snapshot?.ego?.currentLane ?? 1) + 1}/{snapshot?.road?.laneCount ?? 3}
                </span>
                <span className={`sd-smart-hud-pill ${isBraking ? "is-braking" : ""}`} data-testid="smart-sim-action-pill">
                  {INTERVENTION_LABEL_VI[riskView.simAction] || riskView.simAction}
                </span>
                {snapshot?.roadSignals?.laneDeparture && (
                  <span className="sd-smart-hud-pill is-lane-warn">Cảnh báo lệch làn</span>
                )}
                {riskView.recoveryLockActive && (
                  <span className="sd-smart-hud-pill is-lane-warn" data-testid="smart-recovery-lock-pill">
                    Giữ tốc độ chờ hồi phục
                  </span>
                )}
              </div>
            </div>

            {mode !== SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO && (
              <div className="sd-smart-road-hud-bottom">
                <div className="sd-smart-cam-angles" role="group" aria-label="Góc nhìn camera 3D">
                  {CAMERA_MODES.map((angle) => (
                    <button
                      key={angle}
                      type="button"
                      className={cameraMode === angle ? "is-active" : ""}
                      onClick={() => setCameraMode(angle)}
                    >
                      {CAMERA_MODE_LABEL[angle]}
                    </button>
                  ))}
                </div>
                <span className="sd-smart-hud-pill sd-tabular">
                  t = {Number(snapshot?.time || 0).toFixed(1)}s / {activeScenario.simScenario.duration}s
                </span>
              </div>
            )}
          </div>
        </article>
      </section>

      {/* ── Automotive Display Concise Risk Banner ── */}
      <div className="sd-smart-auto-ribbon" data-level={riskView.combinedRisk} data-testid="smart-auto-ribbon">
        <span className={badgeClass(riskView.combinedRisk)}>
          {RISK_LABEL_VI[riskView.combinedRisk]}
        </span>
        <span className="sd-smart-auto-ribbon-copy">
          <strong>{riskView.headlineVi}</strong> — {riskView.explanationVi}
        </span>
      </div>

      {/* ── Automotive Display Bottom 6-Button Touch Dock ── */}
      <nav className="sd-smart-auto-dock" data-testid="smart-auto-dock" aria-label="Thanh điều khiển Smart Driving Ô tô">
        <button
          type="button"
          className={cameraOn ? "is-danger" : "is-primary"}
          onClick={() => (cameraOn ? runtime.stopCamera?.() : runtime.startCamera?.())}
        >
          {cameraOn ? <CameraOff size={14} /> : <Camera size={14} />}
          <span>{cameraOn ? "Dừng Cam" : "Bật Cam"}</span>
        </button>
        <button type="button" className={playing ? "is-active" : "is-primary"} onClick={handleTogglePlay}>
          {playing ? <CirclePause size={14} /> : <CirclePlay size={14} />}
          <span>{playing ? "Tạm dừng" : "Chạy Sim"}</span>
        </button>
        <button type="button" onClick={handleReset}>
          <RotateCcw size={14} />
          <span>Đặt lại</span>
        </button>
        <button type="button" onClick={() => setScenarioModalOpen(true)}>
          <Layers size={14} />
          <span>Kịch bản</span>
        </button>
        <button type="button" onClick={handleCycleCameraAngle}>
          <Crosshair size={14} />
          <span>Góc nhìn</span>
        </button>
        <button type="button" className={expandActive ? "is-active" : ""} onClick={handleToggleExpand}>
          {expandActive ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          <span>{expandActive ? "Thu gọn" : viewport.fullscreenSupported ? "Toàn MH" : "Mở rộng"}</span>
        </button>
      </nav>

      {/* ── Unified Risk Matrix + "Vì sao AI cảnh báo?" Explainability ── */}
      <section className="sd-smart-risk-grid" aria-label="Phân tích rủi ro kết hợp và giải thích AI">
        <div className="sd-smart-risk-card" data-level={riskView.driverRisk} data-testid="card-driver-risk">
          <div className="sd-smart-risk-head">
            <span>Driver Risk</span>
            <span className={provenanceClass(riskView.driverProvenance)}>{riskView.driverProvenance}</span>
          </div>
          <div className="sd-smart-risk-value">{RISK_LABEL_VI[riskView.driverRisk] || riskView.driverRisk}</div>
          <p className="sd-smart-risk-sub">{riskView.evidenceItems.find((e) => e.domain === "DRIVER")?.detail}</p>
        </div>

        <div className="sd-smart-risk-card" data-level={riskView.roadRisk} data-testid="card-road-risk">
          <div className="sd-smart-risk-head">
            <span>Road Risk</span>
            <span className={provenanceClass(riskView.roadProvenance)}>{riskView.roadProvenance}</span>
          </div>
          <div className="sd-smart-risk-value">{RISK_LABEL_VI[riskView.roadRisk] || riskView.roadRisk}</div>
          <p className="sd-smart-risk-sub">{riskView.evidenceItems.find((e) => e.domain === "ROAD")?.detail}</p>
        </div>

        <div className="sd-smart-risk-card" data-level={riskView.combinedRisk} data-testid="card-combined-risk">
          <div className="sd-smart-risk-head">
            <span>Combined Risk</span>
            <span className={badgeClass(riskView.combinedRisk)}>{riskView.combinedRisk}</span>
          </div>
          <div className="sd-smart-risk-value">{riskView.headlineVi}</div>
          <p className="sd-smart-risk-sub">
            Phản ứng mô phỏng: <strong>{INTERVENTION_LABEL_VI[riskView.simAction]}</strong>
          </p>
          {riskView.recovering && (
            <div className="sd-smart-recovery-bar" aria-label="Tiến độ Recovery Guard">
              <i style={{ width: `${Math.round(riskView.recoveryProgress * 100)}%` }} />
            </div>
          )}
        </div>

        <div className="sd-smart-explain-card" data-testid="card-ai-explainability">
          <h2>
            <HelpCircle size={16} aria-hidden="true" />
            <span>Vì sao AI cảnh báo?</span>
          </h2>
          <p className="sd-smart-explain-text">{riskView.explanationVi}</p>
          <div className="sd-smart-reason-list">
            {riskView.reasonCodes.map((code) => (
              <span key={code} className="sd-smart-reason-chip">{code}</span>
            ))}
          </div>
          {riskView.shadowNotes.map((note, idx) => (
            <p key={idx} className="sd-smart-shadow-note">{note}</p>
          ))}
        </div>
      </section>

      {/* ── Simulation Control Bar ── */}
      <section className="sd-smart-controls-bar" aria-label="Điều khiển mô phỏng">
        <div className="sd-smart-btn-group">
          <button
            type="button"
            className={`sd-smart-btn ${playing ? "is-active" : "is-primary"}`}
            data-testid="smart-play-pause-btn"
            onClick={handleTogglePlay}
          >
            {playing ? <CirclePause size={16} /> : <CirclePlay size={16} />}
            <span>{playing ? "Tạm dừng" : "Bắt đầu mô phỏng"}</span>
          </button>
          <button type="button" className="sd-smart-btn" data-testid="smart-reset-btn" onClick={handleReset}>
            <RotateCcw size={15} />
            <span>Đặt lại</span>
          </button>
          <div className="sd-smart-btn-group" role="group" aria-label="Tốc độ mô phỏng">
            {[0.5, 1, 1.5].map((rate) => (
              <button
                key={rate}
                type="button"
                className={`sd-smart-btn ${playbackRate === rate ? "is-active" : ""}`}
                onClick={() => {
                  setPlaybackRate(rate);
                  controllerRef.current?.setPlaybackRate(rate);
                }}
              >
                {rate}×
              </button>
            ))}
          </div>
        </div>

        <div className="sd-smart-btn-group">
          <button
            type="button"
            className={`sd-smart-btn ${audioEnabled ? "is-active" : ""}`}
            data-testid="smart-audio-btn"
            onClick={handleToggleAudio}
          >
            {audioEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            <span>{audioEnabled ? "Âm thanh: Bật" : "Âm thanh: Tắt"}</span>
          </button>
          <button
            type="button"
            className={`sd-smart-btn ${gestureGate.allowed ? "is-active" : ""}`}
            data-testid="smart-hand-open-btn"
            onClick={() => {
              if (gestureGate.allowed) setVirtualHandOpen((v) => !v);
              else setLowerTab("gesture");
            }}
          >
            {gestureGate.allowed ? <Hand size={15} /> : <Lock size={15} />}
            <span>{gestureGate.allowed ? "Mở bảng cử chỉ ảo" : "Cử chỉ tay (Khóa)"}</span>
          </button>
        </div>
      </section>

      {/* ── Lower Tabs: Scenario Lab (13), Timeline, Gesture & AI Profiles ── */}
      <section className="sd-smart-lower">
        <div className="sd-smart-lower-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={lowerTab === "scenarios"}
            className={`sd-smart-btn ${lowerTab === "scenarios" ? "is-active" : ""}`}
            data-testid="tab-scenarios"
            onClick={() => setLowerTab("scenarios")}
          >
            <span>Scenario Lab ({SMART_DRIVING_SCENARIOS.length} kịch bản)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lowerTab === "timeline"}
            className={`sd-smart-btn ${lowerTab === "timeline" ? "is-active" : ""}`}
            data-testid="tab-timeline"
            onClick={() => setLowerTab("timeline")}
          >
            <span>Event Timeline ({timeline.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lowerTab === "gesture"}
            className={`sd-smart-btn ${lowerTab === "gesture" ? "is-active" : ""}`}
            data-testid="tab-gesture"
            onClick={() => setLowerTab("gesture")}
          >
            <span>Cử chỉ tay &amp; AI Runtime Profiles</span>
          </button>
        </div>

        <div className="sd-smart-lower-body">
          {lowerTab === "scenarios" && (
            <div className="sd-smart-scenario-layout">
              <div className="sd-smart-scenario-grid" data-testid="smart-scenario-grid">
                {SMART_DRIVING_SCENARIOS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`sd-smart-scenario-item ${item.id === scenarioId ? "is-selected" : ""}`}
                    data-testid={`scenario-btn-${item.id}`}
                    onClick={() => selectScenario(item.id)}
                  >
                    <strong>{item.titleVi}</strong>
                    <span>{item.descriptionVi}</span>
                  </button>
                ))}
              </div>

              <aside className="sd-smart-scenario-detail" data-testid="smart-scenario-detail">
                <h3>{activeScenario.titleVi}</h3>
                <dl className="sd-smart-kv">
                  <div>
                    <dt>Mô tả</dt>
                    <dd>{activeScenario.descriptionVi}</dd>
                  </div>
                  <div>
                    <dt>Hành vi bạn cần thực hiện (Live Webcam)</dt>
                    <dd>{activeScenario.userActionVi}</dd>
                  </div>
                  <div>
                    <dt>Tình huống giao thông</dt>
                    <dd>{activeScenario.trafficSituationVi}</dd>
                  </div>
                  <div>
                    <dt>Phản ứng mong đợi</dt>
                    <dd>{activeScenario.expectedResponseVi}</dd>
                  </div>
                  <div>
                    <dt>Kết quả thực tế quan sát được</dt>
                    <dd data-testid="smart-scenario-outcome">
                      <span
                        className={
                          runOutcome.status === "OBSERVED"
                            ? "sd-smart-badge sd-badge-normal"
                            : runOutcome.status === "PARTIAL"
                              ? "sd-smart-badge sd-badge-warning"
                              : "sd-smart-badge sd-badge-unknown"
                        }
                        style={{ marginRight: 6 }}
                      >
                        {runOutcome.labelVi}
                      </span>
                      {runOutcome.summaryVi}
                    </dd>
                  </div>
                </dl>
                {mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO && (
                  <p className="sd-smart-risk-sub">Video hiện tại: <strong>{roadVideoName}</strong></p>
                )}
              </aside>
            </div>
          )}

          {lowerTab === "timeline" && (
            <div style={{ display: "grid", gap: 10 }}>
              <div className="sd-smart-controls-bar" style={{ padding: "6px 8px" }}>
                <div className="sd-smart-btn-group">
                  {["ALL", "CRITICAL", "WARNING", "CAUTION", "INFO"].map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      className={`sd-smart-btn ${timelineFilter === sev ? "is-active" : ""}`}
                      style={{ minHeight: 30, padding: "0 9px", fontSize: "0.74rem" }}
                      onClick={() => setTimelineFilter(sev)}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="sd-smart-btn"
                  style={{ minHeight: 30, fontSize: "0.74rem" }}
                  disabled={timeline.length === 0}
                  onClick={handleExportTimelineCsv}
                >
                  <Download size={13} /> Xuất CSV
                </button>
              </div>
              {filteredTimeline.length === 0 ? (
                <p className="sd-smart-risk-sub">Chưa có sự kiện nào được ghi nhận. Bấm Bắt đầu mô phỏng để theo dõi dòng sự kiện.</p>
              ) : (
                <ol className="sd-smart-timeline-list" data-testid="smart-timeline-list">
                  {filteredTimeline.map((row) => (
                    <li key={row.id} className="sd-smart-timeline-row">
                      <span className="sd-tabular" style={{ color: "#94a3b8" }}>{row.at}</span>
                      <span className={badgeClass(row.severity)}>{row.severity}</span>
                      <div>
                        <strong>{row.message}</strong>{" "}
                        <span className="sd-smart-reason-chip">{row.reasonCode}</span>{" "}
                        <span style={{ color: "#94a3b8", fontSize: "0.72rem" }}>[{row.provenance}]</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {lowerTab === "gesture" && (
            <div className="sd-smart-gesture-grid">
              <div className="sd-smart-gesture-box" data-testid="smart-gesture-gate-panel">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong>Điều khiển cử chỉ ảo (Chỉ khi xe dừng — PARKED_DEMO)</strong>
                  <span className={gestureGate.allowed ? "sd-smart-badge sd-badge-live" : "sd-smart-badge sd-badge-warning"}>
                    {gestureGate.allowed ? "ĐÃ MỞ KHÓA" : "ĐANG KHÓA"}
                  </span>
                </div>
                <p className="sd-smart-risk-sub" data-testid="smart-gesture-reason">
                  {gestureGate.allowed ? <CheckCircle2 size={14} style={{ verticalAlign: "middle", marginRight: 5 }} /> : <ShieldAlert size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />}
                  {gestureGate.reasonVi}
                </p>
                <label className="sd-smart-checkbox">
                  <input
                    type="checkbox"
                    checked={prefs.mode === "engineering"}
                    onChange={(e) => update({ mode: e.target.checked ? "engineering" : "driving" })}
                  />
                  <span>1. Bật chế độ Demo / Kỹ thuật</span>
                </label>
                <label className="sd-smart-checkbox">
                  <input
                    type="checkbox"
                    disabled={prefs.mode !== "engineering" || playing || speedKph > 0.5}
                    checked={Boolean(product.stationaryDemo)}
                    onChange={(e) => product.setStationaryDemo(e.target.checked)}
                  />
                  <span>2. Xác nhận xe mô phỏng đang dừng yên (PARKED_DEMO)</span>
                </label>
                <label className="sd-smart-checkbox">
                  <input
                    type="checkbox"
                    disabled={!gestureGate.allowed}
                    checked={Boolean(runtime.hand?.settings?.enabled)}
                    onChange={(e) =>
                      runtime.hand?.updateSettings((s) => ({
                        ...s,
                        enabled: e.target.checked,
                        ...(e.target.checked ? { tracking: true } : {}),
                      }))
                    }
                  />
                  <span>3. Cho phép Open Palm mở bảng điều khiển cử chỉ</span>
                </label>
                <div className="sd-smart-btn-group">
                  <button
                    type="button"
                    className="sd-smart-btn is-primary"
                    disabled={!gestureGate.allowed}
                    onClick={() => setVirtualHandOpen(true)}
                  >
                    <Hand size={14} /> Mở bảng cử chỉ ảo
                  </button>
                  <span className="sd-smart-risk-sub">
                    Server grant: <strong>{handGrant.state === "authorized" ? "AUTHORIZED" : handGrant.reason || "LOCKED"}</strong>
                  </span>
                </div>
              </div>

              <div className="sd-smart-gesture-box">
                <strong>AI Runtime Profiles</strong>
                <p className="sd-smart-risk-sub">
                  Trên điện thoại ưu tiên <strong>Standard</strong> để mượt 3D + Live DMS. Các model chưa xác minh luôn ở chế độ SHADOW / CANDIDATE-ONLY.
                </p>
                {runtime.runtimeProfile ? (
                  <AIRuntimeProfilePanel runtimeProfile={runtime.runtimeProfile} compact />
                ) : (
                  <p className="sd-smart-risk-sub">Đang tải thông tin AI Runtime Profile từ máy chủ...</p>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ── Automotive Mode Scenario Picker Modal ── */}
      {scenarioModalOpen && typeof document !== "undefined" &&
        createPortal(
          <div className="sd-smart-modal-backdrop" role="dialog" aria-modal="true" aria-label="Chọn kịch bản Smart Driving">
            <div className="sd-smart-modal-card">
              <header className="sd-smart-modal-head">
                <strong>Chọn kịch bản giao thông ({SMART_DRIVING_SCENARIOS.length})</strong>
                <button type="button" className="sd-smart-icon-btn" aria-label="Đóng" onClick={() => setScenarioModalOpen(false)}>
                  <X size={15} />
                </button>
              </header>
              <div className="sd-smart-modal-body">
                {SMART_DRIVING_SCENARIOS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`sd-smart-scenario-item ${item.id === scenarioId ? "is-selected" : ""}`}
                    onClick={() => {
                      selectScenario(item.id);
                      setScenarioModalOpen(false);
                    }}
                  >
                    <strong>{item.titleVi}</strong>
                    <span>{item.descriptionVi}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ── Virtual Hand Parked Control Portal ── */}
      <SmartDrivingVirtualHand
        open={virtualHandOpen}
        gestureGate={gestureGate}
        hand={runtime.hand}
        handsRef={runtime.vision?.handsRef}
        getContext={runtime.getVisionContext}
        virtualPointerRef={virtualPointerRef}
        onSelectAction={handleVirtualHandAction}
        onClose={() => {
          setVirtualHandOpen(false);
          runtime.hand?.reset?.();
        }}
      />

      {runtime.error && (
        <div role="alert" style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(127,29,29,0.5)", color: "#fecaca", fontSize: "0.78rem" }}>
          <AlertTriangle size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
          {runtime.error}
        </div>
      )}
    </div>
  );
}
