import { DMS_STATES } from "../dms/attention.js";

export const SMART_DRIVING_MODES = Object.freeze({
  LIVE_DMS_VIRTUAL_ROAD: "LIVE_DMS_VIRTUAL_ROAD",
  OFFLINE_SIMULATION: "OFFLINE_SIMULATION",
  LIVE_DMS_ROAD_VIDEO: "LIVE_DMS_ROAD_VIDEO",
});

export const PROVENANCE = Object.freeze({
  LIVE: "LIVE",
  SIMULATED: "SIMULATED",
  SHADOW: "SHADOW",
  UNKNOWN: "UNKNOWN",
});

export const RISK_LEVELS = Object.freeze({
  NORMAL: "NORMAL",
  INFO: "INFO",
  CAUTION: "CAUTION",
  WARNING: "WARNING",
  CRITICAL: "CRITICAL",
  UNKNOWN: "UNKNOWN",
});

export const SIM_INTERVENTIONS = Object.freeze({
  NONE: "NONE",
  DRIVER_REMINDER: "DRIVER_REMINDER",
  CONTROLLED_SLOWDOWN: "CONTROLLED_SLOWDOWN",
  LANE_CENTER_ASSIST: "LANE_CENTER_ASSIST",
  EMERGENCY_STOP: "EMERGENCY_STOP",
  HOLD_STOP: "HOLD_STOP",
});

export const DEFAULT_OBSERVATION_FRESHNESS_MS = 2500;
export const DEFAULT_TRANSIENT_UNKNOWN_GRACE_MS = 4000;
export const DEFAULT_RECOVERY_HOLD_MS = 2000;
export const DEFAULT_ALERT_COOLDOWN_MS = 4000;
export const DEFAULT_YAWN_REPEAT_WINDOW_MS = 120_000;

const SEVERITY_RANK = Object.freeze({
  NORMAL: 0,
  INFO: 1,
  CAUTION: 2,
  UNKNOWN: 2,
  WARNING: 3,
  CRITICAL: 4,
});

function finiteOrNull(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

/**
 * Normalizes live DMS runtime signals into a single provenance-tagged evidence object.
 * Never fabricates NORMAL from missing/stale webcam or backend data.
 */
export function extractLiveDriverEvidence({
  cameraOn = false,
  faceState = null,
  attention = null,
  phoneStatus = "AWAITING_FRAME",
  phone = null,
  phoneAttention = null,
  phoneIntelligence = null,
  l2csGaze = null,
  runtimeProfile = null,
  freshnessLimitMs = DEFAULT_OBSERVATION_FRESHNESS_MS,
  nowMs = Date.now(),
} = {}) {
  const faceCode = faceState?.state || "NO_FACE";
  const observationAgeMs = finiteOrNull(attention?.transport?.observation_age_ms);
  const observationStale =
    observationAgeMs != null && observationAgeMs > freshnessLimitMs;
  const activeSignals = Array.isArray(attention?.active_signals)
    ? attention.active_signals
    : [];
  const drowsiness = attention?.drowsiness || null;
  const drowsinessStage = drowsiness?.stage || null;
  const rawState = String(attention?.attention_state || DMS_STATES.UNKNOWN).toUpperCase();

  const phoneBoxesCount = Array.isArray(phone?.boxes) ? phone.boxes.length : 0;
  const phoneVisible =
    phoneBoxesCount > 0 ||
    phoneStatus === "PHONE_DETECTED" ||
    Boolean(phone?.detected);

  // Unvalidated / shadow phone gaze candidate: NEVER authoritative alert evidence.
  const phoneCandidateActive = Boolean(
    phoneVisible &&
      (phoneAttention?.candidateActive ||
        phoneIntelligence?.state === "CANDIDATE_PHONE_GAZE" ||
        phoneIntelligence?.candidate_active ||
        (l2csGaze?.gaze?.available &&
          l2csGaze?.gaze?.pitch != null &&
          Number(l2csGaze.gaze.pitch) <= -14)),
  );

  const shadowModels = [];
  const profileModels = runtimeProfile?.snapshot?.models || {};
  if (profileModels.eye_state_v1 || attention?.eye_cnn?.available) {
    shadowModels.push({
      id: "eye_state_v1",
      label: "Eye State CNN",
      status: "SHADOW",
      detail: attention?.eye_cnn?.prediction || "shadow-only",
    });
  }
  if (profileModels.yawning_v1 || attention?.yawn_cnn?.available) {
    shadowModels.push({
      id: "yawning_v1",
      label: "Yawning CNN",
      status: "SHADOW",
      detail: attention?.yawn_cnn?.prediction || "shadow-only",
    });
  }
  if (profileModels.gaze_l2cs_v1 || l2csGaze?.settings?.enabled) {
    shadowModels.push({
      id: "gaze_l2cs_v1",
      label: "L2CS-Net Gaze",
      status: "SHADOW",
      detail: l2csGaze?.gaze?.available ? "candidate gaze vector" : "standby",
    });
  }
  if (phoneVisible) {
    shadowModels.push({
      id: "phone_detector",
      label: "Phone Detector",
      status: phoneCandidateActive ? "CANDIDATE_ONLY" : "VISIBILITY_ONLY",
      detail: phoneCandidateActive
        ? "Gaze vào điện thoại chưa được xác minh độc lập (candidate-only)"
        : "Chỉ phát hiện vật thể điện thoại trong khung hình",
    });
  }

  if (!cameraOn) {
    return {
      provenance: PROVENANCE.UNKNOWN,
      available: false,
      cameraOn: false,
      stale: false,
      observationAgeMs: null,
      timestampMs: nowMs,
      state: DMS_STATES.UNKNOWN,
      reason: "CAMERA_DISCONNECTED",
      activeSignals: [],
      drowsinessStage: null,
      prolongedEyeClosure: false,
      blinkTransient: false,
      drowsy: false,
      yawning: false,
      yawnCount: 0,
      headAway: false,
      headDown: false,
      distracted: false,
      phoneVisible: false,
      phoneGazeCandidate: false,
      ear: null,
      perclos: null,
      mar: null,
      headPose: null,
      calibrationReady: false,
      shadowModels,
    };
  }

  if (faceCode !== "FACE_DETECTED" || observationStale || rawState === DMS_STATES.UNKNOWN) {
    return {
      provenance: PROVENANCE.UNKNOWN,
      available: false,
      cameraOn: true,
      stale: observationStale,
      observationAgeMs,
      timestampMs: nowMs,
      state: DMS_STATES.UNKNOWN,
      reason: observationStale
        ? "DRIVER_OBSERVATION_STALE"
        : faceCode !== "FACE_DETECTED"
          ? `FACE_${faceCode}`
          : "DRIVER_OBSERVATION_UNAVAILABLE",
      activeSignals,
      drowsinessStage,
      prolongedEyeClosure: false,
      blinkTransient: false,
      drowsy: false,
      yawning: false,
      yawnCount: 0,
      headAway: false,
      headDown: false,
      distracted: false,
      phoneVisible,
      phoneGazeCandidate: false,
      ear: finiteOrNull(attention?.ear?.average ?? attention?.ear),
      perclos: finiteOrNull(attention?.perclos),
      mar: finiteOrNull(attention?.mar),
      headPose: attention?.head_pose || null,
      calibrationReady: Boolean(drowsiness?.calibration_ready ?? attention?.eye_calibration_ready),
      shadowModels,
    };
  }

  const blinkTransient = drowsinessStage === "BLINK_TRANSIENT";
  const prolongedEyeClosure =
    !blinkTransient &&
    (activeSignals.includes("PROLONGED_EYE_CLOSURE") ||
      drowsinessStage === "EYE_CLOSED_PROLONGED" ||
      drowsinessStage === "DROWSY_CONFIRMED");
  const drowsy =
    !blinkTransient &&
    (prolongedEyeClosure ||
      rawState === DMS_STATES.DROWSY ||
      activeSignals.includes("HIGH_PERCLOS") ||
      activeSignals.includes("SUSTAINED_PARTIAL_CLOSURE"));
  const yawning =
    rawState === DMS_STATES.YAWNING || activeSignals.includes("YAWNING");
  const headDown =
    activeSignals.includes("HEAD_DOWN") ||
    (attention?.head_pose?.valid !== false &&
      finiteOrNull(attention?.head_pose?.pitch) != null &&
      Number(attention.head_pose.pitch) <= -15);
  const headAway =
    activeSignals.includes("HEAD_AWAY") ||
    activeSignals.includes("DISTRACTION") ||
    rawState === DMS_STATES.DISTRACTED;
  const distracted = headAway || headDown || rawState === DMS_STATES.DISTRACTED;

  return {
    provenance: PROVENANCE.LIVE,
    available: true,
    cameraOn: true,
    stale: false,
    observationAgeMs: observationAgeMs ?? 0,
    timestampMs: nowMs,
    state: rawState,
    reason: rawState,
    activeSignals,
    drowsinessStage,
    prolongedEyeClosure,
    blinkTransient,
    drowsy,
    yawning,
    yawnCount: finiteOrNull(attention?.yawn_count) ?? (yawning ? 1 : 0),
    headAway,
    headDown,
    distracted,
    phoneVisible,
    phoneGazeCandidate: phoneCandidateActive,
    ear: finiteOrNull(attention?.ear?.average ?? attention?.ear),
    perclos: finiteOrNull(attention?.perclos),
    mar: finiteOrNull(attention?.mar),
    headPose: attention?.head_pose || null,
    calibrationReady: Boolean(drowsiness?.calibration_ready ?? attention?.eye_calibration_ready),
    shadowModels,
  };
}

/**
 * Normalizes virtual road simulator OR real road-video ADAS output into road evidence.
 */
export function extractRoadEvidence({
  mode = SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD,
  simSnapshot = null,
  adasAnalysis = null,
} = {}) {
  if (mode === SMART_DRIVING_MODES.LIVE_DMS_ROAD_VIDEO) {
    if (!adasAnalysis) {
      return {
        provenance: PROVENANCE.UNKNOWN,
        available: false,
        frontHazard: null,
        leadVehicleBraking: false,
        pedestrianInCorridor: false,
        roadObstacle: false,
        laneDeparture: false,
        laneOffsetMeters: 0,
        speedKph: null,
        maneuverPhase: "VIDEO_ANALYSIS",
        adasDecision: "UNKNOWN",
        adasRiskLevel: "UNKNOWN",
        reason: "ROAD_VIDEO_NOT_READY",
      };
    }
    const level = String(adasAnalysis.risk?.level || "UNKNOWN").toUpperCase();
    const detections = Array.isArray(adasAnalysis.detections) ? adasAnalysis.detections : [];
    const hasPedestrian = detections.some(
      (item) =>
        String(item.label || item.class || "").toLowerCase().includes("person") &&
        ["DANGER", "CAUTION"].includes(String(item.risk_level || "").toUpperCase()),
    );
    const hasDangerObject = detections.some(
      (item) => String(item.risk_level || "").toUpperCase() === "DANGER",
    );
    const laneOffset = finiteOrNull(adasAnalysis.lane?.offset_ratio);
    const laneDeparture = laneOffset != null && Math.abs(laneOffset) >= 0.32;
    return {
      provenance: PROVENANCE.LIVE,
      available: true,
      frontHazard: hasDangerObject ? { obstacleId: "adas-video-object", timeToCollision: null } : null,
      leadVehicleBraking: adasAnalysis.decision === "STOP" || level === "HIGH",
      pedestrianInCorridor: hasPedestrian,
      roadObstacle: hasDangerObject,
      laneDeparture,
      laneOffsetMeters: laneOffset ?? 0,
      speedKph: null,
      maneuverPhase: "VIDEO_ANALYSIS",
      adasDecision: adasAnalysis.decision || "KEEP_LANE",
      adasRiskLevel: level,
      reason: adasAnalysis.risk?.reason || level,
    };
  }

  if (!simSnapshot) {
    return {
      provenance: PROVENANCE.UNKNOWN,
      available: false,
      frontHazard: null,
      leadVehicleBraking: false,
      pedestrianInCorridor: false,
      roadObstacle: false,
      laneDeparture: false,
      laneOffsetMeters: 0,
      speedKph: 0,
      maneuverPhase: "NONE",
      adasDecision: "UNKNOWN",
      adasRiskLevel: "UNKNOWN",
      reason: "SIM_UNINITIALIZED",
    };
  }

  const perceptionAvailable = Boolean(simSnapshot.perception?.available);
  const frontHazard = simSnapshot.risk?.frontHazard || null;
  const roadSignals = simSnapshot.roadSignals || {};
  const hazardObstacle = frontHazard
    ? (simSnapshot.obstacles || []).find((item) => item.id === frontHazard.obstacleId) || null
    : null;
  const pedestrianInCorridor = Boolean(
    roadSignals.pedestrianInCorridor || hazardObstacle?.kind === "pedestrian",
  );
  const leadVehicleBraking = Boolean(
    roadSignals.leadVehicleBraking || hazardObstacle?.braking,
  );
  const roadObstacle = Boolean(
    frontHazard && !leadVehicleBraking && !pedestrianInCorridor,
  );
  const laneDeparture = Boolean(roadSignals.laneDeparture);

  return {
    provenance: perceptionAvailable ? PROVENANCE.SIMULATED : PROVENANCE.UNKNOWN,
    available: perceptionAvailable,
    frontHazard,
    leadVehicleBraking,
    pedestrianInCorridor,
    roadObstacle,
    laneDeparture,
    laneOffsetMeters: finiteOrNull(roadSignals.laneOffsetMeters) ?? 0,
    speedKph: Math.round((finiteOrNull(simSnapshot.ego?.speed) ?? 0) * 3.6),
    maneuverPhase: simSnapshot.maneuver?.phase || "NONE",
    adasDecision: simSnapshot.orchestrator?.decision || "KEEP_LANE",
    adasRiskLevel: simSnapshot.risk?.level || (perceptionAvailable ? "CLEAR" : "UNKNOWN"),
    reason: simSnapshot.orchestrator?.reason || "SIM_OK",
  };
}

/**
 * Pure deterministic Combined Risk decision table (zero arbitrary weighted sums).
 * Covers every required DMS + Road rule with explicit reason codes and Vietnamese explanations.
 */
export function evaluateCombinedRisk(driverEvidence, roadEvidence, { repeatedYawnCount = 0 } = {}) {
  const reasonCodes = [];
  const evidenceItems = [];
  const shadowNotes = [];

  // 1. Evaluate Road Risk independently (works even when Driver Risk is UNKNOWN!)
  let roadRisk = RISK_LEVELS.NORMAL;
  let roadHazardKind = "CLEAR";
  let roadDescVi = "Đường mô phỏng thông thoáng, chưa phát hiện nguy cơ giao thông.";

  if (!roadEvidence?.available) {
    roadRisk = RISK_LEVELS.UNKNOWN;
    roadHazardKind = "UNKNOWN";
    reasonCodes.push("ROAD_PERCEPTION_UNKNOWN");
    roadDescVi = "Chưa có dữ liệu môi trường giao thông hợp lệ.";
  } else if (roadEvidence.pedestrianInCorridor) {
    roadRisk = RISK_LEVELS.CRITICAL;
    roadHazardKind = "PEDESTRIAN";
    reasonCodes.push("ROAD_PEDESTRIAN_CROSSING");
    roadDescVi = "Trong môi trường mô phỏng, có người đi bộ đang băng qua làn xe phía trước.";
  } else if (roadEvidence.leadVehicleBraking && (roadEvidence.frontHazard || roadEvidence.adasRiskLevel === "HIGH")) {
    roadRisk = RISK_LEVELS.CRITICAL;
    roadHazardKind = "SUDDEN_BRAKING";
    reasonCodes.push("ROAD_LEAD_SUDDEN_BRAKING");
    roadDescVi = "Trong môi trường mô phỏng, xe phía trước đang phanh gấp và khoảng cách rút ngắn nhanh.";
  } else if (roadEvidence.frontHazard) {
    const ttc = finiteOrNull(roadEvidence.frontHazard.timeToCollision);
    roadRisk = ttc != null && ttc <= 1.8 ? RISK_LEVELS.CRITICAL : RISK_LEVELS.WARNING;
    roadHazardKind = "OBSTACLE";
    reasonCodes.push(roadRisk === RISK_LEVELS.CRITICAL ? "ROAD_OBSTACLE_CRITICAL" : "ROAD_OBSTACLE_AHEAD");
    roadDescVi = "Trong môi trường mô phỏng, phát hiện chướng ngại vật ngay phía trước làn xe.";
  } else if (roadEvidence.laneDeparture) {
    roadRisk = RISK_LEVELS.WARNING;
    roadHazardKind = "LANE_DEPARTURE";
    reasonCodes.push("ROAD_LANE_DEPARTURE");
    roadDescVi = "Trong môi trường mô phỏng, xe đang có dấu hiệu lệch khỏi tâm làn đường.";
  } else if (roadEvidence.adasRiskLevel === "CAUTION" || roadEvidence.adasRiskLevel === "MEDIUM") {
    roadRisk = RISK_LEVELS.CAUTION;
    roadHazardKind = "CAUTION";
    reasonCodes.push("ROAD_VIDEO_CAUTION");
    roadDescVi = "Phân tích video đường đi ghi nhận tình huống cần chú ý phía trước.";
  }

  evidenceItems.push({
    domain: "ROAD",
    provenance: roadEvidence?.provenance || PROVENANCE.UNKNOWN,
    risk: roadRisk,
    detail: roadDescVi,
  });

  // 2. Evaluate Driver Risk strictly from verified/structured evidence
  let driverRisk = RISK_LEVELS.NORMAL;
  let driverKind = "ATTENTIVE";
  let driverDescVi = "Tài xế đang tỉnh táo và hướng mắt về phía trước.";

  if (!driverEvidence?.available || driverEvidence.provenance === PROVENANCE.UNKNOWN) {
    driverRisk = RISK_LEVELS.UNKNOWN;
    driverKind = "UNKNOWN";
    reasonCodes.push(driverEvidence?.reason || "DRIVER_UNKNOWN");
    driverDescVi =
      driverEvidence?.reason === "CAMERA_DISCONNECTED"
        ? "Camera DMS chưa bật hoặc mất tín hiệu; trạng thái tài xế là UNKNOWN."
        : driverEvidence?.stale
          ? "Dữ liệu DMS đã quá hạn độ tươi (stale); tạm giữ trạng thái tài xế là UNKNOWN."
          : "Chưa đủ bằng chứng khuôn mặt hợp lệ; trạng thái tài xế là UNKNOWN.";
  } else if (driverEvidence.blinkTransient) {
    driverRisk = RISK_LEVELS.NORMAL;
    driverKind = "ATTENTIVE";
    reasonCodes.push("NORMAL_BLINK_IGNORED");
    driverDescVi = "Ghi nhận chớp mắt tự nhiên ngắn; không xếp loại buồn ngủ.";
  } else if (driverEvidence.prolongedEyeClosure) {
    driverRisk = RISK_LEVELS.CRITICAL;
    driverKind = "PROLONGED_EYE_CLOSURE";
    reasonCodes.push("DRIVER_PROLONGED_EYE_CLOSURE");
    driverDescVi = "Tài xế nhắm mắt kéo dài vượt ngưỡng an toàn.";
  } else if (driverEvidence.drowsy) {
    driverRisk = RISK_LEVELS.WARNING;
    driverKind = "DROWSY";
    reasonCodes.push("DRIVER_DROWSY");
    driverDescVi = "Tài xế có dấu hiệu buồn ngủ (EAR/PERCLOS xác nhận).";
  } else if (driverEvidence.headDown && driverEvidence.distracted) {
    driverRisk = RISK_LEVELS.WARNING;
    driverKind = "LOOK_DOWN";
    reasonCodes.push("DRIVER_LOOK_DOWN_PROLONGED");
    driverDescVi = "Tài xế cúi đầu / nhìn xuống kéo dài rời khỏi hướng đường phía trước.";
  } else if (driverEvidence.distracted) {
    driverRisk = RISK_LEVELS.WARNING;
    driverKind = "DISTRACTED";
    reasonCodes.push("DRIVER_DISTRACTED_HEAD_AWAY");
    driverDescVi = "Tài xế quay đầu hoặc mất tập trung rời khỏi hướng lái.";
  } else if (driverEvidence.yawning) {
    const effectiveYawns = Math.max(repeatedYawnCount, driverEvidence.yawnCount || 1);
    if (effectiveYawns >= 2) {
      driverRisk = RISK_LEVELS.WARNING;
      driverKind = "REPEATED_YAWN";
      reasonCodes.push("REPEATED_YAWN_SUGGEST_REST");
      driverDescVi = `Tài xế ngáp lặp lại (${effectiveYawns} lần); dấu hiệu mệt mỏi kéo dài, nên nghỉ ngơi.`;
    } else {
      driverRisk = RISK_LEVELS.CAUTION;
      driverKind = "SINGLE_YAWN";
      reasonCodes.push("SINGLE_YAWN_REMINDER");
      driverDescVi = "Phát hiện ngáp đơn lẻ; chỉ nhắc nhở nhẹ, chưa kết luận buồn ngủ nghiêm trọng.";
    }
  } else {
    driverRisk = RISK_LEVELS.NORMAL;
    driverKind = "ATTENTIVE";
    reasonCodes.push("DRIVER_ATTENTIVE");
  }

  // Phone visibility vs shadow gaze candidate (NEVER auto-escalates authority)
  if (driverEvidence?.phoneVisible) {
    if (driverEvidence.phoneGazeCandidate) {
      reasonCodes.push("PHONE_GAZE_CANDIDATE_UNVALIDATED");
      shadowNotes.push(
        "Ứng viên nhìn vào điện thoại (SHADOW / CANDIDATE-ONLY): chưa được kiểm chứng độc lập nên không dùng để kích hoạt cảnh báo điện thoại chắc chắn.",
      );
    } else if (driverKind === "ATTENTIVE") {
      reasonCodes.push("PHONE_VISIBILITY_ONLY");
      shadowNotes.push(
        "Điện thoại xuất hiện trong khung hình nhưng tài xế vẫn nhìn thẳng — chỉ ghi nhận hiển thị vật thể (Phone Visibility), không nâng mức cảnh báo.",
      );
    }
  }

  evidenceItems.push({
    domain: "DRIVER",
    provenance: driverEvidence?.provenance || PROVENANCE.UNKNOWN,
    risk: driverRisk,
    detail: driverDescVi,
  });

  // 3. Combined Decision Table (explicit rules, no arbitrary probability math)
  let combinedRisk = RISK_LEVELS.NORMAL;
  let primaryReasonCode = "ATTENTIVE_CLEAR_ROAD";
  let simAction = SIM_INTERVENTIONS.NONE;
  let headlineVi = "Tiếp tục giám sát bình thường";
  let recommendationVi = "Giữ vững tập trung và khoảng cách an toàn.";

  const hasSevereRoadHazard =
    roadHazardKind === "SUDDEN_BRAKING" ||
    roadHazardKind === "PEDESTRIAN" ||
    roadHazardKind === "OBSTACLE";

  if (driverKind === "UNKNOWN") {
    // Camera disconnected / stale: Driver Risk stays UNKNOWN, Road Risk evaluated independently!
    if (roadHazardKind === "PEDESTRIAN" || roadHazardKind === "SUDDEN_BRAKING" || roadRisk === RISK_LEVELS.CRITICAL) {
      combinedRisk = RISK_LEVELS.CRITICAL;
      primaryReasonCode = "DRIVER_UNKNOWN_CRITICAL_ROAD_HAZARD";
      simAction = SIM_INTERVENTIONS.EMERGENCY_STOP;
      headlineVi = "Nguy hiểm giao thông (DMS đang UNKNOWN)";
      recommendationVi = "Phanh khẩn cấp trong mô phỏng theo nguy cơ đường đi; kiểm tra lại camera DMS.";
    } else if (roadHazardKind === "OBSTACLE" || roadHazardKind === "LANE_DEPARTURE") {
      combinedRisk = RISK_LEVELS.WARNING;
      primaryReasonCode = "DRIVER_UNKNOWN_ROAD_HAZARD";
      simAction = SIM_INTERVENTIONS.CONTROLLED_SLOWDOWN;
      headlineVi = "Cảnh báo giao thông (DMS đang UNKNOWN)";
      recommendationVi = "Giảm tốc có kiểm soát trong mô phỏng và khôi phục tín hiệu camera DMS.";
    } else {
      combinedRisk = RISK_LEVELS.UNKNOWN;
      primaryReasonCode = "DRIVER_UNKNOWN_ROAD_INDEPENDENT";
      simAction = SIM_INTERVENTIONS.CONTROLLED_SLOWDOWN;
      headlineVi = "Mất tín hiệu DMS — Chỉ đánh giá đường độc lập";
      recommendationVi = "Kiểm tra camera hoặc giữ khuôn mặt rõ trong khung; không tự đánh lái mù.";
    }
  } else if ((driverKind === "PROLONGED_EYE_CLOSURE" || driverKind === "DROWSY") && hasSevereRoadHazard) {
    combinedRisk = RISK_LEVELS.CRITICAL;
    primaryReasonCode =
      roadHazardKind === "SUDDEN_BRAKING"
        ? "COMBINED_DROWSY_SUDDEN_BRAKING"
        : roadHazardKind === "PEDESTRIAN"
          ? "COMBINED_DROWSY_PEDESTRIAN"
          : "COMBINED_DROWSY_OBSTACLE";
    simAction = SIM_INTERVENTIONS.EMERGENCY_STOP;
    headlineVi = "NGUY HIỂM KẾT HỢP — PHANH MÔ PHỎNG";
    recommendationVi = "Kích hoạt cảnh báo khẩn cấp và phanh giảm tốc / dừng an toàn trong mô phỏng.";
  } else if ((driverKind === "DISTRACTED" || driverKind === "LOOK_DOWN") && roadHazardKind === "LANE_DEPARTURE") {
    combinedRisk = RISK_LEVELS.CRITICAL;
    primaryReasonCode = "COMBINED_DISTRACTED_LANE_DEPARTURE";
    simAction = SIM_INTERVENTIONS.LANE_CENTER_ASSIST;
    headlineVi = "NGUY CƠ KẾT HỢP — MẤT TẬP TRUNG & LỆCH LÀN";
    recommendationVi = "Cảnh báo lệch làn kết hợp giảm tốc và đưa xe mô phỏng về tâm làn an toàn.";
  } else if ((driverKind === "DISTRACTED" || driverKind === "LOOK_DOWN") && hasSevereRoadHazard) {
    combinedRisk = RISK_LEVELS.CRITICAL;
    primaryReasonCode =
      driverKind === "LOOK_DOWN"
        ? "COMBINED_LOOK_DOWN_ROAD_HAZARD"
        : "COMBINED_DISTRACTED_ROAD_HAZARD";
    simAction = SIM_INTERVENTIONS.EMERGENCY_STOP;
    headlineVi = "NGUY HIỂM KẾT HỢP — MẤT TẬP TRUNG & VẬT CẢN";
    recommendationVi = "Tài xế rời mắt khỏi đường khi phía trước có nguy cơ; kích hoạt phanh trong mô phỏng.";
  } else if (roadHazardKind === "PEDESTRIAN" || roadHazardKind === "SUDDEN_BRAKING" || roadRisk === RISK_LEVELS.CRITICAL) {
    combinedRisk = RISK_LEVELS.CRITICAL;
    primaryReasonCode =
      roadHazardKind === "PEDESTRIAN"
        ? "ROAD_PEDESTRIAN_EMERGENCY"
        : roadHazardKind === "SUDDEN_BRAKING"
          ? "ROAD_SUDDEN_BRAKING_EMERGENCY"
          : "ROAD_CRITICAL_OBSTACLE";
    simAction = SIM_INTERVENTIONS.EMERGENCY_STOP;
    headlineVi =
      roadHazardKind === "PEDESTRIAN"
        ? "Cảnh báo va chạm người đi bộ (Mô phỏng)"
        : "Cảnh báo va chạm — Xe trước phanh gấp (Mô phỏng)";
    recommendationVi = "Giảm tốc khẩn cấp và dừng an toàn trong môi trường mô phỏng.";
  } else if (driverKind === "PROLONGED_EYE_CLOSURE" || driverKind === "DROWSY") {
    combinedRisk = RISK_LEVELS.WARNING;
    primaryReasonCode =
      driverKind === "PROLONGED_EYE_CLOSURE"
        ? "PROLONGED_EYE_CLOSURE_WARNING"
        : "DRIVER_DROWSY_WARNING";
    simAction = SIM_INTERVENTIONS.CONTROLLED_SLOWDOWN;
    headlineVi = "Cảnh báo buồn ngủ / nhắm mắt kéo dài";
    recommendationVi = "Nhắc nhở tài xế tỉnh táo, giảm tốc nhẹ trong mô phỏng và đề xuất dừng nghỉ.";
  } else if (driverKind === "DISTRACTED" || driverKind === "LOOK_DOWN") {
    combinedRisk = RISK_LEVELS.WARNING;
    primaryReasonCode =
      driverKind === "LOOK_DOWN" ? "LOOK_DOWN_WARNING" : "DISTRACTED_DRIVER_WARNING";
    simAction = SIM_INTERVENTIONS.DRIVER_REMINDER;
    headlineVi =
      driverKind === "LOOK_DOWN"
        ? "Cảnh báo nhìn xuống kéo dài"
        : "Cảnh báo tài xế mất tập trung";
    recommendationVi = "Nhắc nhở tài xế quay lại quan sát hướng đường phía trước (không tự đánh lái).";
  } else if (roadHazardKind === "OBSTACLE") {
    combinedRisk = RISK_LEVELS.WARNING;
    primaryReasonCode = "ROAD_OBSTACLE_SLOWDOWN";
    simAction = SIM_INTERVENTIONS.CONTROLLED_SLOWDOWN;
    headlineVi = "Cảnh báo vật cản phía trước (Mô phỏng)";
    recommendationVi = "Xe mô phỏng giảm tốc có kiểm soát để giữ khoảng cách an toàn.";
  } else if (roadHazardKind === "LANE_DEPARTURE") {
    combinedRisk = RISK_LEVELS.WARNING;
    primaryReasonCode = "ROAD_LANE_DEPARTURE_WARNING";
    simAction = SIM_INTERVENTIONS.LANE_CENTER_ASSIST;
    headlineVi = "Cảnh báo xe lệch làn đường (Mô phỏng)";
    recommendationVi = "Giữ tay lái ổn định và đưa xe về giữa làn đường.";
  } else if (driverKind === "REPEATED_YAWN") {
    combinedRisk = RISK_LEVELS.WARNING;
    primaryReasonCode = "REPEATED_YAWN_SUGGEST_REST";
    simAction = SIM_INTERVENTIONS.DRIVER_REMINDER;
    headlineVi = "Đề xuất nghỉ ngơi — Ngáp lặp lại";
    recommendationVi = "Tài xế có dấu hiệu mệt mỏi kéo dài; nên tìm điểm dừng nghỉ an toàn.";
  } else if (driverKind === "SINGLE_YAWN") {
    combinedRisk = RISK_LEVELS.CAUTION;
    primaryReasonCode = "SINGLE_YAWN_REMINDER";
    simAction = SIM_INTERVENTIONS.DRIVER_REMINDER;
    headlineVi = "Nhắc nhở nhẹ — Phát hiện ngáp";
    recommendationVi = "Chỉ ghi nhận 1 lần ngáp; tiếp tục theo dõi, chưa kết luận buồn ngủ nặng.";
  } else if (driverEvidence?.phoneVisible) {
    combinedRisk = RISK_LEVELS.INFO;
    primaryReasonCode = driverEvidence.phoneGazeCandidate
      ? "PHONE_GAZE_CANDIDATE_UNVALIDATED"
      : "PHONE_VISIBILITY_ONLY";
    simAction = SIM_INTERVENTIONS.NONE;
    headlineVi = driverEvidence.phoneGazeCandidate
      ? "Ghi nhận ứng viên nhìn điện thoại (Shadow)"
      : "Phát hiện điện thoại trong khung hình";
    recommendationVi =
      "Tài xế đang nhìn thẳng hoặc chưa có xác minh ánh nhìn độc lập; không kích hoạt cảnh báo điện thoại chắc chắn.";
  } else if (roadHazardKind === "CAUTION") {
    combinedRisk = RISK_LEVELS.CAUTION;
    primaryReasonCode = "ROAD_VIDEO_CAUTION";
    simAction = SIM_INTERVENTIONS.DRIVER_REMINDER;
    headlineVi = "Chú ý tình huống giao thông phía trước";
    recommendationVi = "Theo dõi khoảng cách an toàn trên video đường đi.";
  } else {
    combinedRisk = RISK_LEVELS.NORMAL;
    primaryReasonCode = "ATTENTIVE_CLEAR_ROAD";
    simAction = SIM_INTERVENTIONS.NONE;
    headlineVi = "Lái xe an toàn — Tiếp tục giám sát";
    recommendationVi = "Tài xế tỉnh táo và môi trường mô phỏng bình thường.";
  }

  reasonCodes.unshift(primaryReasonCode);
  const uniqueReasons = [...new Set(reasonCodes)];
  const explanationVi = `${driverDescVi} ${roadDescVi} ${recommendationVi}`;

  return {
    driverRisk,
    roadRisk,
    combinedRisk,
    driverKind,
    roadHazardKind,
    simAction,
    primaryReasonCode,
    reasonCodes: uniqueReasons,
    alertSeverity: combinedRisk,
    headlineVi,
    explanationVi,
    recommendationVi,
    evidenceItems,
    shadowNotes,
    driverProvenance: driverEvidence?.provenance || PROVENANCE.UNKNOWN,
    roadProvenance: roadEvidence?.provenance || PROVENANCE.UNKNOWN,
    phoneVisibilityOnly: Boolean(driverEvidence?.phoneVisible && !driverEvidence?.phoneGazeCandidate),
    phoneCandidateOnly: Boolean(driverEvidence?.phoneGazeCandidate),
    simulationOnly: true,
  };
}

/**
 * Stateful temporal coordinator for Smart Driving Cockpit:
 * - Preserves BUG-018: transient UNKNOWN gaps do not reset an active warning episode or create duplicate alerts.
 * - Enforces explicit recovery dwell before releasing simulated post-hazard speed lock.
 * - Tracks repeated yawning episodes across time without escalating single yawns.
 * - Deduplicates repeated alerts within cooldown while permitting immediate escalation.
 */
export class SmartDrivingRiskTracker {
  constructor({
    transientUnknownGraceMs = DEFAULT_TRANSIENT_UNKNOWN_GRACE_MS,
    recoveryHoldMs = DEFAULT_RECOVERY_HOLD_MS,
    alertCooldownMs = DEFAULT_ALERT_COOLDOWN_MS,
    yawnRepeatWindowMs = DEFAULT_YAWN_REPEAT_WINDOW_MS,
  } = {}) {
    this.transientUnknownGraceMs = transientUnknownGraceMs;
    this.recoveryHoldMs = recoveryHoldMs;
    this.alertCooldownMs = alertCooldownMs;
    this.yawnRepeatWindowMs = yawnRepeatWindowMs;
    this.reset();
  }

  reset() {
    this.activeEpisode = null;
    this.unknownSinceMs = null;
    this.recoverySinceMs = null;
    this.recoveryLockActive = false;
    this.lastAlertAtByKey = new Map();
    this.yawnTimestamps = [];
    this.inYawnEpisode = false;
    this.alertCount = 0;
    this.lastTimestampMs = null;
  }

  update(driverEvidence, roadEvidence, nowMs = Date.now()) {
    const ts = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (this.lastTimestampMs != null && ts < this.lastTimestampMs) {
      this.reset();
    }
    this.lastTimestampMs = ts;

    // Track distinct yawn episodes inside rolling window (prevents multi-frame inflation for 1 yawn)
    this.yawnTimestamps = this.yawnTimestamps.filter((item) => ts - item <= this.yawnRepeatWindowMs);
    if (driverEvidence?.available && driverEvidence?.yawning) {
      if (!this.inYawnEpisode) {
        this.inYawnEpisode = true;
        this.yawnTimestamps.push(ts);
      }
    } else if (driverEvidence?.available) {
      this.inYawnEpisode = false;
    }

    const evaluation = evaluateCombinedRisk(driverEvidence, roadEvidence, {
      repeatedYawnCount: this.yawnTimestamps.length,
    });

    const isRisky =
      evaluation.combinedRisk === RISK_LEVELS.WARNING ||
      evaluation.combinedRisk === RISK_LEVELS.CRITICAL ||
      evaluation.combinedRisk === RISK_LEVELS.CAUTION;
    const isCritical = evaluation.combinedRisk === RISK_LEVELS.CRITICAL;
    const isUnknownDriver = evaluation.driverRisk === RISK_LEVELS.UNKNOWN;

    let emittedEvent = null;
    let recovered = false;
    let deduplicated = false;
    let recoveryProgress = 0;

    if (isCritical) {
      this.recoveryLockActive = true;
    }

    if (isRisky) {
      this.unknownSinceMs = null;
      this.recoverySinceMs = null;
      const episodeKey = evaluation.primaryReasonCode;
      const sameEpisode = this.activeEpisode?.key === episodeKey;
      const prevRank = this.activeEpisode ? (SEVERITY_RANK[this.activeEpisode.severity] ?? 0) : -1;
      const nextRank = SEVERITY_RANK[evaluation.combinedRisk] ?? 0;
      const escalated = nextRank > prevRank;
      const lastFired = this.lastAlertAtByKey.get(episodeKey) ?? Number.NEGATIVE_INFINITY;
      const cooldownPassed = ts - lastFired >= this.alertCooldownMs;

      if (!sameEpisode && (escalated || cooldownPassed)) {
        this.activeEpisode = {
          key: episodeKey,
          severity: evaluation.combinedRisk,
          startedAtMs: ts,
        };
        this.lastAlertAtByKey.set(episodeKey, ts);
        this.alertCount += 1;
        emittedEvent = {
          type: "COMBINED_ALERT",
          reasonCode: episodeKey,
          severity: evaluation.combinedRisk,
          headlineVi: evaluation.headlineVi,
          explanationVi: evaluation.explanationVi,
          timestampMs: ts,
          shouldPlayAudio: evaluation.combinedRisk === RISK_LEVELS.WARNING || evaluation.combinedRisk === RISK_LEVELS.CRITICAL,
        };
      } else {
        // BUG-018 preservation + cooldown deduplication: keep episode intact without duplicate alert
        deduplicated = true;
        if (this.activeEpisode && escalated) {
          this.activeEpisode.severity = evaluation.combinedRisk;
        }
      }
    } else if (isUnknownDriver && this.activeEpisode) {
      // BUG-018: transient UNKNOWN gap must NOT clear active episode immediately
      if (this.unknownSinceMs == null) this.unknownSinceMs = ts;
      this.recoverySinceMs = null;
      if (ts - this.unknownSinceMs > this.transientUnknownGraceMs) {
        this.activeEpisode = null;
      }
    } else if (
      evaluation.driverRisk === RISK_LEVELS.NORMAL &&
      (evaluation.roadRisk === RISK_LEVELS.NORMAL || evaluation.roadRisk === RISK_LEVELS.INFO)
    ) {
      this.unknownSinceMs = null;
      if (this.activeEpisode || this.recoveryLockActive) {
        if (this.recoverySinceMs == null) this.recoverySinceMs = ts;
        const heldMs = ts - this.recoverySinceMs;
        recoveryProgress = Math.min(1, heldMs / Math.max(1, this.recoveryHoldMs));
        if (heldMs >= this.recoveryHoldMs) {
          this.activeEpisode = null;
          this.recoveryLockActive = false;
          this.recoverySinceMs = null;
          recovered = true;
          recoveryProgress = 1;
          emittedEvent = {
            type: "DRIVER_RECOVERED",
            reasonCode: "RECOVERY_GUARD_CONFIRMED",
            severity: RISK_LEVELS.INFO,
            headlineVi: "Tài xế đã hồi phục an toàn",
            explanationVi:
              "Tài xế duy trì tỉnh táo và đường mô phỏng thông thoáng đủ thời gian xác nhận hồi phục; đã gỡ khóa tốc độ mô phỏng.",
            timestampMs: ts,
            shouldPlayAudio: false,
          };
        }
      }
    } else {
      this.recoverySinceMs = null;
    }

    // Never auto-resume speed after a critical stop/braking until explicit recovery completes!
    let effectiveSimAction = evaluation.simAction;
    if (this.recoveryLockActive && effectiveSimAction === SIM_INTERVENTIONS.NONE) {
      effectiveSimAction = SIM_INTERVENTIONS.HOLD_STOP;
    }

    return {
      ...evaluation,
      simAction: effectiveSimAction,
      recoveryLockActive: this.recoveryLockActive,
      recovering: Boolean(this.recoverySinceMs != null && !recovered),
      recoveryProgress,
      recovered,
      deduplicated,
      emittedEvent,
      alertCount: this.alertCount,
      repeatedYawnCount: this.yawnTimestamps.length,
    };
  }
}

/**
 * Enforces strict server-backed parked-only Virtual Hand Control authorization.
 * Gestures are ALWAYS locked while the simulated vehicle is running/moving and can NEVER disable safety alerts.
 */
export function evaluateSmartDrivingGestureGate({
  simRunning = false,
  speedKph = 0,
  engineeringMode = false,
  stationaryDemoConfirmed = false,
  sessionAuthorized = false,
  serverGrantAuthorized = false,
} = {}) {
  const moving = Boolean(simRunning || Number(speedKph) > 0.5);
  if (moving) {
    return {
      allowed: false,
      reasonCode: "SIM_VEHICLE_MOVING",
      reasonVi: "Cử chỉ tay bị khóa khi xe mô phỏng đang chạy. Hãy bấm Tạm dừng / Dừng xe trước.",
      canDisableSafetyAlerts: false,
    };
  }
  if (!engineeringMode) {
    return {
      allowed: false,
      reasonCode: "ENGINEERING_MODE_REQUIRED",
      reasonVi: "Cần bật chế độ Demo / Kỹ thuật để sử dụng điều khiển cử chỉ ảo.",
      canDisableSafetyAlerts: false,
    };
  }
  if (!stationaryDemoConfirmed) {
    return {
      allowed: false,
      reasonCode: "STATIONARY_CONFIRMATION_REQUIRED",
      reasonVi: "Cần tích xác nhận ngữ cảnh xe dừng yên (PARKED_DEMO) trước khi mở bảng ảo.",
      canDisableSafetyAlerts: false,
    };
  }
  if (!sessionAuthorized) {
    return {
      allowed: false,
      reasonCode: "SESSION_VERIFICATION_REQUIRED",
      reasonVi: "Cần xác minh khuôn mặt và mở phiên lái hợp lệ từ máy chủ.",
      canDisableSafetyAlerts: false,
    };
  }
  if (!serverGrantAuthorized) {
    return {
      allowed: false,
      reasonCode: "SERVER_PARKED_GRANT_REQUIRED",
      reasonVi: "Đang chờ máy chủ cấp quyền ngữ cảnh PARKED_DEMO (/api/dms/hand/context).",
      canDisableSafetyAlerts: false,
    };
  }
  return {
    allowed: true,
    reasonCode: "PARKED_DEMO_AUTHORIZED",
    reasonVi: "Xe mô phỏng đang dừng & máy chủ đã cấp quyền PARKED_DEMO — Giơ lòng bàn tay (Open Palm) để mở bảng ảo.",
    canDisableSafetyAlerts: false,
  };
}
