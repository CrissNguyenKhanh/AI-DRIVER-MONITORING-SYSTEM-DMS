import { DMS_STATES } from "../dms/attention.js";
import { PROVENANCE, SMART_DRIVING_MODES } from "./combinedRiskEngine.js";

const vehicle = (id, lane, s, options = {}) => ({
  id,
  kind: options.kind || "vehicle",
  lane,
  s,
  x: options.x,
  speed: options.speed ?? 0,
  length: options.length ?? 4.6,
  width: options.width ?? 1.9,
  height: options.height,
  color: options.color,
  active: options.active ?? true,
  dynamic: options.dynamic ?? ((options.speed ?? 0) !== 0),
  braking: Boolean(options.braking),
  synthetic: true,
});

const pedestrian = (id, s, xStart, options = {}) => ({
  id,
  kind: "pedestrian",
  lane: 1,
  s,
  x: xStart,
  speed: 0,
  length: 0.9,
  width: 0.9,
  height: 1.72,
  active: options.active ?? true,
  dynamic: false,
  crossing: false,
  synthetic: true,
});

/**
 * 13 Smart Driving scenarios supporting BOTH Live DMS + Virtual Road and Offline Simulation.
 * Offline driver timelines are strictly separated and NEVER used when mode is LIVE_DMS_VIRTUAL_ROAD.
 */
const SCENARIO_LIST = [
  {
    id: "SD01",
    code: "NORMAL_DRIVING",
    nameEn: "Normal Driving",
    titleVi: "SD01 — Lái xe bình thường",
    descriptionVi: "Tài xế tỉnh táo, nhìn thẳng trên tuyến đường thông thoáng.",
    userActionVi: "Ngồi thẳng, mở mắt bình thường và nhìn thẳng vào màn hình/camera.",
    trafficSituationVi: "Đường 3 làn thông thoáng, không có vật cản hoặc xe phanh gấp.",
    expectedResponseVi: "Trạng thái NORMAL, xe mô phỏng giữ tốc độ ổn định (~65 km/h) và giữ làn.",
    expectedReasonCodes: ["ATTENTIVE_CLEAR_ROAD"],
    expectsSpeedDrop: false,
    expectsStop: false,
    simScenario: {
      id: "SD01",
      name: "Normal Driving",
      duration: 18,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [vehicle("far-cruiser", 2, 130, { speed: 19, color: 0x38bdf8 })],
      events: [],
      expected: "CONTINUE_MONITORING",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
    ],
  },
  {
    id: "SD02",
    code: "DROWSY_DRIVER",
    nameEn: "Drowsy Driver",
    titleVi: "SD02 — Tài xế buồn ngủ",
    descriptionVi: "Kiểm tra cảnh báo buồn ngủ trên đường trống (không tự đánh lái mù).",
    userActionVi: "Mắt lim dim / nhắm mắt nhiều nhịp để hệ thống ghi nhận dấu hiệu buồn ngủ.",
    trafficSituationVi: "Đường mô phỏng phía trước thông thoáng, tốc độ hành trình 65 km/h.",
    expectedResponseVi: "Phát cảnh báo buồn ngủ, giảm tốc nhẹ có kiểm soát và đề xuất nghỉ ngơi.",
    expectedReasonCodes: ["DRIVER_DROWSY_WARNING", "PROLONGED_EYE_CLOSURE_WARNING"],
    expectsSpeedDrop: true,
    expectsStop: false,
    simScenario: {
      id: "SD02",
      name: "Drowsy Driver",
      duration: 18,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [],
      events: [],
      expected: "DROWSY_WARNING_SLOWDOWN",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 2.0, state: DMS_STATES.DROWSY, drowsy: true, ear: 0.17, perclos: 0.56 },
    ],
  },
  {
    id: "SD03",
    code: "PROLONGED_EYE_CLOSURE",
    nameEn: "Prolonged Eye Closure",
    titleVi: "SD03 — Nhắm mắt kéo dài",
    descriptionVi: "Phân biệt rõ chớp mắt tự nhiên với nhắm mắt kéo dài nguy hiểm.",
    userActionVi: "Chớp mắt bình thường 2–3 lần (không cảnh báo), sau đó nhắm mắt liên tục > 1.8 giây.",
    trafficSituationVi: "Tuyến đường có xe chạy phía trước ở khoảng cách trung bình.",
    expectedResponseVi: "Chớp mắt bình thường bị bỏ qua; nhắm mắt kéo dài kích hoạt cảnh báo buồn ngủ & giảm tốc mô phỏng.",
    expectedReasonCodes: ["PROLONGED_EYE_CLOSURE_WARNING", "COMBINED_DROWSY_OBSTACLE"],
    expectsSpeedDrop: true,
    expectsStop: false,
    simScenario: {
      id: "SD03",
      name: "Prolonged Eye Closure",
      duration: 20,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [vehicle("mid-lead", 1, 95, { speed: 14, color: 0x60a5fa })],
      events: [],
      expected: "PROLONGED_CLOSURE_ALERT",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL, blinkTransient: true, ear: 0.28, perclos: 0.06 },
      { at: 2.5, state: DMS_STATES.DROWSY, prolongedEyeClosure: true, drowsy: true, ear: 0.13, perclos: 0.65 },
    ],
  },
  {
    id: "SD04",
    code: "REPEATED_YAWNING",
    nameEn: "Repeated Yawning",
    titleVi: "SD04 — Ngáp lặp lại / mệt mỏi",
    descriptionVi: "Ngáp 1 lần chỉ nhắc nhở nhẹ; ngáp lặp lại nhiều lần đề xuất nghỉ ngơi.",
    userActionVi: "Ngáp rõ miệng lần 1 (nhắc nhẹ), đợi 2 giây rồi ngáp lần 2 để kiểm tra nâng mức đề xuất nghỉ ngơi.",
    trafficSituationVi: "Đường cao tốc mô phỏng ổn định, không có vật cản đột ngột.",
    expectedResponseVi: "Ngáp lần 1: CAUTION nhắc nhẹ; Ngáp lặp lại: WARNING đề xuất nghỉ ngơi (không báo nhầm buồn ngủ khẩn cấp).",
    expectedReasonCodes: ["SINGLE_YAWN_REMINDER", "REPEATED_YAWN_SUGGEST_REST"],
    expectsSpeedDrop: false,
    expectsStop: false,
    simScenario: {
      id: "SD04",
      name: "Repeated Yawning",
      duration: 20,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [],
      events: [],
      expected: "YAWN_PROGRESSION",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 2.0, state: DMS_STATES.YAWNING, yawning: true, yawnCount: 1, mar: 0.72 },
      { at: 5.5, state: DMS_STATES.NORMAL, yawning: false, mar: 0.18 },
      { at: 8.0, state: DMS_STATES.YAWNING, yawning: true, yawnCount: 2, mar: 0.76 },
    ],
  },
  {
    id: "SD05",
    code: "DISTRACTED_DRIVER",
    nameEn: "Distracted Driver",
    titleVi: "SD05 — Tài xế mất tập trung",
    descriptionVi: "Quay đầu hoặc nhìn xuống kéo dài khi xe đang di chuyển.",
    userActionVi: "Quay đầu sang trái/phải hoặc cúi nhìn xuống kéo dài > 2 giây.",
    trafficSituationVi: "Đường 3 làn có phương tiện lưu thông ở các làn kế bên.",
    expectedResponseVi: "Phát cảnh báo mất tập trung và giải thích rõ hướng lệch đầu; không tự đánh lái khi đường trống.",
    expectedReasonCodes: ["DISTRACTED_DRIVER_WARNING", "LOOK_DOWN_WARNING"],
    expectsSpeedDrop: false,
    expectsStop: false,
    simScenario: {
      id: "SD05",
      name: "Distracted Driver",
      duration: 18,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [vehicle("side-car", 0, 50, { speed: 17, color: 0x94a3b8 })],
      events: [],
      expected: "DISTRACTION_WARNING",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 2.0, state: DMS_STATES.DISTRACTED, distracted: true, headAway: true },
    ],
  },
  {
    id: "SD06",
    code: "PHONE_VISIBILITY",
    nameEn: "Phone Visibility",
    titleVi: "SD06 — Điện thoại xuất hiện (nhìn thẳng)",
    descriptionVi: "Phân biệt rõ nhìn thấy điện thoại trong khung với mất tập trung được xác nhận.",
    userActionVi: "Giơ điện thoại lên cạnh khung hình nhưng mắt vẫn nhìn thẳng vào camera.",
    trafficSituationVi: "Đường mô phỏng bình thường, không có vật cản.",
    expectedResponseVi: "Chỉ hiển thị Phone Visibility (mức INFO); KHÔNG tự kích hoạt cảnh báo nguy hiểm giả.",
    expectedReasonCodes: ["PHONE_VISIBILITY_ONLY", "PHONE_GAZE_CANDIDATE_UNVALIDATED"],
    expectsSpeedDrop: false,
    expectsStop: false,
    simScenario: {
      id: "SD06",
      name: "Phone Visibility",
      duration: 18,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [],
      events: [],
      expected: "PHONE_VISIBILITY_NO_FALSE_ALARM",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL, phoneVisible: false },
      { at: 2.0, state: DMS_STATES.NORMAL, phoneVisible: true, phoneGazeCandidate: false },
    ],
  },
  {
    id: "SD07",
    code: "SUDDEN_BRAKING",
    nameEn: "Sudden Braking",
    titleVi: "SD07 — Xe phía trước phanh gấp",
    descriptionVi: "Xe dẫn đầu đang chạy bình thường đột ngột đạp phanh mạnh, đèn phanh đỏ sáng rực.",
    userActionVi: "Quan sát phía trước hoặc thử rời mắt ngắn để thấy khác biệt cảnh báo.",
    trafficSituationVi: "Xe phía trước cùng làn ở 54m chạy 15 m/s, phanh gấp về 0 m/s tại giây thứ 2.2.",
    expectedResponseVi: "Cảnh báo va chạm phía trước, tốc độ xe mô phỏng giảm thật sự và dừng an toàn trước đuôi xe trước.",
    expectedReasonCodes: ["ROAD_SUDDEN_BRAKING_EMERGENCY", "COMBINED_DROWSY_SUDDEN_BRAKING", "COMBINED_DISTRACTED_ROAD_HAZARD"],
    expectsSpeedDrop: true,
    expectsStop: true,
    simScenario: {
      id: "SD07",
      name: "Sudden Braking",
      duration: 20,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [
        vehicle("lead-braker", 1, 56, { speed: 15, color: 0xe11d48 }),
        vehicle("left-guard", 0, 32, { speed: 14, color: 0x64748b }),
        vehicle("right-guard", 2, 34, { speed: 14, color: 0x64748b }),
      ],
      events: [
        { at: 2.2, type: "OBSTACLE_DECEL", obstacleId: "lead-braker", targetSpeed: 0, deceleration: 7.5 },
      ],
      expected: "SIMULATED_EMERGENCY_BRAKE_STOP",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
    ],
  },
  {
    id: "SD08",
    code: "LANE_DEPARTURE",
    nameEn: "Lane Departure",
    titleVi: "SD08 — Xe lệch làn đường",
    descriptionVi: "Xe mô phỏng trôi lệch khỏi tâm làn; khi kết hợp tài xế mất tập trung sẽ nâng cấp rủi ro kết hợp.",
    userActionVi: "Quay đầu sang một bên khi xe bắt đầu trôi lệch làn ở giây thứ 2.",
    trafficSituationVi: "Xe mô phỏng bắt đầu trôi sang mép làn phải từ giây 2.0.",
    expectedResponseVi: "Cảnh báo lệch làn (hoặc rủi ro kết hợp nếu tài xế mất tập trung), giảm tốc và căn lại tâm làn trong mô phỏng.",
    expectedReasonCodes: ["ROAD_LANE_DEPARTURE_WARNING", "COMBINED_DISTRACTED_LANE_DEPARTURE"],
    expectsSpeedDrop: true,
    expectsStop: false,
    simScenario: {
      id: "SD08",
      name: "Lane Departure",
      duration: 18,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [vehicle("right-lane-car", 2, 75, { speed: 15, color: 0xf59e0b })],
      events: [
        { at: 1.8, type: "LANE_DRIFT", active: true, offset: 1.35, rate: 0.72 },
      ],
      expected: "LANE_DEPARTURE_ASSIST",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 1.5, state: DMS_STATES.DISTRACTED, distracted: true, headAway: true },
    ],
  },
  {
    id: "SD09",
    code: "PEDESTRIAN_CROSSING",
    nameEn: "Pedestrian Crossing",
    titleVi: "SD09 — Người đi bộ băng qua đường",
    descriptionVi: "Người đi bộ mặc áo phản quang bất ngờ bước từ lề đường vào làn di chuyển.",
    userActionVi: "Quan sát mô phỏng hoặc thử cúi nhìn xuống để kiểm tra phản ứng phanh khẩn cấp.",
    trafficSituationVi: "Người đi bộ xuất phát từ lề phải tại 68m và bước vào giữa làn tại giây thứ 1.6.",
    expectedResponseVi: "Cảnh báo va chạm người đi bộ và phanh khẩn cấp dừng xe trong mô phỏng trước vị trí băng qua.",
    expectedReasonCodes: ["ROAD_PEDESTRIAN_EMERGENCY", "COMBINED_DROWSY_PEDESTRIAN", "COMBINED_DISTRACTED_ROAD_HAZARD"],
    expectsSpeedDrop: true,
    expectsStop: true,
    simScenario: {
      id: "SD09",
      name: "Pedestrian Crossing",
      duration: 20,
      initialSpeed: 16,
      driverState: DMS_STATES.NORMAL,
      obstacles: [pedestrian("ped-cross-1", 68, 4.4)],
      events: [
        { at: 1.6, type: "OBSTACLE_CROSS", obstacleId: "ped-cross-1", lateralSpeed: 2.3, targetX: 0 },
      ],
      expected: "PEDESTRIAN_EMERGENCY_STOP",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
    ],
  },
  {
    id: "SD10",
    code: "ROAD_OBSTACLE",
    nameEn: "Road Obstacle",
    titleVi: "SD10 — Chướng ngại vật trên đường",
    descriptionVi: "Vật cản đứng yên chắn giữa làn trung tâm phía trước.",
    userActionVi: "Giữ tập trung hoặc thử mất tập trung để quan sát xe mô phỏng giảm tốc / xử lý chướng ngại vật.",
    trafficSituationVi: "Chướng ngại vật cố định chắn làn giữa tại 74m.",
    expectedResponseVi: "Cảnh báo vật cản phía trước và giảm tốc thực tế trong simulator.",
    expectedReasonCodes: ["ROAD_OBSTACLE_SLOWDOWN", "ROAD_CRITICAL_OBSTACLE", "COMBINED_DROWSY_OBSTACLE", "COMBINED_DISTRACTED_ROAD_HAZARD"],
    expectsSpeedDrop: true,
    expectsStop: false,
    simScenario: {
      id: "SD10",
      name: "Road Obstacle",
      duration: 20,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [
        vehicle("road-barrier", 1, 74, { kind: "barrier", speed: 0, length: 2.8, width: 2.1, height: 1.3 }),
      ],
      events: [],
      expected: "OBSTACLE_SLOWDOWN",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
    ],
  },
  {
    id: "SD11",
    code: "CAMERA_DISCONNECTED",
    nameEn: "Camera Disconnected",
    titleVi: "SD11 — Mất tín hiệu camera DMS",
    descriptionVi: "Xác minh khi camera DMS tắt/mất khuôn mặt: Driver Risk = UNKNOWN, nhưng Road Risk vẫn hoạt động độc lập.",
    userActionVi: "Bấm Dừng camera (hoặc che camera tạm thời) trong lúc kịch bản chạy.",
    trafficSituationVi: "Đường mô phỏng có vật cản phía trước tại 80m để kiểm chứng đánh giá Road Risk độc lập.",
    expectedResponseVi: "Driver Risk hiển thị UNKNOWN (không giả NORMAL); Road Risk vẫn phát hiện vật cản và giảm tốc có kiểm soát.",
    expectedReasonCodes: ["DRIVER_UNKNOWN_ROAD_INDEPENDENT", "DRIVER_UNKNOWN_ROAD_HAZARD", "DRIVER_UNKNOWN_CRITICAL_ROAD_HAZARD"],
    expectsSpeedDrop: true,
    expectsStop: false,
    simScenario: {
      id: "SD11",
      name: "Camera Disconnected",
      duration: 18,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [vehicle("indep-obstacle", 1, 84, { speed: 6, color: 0xf97316 })],
      events: [],
      expected: "UNKNOWN_DRIVER_INDEPENDENT_ROAD",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 2.0, state: DMS_STATES.UNKNOWN, available: false, reason: "CAMERA_DISCONNECTED" },
    ],
  },
  {
    id: "SD12",
    code: "COMBINED_HIGH_RISK",
    nameEn: "Combined High Risk",
    titleVi: "SD12 — Rủi ro kết hợp khẩn cấp",
    descriptionVi: "Tài xế nhắm mắt kéo dài ĐỒNG THỜI xe phía trước phanh gấp (kịch bản trình diễn chính).",
    userActionVi: "Nhắm mắt kéo dài (> 1.8 giây) ngay khi xe mô phỏng bắt đầu chạy để kích hoạt rủi ro kết hợp.",
    trafficSituationVi: "Xe phía trước cùng làn ở 58m đang chạy 14 m/s và phanh gấp về 0 m/s tại giây 2.5; 2 làn bên có xe.",
    expectedResponseVi: "Cảnh báo NGUY HIỂM KẾT HỢP, giải thích rõ cả DMS + Đường đi, phanh khẩn cấp dừng xe và khóa tốc độ cho đến khi hồi phục.",
    expectedReasonCodes: ["COMBINED_DROWSY_SUDDEN_BRAKING", "ROAD_SUDDEN_BRAKING_EMERGENCY"],
    expectsSpeedDrop: true,
    expectsStop: true,
    simScenario: {
      id: "SD12",
      name: "Combined High Risk",
      duration: 22,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [
        vehicle("combo-lead", 1, 58, { speed: 14, color: 0xef4444 }),
        vehicle("combo-left", 0, 30, { speed: 13, color: 0x64748b }),
        vehicle("combo-right", 2, 32, { speed: 13, color: 0x64748b }),
      ],
      events: [
        { at: 2.5, type: "OBSTACLE_DECEL", obstacleId: "combo-lead", targetSpeed: 0, deceleration: 7.2 },
      ],
      expected: "COMBINED_CRITICAL_EMERGENCY_STOP",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 1.8, state: DMS_STATES.DROWSY, prolongedEyeClosure: true, drowsy: true, ear: 0.12, perclos: 0.7 },
    ],
  },
  {
    id: "SD13",
    code: "DRIVER_RECOVERY",
    nameEn: "Driver Recovery",
    titleVi: "SD13 — Tài xế hồi phục sau cảnh báo",
    descriptionVi: "Kiểm tra Recovery Guard: sau cảnh báo buồn ngủ/mất tập trung, cần tỉnh táo ổn định >= 2 giây mới hồi phục.",
    userActionVi: "Nhắm mắt hoặc quay đầu 2–3 giây để lên cảnh báo, sau đó mở mắt nhìn thẳng liên tục >= 2.5 giây.",
    trafficSituationVi: "Đường mô phỏng thông thoáng để quan sát quá trình giảm tốc rồi phục hồi sạch sau recovery guard.",
    expectedResponseVi: "Cảnh báo kích hoạt rõ ràng, giữ Recovery Guard 2 giây khi mắt mở lại rồi chuyển về hồi phục an toàn (không kẹt cảnh báo).",
    expectedReasonCodes: ["RECOVERY_GUARD_CONFIRMED", "ATTENTIVE_CLEAR_ROAD"],
    expectsSpeedDrop: true,
    expectsStop: false,
    simScenario: {
      id: "SD13",
      name: "Driver Recovery",
      duration: 20,
      initialSpeed: 18,
      driverState: DMS_STATES.NORMAL,
      obstacles: [],
      events: [],
      expected: "CLEAN_RECOVERY_AFTER_HOLD",
    },
    offlineDriverTimeline: [
      { at: 0, state: DMS_STATES.NORMAL },
      { at: 1.8, state: DMS_STATES.DROWSY, prolongedEyeClosure: true, drowsy: true, ear: 0.14, perclos: 0.58 },
      { at: 6.0, state: DMS_STATES.NORMAL, prolongedEyeClosure: false, drowsy: false, ear: 0.30, perclos: 0.12 },
    ],
  },
];

export const SMART_DRIVING_SCENARIOS = Object.freeze(SCENARIO_LIST);
export const SMART_DRIVING_SCENARIO_MAP = Object.freeze(
  Object.fromEntries(SCENARIO_LIST.map((item) => [item.id, item])),
);

/**
 * Resolves scripted driver evidence ONLY for OFFLINE_SIMULATION mode.
 * Always marked provenance: SIMULATED so it can never pose as live webcam evidence.
 */
export function buildOfflineDriverEvidence(scenario, simTimeSeconds) {
  const entries = scenario?.offlineDriverTimeline || [];
  let active = { state: DMS_STATES.NORMAL };
  for (const item of entries) {
    if (simTimeSeconds + 1e-6 >= item.at) active = item;
  }
  const available = active.available !== false && active.state !== DMS_STATES.UNKNOWN;
  return {
    provenance: available ? PROVENANCE.SIMULATED : PROVENANCE.UNKNOWN,
    available,
    cameraOn: available,
    stale: false,
    observationAgeMs: 0,
    timestampMs: Math.round(simTimeSeconds * 1000),
    state: active.state || DMS_STATES.NORMAL,
    reason: active.reason || active.state || DMS_STATES.NORMAL,
    activeSignals: [],
    drowsinessStage: active.blinkTransient
      ? "BLINK_TRANSIENT"
      : active.prolongedEyeClosure
        ? "EYE_CLOSED_PROLONGED"
        : null,
    prolongedEyeClosure: Boolean(active.prolongedEyeClosure),
    blinkTransient: Boolean(active.blinkTransient),
    drowsy: Boolean(active.drowsy || active.state === DMS_STATES.DROWSY),
    yawning: Boolean(active.yawning || active.state === DMS_STATES.YAWNING),
    yawnCount: active.yawnCount ?? (active.yawning ? 1 : 0),
    headAway: Boolean(active.headAway || active.state === DMS_STATES.DISTRACTED),
    headDown: Boolean(active.headDown),
    distracted: Boolean(active.distracted || active.state === DMS_STATES.DISTRACTED),
    phoneVisible: Boolean(active.phoneVisible),
    phoneGazeCandidate: Boolean(active.phoneGazeCandidate),
    ear: active.ear ?? (available ? 0.31 : null),
    perclos: active.perclos ?? (available ? 0.06 : null),
    mar: active.mar ?? (available ? 0.18 : null),
    headPose: available ? { yaw: active.headAway ? 26 : 0, pitch: active.headDown ? -20 : 0, roll: 0, valid: true } : null,
    calibrationReady: available,
    shadowModels: [],
  };
}

/**
 * Honest scenario outcome evaluation — NEVER marks PASS just because simulation time ended.
 */
export function evaluateScenarioRunOutcome(scenario, runStats, mode) {
  if (!scenario || !runStats || runStats.elapsedSeconds < 0.25) {
    return {
      status: "IDLE",
      labelVi: "Chưa chạy",
      summaryVi: "Bấm Bắt đầu để chạy kịch bản và quan sát phản ứng thực tế.",
      matchedReasons: [],
    };
  }
  const observedReasons = new Set(runStats.observedReasons || []);
  const matchedReasons = (scenario.expectedReasonCodes || []).filter((code) => observedReasons.has(code));
  const speedDropped =
    Number.isFinite(runStats.initialSpeedKph) &&
    Number.isFinite(runStats.minSpeedKph) &&
    runStats.initialSpeedKph - runStats.minSpeedKph >= 8;
  const stopped = Number.isFinite(runStats.minSpeedKph) && runStats.minSpeedKph <= 1;

  if (mode === SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD && !runStats.sawLiveDriverFrame && scenario.id !== "SD11") {
    return {
      status: "WAITING_LIVE_INPUT",
      labelVi: "Chờ tín hiệu webcam thật",
      summaryVi: "Chưa có khung hình khuôn mặt hợp lệ từ webcam; hãy bật camera để kiểm chứng hành vi thực tế.",
      matchedReasons,
    };
  }

  const reasonMatch = matchedReasons.length > 0;
  const speedMatch = !scenario.expectsSpeedDrop || speedDropped;
  const stopMatch = !scenario.expectsStop || stopped;
  const recoveryMatch = scenario.id !== "SD13" || Boolean(runStats.observedRecovery);

  if (reasonMatch && speedMatch && stopMatch && recoveryMatch) {
    return {
      status: "OBSERVED",
      labelVi: "Đã quan sát đủ phản ứng",
      summaryVi: `Ghi nhận đúng mã lý do (${matchedReasons.join(", ")})${speedDropped ? `, tốc độ giảm xuống ${Math.round(runStats.minSpeedKph)} km/h` : ""}${runStats.observedRecovery ? ", đã xác nhận hồi phục sạch" : ""}.`,
      matchedReasons,
    };
  }

  if (reasonMatch || speedDropped) {
    return {
      status: "PARTIAL",
      labelVi: "Quan sát một phần",
      summaryVi: `Đã ghi nhận một phần dấu hiệu nhưng chưa đủ toàn bộ điều kiện mong đợi (${!reasonMatch ? "thiếu mã hành vi mục tiêu" : !stopMatch ? "chưa dừng xe mô phỏng" : !recoveryMatch ? "chưa hoàn tất recovery guard" : "chưa giảm tốc"}).`,
      matchedReasons,
    };
  }

  return {
    status: "NOT_OBSERVED",
    labelVi: "Chưa ghi nhận hành vi mục tiêu",
    summaryVi:
      mode === SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD
        ? "Kịch bản đã chạy nhưng hành vi người lái yêu cầu chưa xảy ra trên webcam thật (không tự đánh PASS)."
        : "Chưa ghi nhận sự kiện mục tiêu trong phiên chạy này.",
    matchedReasons,
  };
}
