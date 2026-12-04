import { translate } from "./productMessages.js";

const signalMessages = {
  PROLONGED_EYE_CLOSURE: "closure",
  SUSTAINED_PARTIAL_CLOSURE: "partial",
  HIGH_PERCLOS: "perclos",
  YAWNING: "yawn",
  DISTRACTED: "headAway",
  OBSERVATION_UNAVAILABLE: "observationUnavailable",
  IDENTITY_UNVERIFIED: "identityUnverified",
  PHONE_DISTRACTION: "phone",
};

export function alertSignalMessage(type) {
  return Object.hasOwn(signalMessages, type) ? signalMessages[type] : "unknown";
}

export function cockpitLifecycle(status, flow, sessionId) {
  if (status === "idle") return flow.step === "SESSION_ENDED" ? "SESSION_ENDED" : "SYSTEM_OFF";
  if (status === "error") return "ERROR";
  if (status === "loading" || flow.step === "INITIALIZING") return "INITIALIZING";
  if (status === "locked") return "SESSION_PAUSED";
  if (status === "active") return sessionId ? "MONITORING" : "AUTHORIZED";
  if (flow.step === "VERIFYING") return "VERIFYING";
  if (flow.step === "AUTHORIZED") return "AUTHORIZED";
  return flow.profile?.has_registered ? "DRIVER_DETECTING" : "CAMERA_READY";
}

export function systemHealthState(health,failed=false){
  if(failed)return "BACKEND_DISCONNECTED";
  if(!health)return "INITIALIZING";
  return health.database?.available===true ? "READY" : "DATABASE_UNAVAILABLE";
}

const vietnamese = key => translate("vi", key);

export function attentionPresentation(metrics = {}, phone = {}, cameraOn, phoneAttention = {}, backendAvailable = true, t = vietnamese) {
  const message = (level, key) => ({ level, label: t(key), detail: t(`${key}Detail`) });
  if (!cameraOn) return { level: "unknown", label: t("noSession"), detail: t("monitorWaitingDetail") };
  if (!backendAvailable) return message("unknown", "monitorOffline");
  if (metrics.attention_state === "HIGH_RISK") return message("critical", "monitorHighRisk");
  if (metrics.attention_state === "DROWSY") return message("warning", "monitorDrowsy");
  if (metrics.attention_state === "YAWNING") return message("warning", "monitorYawn");
  if (metrics.attention_state === "DISTRACTED") return message("warning", "monitorHeadAway");
  if (phoneAttention.warning === true) return message("warning", "monitorPhoneTarget");
  if (metrics.attention_state !== "NORMAL") return message("unknown", "monitorUnknown");
  if (phone.status === "LOW_CONFIDENCE") return message("caution", "monitorCaution");
  return message("normal", "monitorNormal");
}

export function pendingMonitorPresentation(lifecycle, cameraOn, registered, backendAvailable, t) {
  let label = "noSession", detail = "monitorWaitingDetail";
  if (cameraOn) {
    if (!backendAvailable) [label, detail] = ["monitorOffline", "monitorOfflineDetail"];
    else if (lifecycle === "INITIALIZING") label = "driverProfileLoading";
    else if (lifecycle === "SESSION_PAUSED") [label, detail] = ["pausedSession", "monitorPausedDetail"];
    else if (lifecycle === "AUTHORIZED") [label, detail] = ["monitorOpenSession", "monitorOpenSessionDetail"];
    else if (lifecycle === "VERIFYING") [label, detail] = ["monitorVerify", "monitorVerifyDetail"];
    else if (registered) [label, detail] = ["notVerified", "monitorVerifyDetail"];
    else [label, detail] = ["notEnrolled", "monitorEnrollmentDetail"];
  }
  return { level: "unknown", label: t(label), detail: t(detail) };
}
