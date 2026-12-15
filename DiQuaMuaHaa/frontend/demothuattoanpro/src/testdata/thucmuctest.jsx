import React, { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { io } from "socket.io-client";
import { useNavigate } from "react-router-dom";
import OwnerVerifyGate from "../systeamdetectface/OwnerVerifyGate";
import TelegramOwnerRejectOverlay from "../systeamdetectface/TelegramOwnerRejectOverlay";
import DriverAuthenticatedWelcome from "../systeamdetectface/DriverAuthenticatedWelcome";
import { getDmsApiBase } from "../config/apiEndpoints";
import {
  clearDmsAuthSession,
  dmsAuthHeaders,
  dmsSocketAuth,
} from "../utils/authApi";
import { useDmsSessionContext } from "../auth/DmsSessionContext.js";
import { getWebcamSupportErrorMessage } from "../utils/cameraContext";
import { acquireDmsCameraLease, createCameraSession } from "../utils/cameraSession.js";
import { detectViewportOrientation } from "../utils/useVisualViewport.js";
import { createDmsMetricsChannel } from "../utils/DriverMonitoringAdapter.js";
import { emptyAttentionMetrics } from "../dms/attention.js";
import { createAttentionTransport } from "../dms/attentionTransport.js";
import { captureEyeCrops } from "../dms/eyeCrops.js";
import { captureYawningFrame } from "../dms/yawningFrame.js";
import { PhoneTracker, isCurrentPhoneResult, normalizedPhoneBox } from "../dms/phoneTracking.js";
import VisionOverlay from "../dms/VisionOverlay.jsx";
import { DriverGazeEstimator } from "../dms/driverGaze.js";
import { PhoneAttentionAnalyzer } from "../dms/phoneAttention.js";
import { AudioAlertController } from "../dms/audioAlerts.js";
import { phoneTargetAdapter } from "../dms/targetAssociation.js";
import { GestureController, handObservation, handVector, selectEffectiveHandClassification } from "../dms/handControl.js";
import { createVisionRequest } from "../dms/visionRequest.js";
import { useL2csGaze } from "../dms/useL2csGaze.js";
import { TemporalFeatureEngine } from "../dms/temporalFeatureEngine.js";
import { DriverStateFusion } from "../dms/driverStateFusion.js";
import { DriverActionRecognizer } from "../dms/driverActionRecognition.js";
import { TemporalSequenceBuffer } from "../dms/temporalSequence.js";
import { observeObjects } from "../dms/objectRecognition.js";
import { analyzeCounterfactual } from "../dms/counterfactual.js";
import { GazeZoneTracker } from "../dms/gazeZones.js";
import { PersonalBaseline } from "../dms/personalBaseline.js";
import { DriverInsightTracker } from "../dms/driverInsights.js";
import { useProduct } from "../cockpit/ProductContext.js";
import { demoControlsAllowed } from "../cockpit/productPreferences.js";
import { PhoneObservationHistory } from "../dms/phoneSynchronization.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";
import {
  createFaceMeshSession,
  createVisionFramePump,
  createVideoFrameGate,
  facePresence,
  FACE_MESH_BASE,
  HANDS_BASE,
} from "../dms/faceTracking.js";
import { drowsinessEvidence } from "../dms/alertEvidence.js";
import { createAlertOutbox } from "../dms/alertOutbox.js";
import { useSessionCloseQueue } from "../dms/useSessionCloseQueue.js";
import { createSessionAlertTracker, monitoringAlertTotals } from "../dms/sessionAlerts.js";
import { diagnosticSnapshot } from "../dms/diagnostics.js";
import AiDiagnostics from "../dms/AiDiagnostics.jsx";
import {
  speakOwnerGreeting,
  warmSpeechVoices,
} from "../utils/speakOwnerGreeting";
import {
  startDrivingSession,
  syncDrivingAlertCount,
  listDrivingSessions,
} from "../utils/drivingSessionApi";
import VoiceCarAssistant from "../voice/VoiceCarAssistant";
import FakeYouTubeLayout from "../voice/FakeYouTubeLayout";
import HandQuickAppsMenu, { executeQuickAppAction } from "../systeamdetectface/HandQuickAppsMenu";

const API_BASE = getDmsApiBase();
const EYE_STATE_CNN_CLIENT_ENABLED = import.meta.env.VITE_EYE_STATE_CNN_ENABLED === "1";
const YAWNING_CNN_CLIENT_ENABLED = import.meta.env.VITE_YAWNING_CNN_ENABLED === "1";
const API_INTERVAL_MS = 1000; // landmark + smoking vẫn 1s
const IDENTITY_BURST_FRAMES = 2;
const IDENTITY_BURST_GAP_MS = 110;
const HISTORY_SIZE = 10;
const CONSISTENT_FRAMES = 4;
const MIN_PROB_FOR_LABEL = 0.6;
const EAR_HISTORY = 90;

// ── PHONE — WebSocket YOLO, ~15fps ──────────────────────────
const PHONE_WS_FPS = 8;
const PHONE_HISTORY_LEN = 20;
const PHONE_STABLE_FRAMES = 3;
const PHONE_OFF_FRAMES = 6; // cần 6 lần liên tiếp mất cảnh báo mới tắt
const PHONE_RESPONSE_TIMEOUT_MS = 1800;
const PHONE_STALE_MS = 1500;
// ── SMOKING — WebSocket landmark, ~4fps (không cần nhanh hơn) ──
const SMOKING_WS_FPS = 4;
const SMOKING_MIN_PROB = 0.82;
const SMOKING_HISTORY_LEN = 24;
const SMOKING_STABLE_FRAMES = 10; // cần 10 frames liên tiếp mới bật (~10s * 4fps = 40 frames... thực tế 10 api calls)
const SMOKING_OFF_FRAMES = 14;
const SMOKING_WARN_MS = 4000;
// ─────────────────────────────────────────────────────────────

// Fail closed: FaceMesh landmarks cannot see a cigarette or smoke. The former
// classifier produced high-confidence live false positives, so it must remain
// disabled until an independently validated pixel/image detector is integrated.
const SMOKING_ENABLED = false;

// ── IDENTITY AUTH (vehicle UUID) ──────────────────────────────
const ID_AUTH_LOCK_INTRUDER_FRAMES = 3; // liên tiếp không chính chủ thì khóa về auth
const ID_AUTH_UNLOCK_FRAMES = 2; // liên tiếp chính chủ thì mở về active
const ID_AUTH_RETRY_INTERVAL_MS = 1200;

const LABEL_MAP = {
  safe: { vi: "NORMAL", level: "good", color: "#00f5a0" },
  drowsy: { vi: "DROWSY", level: "warning", color: "#ffc940" },
  yawning: { vi: "YAWNING", level: "warning", color: "#ffc940" },
  angry: { vi: "DISTRACTED", level: "risk", color: "#ff4560" },
  stressed: { vi: "STRESSED", level: "risk", color: "#ff6b6b" },
  unknown: { vi: "ANALYZING", level: "unknown", color: "#4a90d9" },
  no_face: { vi: "NO FACE", level: "unknown", color: "#4a90d9" },
  unavailable: {
    vi: "MODEL UNAVAILABLE",
    level: "unavailable",
    color: "#7a8da6",
  },
};

const STATUS_ICONS = [
  { id: "camera", label: "Camera", icon: "📷" },
  { id: "attentive", label: "Attentive", icon: "🧠" },
  { id: "awake", label: "Awake", icon: "👁" },
  { id: "seatbelt", label: "Seatbelt", icon: "🔒" },
  { id: "cabin", label: "Cabin", icon: "💡" },
  { id: "phone", label: "Phone", icon: "📱" },
  { id: "smoking", label: "Smoking", icon: "🚬" },
];

const L_EYE = {
  p1: 33,
  p2: 160,
  p3: 158,
  p4: 133,
  p5: 153,
  p6: 144,
  outer: 33,
  inner: 133,
  iris: [468, 469, 470, 471, 472],
};
const R_EYE = {
  p1: 362,
  p2: 385,
  p3: 387,
  p4: 263,
  p5: 373,
  p6: 380,
  outer: 263,
  inner: 362,
  iris: [473, 474, 475, 476, 477],
};

/** Nối 21 điểm — topology MediaPipe Hands */
const HAND_CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

function distPts(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}
function computePupilRadius(lm, irisIdx) {
  if (!lm[irisIdx[0]]) return 0;
  const c = lm[irisIdx[0]];
  return (
    irisIdx
      .slice(1)
      .map((i) => distPts(c, lm[i]))
      .reduce((a, b) => a + b, 0) / 4
  );
}

function PhoneFOMOOverlay({ phoneDetectionRef, videoRef }) {
  const canvasRef = useRef(null);
  const smoothBoxRef = useRef(null);
  const pulseRef = useRef(0);

  // resize canvas theo video
  useEffect(() => {
    const canvas = canvasRef.current;
    const vid = videoRef.current;
    if (!canvas || !vid) return;
    const ro = new ResizeObserver(() => {
      canvas.width = vid.offsetWidth || 640;
      canvas.height = vid.offsetHeight || 480;
    });
    ro.observe(vid);
    canvas.width = vid.offsetWidth || 640;
    canvas.height = vid.offsetHeight || 480;
    return () => ro.disconnect();
  }, [videoRef]);

  // RAF draw loop — luôn chạy 60fps, chỉ đọc ref
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId;

    function lerp(a, b, t) {
      return a + (b - a) * t;
    }

    function drawBrackets(ctx, x, y, w, h, color, size, lw) {
      const cs = Math.min(size, w * 0.25, h * 0.15);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      [
        [x, y, 1, 1],
        [x + w, y, -1, 1],
        [x, y + h, 1, -1],
        [x + w, y + h, -1, -1],
      ].forEach(([cx, cy, dx, dy]) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy + dy * cs);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + dx * cs, cy);
        ctx.stroke();
      });
    }

    function draw() {
      rafId = requestAnimationFrame(draw);
      const vid = videoRef.current;
      if (!vid || !canvas) return;
      const W = canvas.width,
        H = canvas.height;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, W, H);

      const det = phoneDetectionRef.current;
      if (!det || !det.active) {
        smoothBoxRef.current = null;
        return;
      }

      pulseRef.current = (pulseRef.current + 0.04) % (Math.PI * 2);
      const pulse = Math.sin(pulseRef.current);
      const now = Date.now();

      // target box từ YOLO bbox (đã flip x vì video mirror)
      let targetBox = null;
      if (det.bbox) {
        const { x1, y1, x2, y2 } = det.bbox;
        targetBox = {
          x: W - x2 * W,
          y: y1 * H,
          w: (x2 - x1) * W,
          h: (y2 - y1) * H,
          fallback: false,
        };
      }
      // Nếu YOLO chưa có bbox thì không vẽ fallback từ landmarks nữa
      // để tránh "lung tung" khi phone_detection bị mất tạm thời.
      if (!targetBox) return;

      // smooth LERP — nhanh hơn khi có bbox thực
      const LERP = 0.22;
      if (!smoothBoxRef.current) {
        smoothBoxRef.current = { ...targetBox };
      } else {
        smoothBoxRef.current.x = lerp(
          smoothBoxRef.current.x,
          targetBox.x,
          LERP,
        );
        smoothBoxRef.current.y = lerp(
          smoothBoxRef.current.y,
          targetBox.y,
          LERP,
        );
        smoothBoxRef.current.w = lerp(
          smoothBoxRef.current.w,
          targetBox.w,
          LERP,
        );
        smoothBoxRef.current.h = lerp(
          smoothBoxRef.current.h,
          targetBox.h,
          LERP,
        );
      }

      const { x, y, w, h } = smoothBoxRef.current;
      const prob = det.prob || 0.5;

      // outer glow pulse
      ctx.strokeStyle = `rgba(255,160,0,${0.07 + 0.05 * pulse})`;
      ctx.lineWidth = 6 + pulse * 2;
      ctx.strokeRect(x - 5, y - 5, w + 10, h + 10);

      // dashed box
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = `rgba(255,160,0,0.55)`;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);

      // fill
      ctx.fillStyle = `rgba(255,140,0,${0.04 + 0.02 * pulse})`;
      ctx.fillRect(x, y, w, h);

      // corner brackets
      const colorAlpha = `rgba(255,${Math.round(80 + (1 - prob) * 100)},30,0.9)`;
      drawBrackets(
        ctx,
        x,
        y,
        w,
        h,
        colorAlpha,
        Math.min(22, w * 0.25, h * 0.15),
        2.5,
      );
      const off = 5;
      if (w > off * 4 && h > off * 4)
        drawBrackets(
          ctx,
          x + off,
          y + off,
          w - off * 2,
          h - off * 2,
          `rgba(255,200,50,0.35)`,
          Math.min(12, w * 0.15),
          1,
        );

      // scan line
      const scanY = y + h * ((now % 1600) / 1600);
      const grad = ctx.createLinearGradient(x, scanY - 8, x, scanY + 8);
      grad.addColorStop(0, "transparent");
      grad.addColorStop(0.5, "rgba(255,160,30,0.55)");
      grad.addColorStop(1, "transparent");
      ctx.fillStyle = grad;
      ctx.fillRect(x, scanY - 8, w, 16);

      // prob bar
      const bW = w * 0.7,
        bH = 4,
        bX = x + (w - bW) / 2,
        bY = y + h + 6;
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillRect(bX, bY, bW, bH);
      ctx.fillStyle = "rgba(255,180,0,0.8)";
      ctx.fillRect(bX, bY, bW * prob, bH);

      // label tag
      const labelText = `PHONE ${(prob * 100).toFixed(0)}%`;
      ctx.font = "bold 11px monospace";
      const tw = ctx.measureText(labelText).width;
      const tagX = x,
        tagY = Math.max(4, y - 22);
      ctx.fillStyle = "rgba(255,140,0,0.92)";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(tagX, tagY, tw + 12, 18, 3);
      else ctx.rect(tagX, tagY, tw + 12, 18);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,1)";
      ctx.fillText(labelText, tagX + 6, tagY + 13);

      // confidence ring
      const rR = 15,
        rCX = x + w - rR - 4,
        rCY = y + rR + 4;
      ctx.beginPath();
      ctx.arc(rCX, rCY, rR, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(
        rCX,
        rCY,
        rR - 4,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * prob,
      );
      ctx.strokeStyle = "rgba(255,180,30,0.9)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.font = "bold 9px monospace";
      ctx.fillStyle = "rgba(255,180,30,0.9)";
      ctx.textAlign = "center";
      ctx.fillText((prob * 100).toFixed(0) + "%", rCX, rCY + 3);
      ctx.textAlign = "left";

      // crosshair
      const cx2 = x + w / 2,
        cy2 = y + h / 2;
      ctx.strokeStyle = `rgba(255,160,0,${0.4 + 0.2 * pulse})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx2 - 8, cy2);
      ctx.lineTo(cx2 + 8, cy2);
      ctx.moveTo(cx2, cy2 - 8);
      ctx.lineTo(cx2, cy2 + 8);
      ctx.stroke();
    }

    draw();
    return () => cancelAnimationFrame(rafId);
  }, [phoneDetectionRef, videoRef]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 7,
      }}
    />
  );
}

// ─────────────────────────────────────────────────────────
// SmokingFOMOOverlay
// ─────────────────────────────────────────────────────────
function SmokingFOMOOverlay({ smokingDetectionRef, landmarksRef, videoRef }) {
  const canvasRef = useRef(null);
  const smoothBoxRef = useRef(null);
  const pulseRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const vid = videoRef.current;
    if (!canvas || !vid) return;
    const ro = new ResizeObserver(() => {
      canvas.width = vid.offsetWidth || 640;
      canvas.height = vid.offsetHeight || 480;
    });
    ro.observe(vid);
    canvas.width = vid.offsetWidth || 640;
    canvas.height = vid.offsetHeight || 480;
    return () => ro.disconnect();
  }, [videoRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId;
    function lerp(a, b, t) {
      return a + (b - a) * t;
    }

    function mouthBox(lm, W, H) {
      if (!lm || !lm.length) return null;
      const mx = (x) => W - x * W,
        my = (y) => y * H;
      const pts = [0, 11, 12, 13, 14, 15, 16, 17, 18]
        .map((i) => lm[i])
        .filter(Boolean);
      if (!pts.length) return null;
      const mX = pts.reduce((s, p) => s + mx(p.x), 0) / pts.length;
      const mY = pts.reduce((s, p) => s + my(p.y), 0) / pts.length;
      const faceXs = lm.slice(0, 100).map((p) => mx(p.x));
      const faceW = Math.max(...faceXs) - Math.min(...faceXs);
      const bw = faceW * 0.7,
        bh = bw * 0.22;
      return {
        x: mX - bw * 0.2,
        y: mY - bh / 2,
        w: bw,
        h: bh,
        estimated: true,
      };
    }

    function draw() {
      rafId = requestAnimationFrame(draw);
      const vid = videoRef.current;
      if (!vid || !canvas) return;
      const W = canvas.width,
        H = canvas.height;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, W, H);
      const det = smokingDetectionRef.current;
      if (!det || !det.active) {
        smoothBoxRef.current = null;
        return;
      }
      pulseRef.current = (pulseRef.current + 0.05) % (Math.PI * 2);
      const pulse = Math.sin(pulseRef.current);
      let tb = null;
      if (det.bbox && det.bbox.x1 != null) {
        const { x1, y1, x2, y2 } = det.bbox;
        tb = {
          x: W - x2 * W,
          y: y1 * H,
          w: (x2 - x1) * W,
          h: (y2 - y1) * H,
          estimated: false,
        };
      }
      if (!tb) tb = mouthBox(landmarksRef.current, W, H);
      if (!tb) return;
      const LR = tb.estimated ? 0.05 : 0.2;
      if (!smoothBoxRef.current) {
        smoothBoxRef.current = { ...tb };
      } else {
        smoothBoxRef.current.x = lerp(smoothBoxRef.current.x, tb.x, LR);
        smoothBoxRef.current.y = lerp(smoothBoxRef.current.y, tb.y, LR);
        smoothBoxRef.current.w = lerp(smoothBoxRef.current.w, tb.w, LR);
        smoothBoxRef.current.h = lerp(smoothBoxRef.current.h, tb.h, LR);
      }
      const { x, y, w, h } = smoothBoxRef.current;
      const prob = det.prob || 0.5;
      ctx.strokeStyle = `rgba(255,80,40,${0.1 + 0.05 * pulse})`;
      ctx.lineWidth = 5 + pulse;
      ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "rgba(255,80,40,0.55)";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255,60,20,${0.04 + 0.02 * pulse})`;
      ctx.fillRect(x, y, w, h);
      const cs = Math.min(14, w * 0.2, h * 0.3);
      ctx.strokeStyle = "rgba(255,80,40,0.9)";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      [
        [x, y, 1, 1],
        [x + w, y, -1, 1],
        [x, y + h, 1, -1],
        [x + w, y + h, -1, -1],
      ].forEach(([cx, cy, dx, dy]) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy + dy * cs);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + dx * cs, cy);
        ctx.stroke();
      });
      const st = (Date.now() % 2000) / 2000;
      for (let i = 0; i < 4; i++) {
        const t = (st + i * 0.25) % 1;
        ctx.beginPath();
        ctx.arc(
          x + w * 0.6 + Math.sin(t * Math.PI * 4) * 6,
          y - t * 30,
          2 + t * 3,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = `rgba(200,200,200,${0.5 * (1 - t)})`;
        ctx.fill();
      }
      const lt = `SMOKING ${(prob * 100).toFixed(0)}%`;
      ctx.font = "bold 11px monospace";
      const tw = ctx.measureText(lt).width;
      ctx.fillStyle = "rgba(255,60,20,0.9)";
      if (ctx.roundRect) ctx.roundRect(x, y - 22, tw + 12, 18, 3);
      else ctx.rect(x, y - 22, tw + 12, 18);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(lt, x + 6, y - 9);
    }
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [landmarksRef, smokingDetectionRef, videoRef]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 8,
      }}
    />
  );
}

// ─────────────────────────────────────────────────────────
// FaceMeshOverlay
// ─────────────────────────────────────────────────────────
// HandLandmarkOverlay — MediaPipe Hands (mirror theo video scaleX(-1))
// ─────────────────────────────────────────────────────────
function HandLandmarkOverlay({ handLandmarksRef, videoRef }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const vid = videoRef.current;
    if (!canvas || !vid) return;
    const ro = new ResizeObserver(() => {
      canvas.width = vid.offsetWidth || 640;
      canvas.height = vid.offsetHeight || 480;
    });
    ro.observe(vid);
    canvas.width = vid.offsetWidth || 640;
    canvas.height = vid.offsetHeight || 480;
    return () => ro.disconnect();
  }, [videoRef]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId;
    const lineColors = ["rgba(0, 255, 180, 0.88)", "rgba(255, 130, 220, 0.88)"];
    const dotColors = [
      "rgba(220, 255, 245, 0.95)",
      "rgba(255, 230, 250, 0.95)",
    ];
    function draw() {
      rafId = requestAnimationFrame(draw);
      const vid = videoRef.current;
      if (!vid || !canvas) return;
      const W = canvas.width,
        H = canvas.height;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, W, H);
      const hands = handLandmarksRef.current;
      if (!hands || !hands.length) return;
      const mx = (x) => W - x * W,
        my = (y) => y * H;
      hands.forEach((lm, hi) => {
        if (!lm || !lm.length) return;
        const lc = lineColors[hi % lineColors.length],
          dc = dotColors[hi % dotColors.length];
        ctx.strokeStyle = lc;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        HAND_CONNECTIONS.forEach(([a, b]) => {
          const pa = lm[a],
            pb = lm[b];
          if (!pa || !pb) return;
          ctx.beginPath();
          ctx.moveTo(mx(pa.x), my(pa.y));
          ctx.lineTo(mx(pb.x), my(pb.y));
          ctx.stroke();
        });
        lm.forEach((p) => {
          if (!p) return;
          ctx.beginPath();
          ctx.arc(mx(p.x), my(p.y), 2.4, 0, Math.PI * 2);
          ctx.fillStyle = dc;
          ctx.fill();
        });
      });
    }
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [handLandmarksRef, videoRef]);
  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 9,
      }}
    />
  );
}

function EyeCanvas({ eyeDataRef, side }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId;
    function draw() {
      rafId = requestAnimationFrame(draw);
      const ctx = canvas.getContext("2d");
      const W = canvas.width,
        H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      const d = eyeDataRef.current[side] || {
        ear: 0.3,
        yaw: 0,
        pitch: 0,
        blinking: false,
      };
      const oR = Math.max(0.05, Math.min(1, (d.ear - 0.1) / 0.25));
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      const cx = W / 2,
        cy = H / 2,
        ew = W * 0.72,
        eh = H * 0.62 * oR;
      ctx.beginPath();
      ctx.moveTo(cx - ew / 2, cy);
      ctx.bezierCurveTo(
        cx - ew / 4,
        cy - eh * 1.3,
        cx + ew / 4,
        cy - eh * 1.3,
        cx + ew / 2,
        cy,
      );
      ctx.bezierCurveTo(
        cx + ew / 4,
        cy + eh * 1.3,
        cx - ew / 4,
        cy + eh * 1.3,
        cx - ew / 2,
        cy,
      );
      ctx.fillStyle = "#0a1a2e";
      ctx.fill();
      ctx.strokeStyle = "#2060a0";
      ctx.lineWidth = 1;
      ctx.stroke();
      if (oR > 0.15) {
        const gx = cx + (d.yaw || 0) * 10,
          gy = cy + (d.pitch || 0) * 6;
        const iR = Math.min(ew, H) * 0.26 * Math.min(1, oR * 1.4);
        const ig = ctx.createRadialGradient(gx, gy, 0, gx, gy, iR);
        ig.addColorStop(0, "rgba(30,120,255,0.3)");
        ig.addColorStop(0.6, "rgba(20,80,200,0.7)");
        ig.addColorStop(1, "rgba(10,40,140,0.95)");
        ctx.beginPath();
        ctx.arc(gx, gy, iR, 0, Math.PI * 2);
        ctx.fillStyle = ig;
        ctx.fill();
        ctx.strokeStyle = "#1e90ff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(gx + Math.cos(a) * iR * 0.3, gy + Math.sin(a) * iR * 0.3);
          ctx.lineTo(
            gx + Math.cos(a) * iR * 0.92,
            gy + Math.sin(a) * iR * 0.92,
          );
          ctx.strokeStyle = "rgba(30,144,255,0.22)";
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(gx, gy, iR * (0.32 + (1 - oR) * 0.2), 0, Math.PI * 2);
        ctx.fillStyle = "#000810";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(gx - iR * 0.18, gy - iR * 0.22, iR * 0.1, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - ew / 2 + 6, cy);
        ctx.lineTo(cx + ew / 2 - 6, cy);
        ctx.strokeStyle = "#1e90ff";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (d.blinking) {
        ctx.fillStyle = "#ffc940";
        ctx.font = "bold 8px monospace";
        ctx.fillText("BLINK", W - 34, H - 3);
      }
    }
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [side, eyeDataRef]);
  return React.createElement("canvas", {
    ref: canvasRef,
    width: 200,
    height: 100,
    style: { width: "100%", height: "100%", display: "block" },
  });
}

function WaveformCanvas({
  earHistoryRef,
  attentionMetricsRef,
  side,
  color = "#1e90ff",
}) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId;
    function draw() {
      rafId = requestAnimationFrame(draw);
      const ctx = canvas.getContext("2d");
      const W = canvas.width,
        H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      const hist = earHistoryRef.current[side] || [];
      if (hist.length < 2) return;
      const bW = Math.max(1, (W / EAR_HISTORY) * 0.8);
      for (let i = 0; i < hist.length; i++) {
        const v = hist[i],
          x = (i / (EAR_HISTORY - 1)) * (W - 4) + 2;
        const bH = Math.min(H - 2, Math.max(2, (v / 0.5) * H));
        ctx.fillStyle = color;
        ctx.fillRect(x - bW / 2, H - bH, bW, bH);
      }
      const threshold = attentionMetricsRef.current.thresholds?.ear_closed;
      if (!Number.isFinite(threshold)) return;
      const ty = H - (threshold / 0.5) * H;
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.moveTo(0, ty);
      ctx.lineTo(W, ty);
      ctx.strokeStyle = "rgba(255,200,60,0.5)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [side, color, attentionMetricsRef, earHistoryRef]);
  return React.createElement("canvas", {
    ref: canvasRef,
    width: 280,
    height: 50,
    style: { width: "100%", height: "100%", display: "block" },
  });
}

function Head3D({ poseRef }) {
  const mountRef = useRef(null);
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const W = el.clientWidth || 280,
      H = el.clientHeight || 260;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, W / H, 0.1, 100);
    camera.position.set(0, 0.1, 3.4);
    camera.lookAt(0, 0.1, 0);
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(2, 3, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xaabbcc, 0.4);
    fill.position.set(-2, 1, 2);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0x8899bb, 0.25);
    rim.position.set(0, -2, -3);
    scene.add(rim);
    const headGroup = new THREE.Group();
    scene.add(headGroup);
    const hMat = new THREE.MeshPhongMaterial({
      color: 0xb8bcc4,
      shininess: 30,
      specular: new THREE.Color(0x444444),
    });
    function addS(geo, pos, sc) {
      const g = geo.clone();
      if (sc)
        g.applyMatrix4(new THREE.Matrix4().makeScale(sc[0], sc[1], sc[2]));
      const m = new THREE.Mesh(g, hMat);
      m.position.set(...pos);
      headGroup.add(m);
    }
    addS(
      new THREE.SphereGeometry(0.66, 48, 32),
      [0, 0.12, 0],
      [1.0, 1.18, 0.88],
    );
    addS(
      new THREE.SphereGeometry(0.48, 32, 24),
      [0, -0.32, 0.05],
      [0.86, 0.74, 0.78],
    );
    addS(
      new THREE.SphereGeometry(0.11, 14, 10),
      [0, -0.02, 0.56],
      [0.78, 0.66, 1.1],
    );
    addS(
      new THREE.SphereGeometry(0.09, 12, 10),
      [-0.68, 0.04, 0],
      [0.5, 0.85, 0.36],
    );
    addS(
      new THREE.SphereGeometry(0.09, 12, 10),
      [0.68, 0.04, 0],
      [0.5, 0.85, 0.36],
    );
    const sMat = new THREE.MeshPhongMaterial({
      color: 0x8a8e96,
      shininess: 20,
    });
    [
      [-0.22, 0.14, 0.5],
      [0.22, 0.14, 0.5],
    ].forEach((p) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), sMat);
      s.position.set(...p);
      headGroup.add(s);
    });
    const lMat = new THREE.MeshPhongMaterial({
      color: 0xd0d4da,
      shininess: 15,
    });
    [
      [-0.22, 0.14, 0.52],
      [0.22, 0.14, 0.52],
    ].forEach((p) => {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 8), lMat);
      l.position.set(...p);
      l.scale.set(1, 0.38, 0.7);
      headGroup.add(l);
    });
    const mMat = new THREE.MeshPhongMaterial({
      color: 0x9a9ea6,
      shininess: 10,
    });
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mMat);
    mouth.position.set(0, -0.21, 0.49);
    mouth.scale.set(2, 0.5, 0.8);
    headGroup.add(mouth);
    let cY = 0,
      cP = 0,
      cR = 0,
      rafId2;
    function animate() {
      rafId2 = requestAnimationFrame(animate);
      const p = poseRef.current;
      const toRadians = Math.PI / 180;
      cY += ((p.yaw || 0) * toRadians - cY) * 0.12;
      cP += ((p.pitch || 0) * toRadians - cP) * 0.12;
      cR += ((p.roll || 0) * toRadians - cR) * 0.12;
      headGroup.rotation.order = "YXZ";
      headGroup.rotation.y = cY;
      headGroup.rotation.x = cP;
      headGroup.rotation.z = cR;
      renderer.render(scene, camera);
    }
    animate();
    const ro = new ResizeObserver(() => {
      const nW = el.clientWidth,
        nH = el.clientHeight;
      renderer.setSize(nW, nH);
      camera.aspect = nW / nH;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(rafId2);
      ro.disconnect();
      renderer.dispose();
      if (el.contains(renderer.domElement)) el.removeChild(renderer.domElement);
    };
  }, [poseRef]);
  return React.createElement("div", {
    ref: mountRef,
    style: { width: "100%", height: "100%" },
  });
}

// ═════════════════════════════════════════════════════════
// MAIN
// ═════════════════════════════════════════════════════════
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  function captureFrame(vid, quality = 0.7) {
    if (!vid || vid.readyState < 2) return null;

    // Downscale để giảm request payload base64
    const maxW = 480;
    const srcW = vid.videoWidth || 640;
    const srcH = vid.videoHeight || 480;
    const scale = Math.min(1, maxW / srcW);
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const c = document.createElement("canvas");
    c.width = targetW;
    c.height = targetH;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(vid, 0, 0, targetW, targetH);
    return c.toDataURL("image/jpeg", quality);
  }
  async function captureBurstFrames(
    vid,
    count = IDENTITY_BURST_FRAMES,
    gapMs = IDENTITY_BURST_GAP_MS,
  ) {
    const frames = [];
    for (let i = 0; i < count; i++) {
      const frame = captureFrame(vid, 0.7);
      if (frame) frames.push(frame);
      if (i < count - 1) await sleep(gapMs);
    }
    return frames;
  }


export default function DriverMonitorDMS({ renderCockpit } = {}) {
  const product=useProduct(),productRef=useRef(product);
  productRef.current=product;
  const navigate = useNavigate();
  const dmsSession = useDmsSessionContext();
  const invalidateDmsSession = dmsSession?.invalidate;
  const registerSessionCleanup = dmsSession?.registerCleanup;
  const logoutCleanupRef = useRef(null);
  const videoRef = useRef(null);
  const cameraRef = useRef(null);
  const faceMeshRef = useRef(null);
  const faceModelStateRef = useRef("initializing");
  const alertOutboxRef = useRef(null);
  const handsFlightRef = useRef(null);
  const processedFrameCountRef = useRef(0);
  const handsRef = useRef(null);
  const handLandmarksRef = useRef([]);
  const visionTimingsRef = useRef({face:[],hands:[]});
  const [faceMeshFps,setFaceMeshFps] = useState(0);
  const handObservationRef = useRef({state:"NO_HANDS",hands:[],timestampMs:null,context:null});
  const handEpochRef = useRef(0);
  const handPendingRef = useRef(null), handModelStateRef = useRef("initializing");
  const handClassRef = useRef(null), gestureControllerRef = useRef(new GestureController());
  const handClassifierStateRef = useRef("awaiting_landmarks");
  const [handSettings,setHandSettings] = useState({tracking:true,enabled:false,minConfidence:.75,debounceMs:600,cooldownMs:1500,sensitivity:1});
  const handSettingsRef = useRef(handSettings), handMenuRef = useRef(false);
  const [runtimeProfileSnap, setRuntimeProfileSnap] = useState(null);
  const [runtimeProfileError, setRuntimeProfileError] = useState("");
  const runtimeProfileRef = useRef({
    active_profile: "standard",
    models: {
      eye_state_v1: EYE_STATE_CNN_CLIENT_ENABLED,
      yawning_v1: YAWNING_CNN_CLIENT_ENABLED,
      gaze_v1_onnx: false,
      hand_gesture_v1: true,
      phone_yolo_v1_onnx: true,
      phone_v2_stage1: false,
      phone_v2_stage2: false,
    },
    phone_detector: "v1_onnx",
    schedule: { l2cs_max_fps: 0, eye_interval_ms: 0, yawning_interval_ms: 0, hand_task_interval_ms: 450, phone_max_fps: 4 },
  });
  const [handTelemetry,setHandTelemetry] = useState({state:"NO_HANDS",hands:[],gesture:null,reason:"controls_disabled"});
  const [lastHandAction,setLastHandAction] = useState(null);
  const [handApp,setHandApp]=useState(null);
  const handDispatchRef=useRef(null);
  const handActionRef = useRef(null);
  useEffect(()=>{handSettingsRef.current=handSettings;},[handSettings]);
  const poseRef = useRef({ yaw: null, pitch: null, roll: null });
  const landmarksRef = useRef([]);
  const attentionObservationRef = useRef({ landmarks: [], timestampMs: null });
  const eyeDataRef = useRef({
    left: { ear: null, blinking: false, yaw: 0, pitch: 0, pupilR: 0 },
    right: { ear: null, blinking: false, yaw: 0, pitch: 0, pupilR: 0 },
  });
  const attentionMetricsRef = useRef(emptyAttentionMetrics());
  const temporalFeaturesRef = useRef(new TemporalFeatureEngine());
  const latestFeaturesRef = useRef(null);
  const temporalSequenceRef = useRef(new TemporalSequenceBuffer());
  const driverFusionRef = useRef(new DriverStateFusion());
  const driverActionRef = useRef(new DriverActionRecognizer());
  const gazeZoneRef = useRef(new GazeZoneTracker());
  const personalBaselineRef = useRef(new PersonalBaseline());
  const driverInsightsRef = useRef(new DriverInsightTracker());
  const [driverIntelligence,setDriverIntelligence] = useState(() => new DriverStateFusion().update(null));
  const [personalBaseline,setPersonalBaseline] = useState(() => new PersonalBaseline().snapshot());
  const earHistoryRef = useRef({ left: [], right: [] });
  const blinkStateRef = useRef({ left: false, right: false });
  const blinkTimesRef = useRef([]);
  const blinkDurRef = useRef({ start: null, dur: 0 });
  const eyesClosedSecRef = useRef(0);
  const drowsyMutedUntilRef = useRef(0);
  const [audioState,setAudioState] = useState("UNINITIALIZED");
  const audioControllerRef = useRef(null);
  if(!audioControllerRef.current)audioControllerRef.current=new AudioAlertController({onState:setAudioState});
  useEffect(()=>{const controller=audioControllerRef.current;return()=>controller.dispose();},[]);
  const metricsChannelRef = useRef(null);

  const phoneDetectionRef = useRef({
    active: false,
    prob: 0,
    bbox: null,
    status: "AWAITING_FRAME",
    inferenceMs: null,
    updatedAt: 0,
  });
  const phoneObservationsRef = useRef(new PhoneObservationHistory());
  const gazeEstimatorRef = useRef(new DriverGazeEstimator());
  const phoneAttentionAnalyzerRef = useRef(new PhoneAttentionAnalyzer({targetAdapter:phoneTargetAdapter}));
  const l2csRuntimeRef = useRef(null);
  const gazeRef = useRef({ valid: false, direction: "UNKNOWN", reason: "gaze_uncalibrated" });
  const phoneAttentionRef = useRef({ state: "GAZE_TARGET_UNKNOWN", warning: false, durationSeconds: 0 });
  const [gazeTelemetry, setGazeTelemetry] = useState(gazeRef.current);
  const [phoneAttention, setPhoneAttention] = useState(phoneAttentionRef.current);
  const [phoneIntelligence, setPhoneIntelligence] = useState(null);
  const lastPhoneIntelSyncRef = useRef(0);
  const visionContextRef = useRef({ stream: null, cameraId: null, orientation: null });
  const attentionStreamIdRef = useRef(null);
  const phoneCaptureRef = useRef(null);
  const currentDriverRef = useRef(dmsSession?.principal?.driver_id || "");
  const getVisionContext = useCallback(() => {
    const video = videoRef.current, stream = video?.srcObject;
    const orientation = detectViewportOrientation();
    const geometry = `${video?.videoWidth || 0}x${video?.videoHeight || 0}:${orientation}`;
    if (visionContextRef.current.stream !== stream || visionContextRef.current.geometry !== geometry) {
      visionContextRef.current = { stream, geometry, orientation, cameraId: stream ? crypto.randomUUID() : null };
    }
    return { cameraId: visionContextRef.current.cameraId, streamId: phoneStreamIdRef.current, driverId: currentDriverRef.current,
      sessionId:drivingSessionIdRef.current, orientation };
  }, []);
  const calibrateGaze = useCallback(() => {
    const context = getVisionContext();
    gazeEstimatorRef.current.startCalibration(JSON.stringify(context));
  }, [getVisionContext]);
  const calibrateNeutralHeadPose = useCallback(async () => {
    const sid = attentionStreamIdRef.current;
    if (!sid) {
      return { ok: false, code: "stream_not_found", error: "Chưa có luồng camera đang chạy để hiệu chuẩn." };
    }
    const res = await requestIdentityJson(
      `${API_BASE}/api/dms/attention/calibrate-neutral`,
      {
        method: "POST",
        headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ stream_id: sid, action: "calibrate" }),
      },
      { timeoutMs: 4000 },
    );
    if (res.ok && res.data?.ok) {
      return { ok: true, code: res.data.code || "calibrated", calibration: res.data.calibration };
    }
    return {
      ok: false,
      code: res.data?.code || "calibration_failed",
      error: res.data?.error || "Chưa thể đặt chuẩn góc thẳng. Hãy mở mắt, nhìn thẳng và giữ yên 2 giây.",
      calibration: res.data?.calibration,
    };
  }, []);
  const resetNeutralHeadPose = useCallback(async () => {
    const sid = attentionStreamIdRef.current;
    if (!sid) return { ok: false, code: "stream_not_found" };
    const res = await requestIdentityJson(
      `${API_BASE}/api/dms/attention/calibrate-neutral`,
      {
        method: "POST",
        headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ stream_id: sid, action: "reset" }),
      },
      { timeoutMs: 4000 },
    );
    return { ok: Boolean(res.ok && res.data?.ok), calibration: res.data?.calibration };
  }, []);
  const calibratePersonalBaseline = useCallback(() => {
    setPersonalBaseline(personalBaselineRef.current.start(getVisionContext()));
  }, [getVisionContext]);
  const phoneTrackerRef = useRef(
    new PhoneTracker({
      stableFrames: PHONE_STABLE_FRAMES,
      offFrames: PHONE_OFF_FRAMES,
      staleMs: PHONE_STALE_MS,
    }),
  );
  const phoneLastResultAtRef = useRef(0);
  const phoneStreamIdRef = useRef(null);
  const phoneExpectedFrameIdRef = useRef(0);
  const phoneSentTimesRef = useRef([]);
  const phoneResultTimesRef = useRef([]);
  const cameraFpsSampleRef = useRef({ count: 0, startedAt: Date.now() });
  const smokingDetectionRef = useRef({ active: false, prob: 0, bbox: null });

  // Smoking hysteresis — tránh nhấp nháy
  const smokingActiveRef = useRef(false); // trạng thái hiện tại (đã qua filter)
  const smokingSinceRef = useRef(null); // timestamp bắt đầu hút liên tục
  const smokingSecRef = useRef(0);

  // WebSocket refs — phone
  const socketRef = useRef(null);
  const wsReadyRef = useRef(false);
  const wsPendingRef = useRef(false);
  const wsPendingSinceRef = useRef(0);
  const phoneFrameIdRef = useRef(0);
  const wsLastSentRef = useRef(0);
  // WebSocket refs — smoking (dùng chung socket, event riêng)
  const wsSmokePendingRef = useRef(false);
  const wsSmokLastSentRef = useRef(0);

  const drivingSessionIdRef = useRef(null);
  const activeDrivingSessionRef = useRef(null);
  const drivingVerificationGrantRef = useRef(null);

  const [status, setStatus] = useState("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [apiResult, setApiResult] = useState(null);
  const [apiError, setApiError] = useState("");
  const [apiLoading, setApiLoading] = useState(false);
  const [smokingResult, setSmokingResult] = useState(null);
  const [smokingError, setSmokingError] = useState("");
  const [, setSmokingHistory] = useState([]);
  const [phoneError, setPhoneError] = useState("");
  const [phoneTelemetry, setPhoneTelemetry] = useState({
    status: "AWAITING_FRAME",
    confidence: 0,
    inferenceMs: null,
    receivedAt: 0,
    sendFps: 0,
    receiveFps: 0,
  });
  const [, setPhoneHistory] = useState([]);
  const [handApiResult, setHandApiResult] = useState(null);
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [history, setHistory] = useState([]);
  const [time, setTime] = useState(new Date());
  const [frameCount, setFrameCount] = useState(0);
  const [cameraFps, setCameraFps] = useState(0);
  const [faceState, setFaceState] = useState({
    state: "CAMERA_UNAVAILABLE",
    reason: "camera_inactive",
  });
  const [alertSyncError, setAlertSyncError] = useState("");
  const [wsConnected, setWsConnected] = useState(false);
  const [displayPose, setDisplayPose] = useState({
    yaw: null,
    pitch: null,
    roll: null,
  });
  const [displayEye, setDisplayEye] = useState({
    blinkRate: 0,
    blinkDur: 0,
    pupilL: "--",
    lYaw: "--",
    lPitch: "--",
    rYaw: "--",
    rPitch: "--",
    lX: "--",
    lY: "--",
    lZ: "--",
    rX: "--",
    rY: "--",
    rZ: "--",
  });
  const [attentionMetrics, setAttentionMetrics] = useState(() =>
    emptyAttentionMetrics(),
  );
  const [attentionError, setAttentionError] = useState("");
  const [drowsyAlert, setDrowsyAlert] = useState(null);
  const [yawningAlert, setYawningAlert] = useState(null);
  const [distractionAlert, setDistractionAlert] = useState(null);
  const [phoneActive, setPhoneActive] = useState(false);
  const [phoneAlert, setPhoneAlert] = useState(null);
  const [smokingActive, setSmokingActive] = useState(false); // state để trigger re-render icon
  const [smokingAlert, setSmokingAlert] = useState(null);
  const [driverId, setDriverId] = useState(
    () => dmsSession?.principal?.driver_id || "",
  );
  useEffect(() => { currentDriverRef.current = driverId; }, [driverId]);
  const [identityOwner, setIdentityOwner] = useState(null);
  const [identityHasRegistered, setIdentityHasRegistered] = useState(false);
  const [identitySimilarity, setIdentitySimilarity] = useState(null);
  const [, setIdentityThreshold] = useState(0.975);
  const [identityError, setIdentityError] = useState("");
  const [identitySamples, setIdentitySamples] = useState(0);
  /** Khi locked: phân biệt màn hình Telegram Reject vs các lý do khác */
  const [identityLockCause, setIdentityLockCause] = useState(
    /** @type {"owner_reject" | "owner_timeout" | "generic" | null} */ (null),
  );
  const [identityRejectLockedAt, setIdentityRejectLockedAt] = useState("");
  /** Hồ sơ hiển thị popup chào mừng sau khi auth xong (~5s) */
  const [authWelcomeProfile, setAuthWelcomeProfile] = useState(null);
  /** Đèn cabin / điều hòa — điều khiển bằng giọng (Hey Car) */
  const [cabinLightsOn, setCabinLightsOn] = useState(false);
  const [cabinAcOn, setCabinAcOn] = useState(false);
  const [youtubeMockOpen, setYoutubeMockOpen] = useState(false);
  const [drivingSessionId, setDrivingSessionId] = useState(null);
  const [drivingSessionStartedAt, setDrivingSessionStartedAt] = useState(null);
  const [sessionAlertCounts, setSessionAlertCounts] = useState(monitoringAlertTotals);
  const [trackSessionAlerts] = useState(createSessionAlertTracker);
  const attentionState = attentionMetrics.attention_state || "UNKNOWN";
  const [sessionLogOpen, setSessionLogOpen] = useState(false);

  useEffect(() => {
    if (dmsSession?.principal?.driver_id) {
      setDriverId(dmsSession.principal.driver_id);
    }
  }, [dmsSession?.principal?.driver_id]);
  const [sessionLogLoading, setSessionLogLoading] = useState(false);
  const [sessionLogItems, setSessionLogItems] = useState([]);

  const dismissAuthWelcome = useCallback(() => setAuthWelcomeProfile(null), []);

  useEffect(() => {
    metricsChannelRef.current = createDmsMetricsChannel();
    return () => {
      metricsChannelRef.current?.close();
      metricsChannelRef.current = null;
    };
  }, []);

  const finishDrivingSession = useCallback(() => {
    const session = activeDrivingSessionRef.current;
    if (!session) return;
    activeDrivingSessionRef.current = null;
    drivingSessionIdRef.current = null;
    const elapsedMs = Math.max(0, Math.round(performance.now() - session.openedAt));
    return session.closeQueue.enqueue(
      session.id, elapsedMs, alertOutboxRef.current?.sessionTotals(session.id),
    );
  }, []);
  const { queueRef: closeQueueRef, status: closeStatus, retry: retrySessionClose } =
    useSessionCloseQueue(API_BASE, driverId, finishDrivingSession);

  /** One server-authorized session per active monitoring lifecycle. */
  useEffect(() => {
    if (status !== "active") {
      void finishDrivingSession();
      setDrivingSessionId(null);
      setDrivingSessionStartedAt(null);
      setSessionAlertCounts(monitoringAlertTotals());
      return;
    }

    const closeQueue = closeQueueRef.current;
    if (!closeQueue) {
      setIdentityError("Không tìm thấy tài xế của phiên. Hãy đăng nhập lại.");
      setIdentityLockCause("generic");
      setStatus("locked");
      return;
    }
    let cancelled = false;
    const closeOnPageHide = () => {
      cancelled = true;
      void finishDrivingSession();
      cameraRef.current?.stop();
      audioControllerRef.current.stop();
    };
    window.addEventListener("pagehide", closeOnPageHide);
    (async () => {
      const verificationGrant = drivingVerificationGrantRef.current;
      drivingVerificationGrantRef.current = null;
      const { ok, data } = await startDrivingSession(API_BASE, { driverId, verificationGrant });
      const id = ok && Number.isSafeInteger(data?.session_id) && data.session_id > 0 ? data.session_id : null;
      if (cancelled) {
        if (id) void closeQueue.enqueue(id, 0, {});
        return;
      }
      if (id) {
        activeDrivingSessionRef.current = { id, openedAt: performance.now(), closeQueue };
        drivingSessionIdRef.current = id;
        setDrivingSessionId(id);
        setDrivingSessionStartedAt(data.started_at || "");
      } else {
        setIdentityError(data?.error || "Không thể bắt đầu phiên lái được máy chủ xác thực.");
        setIdentityLockCause("generic");
        setStatus("locked");
      }
    })().catch(() => {
      if (!cancelled) {
        setIdentityError("Không thể mở phiên lái. Hãy kiểm tra kết nối và xác minh lại.");
        setIdentityLockCause("generic");
        setStatus("locked");
      }
    });
    return () => {
      window.removeEventListener("pagehide", closeOnPageHide);
      cancelled = true;
      void finishDrivingSession();
    };
  }, [status, driverId, closeQueueRef, finishDrivingSession]);

  useEffect(() => {
    let localStore;
    try {
      localStore = window.localStorage;
    } catch {
      /* Queue remains in memory. */
    }
    const outbox = createAlertOutbox({
      storage: localStore,
      send: (sid, type, total, signal) =>
        syncDrivingAlertCount(API_BASE, sid, type, total, signal),
      onAck: (sid, type, count) => {
        if (drivingSessionIdRef.current === sid)
          setSessionAlertCounts((c) => ({ ...c, [type]: count }));
      },
      onError: setAlertSyncError,
    });
    alertOutboxRef.current = outbox;
    window.addEventListener("online", outbox.retry);
    return () => {
      window.removeEventListener("online", outbox.retry);
      outbox.dispose();
      alertOutboxRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (status === "active") alertOutboxRef.current?.retry();
  }, [status]);

  useEffect(() => {
    const ownedSessionId = status === "active" && drivingSessionIdRef.current === drivingSessionId
      ? drivingSessionId : null;
    const onsets = trackSessionAlerts(ownedSessionId, attentionState, {
      phone: phoneAlert !== null,
      smoking: smokingAlert !== null,
      drowsy: drowsyAlert !== null,
      yawning: yawningAlert !== null,
      distraction: distractionAlert !== null,
    });
    for (const type of onsets) alertOutboxRef.current?.enqueue(ownedSessionId, type);
  }, [
    trackSessionAlerts, status, drivingSessionId, attentionState,
    phoneAlert, smokingAlert, drowsyAlert, yawningAlert, distractionAlert,
  ]);

  const refreshSessionLog = useCallback(async () => {
    setSessionLogLoading(true);
    try {
      const { ok, data } = await listDrivingSessions(API_BASE, {
        limit: 25,
        driverId,
      });
      if (ok && data?.sessions) setSessionLogItems(data.sessions);
    } catch {
      setSessionLogItems([]);
    } finally {
      setSessionLogLoading(false);
    }
  }, [driverId]);

  useEffect(() => {
    if (sessionLogOpen) refreshSessionLog();
  }, [sessionLogOpen, refreshSessionLog]);

  // ── Audio helpers ──
  const stopAlarm=useCallback(()=>audioControllerRef.current.stop(),[]);
  const syncAlarm=useCallback(kind=>audioControllerRef.current.sync(kind),[]);

  // ── Owner identity gate callbacks (tách riêng khỏi thucmuctest) ──
  const handleDmsAuthExpired = useCallback(() => {
    clearDmsAuthSession({ preserveDriver: true });
    invalidateDmsSession?.("Phiên DMS đã hết hạn hoặc bị thu hồi.");
  }, [invalidateDmsSession]);

  const handleIdentityUnlock = useCallback(
    async (detail) => {
      const verificationGrant = detail?.verification_grant;
      if (!verificationGrant) {
        setIdentityError("SERVER AUTHORIZATION GRANT REQUIRED");
        setIdentityLockCause("generic");
        setStatus("locked");
        return;
      }
      drivingVerificationGrantRef.current = verificationGrant;
      setIdentityError("");
      setIdentityLockCause(null);
      setIdentityRejectLockedAt("");
      setStatus((prev) => (prev === "active" ? prev : "active"));

      const id = (detail && (detail.driver_id || detail.driverId)) || driverId;

      let merged = {
        driver_id: id,
        registered_name:
          (detail && (detail.registered_name || detail.name)) || "",
        registered_at: detail && detail.registered_at,
        similarity:
          detail && typeof detail.similarity === "number"
            ? detail.similarity
            : null,
        threshold:
          detail && typeof detail.threshold === "number"
            ? detail.threshold
            : null,
        samples_used: detail && detail.samples_used,
        source: (detail && detail.source) || "face",
      };

      if (!merged.registered_name && id && !renderCockpit) {
        try {
          const r = await fetch(
            `${API_BASE}/api/identity/driver_profile?driver_id=${encodeURIComponent(id)}`,
            { headers: dmsAuthHeaders() },
          );
          const d = await r.json();
          if (r.status === 401 || r.status === 403) {
            clearDmsAuthSession({ preserveDriver: true });
            invalidateDmsSession?.("Phiên DMS đã hết hạn hoặc bị thu hồi.");
            return;
          }
          if (r.ok && d.driver_id) {
            merged = {
              ...merged,
              registered_name:
                merged.registered_name || d.registered_name || id,
              registered_at: merged.registered_at || d.registered_at,
            };
          }
        } catch {
          /* ignore */
        }
      }

      if (!merged.registered_name) merged.registered_name = id;

      setAuthWelcomeProfile(merged);
      if (!renderCockpit) speakOwnerGreeting(merged.registered_name);
    },
    [driverId, invalidateDmsSession, renderCockpit],
  );

  const handleIdentityLock = useCallback((reason) => {
    void finishDrivingSession();
    stopAlarm();
    setDrowsyAlert(null);
    setYawningAlert(null);
    setDistractionAlert(null);
    setPhoneAlert(null);
    setSmokingAlert(null);
    const msg = String(reason || "ENGINE OFF: NOT OWNER");
    setIdentityError(msg);
    if (/reject/i.test(msg)) {
      setIdentityLockCause("owner_reject");
      setIdentityRejectLockedAt(new Date().toLocaleString("vi-VN"));
    } else {
      setIdentityRejectLockedAt("");
      if (msg.includes("NO RESPONSE") || /expired/i.test(msg))
        setIdentityLockCause("owner_timeout");
      else setIdentityLockCause("generic");
    }
    setStatus("locked");
  }, [finishDrivingSession, stopAlarm]);

  const handleUpdateIdentity = useCallback((payload) => {
    const hasRegistered = Boolean(payload?.hasRegistered);
    const isOwner = Boolean(payload?.isOwner);

    setIdentityHasRegistered(hasRegistered);
    setIdentityOwner(hasRegistered ? isOwner : null);
    setIdentitySimilarity(
      typeof payload?.similarity === "number" ? payload.similarity : null,
    );
    if (typeof payload?.threshold === "number") {
      setIdentityThreshold(payload.threshold);
    }
    setIdentitySamples(
      typeof payload?.samplesUsed === "number" ? payload.samplesUsed : 0,
    );
    setIdentityError(payload?.error || "");
  }, []);

  // clock
  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    warmSpeechVoices();
  }, []);

  // ── WebSocket setup ──────────────────────────────────────
  useEffect(() => {
    const sock = io(API_BASE, {
      auth: dmsSocketAuth,
      transports: ["websocket"],
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });
    socketRef.current = sock;
    sock.on("dms_auth_error", () => {
      clearDmsAuthSession({ preserveDriver: true });
      invalidateDmsSession?.("Phiên inference đã hết hạn hoặc bị thu hồi.");
      sock.disconnect();
    });

    sock.on("connect", () => {
      phoneStreamIdRef.current = crypto.randomUUID();
      wsReadyRef.current = true;
      setWsConnected(true);
      setPhoneError("");
      setPhoneTelemetry({
        status: "AWAITING_FRAME",
        confidence: 0,
        inferenceMs: null,
        receivedAt: 0,
        sendFps: 0,
        receiveFps: 0,
      });
    });
    sock.on("disconnect", () => {
      wsReadyRef.current = false;
      wsPendingRef.current = false;
      wsPendingSinceRef.current = 0;
      phoneExpectedFrameIdRef.current = 0;
      phoneSentTimesRef.current = [];
      phoneResultTimesRef.current = [];
      phoneTrackerRef.current.reset();
      phoneDetectionRef.current = {
        active: false,
        prob: 0,
        bbox: null,
        status: "STREAM_ERROR",
        inferenceMs: null,
        updatedAt: Date.now(),
      };
      setPhoneActive(false);
      setPhoneTelemetry((current) => ({
        ...current,
        status: "STREAM_ERROR",
        receivedAt: Date.now(),
      }));
      setPhoneError("Phone stream disconnected");
      setWsConnected(false);
    });
    sock.on("connect_error", () => {
      wsReadyRef.current = false;
      wsPendingRef.current = false;
      wsPendingSinceRef.current = 0;
      setPhoneError("WebSocket unreachable");
      setPhoneTelemetry((current) => ({
        ...current,
        status: "STREAM_ERROR",
        receivedAt: Date.now(),
      }));
    });

    // ← kết quả smoking từ server
    sock.on("smoking_result", (data) => {
      if (!SMOKING_ENABLED) return;
      wsSmokePendingRef.current = false;
      if (data?.available !== true) {
        setSmokingResult(null);
        setSmokingError(data?.reason || "model_unavailable");
        setSmokingHistory([]);
        smokingActiveRef.current = false;
        smokingDetectionRef.current = { active: false, prob: 0, bbox: null };
        setSmokingActive(false);
        return;
      }
      setSmokingResult(data || null);
      setSmokingError("");
      const lbl = data?.label ? String(data.label) : "";
      const prob = typeof data?.prob === "number" ? data.prob : 0;

      setSmokingHistory((prev) => {
        const n = prev.concat([{ label: lbl, prob }]);
        const trimmed =
          n.length > SMOKING_HISTORY_LEN
            ? n.slice(n.length - SMOKING_HISTORY_LEN)
            : n;

        const recentOn = trimmed.slice(-SMOKING_STABLE_FRAMES);
        const recentOff = trimmed.slice(-SMOKING_OFF_FRAMES);
        const shouldTurnOn =
          recentOn.length === SMOKING_STABLE_FRAMES &&
          recentOn.every(
            (h) => h.label === "smoking" && h.prob >= SMOKING_MIN_PROB,
          );
        const shouldTurnOff =
          recentOff.length === SMOKING_OFF_FRAMES &&
          recentOff.every(
            (h) => h.label !== "smoking" || h.prob < SMOKING_MIN_PROB,
          );

        if (shouldTurnOn) {
          smokingActiveRef.current = true;
          setSmokingActive(true);
        }
        if (shouldTurnOff) {
          smokingActiveRef.current = false;
          setSmokingActive(false);
        }

        smokingDetectionRef.current = {
          active: smokingActiveRef.current,
          prob,
          bbox: null,
        };
        return trimmed;
      });
    });

    // ← kết quả YOLO từ server
    sock.on("phone_result", (data) => {
      const now = Date.now();
      if (
        !wsPendingRef.current || !isCurrentPhoneResult(data, {
          frameId: phoneExpectedFrameIdRef.current,
          streamId: phoneStreamIdRef.current,
        })
      ) {
        return;
      }
      wsPendingRef.current = false;
      wsPendingSinceRef.current = 0;
      phoneLastResultAtRef.current = now;
      phoneResultTimesRef.current = phoneResultTimesRef.current
        .filter((timestamp) => now - timestamp < 1000)
        .concat(now);
      const receiveFps = phoneResultTimesRef.current.length;
      const sendFps = phoneSentTimesRef.current.filter(
        (timestamp) => now - timestamp < 1000,
      ).length;

      if (data?.available === false) {
        phoneObservationsRef.current.reset();
        const status = data?.status || "MODEL_UNAVAILABLE";
        phoneTrackerRef.current.reset();
        phoneDetectionRef.current = {
          active: false,
          prob: 0,
          bbox: null,
          status,
          inferenceMs: data?.inference_ms ?? null,
          updatedAt: now,
        };
        setPhoneActive(false);
        setPhoneError(`Phone ${status}: ${data?.reason || "unavailable"}`);
        setPhoneTelemetry({
          status,
          confidence: 0,
          inferenceMs: data?.inference_ms ?? null,
          receivedAt: now,
          sendFps,
          receiveFps,
        });
        return;
      }

      setPhoneError("");
      const tracked = phoneTrackerRef.current.update(data, now);
      const { status, prob: rawProb } = tracked;
      setPhoneActive(tracked.active);
      if (!tracked.available)
        setPhoneError("Phone stream returned invalid detection data");
      phoneDetectionRef.current = {
        ...tracked,
        ...phoneCaptureRef.current,
        sourceStatus: data.status,
        boxes: (Array.isArray(data.boxes) ? data.boxes : []).filter(box => box?.label === "phone" && Number.isFinite(box.prob) && box.prob >= 0 && box.prob <= 1)
          .map(normalizedPhoneBox).filter(Boolean),
        inferenceMs: data?.inference_ms ?? null,
        updatedAt: now,
      };
      phoneObservationsRef.current.push(phoneDetectionRef.current);
      setPhoneTelemetry({
        // Present the same temporally confirmed state used by the live phone icon.
        // A single raw positive frame is only TRACKING, not PHONE_DETECTED.
        status,
        confidence: rawProb,
        inferenceMs: data?.inference_ms ?? null,
        receivedAt: now,
        sendFps,
        receiveFps,
      });

      setPhoneHistory((prev) => {
        const next = prev.concat([{ label: status, prob: rawProb }]);
        return next.length > PHONE_HISTORY_LEN
          ? next.slice(next.length - PHONE_HISTORY_LEN)
          : next;
      });
    });

    return () => {
      sock.disconnect();
    };
  }, [invalidateDmsSession]);

  // ── Phone WebSocket send loop — one in-flight frame, bounded timeout ──
  useEffect(() => {
    if (
      status !== "active" &&
      !(renderCockpit && ["auth", "locked"].includes(status))
    )
      return;
    let rafId;
    const interval = 1000 / PHONE_WS_FPS;
    const phoneFrames = createVideoFrameGate();
    phoneStreamIdRef.current = crypto.randomUUID();
    phoneObservationsRef.current.reset();

    function loop() {
      rafId = requestAnimationFrame(loop);
      const now = Date.now();
      const sock = socketRef.current;
      const vid = videoRef.current;

      if (wsPendingRef.current) {
        if (now - wsPendingSinceRef.current <= PHONE_RESPONSE_TIMEOUT_MS)
          return;
        wsPendingRef.current = false;
        wsPendingSinceRef.current = 0;
        phoneTrackerRef.current.reset();
        phoneDetectionRef.current = {
          active: false,
          prob: 0,
          bbox: null,
          status: "STREAM_ERROR",
          inferenceMs: null,
          updatedAt: now,
        };
        setPhoneActive(false);
        setPhoneError("Phone inference timeout");
        setPhoneTelemetry((current) => ({
          ...current,
          status: "STREAM_ERROR",
          receivedAt: now,
        }));
      }
      const profileDet = runtimeProfileRef.current?.phone_detector || "v1_onnx";
      if (profileDet === "off") return;
      const profileFps = Number(runtimeProfileRef.current?.schedule?.phone_max_fps);
      const effectiveInterval = Number.isFinite(profileFps) && profileFps > 0 ? 1000 / profileFps : interval;
      if (!sock || !wsReadyRef.current || wsPendingRef.current) return;
      if (now - wsLastSentRef.current < effectiveInterval) return;
      if (!vid || vid.readyState < 2) return;
      if (!phoneFrames.take(vid, phoneStreamIdRef.current)) return;

      // Preserve enough detail for a small or partially occluded phone.
      const c = document.createElement("canvas");
      c.width = 640;
      const aspect = (vid.videoHeight || 480) / (vid.videoWidth || 640);
      c.height = Math.max(360, Math.min(640, Math.round(640 * aspect)));
      const capturedAt = performance.now();
      c.getContext("2d").drawImage(vid, 0, 0, c.width, c.height);
      const image = c.toDataURL("image/jpeg", 0.78);
      const frameId = ++phoneFrameIdRef.current;
      phoneCaptureRef.current = { ...getVisionContext(), frameId, capturedAt };

      wsPendingRef.current = true;
      wsPendingSinceRef.current = now;
      wsLastSentRef.current = now;
      phoneExpectedFrameIdRef.current = frameId;
      phoneSentTimesRef.current = phoneSentTimesRef.current
        .filter((timestamp) => now - timestamp < 1000)
        .concat(now);
      sock.emit("phone_frame", {
        image,
        frame_id: frameId,
        stream_id: phoneStreamIdRef.current,
        client_timestamp_ms: now,
      });
    }

    loop();
    return () => cancelAnimationFrame(rafId);
  }, [status, driverId, renderCockpit, getVisionContext]);

  // ── Smoking WebSocket send loop — RAF-based, ~4fps ─────────
  useEffect(() => {
    if (!SMOKING_ENABLED) return;
    if (!status || status !== "active") return;
    let rafId;
    const interval = 1000 / SMOKING_WS_FPS; // ~250ms

    function loop() {
      rafId = requestAnimationFrame(loop);
      const now = Date.now();
      const sock = socketRef.current;
      const vid = videoRef.current;
      if (!sock || !wsReadyRef.current || wsSmokePendingRef.current) return;
      if (now - wsSmokLastSentRef.current < interval) return;
      if (!vid || vid.readyState < 2) return;

      // Reuse the 478 FaceMesh points already computed in-browser. This
      // avoids a second image decode/FaceMesh pass on the backend and keeps
      // the inference vector identical to the training format.
      const faceLandmarks = landmarksRef.current;
      if (!Array.isArray(faceLandmarks) || faceLandmarks.length < 478) return;
      const vector = faceLandmarks
        .slice(0, 478)
        .flatMap((point) => [point?.x, point?.y, point?.z]);
      if (vector.length !== 1434 || !vector.every(Number.isFinite)) return;

      wsSmokePendingRef.current = true;
      wsSmokLastSentRef.current = now;
      sock.emit("smoking_frame", { landmarks: vector });
    }

    loop();
    return () => cancelAnimationFrame(rafId);
  }, [status]);
  useEffect(() => {
    let cancelled = false;
    let createdFaceMesh = null;
    let createdHands = null;

    function loadScript(src) {
      return new Promise((res, rej) => {
        const existing = document.querySelector('script[src="' + src + '"]');
        if (existing) {
          if (existing.dataset.loaded === "true") res();
          else if (existing.dataset.failed === "true")
            rej(new Error("Script load failed"));
          else {
            existing.addEventListener("load", res, { once: true });
            existing.addEventListener("error", rej, { once: true });
          }
          return;
        }
        const s = document.createElement("script");
        s.src = src;
        s.onload = () => {
          s.dataset.loaded = "true";
          res();
        };
        s.onerror = (error) => {
          s.dataset.failed = "true";
          rej(error);
        };
        document.head.appendChild(s);
      });
    }
    async function init() {
      try {
        createdFaceMesh = createFaceMeshSession({
          load: () => loadScript(`${FACE_MESH_BASE}face_mesh.js`),
          create: () =>
            new window.FaceMesh({
              locateFile: (file) => FACE_MESH_BASE + file,
            }),
          onState: (state) => {
            if (!cancelled) faceModelStateRef.current = state;
          },
          onObservation: (observation) => {
            if (cancelled) return;
            visionTimingsRef.current.face.push(performance.now());
            attentionObservationRef.current = observation;
            if (observation.state !== "FACE_DETECTED") {
              landmarksRef.current = [];
              return;
            }
            const lm = observation.landmarks;
            landmarksRef.current = lm;
            if (lm.length < 478) {
              const previous = eyeDataRef.current;
              eyeDataRef.current = { left: { ...previous.left, yaw: null, pitch: null, pupilR: null, x: null, y: null, z: null },
                right: { ...previous.right, yaw: null, pitch: null, pupilR: null, x: null, y: null, z: null } };
              return;
            }
            const prL = computePupilRadius(lm, L_EYE.iris) * 100;
            const prR = computePupilRadius(lm, R_EYE.iris) * 100;
            const leOX = (lm[L_EYE.outer].x + lm[L_EYE.inner].x) / 2,
              leOY = (lm[L_EYE.outer].y + lm[L_EYE.inner].y) / 2;
            const eyeSpan =
              Math.abs(lm[L_EYE.outer].x - lm[L_EYE.inner].x) + 0.001;
            const lGY = ((lm[L_EYE.iris[0]].x - leOX) / eyeSpan) * 2,
              lGP = ((lm[L_EYE.iris[0]].y - leOY) / eyeSpan) * 2;
            const reOX = (lm[R_EYE.outer].x + lm[R_EYE.inner].x) / 2,
              reOY = (lm[R_EYE.outer].y + lm[R_EYE.inner].y) / 2;
            const rGY = ((lm[R_EYE.iris[0]].x - reOX) / eyeSpan) * 2,
              rGP = ((lm[R_EYE.iris[0]].y - reOY) / eyeSpan) * 2;
            const previous = eyeDataRef.current;
            const leftIris = lm[L_EYE.iris[0]];
            const rightIris = lm[R_EYE.iris[0]];
            eyeDataRef.current = {
              left: {
                ...previous.left,
                yaw: lGY,
                pitch: lGP,
                pupilR: prL,
                x: leftIris.x,
                y: leftIris.y,
                z: leftIris.z,
              },
              right: {
                ...previous.right,
                yaw: rGY,
                pitch: rGP,
                pupilR: prR,
                x: rightIris.x,
                y: rightIris.y,
                z: rightIris.z,
              },
            };
          },
        });
        faceMeshRef.current = createdFaceMesh;
        await createdFaceMesh.ready();
        if (cancelled) return;
      } catch (e) {
        console.warn("MediaPipe FaceMesh init error", e);
      }
      try {
        await loadScript(`${HANDS_BASE}hands.js`);
        if (cancelled) return;
        const H = window.Hands;
        if (!H) { handModelStateRef.current="initialization_failed"; return; }
        const hands = new H({
          locateFile: (f) => HANDS_BASE + f,
        });
        handModelStateRef.current="initializing";
        createdHands = hands;
        hands.setOptions({
          maxNumHands: 2,
          modelComplexity: 0,
          // Không bật selfieMode: graph đã flip sẽ lệch với overlay (mx = W−x) giống FaceMesh → skeleton chồng mặt.
          selfieMode: false,
          minDetectionConfidence: 0.35,
          minTrackingConfidence: 0.35,
        });
        hands.onResults((results) => {
          if (cancelled) return;
          const pending=handPendingRef.current;
          if(!pending || pending.delivered || pending.context!==JSON.stringify(getVisionContext())) return;
          pending.delivered=true;
          visionTimingsRef.current.hands.push(performance.now());
          const observation=handObservation(results,pending.timestampMs,pending.context);
          const previous=handObservationRef.current;
          const key=value=>`${value.state}:${value.hands.map(h=>h.handedness).join(",")}`;
          if(key(previous)!==key(observation)){
            handEpochRef.current++;handClassRef.current=null;gestureControllerRef.current.reset();
          }
          if(observation.state!=="HAND_DETECTED" || observation.hands.length!==1){
            handClassRef.current=null;gestureControllerRef.current.reset();
          }
          handObservationRef.current={...observation,epoch:handEpochRef.current};
          handLandmarksRef.current=observation.hands.map(h=>h.landmarks);
        });
        await hands.initialize();
        if (cancelled) {
          return;
        }
        handsRef.current = hands;
        handModelStateRef.current="ready";
      } catch (e) {
        handModelStateRef.current="initialization_failed";
        console.warn("MediaPipe Hands init error", e);
      }
    }
    const initializationTask = init();
    const dispId = setInterval(() => {
      const video = videoRef.current;
      setFaceState(
        facePresence({
          cameraActive: Boolean(video?.srcObject),
          cameraReady:
            video?.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0,
          modelState: faceModelStateRef.current,
          observation: attentionObservationRef.current,
          now: performance.now(),
        }),
      );
      setFrameCount(processedFrameCountRef.current);
      const p = poseRef.current;
      setDisplayPose({ yaw: p.yaw, pitch: p.pitch, roll: p.roll });
      const fpsSample = cameraFpsSampleRef.current;
      const fpsNow = Date.now();
      const fpsElapsed = fpsNow - fpsSample.startedAt;
      if (fpsElapsed >= 1000) {
        setCameraFps((fpsSample.count * 1000) / fpsElapsed);
        cameraFpsSampleRef.current = { count: 0, startedAt: fpsNow };
      }
      const ed = eyeDataRef.current;
      setDisplayEye({
        blinkRate: blinkTimesRef.current.length,
        blinkDur: blinkDurRef.current.dur,
        pupilL: ed.left.pupilR ? ed.left.pupilR.toFixed(1) : "--",
        lYaw: Number.isFinite(ed.left.yaw)
          ? (-ed.left.yaw * 18).toFixed(1)
          : "--",
        lPitch: Number.isFinite(ed.left.pitch)
          ? (-ed.left.pitch * 18).toFixed(1)
          : "--",
        rYaw: Number.isFinite(ed.right.yaw)
          ? (-ed.right.yaw * 18).toFixed(1)
          : "--",
        rPitch: Number.isFinite(ed.right.pitch)
          ? (-ed.right.pitch * 18).toFixed(1)
          : "--",
        lX: Number.isFinite(ed.left.x) ? (ed.left.x * 100).toFixed(1) : "--",
        lY: Number.isFinite(ed.left.y) ? (ed.left.y * 100).toFixed(1) : "--",
        lZ: Number.isFinite(ed.left.z) ? (ed.left.z * 100).toFixed(1) : "--",
        rX: Number.isFinite(ed.right.x) ? (ed.right.x * 100).toFixed(1) : "--",
        rY: Number.isFinite(ed.right.y) ? (ed.right.y * 100).toFixed(1) : "--",
        rZ: Number.isFinite(ed.right.z) ? (ed.right.z * 100).toFixed(1) : "--",
      });
      setFrameCount((f) => f);
      // ── smoking continuous timer ──
      if (smokingDetectionRef.current?.active) {
        if (smokingSinceRef.current === null)
          smokingSinceRef.current = Date.now();
        smokingSecRef.current = (Date.now() - smokingSinceRef.current) / 1000;
      } else {
        smokingSinceRef.current = null;
        smokingSecRef.current = 0;
      }
      if (smokingSecRef.current >= SMOKING_WARN_MS / 1000) {
        setSmokingAlert(smokingSecRef.current);
      } else {
        setSmokingAlert(null);
      }
      // One monotonic clock for face capture, phone capture and qualified target evidence.
      const visionNow = performance.now(), context = getVisionContext();
      for(const key of ["face","hands"]) visionTimingsRef.current[key]=visionTimingsRef.current[key].filter(t=>visionNow-t<=3000);
      setFaceMeshFps(visionTimingsRef.current.face.length/3);
      const handObs=handObservationRef.current;
      const freshHand=handSettingsRef.current.tracking && handObs.context===JSON.stringify(context) &&
        Number.isFinite(handObs.timestampMs) && visionNow-handObs.timestampMs<=750 && handObs.timestampMs<=visionNow;
      const observedHand=freshHand ? handObs : {state:"HAND_UNKNOWN",hands:[],timestampMs:null};
      if(!freshHand) handLandmarksRef.current=[];
      const effectiveHandClass = selectEffectiveHandClassification({
        observation: observedHand,
        apiClassification: handClassRef.current,
        menuOpen: handMenuRef.current,
        now: visionNow,
      });
      const control=gestureControllerRef.current.update({observation:observedHand,classification:effectiveHandClass,
        context:JSON.stringify(context),now:visionNow,enabled:handSettingsRef.current.enabled && Boolean(drivingSessionIdRef.current),
        menuOpen:handMenuRef.current,...handSettingsRef.current,
        // An authenticated, active driving session is required even when the checkbox is enabled.
        ...(!drivingSessionIdRef.current ? {enabled:false} : {})});
      if(control.action) handActionRef.current?.(control.action);
      setHandTelemetry({state:observedHand.state,hands:observedHand.hands.map(({handedness,handednessScore})=>({handedness,handednessScore})),
        gesture:freshHand && effectiveHandClass && visionNow-effectiveHandClass.timestampMs<=750 ? effectiveHandClass : null,
        reason:control.reason,durationMs:control.durationMs,modelState:handModelStateRef.current,classifierState:handClassifierStateRef.current,
        fps:visionTimingsRef.current.hands.length/3});
      const gaze = gazeEstimatorRef.current.update(attentionObservationRef.current, JSON.stringify(context), visionNow);
      gazeRef.current = gaze; setGazeTelemetry(gaze);
      const attentionGaze=l2csRuntimeRef.current?.gazeRef.current?.valid ? l2csRuntimeRef.current.gazeRef.current : gaze;
      const synchronizedPhone=phoneObservationsRef.current.select(attentionGaze,context,visionNow,phoneDetectionRef.current);
      const phoneAttention = phoneAttentionAnalyzerRef.current.update({ now: visionNow, context,
        phone: synchronizedPhone || phoneDetectionRef.current, gaze:attentionGaze,
        face: attentionObservationRef.current,pose:attentionMetricsRef.current.head_pose,calibration:l2csRuntimeRef.current?.calibration });
      phoneAttentionRef.current = phoneAttention; setPhoneAttention(phoneAttention);
      setPhoneAlert(phoneAttention.warning ? phoneAttention.durationSeconds : null);
      // Throttled non-blocking backend Phone+Gaze+Hand shadow intelligence sync
      if (
        drivingSessionIdRef.current &&
        currentDriverRef.current &&
        visionNow - lastPhoneIntelSyncRef.current >= 350 &&
        (phoneDetectionRef.current?.available || observedHand.hands?.length > 0)
      ) {
        lastPhoneIntelSyncRef.current = visionNow;
        const pDet = synchronizedPhone || phoneDetectionRef.current || {};
        const pBoxes = (pDet.boxes || []).map((b) => ({
          x: (b.x1 + b.x2) * 0.5,
          y: (b.y1 + b.y2) * 0.5,
          w: Math.max(0.001, b.x2 - b.x1),
          h: Math.max(0.001, b.y2 - b.y1),
          prob: b.prob ?? pDet.confidence ?? 0,
        }));
        const hBoxes = (observedHand.hands || []).map((h) => {
          const xs = h.landmarks.map((p) => p.x);
          const ys = h.landmarks.map((p) => p.y);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        });
        const faceLms = attentionObservationRef.current?.landmarks || [];
        let faceBox = null;
        if (faceLms.length >= 64) {
          let fMinX = 1, fMinY = 1, fMaxX = 0, fMaxY = 0;
          for (let i = 0; i < faceLms.length; i += 4) {
            const p = faceLms[i];
            if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
              if (p.x < fMinX) fMinX = p.x;
              if (p.y < fMinY) fMinY = p.y;
              if (p.x > fMaxX) fMaxX = p.x;
              if (p.y > fMaxY) fMaxY = p.y;
            }
          }
          if (fMaxX > fMinX && fMaxY > fMinY) faceBox = [fMinX, fMinY, fMaxX, fMaxY];
        }
        const gLive = l2csRuntimeRef.current?.gazeRef.current;
        const gazePayload = gLive?.valid
          ? {
              valid: true,
              calibrated: Boolean(l2csRuntimeRef.current?.calibration?.calibrated),
              direction: gLive.direction || "UNKNOWN",
              timestamp_ms: gLive.timestampMs ?? Math.round(visionNow),
            }
          : gaze?.valid
            ? {
                valid: true,
                calibrated: Boolean(gaze.calibrated),
                direction: gaze.direction || "UNKNOWN",
                timestamp_ms: Math.round(visionNow),
              }
            : null;
        void fetch(`${API_BASE}/api/dms/phone/intelligence`, {
          method: "POST",
          headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            driver_id: currentDriverRef.current,
            session_id: String(drivingSessionIdRef.current),
            timestamp_ms: Math.round(visionNow),
            phone_status: pDet.status || "UNKNOWN",
            phone_boxes: pBoxes,
            phone_timestamp_ms: Number.isFinite(pDet.capturedAt) ? pDet.capturedAt : null,
            gaze: gazePayload,
            head_pose: { reason: attentionMetricsRef.current?.head_pose?.reason || "unavailable", direction: attentionMetricsRef.current?.direction || "UNKNOWN", pitch: attentionMetricsRef.current?.head_pose?.pitch ?? null, yaw: attentionMetricsRef.current?.head_pose?.yaw ?? null },
            hand_boxes: hBoxes,
            ...(faceBox ? { face_box: faceBox } : {}),
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.state) setPhoneIntelligence(data);
          })
          .catch(() => {});
      }
      // Backend attention is the single source of truth for behavioral alerts.
      const attention = attentionMetricsRef.current;
      const features = temporalFeaturesRef.current.update({context,nowMs:visionNow,attention,
        phone:synchronizedPhone || phoneDetectionRef.current,gaze:l2csRuntimeRef.current?.gazeRef.current,
        gazeCalibration:l2csRuntimeRef.current?.calibration,
        hand:observedHand,candidate:l2csRuntimeRef.current?.candidate,
        faceModelState:faceModelStateRef.current});
      latestFeaturesRef.current=features;
      const temporalSequence=temporalSequenceRef.current.update(features);
      const objectCandidates=observeObjects({context,nowMs:visionNow,phone:phoneDetectionRef.current});
      const baseline=personalBaselineRef.current.update(features);
      setPersonalBaseline(baseline);
      const actionCandidate=driverActionRef.current.update({context,nowMs:visionNow,
        hand:observedHand,phone:phoneDetectionRef.current,
        face:{...attentionObservationRef.current,context:JSON.stringify(context)},
        headPose:{...attentionMetricsRef.current.head_pose,
          contextKey:JSON.stringify([context.driverId,context.streamId,context.cameraId,context.sessionId]),
          timestampMs:attentionMetricsRef.current.transport?.observation_timestamp_ms},
        gaze:l2csRuntimeRef.current?.gazeRef.current,
        control:control.action?{action:control.action,contextKey:JSON.stringify([context.driverId,context.streamId,context.cameraId,context.sessionId]),timestampMs:visionNow}:null});
      const gazeZone=gazeZoneRef.current.update({context,nowMs:visionNow,
        gaze:l2csRuntimeRef.current?.gazeRef.current,
        calibration:l2csRuntimeRef.current?.calibration});
      const fused=driverFusionRef.current.update(features,{action:actionCandidate,gazeZone});
      setDriverIntelligence({...fused,temporalSequence,objectCandidates,
        insights:driverInsightsRef.current.update(features,fused,baseline)});
      const activeSignals = new Set(attention.active_signals || []);
      const hasDrowsyEvidence =
        activeSignals.has("PROLONGED_EYE_CLOSURE") ||
        activeSignals.has("SUSTAINED_PARTIAL_CLOSURE") ||
        activeSignals.has("HIGH_PERCLOS");
      if (attention.attention_state !== "DROWSY" && !hasDrowsyEvidence)
        drowsyMutedUntilRef.current = 0;
      const drowsyActive =
        (attention.attention_state === "DROWSY" || hasDrowsyEvidence) &&
        Date.now() >= drowsyMutedUntilRef.current;
      const distractionActive =
        attention.distraction?.state === "DISTRACTED" ||
        attention.attention_state === "DISTRACTED" ||
        activeSignals.has("DISTRACTED");
      const yawningActive =
        attention.mouth?.state === "YAWNING" ||
        attention.attention_state === "YAWNING" ||
        activeSignals.has("YAWNING");
      const drowsyEvidenceSeconds =
        drowsinessEvidence(attention).durationSeconds;
      const yawningSeconds = attention.mouth?.duration_seconds || 0;
      const distractionSeconds = attention.distraction?.duration_seconds || 0;
      setDrowsyAlert(drowsyActive ? drowsyEvidenceSeconds : null);
      setYawningAlert(yawningActive ? yawningSeconds : null);
      setDistractionAlert(distractionActive ? distractionSeconds : null);

      let alarmKind = null;
      if (
        attention.attention_state === "HIGH_RISK" &&
        [drowsyActive, yawningActive, distractionActive].filter(Boolean)
          .length >= 2
      )
        alarmKind = "high_risk";
      else if (drowsyActive) alarmKind = "drowsy";
      else if (yawningActive) alarmKind = "yawning";
      else if (phoneAttention.warning) alarmKind = "phone";
      else if (smokingSecRef.current >= SMOKING_WARN_MS / 1000)
        alarmKind = "smoking";
      else if (distractionActive) alarmKind = "distraction";
      syncAlarm(alarmKind);
    }, 250);
    return () => {
      cancelled = true;
      clearInterval(dispId);
      faceMeshRef.current = null;
      handsRef.current = null;
      void createdFaceMesh?.dispose();
      const handTask = handsFlightRef.current || Promise.resolve();
      void Promise.allSettled([initializationTask, handTask])
        .then(() => createdHands?.close?.())
        .catch(() => {});
    };
  }, [getVisionContext,syncAlarm]);

  // ── Face mesh + Hands: một RAF, gửi tuần tự (hai graph WebGL song song hay làm mất kết quả tay)
  useEffect(() => {
    if (!["auth", "active", "locked"].includes(status)) return;
    const controller=gestureControllerRef.current;
    const pump = createVisionFramePump({
      getVideo: () => videoRef.current,
      sendFace: (video) =>
        faceMeshRef.current?.send(video) || Promise.resolve(false),
      sendHands: async (video) => {
        if (!handSettingsRef.current.tracking || !handsRef.current || handsFlightRef.current) return;
        const pending={timestampMs:performance.now(),context:JSON.stringify(getVisionContext()),delivered:false};
        handPendingRef.current=pending;
        let task;
        try {
          task = Promise.resolve(handsRef.current.send({ image: video }));
        } catch {
          handLandmarksRef.current = [];
          return;
        }
        handsFlightRef.current = task;
        try {
          await task;
        } catch {
          handLandmarksRef.current = [];
        } finally {
          if (handsFlightRef.current === task) handsFlightRef.current = null;
          if(handPendingRef.current===pending) handPendingRef.current=null;
        }
      },
      onFrame: () => {
        cameraFpsSampleRef.current.count += 1;
        processedFrameCountRef.current += 1;
      },
    });
    pump.start();
    return () => {
      pump.stop();
      handPendingRef.current=null;handClassRef.current=null;
      handObservationRef.current={state:"NO_HANDS",hands:[],timestampMs:null,context:null};
      controller.reset();
      faceMeshRef.current?.reset();
      attentionObservationRef.current = { landmarks: [], timestampMs: null };
      landmarksRef.current = [];
    };
  }, [status,getVisionContext]);

  // Compact FaceMesh transport; backend owns EAR/PERCLOS/head-pose/attention.
  useEffect(() => {
    if (
      status !== "active" &&
      !(renderCockpit && ["auth", "locked"].includes(status))
    ) {
      attentionObservationRef.current = { landmarks: [], timestampMs: null };
      const unknown = emptyAttentionMetrics("camera_inactive");
      attentionMetricsRef.current = unknown;
      setAttentionMetrics(unknown);
      setAttentionError("");
      return;
    }

    function applyMetrics(data) {
      attentionMetricsRef.current = data;
      setAttentionMetrics(data);
      setAttentionError("");
      metricsChannelRef.current?.publish({
        ...data,
        phone_usage: phoneAttentionRef.current.warning === true,
      });
      poseRef.current = {
        yaw: data.head_pose?.yaw ?? null,
        pitch: data.head_pose?.pitch ?? null,
        roll: data.head_pose?.roll ?? null,
      };
      eyesClosedSecRef.current = data.eye_closed_duration_seconds || 0;

      const isClosed = data.eye_state === "CLOSED";
      const wasClosed =
        blinkStateRef.current.left && blinkStateRef.current.right;
      const now = Date.now();
      if (isClosed && !wasClosed) {
        blinkTimesRef.current.push(now);
        blinkDurRef.current.start = now;
      } else if (
        data.eye_state === "OPEN" &&
        wasClosed &&
        blinkDurRef.current.start
      ) {
        blinkDurRef.current.dur = (now - blinkDurRef.current.start) / 1000;
        blinkDurRef.current.start = null;
      } else if (data.eye_state === "UNKNOWN") {
        blinkDurRef.current.start = null;
      }
      blinkStateRef.current = { left: isClosed, right: isClosed };
      blinkTimesRef.current = blinkTimesRef.current.filter(
        (timestamp) => now - timestamp < 60000,
      );

      const previous = eyeDataRef.current;
      eyeDataRef.current = {
        left: {
          ...previous.left,
          ear: data.ear?.left ?? null,
          blinking: isClosed,
        },
        right: {
          ...previous.right,
          ear: data.ear?.right ?? null,
          blinking: isClosed,
        },
      };
      if (Number.isFinite(data.ear?.left)) {
        earHistoryRef.current.left = earHistoryRef.current.left
          .slice(-(EAR_HISTORY - 1))
          .concat([data.ear.left]);
      }
      if (Number.isFinite(data.ear?.right)) {
        earHistoryRef.current.right = earHistoryRef.current.right
          .slice(-(EAR_HISTORY - 1))
          .concat([data.ear.right]);
      }
    }

    const transport = createAttentionTransport({
      apiBase: API_BASE,
      getObservation: () => attentionObservationRef.current,
      getContext: () => JSON.stringify(getVisionContext()),
      getOrientation: () => detectViewportOrientation(),
      getVideo: () => videoRef.current,
      getEyeCrops: (video, sample) =>
        EYE_STATE_CNN_CLIENT_ENABLED || runtimeProfileRef.current?.models?.eye_state_v1
          ? captureEyeCrops(video, sample)
          : null,
      getYawningFrame: (video, sample) =>
        YAWNING_CNN_CLIENT_ENABLED || runtimeProfileRef.current?.models?.yawning_v1
          ? captureYawningFrame(video, sample)
          : null,
      getShadowContext: (tsMs) => {
        const gLive = l2csRuntimeRef.current?.gazeRef.current;
        const pLive = phoneDetectionRef.current;
        const hLive = handObservationRef.current;
        return {
          gaze: gLive && Number.isFinite(gLive.timestampMs) && tsMs - gLive.timestampMs <= 1200
            ? { valid: Boolean(gLive.valid), yaw: gLive.yaw ?? null, pitch: gLive.pitch ?? null, direction: gLive.direction || "UNKNOWN", confidence: gLive.confidence ?? null, timestamp_ms: gLive.timestampMs }
            : null,
          phone: pLive && pLive.available && Number.isFinite(pLive.capturedAt) && tsMs - pLive.capturedAt <= 1500
            ? { status: pLive.status || "UNKNOWN", confidence: pLive.confidence ?? null, boxes: pLive.boxes || [], timestamp_ms: pLive.capturedAt }
            : null,
          hand: hLive && Number.isFinite(hLive.timestampMs) && tsMs - hLive.timestampMs <= 1000
            ? { state: hLive.state || "NO_HANDS", gesture: handClassRef.current?.label || "None", confidence: handClassRef.current?.prob ?? null, timestamp_ms: hLive.timestampMs }
            : null,
        };
      },
      getHeaders: dmsAuthHeaders,
      onMetrics: applyMetrics,
      onError: setAttentionError,
      onUnauthorized: () => {
        clearDmsAuthSession({ preserveDriver: true });
        invalidateDmsSession?.("Phiên DMS đã hết hạn hoặc bị thu hồi.");
      },
    });
    attentionStreamIdRef.current = transport.streamId;
    transport.start();
    return () => {
      if (attentionStreamIdRef.current === transport.streamId) {
        attentionStreamIdRef.current = null;
      }
      transport.dispose();
    };
  }, [invalidateDmsSession, status, renderCockpit, getVisionContext]);

  function startWebcam() {
    void audioControllerRef.current.unlock();
    return cameraRef.current?.start();
  }
  function stopWebcam() {
    void finishDrivingSession();
    drivingVerificationGrantRef.current = null;
    cameraRef.current?.stop();
    landmarksRef.current = [];
    handLandmarksRef.current = [];
    setStatus("idle");
    const unknown = emptyAttentionMetrics("camera_stopped");
    attentionMetricsRef.current = unknown;
    setAttentionMetrics(unknown);
    setAttentionError("");
    poseRef.current = { yaw: null, pitch: null, roll: null };
    stopAlarm();
    setDrowsyAlert(null);
    setYawningAlert(null);
    setDistractionAlert(null);
    eyesClosedSecRef.current = 0;
    drowsyMutedUntilRef.current = 0;
    phoneDetectionRef.current = {
      active: false,
      prob: 0,
      bbox: null,
      status: "AWAITING_FRAME",
      inferenceMs: null,
      updatedAt: 0,
    };
    phoneTrackerRef.current.reset();
    phoneLastResultAtRef.current = 0;
    phoneExpectedFrameIdRef.current = 0;
    phoneCaptureRef.current = null;
    phoneSentTimesRef.current = [];
    phoneResultTimesRef.current = [];
    cameraFpsSampleRef.current = { count: 0, startedAt: Date.now() };
    setCameraFps(0);
    smokingDetectionRef.current = { active: false, prob: 0, bbox: null };
    wsPendingRef.current = false;
    wsPendingSinceRef.current = 0;
    phoneFrameIdRef.current = 0;
    wsSmokePendingRef.current = false;
    gazeEstimatorRef.current.reset();
    phoneAttentionAnalyzerRef.current.reset();
    gazeRef.current = { valid: false, direction: "UNKNOWN", reason: "camera_inactive" };
    phoneAttentionRef.current = { state: "GAZE_TARGET_UNKNOWN", warning: false, durationSeconds: 0 };
    setGazeTelemetry(gazeRef.current); setPhoneAttention(phoneAttentionRef.current);
    smokingActiveRef.current = false;
    smokingSinceRef.current = null;
    smokingSecRef.current = 0;
    setPhoneActive(false);
    setPhoneHistory([]);
    setPhoneAlert(null);
    setPhoneTelemetry({
      status: "AWAITING_FRAME",
      confidence: 0,
      inferenceMs: null,
      receivedAt: 0,
      sendFps: 0,
      receiveFps: 0,
    });
    setSmokingActive(false);
    setSmokingAlert(null);
    setSmokingResult(null);
    setSmokingError("");
    setIdentityOwner(null);
    setIdentitySimilarity(null);
    setIdentityError("");
    setIdentitySamples(0);
    setIdentityLockCause(null);
    setIdentityRejectLockedAt("");
    setHandApiResult(null);
    handClassRef.current=null;gestureControllerRef.current.reset();handMenuRef.current=false;
    handObservationRef.current={state:"NO_HANDS",hands:[],timestampMs:null,context:null};
    setAppMenuOpen(false);
  }
  useEffect(() => {
    logoutCleanupRef.current = async () => {
      const attempt = finishDrivingSession();
      stopWebcam();
      if (!attempt) return;
      // Give a started close a short chance to finish before token revocation.
      let deadline;
      try {
        await Promise.race([attempt, new Promise(resolve => { deadline = setTimeout(resolve, 1500); })]);
      } finally {
        clearTimeout(deadline);
      }
    };
  });
  useEffect(
    () => registerSessionCleanup?.(() => logoutCleanupRef.current?.()),
    [registerSessionCleanup],
  );
  useEffect(() => {
    const camera = createCameraSession({
      acquireLease: () => acquireDmsCameraLease(navigator.locks),
      getUserMedia: (constraints) =>
        navigator.mediaDevices.getUserMedia(constraints),
      getVideo: () => videoRef.current,
      checkSupport: getWebcamSupportErrorMessage,
      onStatus: setStatus,
      onError: setErrorMsg,
      constraints: {
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: { ideal: "user" } },
        audio: false,
      },
      activeStatus: "auth",
    });
    cameraRef.current = camera;
    return () => {
      camera.dispose();
      cameraRef.current = null;
      stopAlarm();
    };
  }, [stopAlarm]);
  // A route/view can replace the video element while the owned stream is active.
  useEffect(() => { cameraRef.current?.syncVideo(); });
  useEffect(() => {
    if (status !== "idle" && status !== "error") return;
    // Camera loss must invalidate every consumer's previous frame without revoking auth.
    phoneStreamIdRef.current = crypto.randomUUID();
    wsPendingRef.current = false;
    wsPendingSinceRef.current = 0;
    phoneExpectedFrameIdRef.current = 0;
    phoneObservationsRef.current.reset();
    phoneCaptureRef.current = null;
    phoneTrackerRef.current.reset();
    phoneDetectionRef.current = {active:false,prob:0,bbox:null,status:"AWAITING_FRAME",inferenceMs:null,updatedAt:0};
    setPhoneActive(false);
    setPhoneHistory([]);
    setPhoneTelemetry({status:"AWAITING_FRAME",confidence:0,inferenceMs:null,receivedAt:0,sendFps:0,receiveFps:0});
    handEpochRef.current += 1;
    handPendingRef.current = null;
    handClassRef.current = null;
    handClassifierStateRef.current = "awaiting_landmarks";
    handObservationRef.current = {state:"NO_HANDS",hands:[],timestampMs:null,context:null};
    handLandmarksRef.current = [];
    gestureControllerRef.current.reset();
    handMenuRef.current = false;
    setAppMenuOpen(false);
    setHandTelemetry(current => ({...current,state:"NO_HANDS",hands:[],gesture:null,reason:"camera_inactive",durationMs:0}));
    attentionObservationRef.current = {landmarks:[],timestampMs:null};
    landmarksRef.current = [];
    setFaceState({state:"CAMERA_UNAVAILABLE",reason:"camera_inactive"});
    gazeEstimatorRef.current.reset();
    phoneAttentionAnalyzerRef.current.reset();
    gazeRef.current = {valid:false,direction:"UNKNOWN",reason:"camera_inactive"};
    phoneAttentionRef.current = {state:"GAZE_TARGET_UNKNOWN",warning:false,durationSeconds:0};
    setGazeTelemetry(gazeRef.current);
    setPhoneAttention(phoneAttentionRef.current);
    setPhoneAlert(null);
    setDrowsyAlert(null);
    setYawningAlert(null);
    setDistractionAlert(null);
    stopAlarm();
    temporalFeaturesRef.current.reset();
    latestFeaturesRef.current=null;
    temporalSequenceRef.current.reset();
    driverFusionRef.current.reset();
    driverActionRef.current.reset();
    gazeZoneRef.current.reset();
    personalBaselineRef.current.reset();
    driverInsightsRef.current.reset();
    setDriverIntelligence(new DriverStateFusion().update(null));
    setPersonalBaseline(personalBaselineRef.current.snapshot());
  }, [status,stopAlarm]);

  // ── REST API loop: landmark + smoking (giữ 1s) ──────────
  useEffect(() => {
    // Cockpit reuses the browser FaceMesh via compact /api/dms/attention.
    if (status !== "active" || renderCockpit) return;
    let cancelled = false,
      tid;
    const controller = new AbortController();
    async function loop() {
      if (cancelled) return;
      const vid = videoRef.current;
      if (!vid || vid.readyState < 2) {
        if (!cancelled) tid = setTimeout(loop, API_INTERVAL_MS);
        return;
      }
      try {
        setApiLoading(true);
        setApiError("");
        const frames = await captureBurstFrames(vid);
        const image = frames[0] || captureFrame(vid, 0.75);
        if (!image) {
          throw new Error("Không lấy được hình ảnh webcam");
        }

        // Chỉ gọi landmark REST — smoking đã chuyển sang WebSocket
        const res = await fetch(`${API_BASE}/api/landmark/predict_from_frame`, {
          method: "POST",
          signal: controller.signal,
          headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ image }),
        });

        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setApiResult({
            label: "unavailable",
            available: false,
            reason: data?.reason || data?.code || `http_${res.status}`,
            prob: null,
            scores: {},
          });
          setHistory([]);
          throw new Error(data?.error || "API unavailable");
        }
        setApiResult(data);
        setLastUpdated(new Date().toLocaleTimeString());

        // label history
        const scores = data?.scores || {};
        const entries = Object.entries(scores);
        let topLabel = data?.label || "unknown",
          topProb = typeof data?.prob === "number" ? data.prob : 0;
        if (entries.length) {
          const sorted = entries.slice().sort((a, b) => b[1] - a[1]);
          topLabel = topLabel || sorted[0][0];
          if (!topProb || isNaN(topProb)) topProb = sorted[0][1] || 0;
        }
        setHistory((prev) => {
          const n = prev.concat([{ label: topLabel, prob: topProb }]);
          return n.length > HISTORY_SIZE ? n.slice(n.length - HISTORY_SIZE) : n;
        });
      } catch (err) {
        if (!cancelled) {
          setApiError(err.message || "Cannot reach API");
          setApiResult((current) =>
            current?.label === "unavailable"
              ? current
              : {
                  label: "unavailable",
                  available: false,
                  reason: "network_or_inference_error",
                  prob: null,
                  scores: {},
                },
          );
          setHistory([]);
        }
      } finally {
        if (!cancelled) setApiLoading(false);
      }
      if (!cancelled) tid = setTimeout(loop, API_INTERVAL_MS);
    }
    loop();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(tid);
    };
  }, [status,renderCockpit]);

  // Classify the existing browser Hands landmarks; no second backend Hands graph.
  useEffect(() => {
    if (!["auth","locked","active"].includes(status) || !handSettings.tracking) {
      handClassRef.current=null; setHandApiResult(null); return;
    }
    const channel=createVisionRequest({
      context:()=>JSON.stringify(getVisionContext()),
      sample:()=>{const value=handObservationRef.current, vector=handVector(value);
        return vector && value.context===JSON.stringify(getVisionContext()) ? {...value,vector} : null;},
      request:(value,{signal})=>requestIdentityJson(`${API_BASE}/api/hand/predict`,{
        method:"POST",headers:dmsAuthHeaders({"Content-Type":"application/json"}),
        body:JSON.stringify({landmarks:value.vector})},{signal,timeoutMs:1500}),
      onResult:(result,value)=>{
        if(value.epoch!==handEpochRef.current || handObservationRef.current.hands.length!==1)return;
        handClassRef.current=result;handClassifierStateRef.current="ready";setHandApiResult(result);
      },
      onError:()=>{handClassRef.current=null;handClassifierStateRef.current="unavailable";setHandApiResult(null);},
    });
    channel.start(); return ()=>{channel.dispose();handClassRef.current=null;};
  },[status,handSettings.tracking,getVisionContext]);

  const performHandAction=useCallback(action=>{
    if(renderCockpit && action!=="close_menu" && !demoControlsAllowed(productRef.current.prefs,productRef.current.stationaryDemo))return;
    if(action!=="close_menu" && (status!=="active" || !drivingSessionIdRef.current ||
      !handSettingsRef.current.enabled || !handSettingsRef.current.tracking)) return;
    if(action==="open_menu"){handMenuRef.current=true;setAppMenuOpen(true);}
    else if(action==="close_menu"){handMenuRef.current=false;setAppMenuOpen(false);}
    else if(["maps","music","phonecall"].includes(action)){
      const now=performance.now();
      if(handDispatchRef.current!==null && now-handDispatchRef.current<handSettingsRef.current.cooldownMs)return;
      handDispatchRef.current=now;
      setHandApp(action);
      if(!renderCockpit) executeQuickAppAction(action);
    }else return;
    setLastHandAction({action,at:Date.now()});
  },[renderCockpit,status]);
  useEffect(()=>{handActionRef.current=performHandAction;},[performHandAction]);
  useEffect(()=>{
    if(status!=="active" || !handSettings.enabled || !handSettings.tracking || renderCockpit && !demoControlsAllowed(product.prefs,product.stationaryDemo)){
      setHandApp(null);handDispatchRef.current=null;
      handMenuRef.current=false;setAppMenuOpen(false);gestureControllerRef.current.reset();
    }
  },[status,handSettings.enabled,handSettings.tracking,renderCockpit,product.prefs,product.stationaryDemo]);

  const l2csGaze=useL2csGaze({apiBase:API_BASE,status,videoRef,observationRef:attentionObservationRef,
    phoneRef:phoneDetectionRef,phoneObservationsRef,metricsRef:attentionMetricsRef,sessionRef:drivingSessionIdRef,getVisionContext});
  useEffect(()=>{l2csRuntimeRef.current=l2csGaze;},[l2csGaze]);
  const updateGazeSettings=l2csGaze.updateSettings;

  const syncRuntimeProfileToClients = useCallback((snap) => {
    if (!snap || typeof snap !== "object") return;
    runtimeProfileRef.current = snap;
    setRuntimeProfileSnap(snap);
    const models = snap.models || {};
    const schedule = snap.schedule || {};
    const wantGaze = Boolean(models.gaze_v1_onnx);
    const maxFps = Number(schedule.l2cs_max_fps) || 2;
    updateGazeSettings((prev) => ({
      ...prev,
      enabled: wantGaze,
      ...(wantGaze ? { fps: Math.min(prev.fps || maxFps, maxFps) } : {}),
    }));
    const wantHand = Boolean(models.hand_gesture_v1);
    setHandSettings((prev) => (prev.tracking === wantHand ? prev : { ...prev, tracking: wantHand, ...(wantHand ? {} : { enabled: false }) }));
  }, [updateGazeSettings]);

  const refreshRuntimeProfile = useCallback(async () => {
    const res = await requestIdentityJson(
      `${API_BASE}/api/dms/runtime-profile`,
      { headers: dmsAuthHeaders() },
      { timeoutMs: 4000 },
    );
    if (res.ok && res.data) {
      setRuntimeProfileError("");
      runtimeProfileRef.current = res.data;
      setRuntimeProfileSnap(res.data);
      return { ok: true, data: res.data };
    }
    return { ok: false, error: res.data?.error || "Không thể đọc cấu hình AI Runtime." };
  }, []);

  const applyRuntimeProfile = useCallback(async (profileId, overrides = undefined) => {
    setRuntimeProfileError("");
    const body = { profile: profileId, ...(overrides || {}) };
    const res = await requestIdentityJson(
      `${API_BASE}/api/dms/runtime-profile`,
      {
        method: "POST",
        headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      },
      { timeoutMs: 5000 },
    );
    if (res.ok && res.data) {
      syncRuntimeProfileToClients(res.data);
      return { ok: true, data: res.data };
    }
    const errMsg = res.data?.error || res.data?.code || "Không thể áp dụng cấu hình AI Runtime.";
    setRuntimeProfileError(errMsg);
    return { ok: false, error: errMsg, code: res.data?.code };
  }, [syncRuntimeProfileToClients]);

  useEffect(() => {
    if (!renderCockpit) return;
    void refreshRuntimeProfile().then((res) => {
      if (res?.ok && res.data && res.data.active_profile !== "standard") {
        syncRuntimeProfileToClients(res.data);
      }
    });
  }, [renderCockpit, refreshRuntimeProfile, syncRuntimeProfileToClients]);
  useEffect(()=>{
    if(renderCockpit && product.prefs.lowPower){setHandSettings(s=>({...s,tracking:false,enabled:false}));updateGazeSettings(s=>({...s,enabled:false}));}
  },[renderCockpit,product.prefs.lowPower,updateGazeSettings]);
  useEffect(()=>{if(renderCockpit)audioControllerRef.current.configure?.(product.prefs);},[renderCockpit,product.prefs]);

  // ── Smoothed label ──
  let smoothedLabel = apiResult?.label || "unknown";
  if (history.length > 0) {
    const rel = history.filter((h) => h.prob >= MIN_PROB_FOR_LABEL);
    if (rel.length > 0) {
      const cnt = {};
      rel.forEach((h) => {
        cnt[h.label] = (cnt[h.label] || 0) + 1;
      });
      const maj = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
      const rec = rel.slice(-CONSISTENT_FRAMES);
      if (rec.length === CONSISTENT_FRAMES && rec.every((h) => h.label === maj))
        smoothedLabel = maj;
    }
  }
  const currentLabel = smoothedLabel;
  const info = LABEL_MAP[currentLabel] || LABEL_MAP.unknown;
  const isAlert = info.level === "risk" || info.level === "warning";
  const yDeg = Number.isFinite(displayPose.yaw)
    ? displayPose.yaw.toFixed(1)
    : "--";
  const pDeg = Number.isFinite(displayPose.pitch)
    ? displayPose.pitch.toFixed(1)
    : "--";
  const rDeg = Number.isFinite(displayPose.roll)
    ? displayPose.roll.toFixed(1)
    : "--";
  const attentionColor =
    attentionState === "NORMAL"
      ? "#00e578"
      : attentionState === "UNKNOWN"
        ? "#7a8da6"
        : attentionState === "HIGH_RISK"
          ? "#ff1a1a"
          : "#ffc940";
  const perclosText = Number.isFinite(attentionMetrics.perclos)
    ? `${(attentionMetrics.perclos * 100).toFixed(1)}%`
    : "--";
  const marText = Number.isFinite(attentionMetrics.mouth?.mar)
    ? attentionMetrics.mouth.mar.toFixed(3)
    : "--";
  const poseConfidenceText = Number.isFinite(
    attentionMetrics.head_pose?.confidence,
  )
    ? `${(attentionMetrics.head_pose.confidence * 100).toFixed(0)}%`
    : "--";
  const phoneIconActive = status === "active" && phoneActive;
  const smokingIconActive =
    status === "active" && SMOKING_ENABLED && smokingActive;
  const activeIcons = STATUS_ICONS.map((ic) => {
    let active = false;
    if (ic.id === "camera") active = status === "active";
    if (ic.id === "attentive") active = attentionState === "NORMAL";
    if (ic.id === "awake")
      active =
        status === "active" &&
        attentionState !== "DROWSY" &&
        attentionState !== "YAWNING" &&
        attentionState !== "HIGH_RISK";
    if (ic.id === "seatbelt") active = true;
    if (ic.id === "cabin") active = cabinLightsOn || cabinAcOn;
    if (ic.id === "phone") active = phoneIconActive;
    if (ic.id === "smoking") active = smokingIconActive;
    return { ...ic, active };
  });
  const iconCircleBase = {
    width: 56,
    height: 56,
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 22,
    cursor: "pointer",
  };
  const blinkHL = displayEye.blinkDur > 0.15;

  if (renderCockpit)
    return renderCockpit({
      apiBase: API_BASE,
      driverId,
      status,
      error: errorMsg || identityError,
      videoRef,
      observationRef: attentionObservationRef,
      faceState,
      cameraFps,
      audio:{state:audioState,voiceState:audioControllerRef.current.speech.state,test:()=>audioControllerRef.current.unlock(true)},
      faceMeshFps,
      attention: attentionMetrics,
      driverIntelligence,
      analyzeWhatIf:kind=>analyzeCounterfactual(latestFeaturesRef.current,kind),
      personalBaseline,calibratePersonalBaseline,
      attentionError,
      phone: phoneTelemetry,
      gaze: gazeTelemetry,
      l2csGaze,
      getVisionContext,
      phoneAttention,
      phoneIntelligence,
      runtimeProfile: {
        snapshot: runtimeProfileSnap,
        error: runtimeProfileError,
        refresh: refreshRuntimeProfile,
        applyProfile: applyRuntimeProfile,
      },
      vision: { observationRef: attentionObservationRef, metricsRef: attentionMetricsRef,
        phoneRef: phoneDetectionRef, gazeRef, handsRef: handObservationRef },
      calibrateGaze,
      calibrateNeutralHeadPose,
      resetNeutralHeadPose,
      hand: {...handTelemetry,settings:handSettings,updateSettings:setHandSettings,lastAction:lastHandAction,
        app:handApp,closeApp:()=>setHandApp(null),
        menuOpen:appMenuOpen,manualAction:performHandAction,
        reset:()=>{gestureControllerRef.current.reset();handClassRef.current=null;setLastHandAction(null);setHandApp(null);
          handMenuRef.current=false;setAppMenuOpen(false);}},
      wsConnected,
      alerts: {
        drowsy: drowsyAlert,
        yawning: yawningAlert,
        distraction: distractionAlert,
        phone: phoneAlert,
      },
      sessionId: drivingSessionId,
      sessionStartedAt: drivingSessionStartedAt,
      alertCounts: sessionAlertCounts,
      alertSyncError,
      sessionClose: closeStatus,
      retrySessionClose,
      startCamera: startWebcam,
      stopCamera: stopWebcam,
      authorize: handleIdentityUnlock,
      pause: handleIdentityLock,
      onAuthExpired: handleDmsAuthExpired,
      diagnostics: import.meta.env.DEV ? (
        <AiDiagnostics
          inline
          apiBase={API_BASE}
          getSnapshot={(health) =>
            diagnosticSnapshot({
              face: faceState,
              observation: attentionObservationRef.current,
              processedFps: cameraFps || null,
              metrics: attentionMetricsRef.current,
              phone: phoneDetectionRef.current,
              gaze: gazeRef.current,
              phoneAttention: phoneAttentionRef.current,
              socketConnected: wsReadyRef.current,
              modelHealth: health,
              pendingAlerts: alertOutboxRef.current?.pendingCount(),
              nowMs: performance.now(),
            })
          }
        />
      ) : null,
    });

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        background: "#000",
        fontFamily: "'Segoe UI',Arial,sans-serif",
        color: "#ccd8e8",
        display: "flex",
        overflow: "hidden",
        fontSize: 12,
      }}
    >
      {/* ══ LEFT ══ */}
      <div
        style={{
          width: "35%",
          minWidth: 340,
          background: "#000",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          borderRight: "1px solid #0d1e30",
        }}
      >
        <div
          style={{
            flex: "0 0 260px",
            background: "#000",
            position: "relative",
            overflow: "hidden",
          }}
        >
          <Head3D poseRef={poseRef} />
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            background: "#000",
            overflow: "hidden",
            padding: "4px 8px",
            gap: 4,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: 18,
                height: 18,
                borderRadius: 3,
                background: "#1e5fc0",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 10,
                fontWeight: 700,
                color: "#fff",
                flexShrink: 0,
              }}
            >
              i
            </div>
            {["Yaw", "Pitch", "Roll"].map((label, i) => (
              <React.Fragment key={label}>
                <div
                  style={{
                    background: "#0a1828",
                    border: "1px solid #1a3a58",
                    borderRadius: 3,
                    padding: "3px 6px",
                    fontSize: 11,
                    fontFamily: "monospace",
                    color: "#5a8ab0",
                    flex: 1,
                    textAlign: "center",
                  }}
                >
                  {label}
                </div>
                <div
                  style={{
                    background: "#0a1828",
                    border: "1px solid #1a3a58",
                    borderRadius: 3,
                    padding: "3px 6px",
                    fontSize: 11,
                    fontFamily: "monospace",
                    color: "#7ab8d8",
                    flex: 1,
                    textAlign: "center",
                  }}
                >
                  {[yDeg, pDeg, rDeg][i]}°
                </div>
              </React.Fragment>
            ))}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: 3,
              flexShrink: 0,
            }}
          >
            {[
              {
                label: "EAR L / R",
                value:
                  Number.isFinite(attentionMetrics.ear?.left) &&
                  Number.isFinite(attentionMetrics.ear?.right)
                    ? `${attentionMetrics.ear.left.toFixed(3)} / ${attentionMetrics.ear.right.toFixed(3)}`
                    : "-- / --",
              },
              { label: "Eye", value: attentionMetrics.eye_state || "UNKNOWN" },
              ...(EYE_STATE_CNN_CLIENT_ENABLED ? [
                { label: "CNN L / R", value: `${attentionMetrics.eye_cnn?.left?.state || "UNKNOWN"} / ${attentionMetrics.eye_cnn?.right?.state || "UNKNOWN"}` },
                { label: "CNN closed L / R", value: [attentionMetrics.eye_cnn?.left?.closed_probability, attentionMetrics.eye_cnn?.right?.closed_probability].map(p => Number.isFinite(p) ? `${(p * 100).toFixed(0)}%` : "--").join(" / ") },
                { label: "CNN open L / R", value: [attentionMetrics.eye_cnn?.left?.open_probability, attentionMetrics.eye_cnn?.right?.open_probability].map(p => Number.isFinite(p) ? `${(p * 100).toFixed(0)}%` : "--").join(" / ") },
                { label: "CNN latency L / R", value: [attentionMetrics.eye_cnn?.left?.inference_ms, attentionMetrics.eye_cnn?.right?.inference_ms].map(ms => Number.isFinite(ms) ? `${ms.toFixed(1)}ms` : "--").join(" / ") },
                { label: "Hybrid evidence", value: `${attentionMetrics.eye_cnn?.hybrid?.state || "UNKNOWN"} · ${attentionMetrics.eye_cnn?.hybrid?.reason || attentionMetrics.eye_cnn?.reason || "diagnostic"}` },
              ] : []),
              { label: "PERCLOS", value: perclosText },
              {
                label: "Partial close",
                value: `${(attentionMetrics.partial_eye_closure_duration_seconds || 0).toFixed(1)}s`,
              },
              {
                label: "Blink / min",
                value: `${attentionMetrics.blink?.count_last_minute ?? 0}`,
              },
              {
                label: "MAR / Yawn",
                value: `${marText} / ${attentionMetrics.mouth?.state || "UNKNOWN"}`,
              },
              {
                label: "Direction",
                value: attentionMetrics.direction || "UNKNOWN",
              },
              {
                label: "Pose confidence",
                value: `${poseConfidenceText} / ${attentionMetrics.head_pose?.reason || "unknown"}`,
              },
              {
                label: "Distraction",
                value: attentionMetrics.distraction?.state || "UNKNOWN",
              },
              { label: "Attention", value: attentionState },
            ].map(({ label, value }) => (
              <div
                key={label}
                title={attentionError || attentionMetrics.reason || ""}
                style={{
                  minWidth: 0,
                  padding: "3px 4px",
                  borderRadius: 3,
                  border: "1px solid #17324b",
                  background: "#07131f",
                  textAlign: "center",
                }}
              >
                <div style={{ fontSize: 8, color: "#54728d" }}>{label}</div>
                <div
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontFamily: "monospace",
                    fontSize: 10,
                    fontWeight: label === "Attention" ? 700 : 500,
                    color: label === "Attention" ? attentionColor : "#8fc4e8",
                  }}
                >
                  {value}
                </div>
              </div>
            ))}
            {attentionError && (
              <div
                role="status"
                style={{
                  gridColumn: "1 / -1",
                  color: "#ff9a9a",
                  fontSize: 8,
                  textAlign: "center",
                }}
              >
                Attention backend unavailable — state is UNKNOWN
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            {[
              { label: "Pupil dilation", val: `${displayEye.pupilL}%` },
              { label: "Blink rate", val: `${displayEye.blinkRate}` },
            ].map(({ label, val }) => (
              <div
                key={label}
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <span
                  style={{ fontSize: 9, color: "#5a8ab0", textAlign: "center" }}
                >
                  {label}
                </span>
                <div
                  style={{
                    background: "#0a1828",
                    border: "1px solid #1a3a58",
                    borderRadius: 3,
                    padding: "3px 6px",
                    fontSize: 11,
                    fontFamily: "monospace",
                    color: "#7ab8d8",
                    textAlign: "center",
                  }}
                >
                  {val}
                </div>
              </div>
            ))}
            <div
              style={{
                flex: 1.3,
                display: "flex",
                flexDirection: "column",
                gap: 2,
              }}
            >
              <span
                style={{ fontSize: 9, color: "#5a8ab0", textAlign: "center" }}
              >
                Blink duration
              </span>
              <div
                style={{
                  background: blinkHL ? "#1e5fc0" : "#0a1828",
                  border: blinkHL ? "1px solid #3b9eff" : "1px solid #1a3a58",
                  borderRadius: 3,
                  padding: "3px 6px",
                  fontSize: 11,
                  fontFamily: "monospace",
                  color: blinkHL ? "#fff" : "#7ab8d8",
                  textAlign: "center",
                }}
              >
                {typeof displayEye.blinkDur === "number"
                  ? displayEye.blinkDur.toFixed(2)
                  : "0.00"}{" "}
                sec
              </div>
            </div>
            <div
              style={{
                flex: 0.8,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
              }}
            >
              <span style={{ fontSize: 9, color: "#5a8ab0" }}>Glasses</span>
              <div
                style={{
                  background: "#0a1828",
                  border: "1px solid #1a3a58",
                  borderRadius: 3,
                  padding: "2px 6px",
                  fontSize: 18,
                  textAlign: "center",
                }}
              >
                🕶️
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            {["Left_Eye", "Right_Eye"].map((e) => (
              <div
                key={e}
                style={{
                  flex: 1,
                  textAlign: "center",
                  fontSize: 11,
                  color: "#7ab8d8",
                  borderBottom: "1px solid #1a3a58",
                  paddingBottom: 3,
                }}
              >
                <span
                  style={{ textDecoration: "underline", cursor: "pointer" }}
                >
                  {e}
                </span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0, height: 90 }}>
            {["left", "right"].map((side) => (
              <div
                key={side}
                style={{
                  flex: 1,
                  background: "#000",
                  border: "1px solid #0d2a44",
                  borderRadius: 3,
                  overflow: "hidden",
                }}
              >
                <EyeCanvas eyeDataRef={eyeDataRef} side={side} />
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            {[
              [displayEye.lYaw, displayEye.lPitch],
              [displayEye.rYaw, displayEye.rPitch],
            ].map((vals, i) => (
              <div key={i} style={{ flex: 1, display: "flex", gap: 3 }}>
                {["Yaw", "Pitch"].map((lbl, j) => (
                  <div
                    key={lbl}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 1,
                      flex: 1,
                    }}
                  >
                    <span style={{ fontSize: 9, color: "#5a8ab0" }}>{lbl}</span>
                    <div
                      style={{
                        background: "#0a1828",
                        border: "1px solid #1a3a58",
                        borderRadius: 3,
                        padding: "3px 4px",
                        fontSize: 10,
                        fontFamily: "monospace",
                        color: "#7ab8d8",
                        textAlign: "center",
                      }}
                    >
                      {vals[j]}°
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            {[
              [displayEye.lX, displayEye.lY, displayEye.lZ],
              [displayEye.rX, displayEye.rY, displayEye.rZ],
            ].map((vals, i) => (
              <div
                key={i}
                style={{
                  flex: 1,
                  display: "flex",
                  gap: 2,
                  alignItems: "center",
                }}
              >
                {["X", "Y", "Z"].map((lbl, j) => (
                  <React.Fragment key={lbl}>
                    <span
                      style={{ fontSize: 9, color: "#3a6a88", flexShrink: 0 }}
                    >
                      {lbl}
                    </span>
                    <div
                      style={{
                        background: "#0a1828",
                        border: "1px solid #1a3a58",
                        borderRadius: 3,
                        padding: "2px 4px",
                        fontSize: 10,
                        fontFamily: "monospace",
                        color: "#7ab8d8",
                        textAlign: "center",
                        flex: 1,
                      }}
                    >
                      {vals[j]}
                    </div>
                  </React.Fragment>
                ))}
              </div>
            ))}
          </div>
          <div
            style={{
              flex: 1,
              display: "flex",
              gap: 5,
              minHeight: 0,
              overflow: "hidden",
              paddingBottom: 4,
            }}
          >
            {[
              ["left", 2],
              ["right", 0.7],
              ["left", 2],
              ["right", 0.7],
            ].map(([side, flex], i) => (
              <div
                key={i}
                style={{
                  flex,
                  background: "#000",
                  border: "1px solid #0a1e30",
                  borderRadius: 2,
                  overflow: "hidden",
                }}
              >
                <WaveformCanvas
                  earHistoryRef={earHistoryRef}
                  attentionMetricsRef={attentionMetricsRef}
                  side={side}
                  color="#1e90ff"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ══ RIGHT ══ */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          background: "#000",
          overflow: "hidden",
          position: "relative",
        }}
      >
        {/* icons */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 10,
            display: "flex",
            justifyContent: "center",
            gap: 16,
            paddingTop: 10,
            paddingBottom: 8,
            background:
              "linear-gradient(to bottom,rgba(0,0,0,0.6) 0%,transparent 100%)",
            pointerEvents: "none",
          }}
        >
          {activeIcons.map((ic) => (
            <div
              key={ic.id}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 5,
              }}
            >
              <div
                style={{
                  ...iconCircleBase,
                  background: ic.active
                    ? "radial-gradient(circle at 35% 35%,#5ab0ff,#1e70e0)"
                    : "radial-gradient(circle at 35% 35%,#3a5070,#1a2840)",
                  border: ic.active
                    ? "2px solid rgba(100,180,255,0.6)"
                    : "2px solid rgba(40,80,120,0.5)",
                  boxShadow: ic.active
                    ? "0 0 14px rgba(60,150,255,0.5),inset 0 1px 0 rgba(255,255,255,0.2)"
                    : "inset 0 1px 0 rgba(255,255,255,0.05)",
                  filter: ic.active ? "none" : "grayscale(0.6) opacity(0.55)",
                  pointerEvents: "auto",
                  ...(ic.id === "phone" && ic.active
                    ? {
                        background:
                          "radial-gradient(circle at 35% 35%,#ffaa40,#ff6b00)",
                        border: "2px solid rgba(255,160,50,0.8)",
                        boxShadow: "0 0 18px rgba(255,140,0,0.7)",
                      }
                    : {}),
                  ...(ic.id === "smoking" && ic.active
                    ? {
                        background:
                          "radial-gradient(circle at 35% 35%,#ff6060,#cc2020)",
                        border: "2px solid rgba(255,80,40,0.8)",
                        boxShadow: "0 0 18px rgba(255,60,20,0.7)",
                      }
                    : {}),
                  ...(ic.id === "cabin" && cabinLightsOn
                    ? {
                        background:
                          "radial-gradient(circle at 35% 35%,#ffe08a,#d4a017)",
                        border: "2px solid rgba(255,220,120,0.85)",
                        boxShadow: "0 0 20px rgba(255,210,80,0.65)",
                        filter: "none",
                      }
                    : {}),
                  ...(ic.id === "cabin" && cabinAcOn && !cabinLightsOn
                    ? {
                        background:
                          "radial-gradient(circle at 35% 35%,#7ecbff,#2080c0)",
                        border: "2px solid rgba(120,200,255,0.8)",
                        boxShadow: "0 0 16px rgba(80,180,255,0.55)",
                        filter: "none",
                      }
                    : {}),
                }}
              >
                <span style={{ fontSize: 22 }}>{ic.icon}</span>
              </div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: ic.active ? "#fff" : "rgba(160,190,220,0.55)",
                  textShadow: ic.active ? "0 1px 4px rgba(0,0,0,0.8)" : "none",
                }}
              >
                {ic.label}
              </span>
            </div>
          ))}
        </div>

        <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: "scaleX(-1)",
              display: "block",
              filter: "brightness(0.9) contrast(1.05)",
            }}
          />
          {status === "active" && cabinLightsOn && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                zIndex: 22,
                background:
                  "radial-gradient(ellipse 85% 50% at 50% 8%, rgba(255,248,210,0.4) 0%, rgba(255,235,180,0.12) 35%, transparent 65%)",
              }}
            />
          )}
          <VoiceCarAssistant
            enabled={status === "active"}
            requireWake
            onLightChange={setCabinLightsOn}
            onAcChange={setCabinAcOn}
            onYoutubeOpen={() => setYoutubeMockOpen(true)}
            onYoutubeClose={() => setYoutubeMockOpen(false)}
          />
          <OwnerVerifyGate
            enabled={
              status === "auth" || status === "active" || status === "locked"
            }
            carState={
              status === "active"
                ? "active"
                : status === "locked"
                  ? "locked"
                  : "auth"
            }
            videoRef={videoRef}
            driverId={driverId}
            apiBase={API_BASE}
            unlockStreakFrames={ID_AUTH_UNLOCK_FRAMES}
            lockStreakFrames={ID_AUTH_LOCK_INTRUDER_FRAMES}
            verifyIntervalMs={ID_AUTH_RETRY_INTERVAL_MS}
            decisionTimeoutSec={30}
            onAuthExpired={handleDmsAuthExpired}
            onUnlock={handleIdentityUnlock}
            onLock={handleIdentityLock}
            onUpdateIdentity={handleUpdateIdentity}
          />
          {["auth", "active", "locked"].includes(status) && (
            <VisionOverlay
              observationRef={attentionObservationRef}
              metricsRef={attentionMetricsRef}
              phoneRef={phoneDetectionRef}
              gazeRef={gazeRef}
              videoRef={videoRef}
            />
          )}
          {status === "active" && (
            <HandLandmarkOverlay
              handLandmarksRef={handLandmarksRef}
              videoRef={videoRef}
            />
          )}
          {status === "active" && (
            <HandQuickAppsMenu
              open={appMenuOpen}
              onRequestClose={() => setAppMenuOpen(false)}
            />
          )}
          {status === "active" && (
            <PhoneFOMOOverlay
              phoneDetectionRef={phoneDetectionRef}
              videoRef={videoRef}
            />
          )}
          {status === "active" && SMOKING_ENABLED && (
            <SmokingFOMOOverlay
              smokingDetectionRef={smokingDetectionRef}
              landmarksRef={landmarksRef}
              videoRef={videoRef}
            />
          )}

          {import.meta.env.DEV && (
            <AiDiagnostics
              apiBase={API_BASE}
              getSnapshot={(health) =>
                diagnosticSnapshot({
                  face: facePresence({
                    cameraActive: Boolean(videoRef.current?.srcObject),
                    cameraReady:
                      videoRef.current?.readyState >= 2 &&
                      videoRef.current?.videoWidth > 0,
                    modelState: faceModelStateRef.current,
                    observation: attentionObservationRef.current,
                    now: performance.now(),
                  }),
                  observation: attentionObservationRef.current,
                  processedFps: cameraFps || null,
                  metrics: attentionMetricsRef.current,
                  phone: phoneDetectionRef.current,
                  socketConnected: wsReadyRef.current,
                  modelHealth: health,
                  pendingAlerts: alertOutboxRef.current?.pendingCount(),
                  nowMs: performance.now(),
                })
              }
            />
          )}

          {/* HUD */}
          {status === "active" && (
            <div
              style={{
                position: "absolute",
                top: 82,
                left: 14,
                pointerEvents: "none",
                lineHeight: "1.9",
                zIndex: 6,
              }}
            >
              <div style={{ fontSize: 13, color: "#3b9eff", fontWeight: 500 }}>
                AI FPS : {cameraFps > 0 ? cameraFps.toFixed(1) : "--"}
                <span style={{ marginLeft: 12 }} aria-live="polite">
                  Face: {faceState.state}{" "}
                  {faceState.reason ? `(${faceState.reason})` : ""}
                </span>
                {alertSyncError && (
                  <span
                    role="status"
                    style={{ color: "#ffca75", marginLeft: 12 }}
                  >
                    {alertSyncError}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13, color: "#3b9eff", fontWeight: 500 }}>
                Face Track :{" "}
                {attentionMetrics.direction === "UNKNOWN" ? "--" : "LOCKED"}
              </div>
              <div style={{ fontSize: 13, color: "#3b9eff", fontWeight: 500 }}>
                Head Direction : {attentionMetrics.direction || "UNKNOWN"}
              </div>
              <div style={{ fontSize: 13, color: "#3b9eff", fontWeight: 500 }}>
                Eye State : {attentionMetrics.eye_state || "UNKNOWN"}
              </div>
              <div style={{ fontSize: 13, color: "#3b9eff", fontWeight: 500 }}>
                Driver ID : {driverId}
              </div>
              <div
                style={{
                  fontSize: 13,
                  color:
                    identityOwner === true
                      ? "#00e578"
                      : identityOwner === false
                        ? "#ff4560"
                        : "#ffc940",
                  fontWeight: 700,
                }}
              >
                Real Driver :{" "}
                {identityHasRegistered
                  ? identityOwner === true
                    ? "YES"
                    : identityOwner === false
                      ? "NO"
                      : "CHECKING"
                  : "NOT REGISTERED"}
              </div>
              <div style={{ fontSize: 13, color: "#3b9eff", fontWeight: 500 }}>
                Face Match :{" "}
                {typeof identitySimilarity === "number"
                  ? `${(identitySimilarity * 100).toFixed(2)}%`
                  : "--"}{" "}
                ({identitySamples || 0} frames)
              </div>
              <div
                style={{
                  fontSize: 13,
                  color: phoneIconActive ? "#ffaa40" : "#3b9eff",
                  fontWeight: 500,
                }}
              >
                Phone : {wsConnected ? phoneTelemetry.status : "STREAM_ERROR"}
                {phoneTelemetry.confidence > 0
                  ? ` (${(phoneTelemetry.confidence * 100).toFixed(0)}%)`
                  : ""}
                {Number.isFinite(phoneTelemetry.inferenceMs)
                  ? ` · ${phoneTelemetry.inferenceMs.toFixed(0)}ms`
                  : ""}
                {` · TX ${phoneTelemetry.sendFps || 0}/RX ${phoneTelemetry.receiveFps || 0} fps`}
              </div>
              <div style={{ fontSize: 13, color: "#7ee787", fontWeight: 500 }}>
                Hand API :{" "}
                {handApiResult?.label
                  ? `${handApiResult.label} (${((handApiResult.prob || 0) * 100).toFixed(0)}%)`
                  : "--"}
                {appMenuOpen ? " | QuickApps ON" : ""}
              </div>
              {identityError && (
                <div
                  style={{ fontSize: 12, color: "#ff8080", fontWeight: 500 }}
                >
                  Identity: {identityError}
                </div>
              )}
              {phoneError && (
                <div
                  style={{ fontSize: 12, color: "#ff8080", fontWeight: 500 }}
                >
                  {phoneError}
                </div>
              )}
              <div
                style={{
                  pointerEvents: "auto",
                  marginTop: 10,
                  paddingTop: 8,
                  borderTop: "1px solid rgba(60,120,180,0.35)",
                  maxWidth: 280,
                }}
              >
                <div
                  style={{ fontSize: 12, color: "#8ecae6", fontWeight: 600 }}
                >
                  Phiên lái #{drivingSessionId ?? "…"}
                  {drivingSessionStartedAt
                    ? ` · ${drivingSessionStartedAt}`
                    : ""}
                </div>
                <div style={{ fontSize: 11, color: "#a8d8ff", marginTop: 2 }}>
                  Cảnh báo (lần phát hiện): 📱 {sessionAlertCounts.phone} · 🚬{" "}
                  {sessionAlertCounts.smoking} · 😴 {sessionAlertCounts.drowsy}{" "}
                  · 🥱 {sessionAlertCounts.yawning} · 👀{" "}
                  {sessionAlertCounts.distraction}
                </div>
                <button
                  type="button"
                  onClick={() => setSessionLogOpen((o) => !o)}
                  style={{
                    marginTop: 6,
                    fontSize: 11,
                    padding: "4px 10px",
                    borderRadius: 4,
                    border: "1px solid rgba(100,180,255,0.5)",
                    background: "rgba(10,40,70,0.85)",
                    color: "#cfe8ff",
                    cursor: "pointer",
                  }}
                >
                  {sessionLogOpen
                    ? "Ẩn lịch sử phiên"
                    : "Lịch sử phiên (fleet demo)"}
                </button>
                {sessionLogOpen && (
                  <div
                    style={{
                      marginTop: 8,
                      maxHeight: 180,
                      overflow: "auto",
                      fontSize: 10,
                      color: "#9ecfff",
                      fontFamily: "monospace",
                      lineHeight: 1.45,
                      background: "rgba(0,20,40,0.5)",
                      padding: 8,
                      borderRadius: 4,
                    }}
                  >
                    {sessionLogLoading ? (
                      <span>Đang tải…</span>
                    ) : sessionLogItems.length === 0 ? (
                      <span>Chưa có phiên nào.</span>
                    ) : (
                      sessionLogItems.map((s) => (
                        <div key={s.session_id} style={{ marginBottom: 6 }}>
                          #{s.session_id} {s.started_at} → {s.ended_at || "…"} ·{" "}
                          {Object.entries(s.alerts || {})
                            .map(([k, v]) => `${k}:${v}`)
                            .join(" ")}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
              {SMOKING_ENABLED && (
                <div
                  style={{
                    fontSize: 13,
                    color: smokingIconActive ? "#ff6040" : "#3b9eff",
                    fontWeight: 500,
                  }}
                >
                  Smoking :{" "}
                  {smokingIconActive
                    ? `⚠ YES (${smokingSecRef.current.toFixed(0)}s)`
                    : smokingError
                      ? "UNAVAILABLE"
                      : smokingResult
                        ? `${smokingResult.label === "smoking" ? "CHECKING" : "NO"}${
                            typeof smokingResult.prob === "number"
                              ? ` (${(smokingResult.prob * 100).toFixed(0)}%)`
                              : ""
                          }`
                        : "ANALYZING"}
                </div>
              )}
              {!SMOKING_ENABLED && (
                <div role="status" style={{ fontSize: 12, color: "#b8c3d6" }}>
                  Smoking: unavailable (cần model ảnh nhìn thấy thuốc/khói)
                </div>
              )}
              {SMOKING_ENABLED && smokingError && (
                <div
                  style={{ fontSize: 12, color: "#ff8080", fontWeight: 500 }}
                >
                  Smoking unavailable: {smokingError}
                </div>
              )}
            </div>
          )}

          {status === "active" && identityHasRegistered && (
            <div
              style={{
                position: "absolute",
                top: 88,
                right: 18,
                zIndex: 9,
                pointerEvents: "none",
                padding: "8px 14px",
                borderRadius: 8,
                border: `1px solid ${identityOwner === true ? "rgba(0,229,120,0.6)" : identityOwner === false ? "rgba(255,69,96,0.7)" : "rgba(255,201,64,0.7)"}`,
                background:
                  identityOwner === true
                    ? "rgba(0,40,20,0.65)"
                    : identityOwner === false
                      ? "rgba(60,0,10,0.68)"
                      : "rgba(45,35,0,0.62)",
                color:
                  identityOwner === true
                    ? "#00e578"
                    : identityOwner === false
                      ? "#ff4560"
                      : "#ffc940",
                fontWeight: 700,
                letterSpacing: "0.08em",
                fontSize: 12,
              }}
            >
              {identityOwner === true
                ? "✓ OWNER VERIFIED"
                : identityOwner === false
                  ? "✕ INTRUDER DETECTED"
                  : "… VERIFYING OWNER"}
            </div>
          )}

          {distractionAlert !== null &&
            status === "active" &&
            drowsyAlert === null &&
            yawningAlert === null && (
              <div
                role="alert"
                style={{
                  position: "absolute",
                  top: 88,
                  left: "50%",
                  transform: "translateX(-50%)",
                  zIndex: 17,
                  minWidth: 260,
                  padding: "10px 18px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,185,40,0.85)",
                  background: "rgba(45,28,0,0.9)",
                  color: "#ffd166",
                  textAlign: "center",
                  boxShadow: "0 0 18px rgba(255,170,30,0.28)",
                }}
              >
                <div style={{ fontWeight: 800, letterSpacing: "0.08em" }}>
                  DRIVER ATTENTION: {attentionMetrics.direction}
                </div>
                <div style={{ marginTop: 2, fontSize: 11, color: "#ffe4a3" }}>
                  Sustained off-road head pose {distractionAlert.toFixed(1)}s
                </div>
              </div>
            )}

          {/* Sustained-yawn warning from backend MAR + temporal tracker. */}
          {yawningAlert !== null &&
            status === "active" &&
            drowsyAlert === null && (
              <div
                role="alert"
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 19,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(18,12,0,0.72)",
                  border: "5px solid #ffb000",
                  boxShadow: "inset 0 0 80px rgba(255,176,0,0.25)",
                  animation: "drowsyBg 0.7s ease-in-out infinite alternate",
                  pointerEvents: "none",
                }}
              >
                <div style={{ fontSize: 72, marginBottom: 10 }}>🥱</div>
                <div
                  style={{
                    color: "#ffc940",
                    fontSize: 30,
                    fontWeight: 900,
                    letterSpacing: "0.1em",
                    textShadow: "0 0 22px rgba(255,176,0,0.9)",
                  }}
                >
                  ⚠ YAWNING DETECTED
                </div>
                <div
                  style={{
                    color: "#ffe4a3",
                    marginTop: 10,
                    fontSize: 14,
                    fontWeight: 700,
                  }}
                >
                  Miệng mở bất thường liên tục {yawningAlert.toFixed(1)}s · MAR{" "}
                  {marText}
                </div>
              </div>
            )}

          {/* Drowsy alert */}
          {drowsyAlert !== null && status === "active" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 20,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                background: "rgba(0,0,0,0.75)",
                animation: "drowsyBg 0.5s ease-in-out infinite alternate",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  border: "5px solid #ff1a1a",
                  animation: "alarmBorder 0.4s ease-in-out infinite",
                  pointerEvents: "none",
                }}
              />
              {[
                { top: 0, left: 0 },
                { top: 0, right: 0 },
                { bottom: 0, left: 0 },
                { bottom: 0, right: 0 },
              ].map((pos, i) =>
                React.createElement("div", {
                  key: i,
                  style: {
                    position: "absolute",
                    width: 40,
                    height: 40,
                    background: "rgba(255,30,30,0.35)",
                    animation: "cornerFlash 0.4s ease-in-out infinite",
                    animationDelay: i * 0.1 + "s",
                    pointerEvents: "none",
                    ...pos,
                  },
                }),
              )}
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  marginBottom: 16,
                  pointerEvents: "none",
                }}
              >
                {[
                  {
                    icon: "🔊",
                    text: "ÂM THANH BẬT",
                    bg: "rgba(255,50,50,0.2)",
                    border: "rgba(255,80,80,0.6)",
                    color: "#ff8080",
                    delay: "0s",
                  },
                  {
                    icon: "📳",
                    text: "RUNG",
                    bg: "rgba(255,140,0,0.18)",
                    border: "rgba(255,160,0,0.5)",
                    color: "#ffaa40",
                    delay: "0.45s",
                  },
                ].map((b) => (
                  <div
                    key={b.text}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      background: b.bg,
                      border: `1px solid ${b.border}`,
                      borderRadius: 20,
                      padding: "4px 14px",
                      animation: "badgePulse 0.9s ease-in-out infinite",
                      animationDelay: b.delay,
                    }}
                  >
                    <span style={{ fontSize: 16 }}>{b.icon}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: b.color,
                        letterSpacing: "0.08em",
                      }}
                    >
                      {b.text}
                    </span>
                  </div>
                ))}
              </div>
              <div
                style={{
                  fontSize: 72,
                  marginBottom: 12,
                  animation: "iconBounce 0.7s ease-in-out infinite",
                  filter: "drop-shadow(0 0 24px rgba(255,40,40,0.95))",
                  pointerEvents: "none",
                }}
              >
                😴
              </div>
              <div
                style={{
                  fontSize: 30,
                  fontWeight: 900,
                  color: "#ff1a1a",
                  letterSpacing: "0.1em",
                  textShadow: "0 0 24px rgba(255,20,20,0.95)",
                  animation: "textFlash 0.5s ease-in-out infinite",
                  marginBottom: 6,
                  pointerEvents: "none",
                }}
              >
                ⚠ CẢNH BÁO BUỒN NGỦ
              </div>
              <div
                style={{
                  fontSize: 14,
                  color: "#ffcc00",
                  fontWeight: 600,
                  letterSpacing: "0.06em",
                  marginBottom: 20,
                  pointerEvents: "none",
                }}
              >
                Mắt nhắm kéo dài hoặc PERCLOS cao — Hãy dừng xe và nghỉ ngơi!
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  marginBottom: 16,
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    background: "rgba(0,0,0,0.5)",
                    border: "1px solid rgba(255,50,50,0.6)",
                    borderRadius: 8,
                    padding: "6px 20px",
                  }}
                >
                  <span
                    style={{
                      fontSize: 9,
                      color: "#ff8080",
                      letterSpacing: "0.14em",
                      marginBottom: 2,
                    }}
                  >
                    MẮT NHẮM / LIM DIM
                  </span>
                  <span
                    style={{
                      fontSize: 34,
                      fontFamily: "monospace",
                      fontWeight: 700,
                      color: "#ff3030",
                      lineHeight: 1,
                    }}
                  >
                    {drowsyAlert.toFixed(1)}
                    <span style={{ fontSize: 16, color: "#ff6060" }}>s</span>
                  </span>
                </div>
              </div>
              <div
                style={{
                  width: "55%",
                  marginBottom: 20,
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: 4,
                  }}
                >
                  <span style={{ fontSize: 9, color: "#ff6060" }}>
                    NGƯỠNG BACKEND
                  </span>
                  <span
                    style={{ fontSize: 9, color: "#ff2020", fontWeight: 700 }}
                  >
                    TIẾN ĐỘ NHẮM MẮT / LIM DIM
                  </span>
                  <span style={{ fontSize: 9, color: "#ff6060" }}>
                    {Math.min(drowsyAlert, 10).toFixed(0)}s
                  </span>
                </div>
                <div
                  style={{
                    width: "100%",
                    height: 8,
                    background: "rgba(255,255,255,0.08)",
                    borderRadius: 4,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width:
                        drowsinessEvidence(attentionMetrics).progressPercent +
                        "%",
                      background: "linear-gradient(90deg,#ff6600,#ff0000)",
                      borderRadius: 4,
                      transition: "width 0.25s linear",
                    }}
                  />
                </div>
              </div>
              <button
                onClick={() => {
                  stopAlarm();
                  setDrowsyAlert(null);
                  eyesClosedSecRef.current = 0;
                  drowsyMutedUntilRef.current = Date.now() + 5000;
                }}
                style={{
                  padding: "8px 28px",
                  background: "rgba(255,255,255,0.12)",
                  border: "2px solid rgba(255,255,255,0.4)",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: "0.12em",
                  cursor: "pointer",
                }}
              >
                ✕ BỎ QUA CẢNH BÁO
              </button>
            </div>
          )}

          {/* ── SMOKING ALERT ── */}
          {SMOKING_ENABLED &&
            smokingAlert !== null &&
            status === "active" &&
            drowsyAlert === null &&
            yawningAlert === null &&
            phoneAlert === null && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 18,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(0,0,0,0.72)",
                  animation: "smokingBg 0.6s ease-in-out infinite alternate",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    border: "5px solid #ff3a00",
                    animation: "smokingBorder 0.45s ease-in-out infinite",
                    pointerEvents: "none",
                  }}
                />
                {[
                  { top: 0, left: 0 },
                  { top: 0, right: 0 },
                  { bottom: 0, left: 0 },
                  { bottom: 0, right: 0 },
                ].map((pos, i) =>
                  React.createElement("div", {
                    key: i,
                    style: {
                      position: "absolute",
                      width: 44,
                      height: 44,
                      background: "rgba(255,60,0,0.28)",
                      animation: "cornerFlash 0.45s ease-in-out infinite",
                      animationDelay: i * 0.1 + "s",
                      pointerEvents: "none",
                      ...pos,
                    },
                  }),
                )}
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    marginBottom: 18,
                    pointerEvents: "none",
                  }}
                >
                  {[
                    {
                      icon: "🔊",
                      text: "ÂM THANH BẬT",
                      bg: "rgba(255,60,0,0.18)",
                      border: "rgba(255,80,20,0.6)",
                      color: "#ff7040",
                      delay: "0s",
                    },
                    {
                      icon: "📳",
                      text: "RUNG",
                      bg: "rgba(200,60,0,0.15)",
                      border: "rgba(220,80,0,0.5)",
                      color: "#ff6030",
                      delay: "0.4s",
                    },
                  ].map((b) => (
                    <div
                      key={b.text}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        background: b.bg,
                        border: `1px solid ${b.border}`,
                        borderRadius: 20,
                        padding: "4px 14px",
                        animation: "badgePulse 0.9s ease-in-out infinite",
                        animationDelay: b.delay,
                      }}
                    >
                      <span style={{ fontSize: 16 }}>{b.icon}</span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: b.color,
                          letterSpacing: "0.08em",
                        }}
                      >
                        {b.text}
                      </span>
                    </div>
                  ))}
                </div>
                <div
                  style={{
                    fontSize: 72,
                    marginBottom: 12,
                    animation: "iconBounce 0.7s ease-in-out infinite",
                    filter: "drop-shadow(0 0 28px rgba(255,60,0,0.95))",
                    pointerEvents: "none",
                  }}
                >
                  🚬
                </div>
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 900,
                    color: "#ff4500",
                    letterSpacing: "0.1em",
                    textShadow: "0 0 24px rgba(255,60,0,0.95)",
                    animation: "textFlash 0.5s ease-in-out infinite",
                    marginBottom: 6,
                    pointerEvents: "none",
                  }}
                >
                  ⚠ CẢNH BÁO HÚT THUỐC
                </div>
                <div
                  style={{
                    fontSize: 14,
                    color: "#ffcc00",
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    marginBottom: 22,
                    pointerEvents: "none",
                  }}
                >
                  Tài xế đang hút thuốc khi lái xe — Nguy hiểm!
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    marginBottom: 18,
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      background: "rgba(0,0,0,0.5)",
                      border: "1px solid rgba(255,60,0,0.6)",
                      borderRadius: 8,
                      padding: "6px 24px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 9,
                        color: "#ff7040",
                        letterSpacing: "0.14em",
                        marginBottom: 2,
                      }}
                    >
                      THỜI GIAN HÚT THUỐC
                    </span>
                    <span
                      style={{
                        fontSize: 34,
                        fontFamily: "monospace",
                        fontWeight: 700,
                        color: "#ff4500",
                        lineHeight: 1,
                      }}
                    >
                      {smokingAlert.toFixed(1)}
                      <span style={{ fontSize: 16, color: "#ff7040" }}>s</span>
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    width: "55%",
                    marginBottom: 22,
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontSize: 9, color: "#ff7040" }}>4s</span>
                    <span
                      style={{ fontSize: 9, color: "#ff4500", fontWeight: 700 }}
                    >
                      MỨC ĐỘ NGUY HIỂM
                    </span>
                    <span style={{ fontSize: 9, color: "#ff7040" }}>
                      {Math.min(smokingAlert, 30).toFixed(0)}s
                    </span>
                  </div>
                  <div
                    style={{
                      width: "100%",
                      height: 8,
                      background: "rgba(255,255,255,0.08)",
                      borderRadius: 4,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width:
                          Math.min(100, ((smokingAlert - 4) / 26) * 100) + "%",
                        background: "linear-gradient(90deg,#ff6000,#cc2200)",
                        borderRadius: 4,
                        transition: "width 0.25s linear",
                      }}
                    />
                  </div>
                </div>
                <button
                  onClick={() => {
                    stopAlarm();
                    setSmokingAlert(null);
                    smokingSinceRef.current = null;
                    smokingSecRef.current = 0;
                  }}
                  style={{
                    padding: "8px 28px",
                    background: "rgba(255,255,255,0.1)",
                    border: "2px solid rgba(255,255,255,0.4)",
                    borderRadius: 6,
                    color: "#fff",
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: "0.12em",
                    cursor: "pointer",
                  }}
                >
                  ✕ BỎ QUA CẢNH BÁO
                </button>
              </div>
            )}

          {/* ── PHONE ALERT ── */}
          {phoneAlert !== null &&
            status === "active" &&
            drowsyAlert === null &&
            yawningAlert === null && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 19,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(0,0,0,0.72)",
                  animation: "phoneBg 0.6s ease-in-out infinite alternate",
                }}
              >
                {/* border nhấp nháy màu cam */}
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    border: "5px solid #ff8c00",
                    animation: "phoneAlarmBorder 0.45s ease-in-out infinite",
                    pointerEvents: "none",
                  }}
                />
                {/* góc flash */}
                {[
                  { top: 0, left: 0 },
                  { top: 0, right: 0 },
                  { bottom: 0, left: 0 },
                  { bottom: 0, right: 0 },
                ].map((pos, i) =>
                  React.createElement("div", {
                    key: i,
                    style: {
                      position: "absolute",
                      width: 44,
                      height: 44,
                      background: "rgba(255,140,0,0.3)",
                      animation: "cornerFlash 0.45s ease-in-out infinite",
                      animationDelay: i * 0.1 + "s",
                      pointerEvents: "none",
                      ...pos,
                    },
                  }),
                )}
                {/* badges */}
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    marginBottom: 18,
                    pointerEvents: "none",
                  }}
                >
                  {[
                    {
                      icon: "🔊",
                      text: "ÂM THANH BẬT",
                      bg: "rgba(255,140,0,0.18)",
                      border: "rgba(255,160,0,0.6)",
                      color: "#ffaa40",
                      delay: "0s",
                    },
                    {
                      icon: "📳",
                      text: "RUNG",
                      bg: "rgba(255,100,0,0.15)",
                      border: "rgba(255,120,0,0.5)",
                      color: "#ff8c40",
                      delay: "0.4s",
                    },
                  ].map((b) => (
                    <div
                      key={b.text}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        background: b.bg,
                        border: `1px solid ${b.border}`,
                        borderRadius: 20,
                        padding: "4px 14px",
                        animation: "badgePulse 0.9s ease-in-out infinite",
                        animationDelay: b.delay,
                      }}
                    >
                      <span style={{ fontSize: 16 }}>{b.icon}</span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: b.color,
                          letterSpacing: "0.08em",
                        }}
                      >
                        {b.text}
                      </span>
                    </div>
                  ))}
                </div>
                {/* icon */}
                <div
                  style={{
                    fontSize: 72,
                    marginBottom: 12,
                    animation: "iconBounce 0.7s ease-in-out infinite",
                    filter: "drop-shadow(0 0 28px rgba(255,140,0,0.95))",
                    pointerEvents: "none",
                  }}
                >
                  📱
                </div>
                {/* tiêu đề */}
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 900,
                    color: "#ff8c00",
                    letterSpacing: "0.1em",
                    textShadow: "0 0 24px rgba(255,140,0,0.95)",
                    animation: "textFlash 0.5s ease-in-out infinite",
                    marginBottom: 6,
                    pointerEvents: "none",
                  }}
                >
                  ⚠ CẢNH BÁO DÙNG ĐIỆN THOẠI
                </div>
                <div
                  style={{
                    fontSize: 14,
                    color: "#ffcc00",
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    marginBottom: 22,
                    pointerEvents: "none",
                  }}
                >
                  Tài xế đang sử dụng điện thoại — Tập trung vào lái xe!
                </div>
                {/* timer box */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    marginBottom: 18,
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      background: "rgba(0,0,0,0.5)",
                      border: "1px solid rgba(255,140,0,0.6)",
                      borderRadius: 8,
                      padding: "6px 24px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 9,
                        color: "#ffaa40",
                        letterSpacing: "0.14em",
                        marginBottom: 2,
                      }}
                    >
                      THỜI GIAN DÙNG PHONE
                    </span>
                    <span
                      style={{
                        fontSize: 34,
                        fontFamily: "monospace",
                        fontWeight: 700,
                        color: "#ff8c00",
                        lineHeight: 1,
                      }}
                    >
                      {phoneAlert.toFixed(1)}
                      <span style={{ fontSize: 16, color: "#ffaa40" }}>s</span>
                    </span>
                  </div>
                </div>
                {/* progress bar */}
                <div
                  style={{
                    width: "55%",
                    marginBottom: 22,
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontSize: 9, color: "#ffaa40" }}>3s</span>
                    <span
                      style={{ fontSize: 9, color: "#ff8c00", fontWeight: 700 }}
                    >
                      MỨC ĐỘ NGUY HIỂM
                    </span>
                    <span style={{ fontSize: 9, color: "#ffaa40" }}>
                      {Math.min(phoneAlert, 30).toFixed(0)}s
                    </span>
                  </div>
                  <div
                    style={{
                      width: "100%",
                      height: 8,
                      background: "rgba(255,255,255,0.08)",
                      borderRadius: 4,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width:
                          Math.min(100, ((phoneAlert - 3) / 27) * 100) + "%",
                        background: "linear-gradient(90deg,#ff8c00,#ff4500)",
                        borderRadius: 4,
                        transition: "width 0.25s linear",
                      }}
                    />
                  </div>
                </div>
                {/* nút bỏ qua */}
                <button
                  onClick={() => {
                    stopAlarm();
                    setPhoneAlert(null);
                    phoneAttentionAnalyzerRef.current.reset();
                  }}
                  style={{
                    padding: "8px 28px",
                    background: "rgba(255,255,255,0.1)",
                    border: "2px solid rgba(255,255,255,0.4)",
                    borderRadius: 6,
                    color: "#fff",
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: "0.12em",
                    cursor: "pointer",
                  }}
                >
                  ✕ BỎ QUA CẢNH BÁO
                </button>
              </div>
            )}

          {isAlert && status === "active" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                border: "3px solid " + info.color,
                animation: "borderPulse 1.2s ease-in-out infinite",
                zIndex: 6,
              }}
            />
          )}

          {status === "active" && (
            <div
              style={{
                position: "absolute",
                bottom: 10,
                left: 14,
                display: "flex",
                alignItems: "center",
                gap: 8,
                pointerEvents: "none",
                zIndex: 6,
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: info.color,
                  animation: "glow 1.5s ease-in-out infinite",
                }}
              />
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: info.color,
                  letterSpacing: "0.1em",
                }}
              >
                {info.vi}
              </span>
              {apiResult?.prob != null && (
                <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>
                  {(apiResult.prob * 100).toFixed(1)}%
                </span>
              )}
              {apiLoading && (
                <span style={{ fontSize: 10, color: "#ffc940" }}>⟳</span>
              )}
              {apiError && (
                <span style={{ fontSize: 10, color: "#ff4560" }}>⚠ API</span>
              )}
            </div>
          )}
          {status === "active" && (
            <div
              style={{
                position: "absolute",
                bottom: 10,
                right: 14,
                fontSize: 11,
                color: "rgba(100,150,200,0.5)",
                pointerEvents: "none",
                zIndex: 6,
              }}
            >
              {time.toLocaleTimeString("en-US", { hour12: false })}
            </div>
          )}

          {status === "loading" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(0,0,0,0.85)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 16,
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  color: "#3b9eff",
                  letterSpacing: "0.2em",
                  animation: "blink 1s infinite",
                }}
              >
                INITIALIZING CAMERA...
              </div>
              <div
                style={{
                  width: 200,
                  height: 2,
                  background: "rgba(60,150,255,0.12)",
                  borderRadius: 2,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    background: "#3b9eff",
                    animation: "loadBar 1.5s infinite",
                    width: "40%",
                  }}
                />
              </div>
            </div>
          )}
          {status === "error" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(0,0,0,0.9)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  fontSize: 13,
                  color: "#ff4560",
                  letterSpacing: "0.1em",
                }}
              >
                ⚠ Camera Error
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: "#4a7a9a",
                  maxWidth: 280,
                  textAlign: "center",
                  lineHeight: "1.6",
                }}
              >
                {errorMsg}
              </div>
              <button
                onClick={startWebcam}
                style={{
                  padding: "6px 20px",
                  background: "rgba(60,150,255,0.1)",
                  border: "1px solid rgba(60,150,255,0.4)",
                  color: "#3b9eff",
                  fontSize: 11,
                  cursor: "pointer",
                  borderRadius: 4,
                }}
              >
                Retry
              </button>
            </div>
          )}
          {status === "auth" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(0,0,0,0.82)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 14,
                zIndex: 30,
                padding: 20,
                textAlign: "center",
              }}
            >
              <div
                style={{
                  fontSize: 13,
                  color: "#ffc940",
                  letterSpacing: "0.15em",
                  fontWeight: 800,
                }}
              >
                CAR AUTH REQUIRED
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: "#9bd3ff",
                  maxWidth: 420,
                  lineHeight: 1.6,
                }}
              >
                Đang xác thực chủ xe bằng khuôn mặt cho <b>{driverId}</b>.
                <br />
                Nếu không phải chủ xe, hệ thống sẽ khóa về trạng thái chờ.
              </div>
              {identityError && (
                <div
                  style={{ fontSize: 12, color: "#ff8080", fontWeight: 700 }}
                >
                  {identityError}
                </div>
              )}
              <div style={{ fontSize: 10, color: "#7ab8d8" }}>
                {typeof identitySimilarity === "number"
                  ? `MATCH: ${(identitySimilarity * 100).toFixed(2)}%`
                  : "MATCH: --"}
              </div>
              <div
                style={{
                  width: 240,
                  height: 2,
                  background: "rgba(60,150,255,0.12)",
                  borderRadius: 2,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    background: "#3b9eff",
                    animation: "loadBar 1.5s infinite",
                    width: "40%",
                  }}
                />
              </div>
            </div>
          )}
          {status === "locked" && identityLockCause === "owner_reject" && (
            <TelegramOwnerRejectOverlay
              driverId={driverId}
              detail={identityError}
              timestamp={identityRejectLockedAt}
            />
          )}
          {status === "locked" && identityLockCause !== "owner_reject" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(0,0,0,0.88)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 14,
                zIndex: 35,
                padding: 20,
                textAlign: "center",
              }}
            >
              <div
                style={{
                  fontSize: 13,
                  color: "#ff4560",
                  letterSpacing: "0.15em",
                  fontWeight: 800,
                }}
              >
                {identityLockCause === "owner_timeout"
                  ? "ENGINE OFF - CHỦ XE KHÔNG PHẢN HỒI"
                  : "ENGINE OFF - UNAUTHORIZED DRIVER"}
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: "#ffd0d0",
                  maxWidth: 460,
                  lineHeight: 1.6,
                }}
              >
                {identityLockCause === "owner_timeout" ? (
                  <>
                    Hết thời gian chờ phản hồi trên Telegram.
                    <br />
                    Xe đang tắt máy / khóa điều khiển.
                  </>
                ) : (
                  <>
                    Xe hiện đang tắt máy vì bạn không phải chính chủ.
                    <br />
                    Hệ thống đã gửi yêu cầu xác nhận qua Telegram của chủ xe.
                  </>
                )}
              </div>
              {identityError && (
                <div
                  style={{ fontSize: 12, color: "#ff8080", fontWeight: 700 }}
                >
                  {identityError}
                </div>
              )}
            </div>
          )}
          {status === "idle" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "#000",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 16,
              }}
            >
              <div style={{ fontSize: 40, opacity: 0.08 }}>📷</div>
              <div
                style={{
                  fontSize: 11,
                  color: "#2a4a68",
                  letterSpacing: "0.18em",
                }}
              >
                CAMERA STANDBY
              </div>
              <button
                onClick={startWebcam}
                style={{
                  padding: "7px 24px",
                  background: "rgba(60,150,255,0.08)",
                  border: "1px solid rgba(60,150,255,0.3)",
                  color: "#3b9eff",
                  fontSize: 11,
                  cursor: "pointer",
                  borderRadius: 4,
                }}
              >
                Activate Camera
              </button>
            </div>
          )}
          <DriverAuthenticatedWelcome
            profile={authWelcomeProfile}
            durationMs={5000}
            onDismiss={dismissAuthWelcome}
          />
        </div>

        {/* bottom bar */}
        <div
          style={{
            flexShrink: 0,
            height: 32,
            background: "#030810",
            borderTop: "1px solid #0d1e30",
            display: "flex",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 14px",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: 14,
              fontSize: 9,
              color: "#2a4a68",
              letterSpacing: "0.08em",
              alignItems: "center",
            }}
          >
            <span>
              ●{" "}
              {status === "active"
                ? "REC ACTIVE"
                : status === "auth"
                  ? "AUTH"
                  : status === "locked"
                    ? "ENGINE OFF"
                    : "STANDBY"}
            </span>
            <span style={{ opacity: 0.3 }}>|</span>
            <span>{frameCount} frames</span>
            {lastUpdated && <span>| Last: {lastUpdated}</span>}
            <span style={{ color: wsConnected ? "#00e578" : "#ff4560" }}>
              {wsConnected ? "● WS" : "○ WS"}
            </span>
            <span
              style={{
                color:
                  identityOwner === true
                    ? "#00e578"
                    : identityOwner === false
                      ? "#ff4560"
                      : "#ffc940",
              }}
            >
              ID:
              {identityHasRegistered
                ? identityOwner === true
                  ? "OWNER"
                  : identityOwner === false
                    ? "INTRUDER"
                    : "CHECK"
                : "NO_REG"}
            </span>
            {apiError && (
              <span style={{ color: "#ff4560" }}>
                ⚠ {apiError.slice(0, 28)}
              </span>
            )}
            {identityError && (
              <span style={{ color: "#ff4560" }}>
                ⚠ ID {identityError.slice(0, 24)}
              </span>
            )}
          </div>
          <div>
            {status === "active" || status === "auth" || status === "locked" ? (
              <button
                onClick={stopWebcam}
                style={{
                  padding: "2px 14px",
                  background: "rgba(255,69,96,0.07)",
                  border: "1px solid rgba(255,69,96,0.3)",
                  color: "#ff4560",
                  fontSize: 9,
                  cursor: "pointer",
                  borderRadius: 3,
                }}
              >
                ■ Stop
              </button>
            ) : (
              <button
                onClick={startWebcam}
                disabled={status === "loading"}
                style={{
                  padding: "2px 14px",
                  background: "rgba(60,200,100,0.07)",
                  border: "1px solid rgba(60,200,100,0.3)",
                  color: "#00e578",
                  fontSize: 9,
                  cursor: "pointer",
                  borderRadius: 3,
                  opacity: status === "loading" ? 0.5 : 1,
                }}
              >
                ▶ Start
              </button>
            )}

            {!identityHasRegistered && (
              <button
                type="button"
                onClick={() => navigate("/test5")}
                style={{
                  marginLeft: 10,
                  padding: "2px 14px",
                  background: "rgba(0,245,160,0.07)",
                  border: "1px solid rgba(0,245,160,0.35)",
                  color: "#00ffa0",
                  fontSize: 9,
                  cursor: "pointer",
                  borderRadius: 3,
                }}
              >
                Register Face (/test5)
              </button>
            )}
          </div>
        </div>
      </div>

      <FakeYouTubeLayout
        open={youtubeMockOpen}
        onClose={() => setYoutubeMockOpen(false)}
      />

      <style>{`
        @keyframes borderPulse{0%,100%{opacity:0.9}50%{opacity:0.15}}
        @keyframes alarmBorder{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(255,30,30,0)}50%{opacity:0.3;box-shadow:inset 0 0 40px rgba(255,30,30,0.4)}}
        @keyframes phoneAlarmBorder{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(255,140,0,0)}50%{opacity:0.3;box-shadow:inset 0 0 40px rgba(255,140,0,0.45)}}
        @keyframes phoneBg{0%{background:rgba(0,0,0,0.72)}100%{background:rgba(60,25,0,0.82)}}
        @keyframes smokingBorder{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(255,60,0,0)}50%{opacity:0.3;box-shadow:inset 0 0 40px rgba(255,60,0,0.45)}}
        @keyframes smokingBg{0%{background:rgba(0,0,0,0.72)}100%{background:rgba(50,10,0,0.85)}}
        @keyframes smokingBorder{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(255,60,0,0)}50%{opacity:0.3;box-shadow:inset 0 0 40px rgba(255,60,0,0.45)}}
        @keyframes smokingBg{0%{background:rgba(0,0,0,0.72)}100%{background:rgba(50,15,0,0.82)}}
        @keyframes glow{0%,100%{opacity:1}50%{opacity:0.35}}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.2}}
        @keyframes loadBar{0%{transform:translateX(-100%)}100%{transform:translateX(350%)}}
        @keyframes drowsyBg{0%{background:rgba(0,0,0,0.75)}100%{background:rgba(90,0,0,0.85)}}
        @keyframes iconBounce{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-8px) scale(1.1)}}
        @keyframes textFlash{0%,100%{opacity:1;letter-spacing:0.1em}50%{opacity:0.75;letter-spacing:0.15em}}
        @keyframes badgePulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.05);opacity:0.8}}
        @keyframes cornerFlash{0%,100%{opacity:0.35}50%{opacity:0.8}}
        *{box-sizing:border-box}
        ::-webkit-scrollbar{width:3px}
        ::-webkit-scrollbar-track{background:#000}
        ::-webkit-scrollbar-thumb{background:#1a3a50;border-radius:2px}
      `}</style>
    </div>
  );
}
