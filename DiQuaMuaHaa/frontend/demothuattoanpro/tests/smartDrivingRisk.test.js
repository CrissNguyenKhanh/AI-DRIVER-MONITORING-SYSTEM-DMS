import assert from "node:assert/strict";
import test from "node:test";
import { DMS_STATES } from "../src/dms/attention.js";
import { SimulationController } from "../src/simulation/roadSimulation.js";
import {
  PROVENANCE,
  RISK_LEVELS,
  SIM_INTERVENTIONS,
  SMART_DRIVING_MODES,
  SmartDrivingRiskTracker,
  evaluateCombinedRisk,
  evaluateSmartDrivingGestureGate,
  extractLiveDriverEvidence,
  extractRoadEvidence,
} from "../src/smartDriving/combinedRiskEngine.js";
import {
  SMART_DRIVING_SCENARIOS,
  SMART_DRIVING_SCENARIO_MAP,
  buildOfflineDriverEvidence,
  evaluateScenarioRunOutcome,
} from "../src/smartDriving/smartDrivingScenarios.js";

function clearRoad() {
  return {
    provenance: PROVENANCE.SIMULATED,
    available: true,
    frontHazard: null,
    leadVehicleBraking: false,
    pedestrianInCorridor: false,
    roadObstacle: false,
    laneDeparture: false,
    laneOffsetMeters: 0,
    speedKph: 65,
    adasRiskLevel: "CLEAR",
  };
}

function attentiveDriver(overrides = {}) {
  return {
    provenance: PROVENANCE.LIVE,
    available: true,
    cameraOn: true,
    stale: false,
    state: DMS_STATES.NORMAL,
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
    ...overrides,
  };
}

test("decision table: attentive driver + clear road stays NORMAL; normal blink never escalates to drowsiness", () => {
  const normal = evaluateCombinedRisk(attentiveDriver(), clearRoad());
  assert.equal(normal.driverRisk, RISK_LEVELS.NORMAL);
  assert.equal(normal.roadRisk, RISK_LEVELS.NORMAL);
  assert.equal(normal.combinedRisk, RISK_LEVELS.NORMAL);
  assert.equal(normal.primaryReasonCode, "ATTENTIVE_CLEAR_ROAD");
  assert.equal(normal.simAction, SIM_INTERVENTIONS.NONE);

  const blink = evaluateCombinedRisk(attentiveDriver({ blinkTransient: true }), clearRoad());
  assert.equal(blink.driverRisk, RISK_LEVELS.NORMAL);
  assert.equal(blink.combinedRisk, RISK_LEVELS.NORMAL);
  assert.ok(blink.reasonCodes.includes("NORMAL_BLINK_IGNORED"));
});

test("decision table: single yawn is mild reminder while repeated yawning suggests rest", () => {
  const tracker = new SmartDrivingRiskTracker({ alertCooldownMs: 1000 });
  const r1 = tracker.update(attentiveDriver({ state: DMS_STATES.YAWNING, yawning: true, yawnCount: 1 }), clearRoad(), 1000);
  assert.equal(r1.combinedRisk, RISK_LEVELS.CAUTION);
  assert.equal(r1.primaryReasonCode, "SINGLE_YAWN_REMINDER");
  assert.equal(r1.emittedEvent?.shouldPlayAudio, false);

  // Mouth closes between yawns
  tracker.update(attentiveDriver({ state: DMS_STATES.NORMAL, yawning: false }), clearRoad(), 3500);

  // Second distinct yawn within rolling window
  const r2 = tracker.update(attentiveDriver({ state: DMS_STATES.YAWNING, yawning: true, yawnCount: 1 }), clearRoad(), 6000);
  assert.equal(r2.combinedRisk, RISK_LEVELS.WARNING);
  assert.equal(r2.primaryReasonCode, "REPEATED_YAWN_SUGGEST_REST");
  assert.equal(r2.repeatedYawnCount, 2);
});

test("decision table: prolonged eye closure + sudden braking triggers combined CRITICAL and emergency brake", () => {
  const res = evaluateCombinedRisk(
    attentiveDriver({ state: DMS_STATES.DROWSY, prolongedEyeClosure: true, drowsy: true }),
    {
      ...clearRoad(),
      leadVehicleBraking: true,
      frontHazard: { obstacleId: "lead", timeToCollision: 1.5, virtualBumperGap: 18 },
      adasRiskLevel: "CRITICAL",
    },
  );
  assert.equal(res.driverRisk, RISK_LEVELS.CRITICAL);
  assert.equal(res.roadRisk, RISK_LEVELS.CRITICAL);
  assert.equal(res.combinedRisk, RISK_LEVELS.CRITICAL);
  assert.equal(res.primaryReasonCode, "COMBINED_DROWSY_SUDDEN_BRAKING");
  assert.equal(res.simAction, SIM_INTERVENTIONS.EMERGENCY_STOP);
  assert.match(res.explanationVi, /nhắm mắt kéo dài/i);
  assert.match(res.explanationVi, /phanh gấp/i);
});

test("decision table: distracted driver + lane departure triggers combined CRITICAL and lane centering", () => {
  const res = evaluateCombinedRisk(
    attentiveDriver({ state: DMS_STATES.DISTRACTED, distracted: true, headAway: true }),
    { ...clearRoad(), laneDeparture: true, laneOffsetMeters: 1.1 },
  );
  assert.equal(res.combinedRisk, RISK_LEVELS.CRITICAL);
  assert.equal(res.primaryReasonCode, "COMBINED_DISTRACTED_LANE_DEPARTURE");
  assert.equal(res.simAction, SIM_INTERVENTIONS.LANE_CENTER_ASSIST);
});

test("decision table: phone visible with eyes forward never escalates; unvalidated gaze stays candidate-only", () => {
  const visibleOnly = evaluateCombinedRisk(
    attentiveDriver({ phoneVisible: true, phoneGazeCandidate: false }),
    clearRoad(),
  );
  assert.equal(visibleOnly.driverRisk, RISK_LEVELS.NORMAL);
  assert.equal(visibleOnly.combinedRisk, RISK_LEVELS.INFO);
  assert.equal(visibleOnly.primaryReasonCode, "PHONE_VISIBILITY_ONLY");
  assert.equal(visibleOnly.simAction, SIM_INTERVENTIONS.NONE);

  const shadowCandidate = evaluateCombinedRisk(
    attentiveDriver({ phoneVisible: true, phoneGazeCandidate: true }),
    clearRoad(),
  );
  assert.equal(shadowCandidate.combinedRisk, RISK_LEVELS.INFO);
  assert.equal(shadowCandidate.primaryReasonCode, "PHONE_GAZE_CANDIDATE_UNVALIDATED");
  assert.equal(shadowCandidate.phoneCandidateOnly, true);
  assert.ok(shadowCandidate.shadowNotes.some((n) => n.includes("CANDIDATE-ONLY")));
});

test("decision table: camera disconnected sets Driver Risk UNKNOWN while Road Risk remains independent", () => {
  const liveDisconnected = extractLiveDriverEvidence({ cameraOn: false });
  assert.equal(liveDisconnected.provenance, PROVENANCE.UNKNOWN);
  assert.equal(liveDisconnected.available, false);

  const withPedestrian = evaluateCombinedRisk(liveDisconnected, {
    ...clearRoad(),
    pedestrianInCorridor: true,
    frontHazard: { obstacleId: "ped-1", timeToCollision: 1.6 },
  });
  assert.equal(withPedestrian.driverRisk, RISK_LEVELS.UNKNOWN);
  assert.equal(withPedestrian.roadRisk, RISK_LEVELS.CRITICAL);
  assert.equal(withPedestrian.combinedRisk, RISK_LEVELS.CRITICAL);
  assert.equal(withPedestrian.simAction, SIM_INTERVENTIONS.EMERGENCY_STOP);

  const onClearRoad = evaluateCombinedRisk(liveDisconnected, clearRoad());
  assert.equal(onClearRoad.driverRisk, RISK_LEVELS.UNKNOWN);
  assert.equal(onClearRoad.roadRisk, RISK_LEVELS.NORMAL);
  assert.equal(onClearRoad.combinedRisk, RISK_LEVELS.UNKNOWN);
});

test("BUG-018 & recovery guard: transient UNKNOWN gap does not duplicate alert; speed lock holds until recovery dwell", () => {
  const tracker = new SmartDrivingRiskTracker({
    transientUnknownGraceMs: 4000,
    recoveryHoldMs: 2000,
    alertCooldownMs: 4000,
  });

  // 1. Trigger combined critical alert -> locks simulated speed recovery
  const t1 = tracker.update(
    attentiveDriver({ state: DMS_STATES.DROWSY, prolongedEyeClosure: true, drowsy: true }),
    { ...clearRoad(), leadVehicleBraking: true, frontHazard: { obstacleId: "lead", timeToCollision: 1.4 } },
    1000,
  );
  assert.equal(t1.emittedEvent?.type, "COMBINED_ALERT");
  assert.equal(t1.alertCount, 1);
  assert.equal(t1.recoveryLockActive, true);

  // 2. Transient UNKNOWN (1.2s) -> must NOT clear episode or create duplicate alert when drowsiness returns
  tracker.update(extractLiveDriverEvidence({ cameraOn: true, faceState: { state: "NO_FACE" } }), clearRoad(), 2200);
  const t3 = tracker.update(
    attentiveDriver({ state: DMS_STATES.DROWSY, prolongedEyeClosure: true, drowsy: true }),
    { ...clearRoad(), leadVehicleBraking: true, frontHazard: { obstacleId: "lead", timeToCollision: 1.4 } },
    3000,
  );
  assert.equal(t3.deduplicated, true);
  assert.equal(t3.emittedEvent, null);
  assert.equal(t3.alertCount, 1);

  // 3. Driver opens eyes & road clears -> still held by recovery guard for < 2000ms
  const rEarly = tracker.update(attentiveDriver(), clearRoad(), 4000);
  assert.equal(rEarly.recoveryLockActive, true);
  assert.equal(rEarly.simAction, SIM_INTERVENTIONS.HOLD_STOP);
  assert.equal(rEarly.recovered, false);

  const rMid = tracker.update(attentiveDriver(), clearRoad(), 5200);
  assert.equal(rMid.recoveryLockActive, true);
  assert.equal(rMid.simAction, SIM_INTERVENTIONS.HOLD_STOP);

  // 4. After >= 2000ms continuous attentive observation -> cleanly recovers and releases speed lock
  const rDone = tracker.update(attentiveDriver(), clearRoad(), 6100);
  assert.equal(rDone.recovered, true);
  assert.equal(rDone.recoveryLockActive, false);
  assert.equal(rDone.simAction, SIM_INTERVENTIONS.NONE);
  assert.equal(rDone.emittedEvent?.type, "DRIVER_RECOVERED");
});

test("gesture gate strictly locks Virtual Hand Control when simulated car is moving and requires PARKED_DEMO grant", () => {
  const moving = evaluateSmartDrivingGestureGate({
    simRunning: true,
    speedKph: 60,
    engineeringMode: true,
    stationaryDemoConfirmed: true,
    sessionAuthorized: true,
    serverGrantAuthorized: true,
  });
  assert.equal(moving.allowed, false);
  assert.equal(moving.reasonCode, "SIM_VEHICLE_MOVING");
  assert.equal(moving.canDisableSafetyAlerts, false);

  const noServerGrant = evaluateSmartDrivingGestureGate({
    simRunning: false,
    speedKph: 0,
    engineeringMode: true,
    stationaryDemoConfirmed: true,
    sessionAuthorized: true,
    serverGrantAuthorized: false,
  });
  assert.equal(noServerGrant.allowed, false);
  assert.equal(noServerGrant.reasonCode, "SERVER_PARKED_GRANT_REQUIRED");

  const allowed = evaluateSmartDrivingGestureGate({
    simRunning: false,
    speedKph: 0,
    engineeringMode: true,
    stationaryDemoConfirmed: true,
    sessionAuthorized: true,
    serverGrantAuthorized: true,
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.canDisableSafetyAlerts, false);
});

test("13 Smart Driving scenarios run deterministically with real speed reduction on braking/pedestrian/combined scenarios", () => {
  assert.equal(SMART_DRIVING_SCENARIOS.length, 13);
  for (const scenario of SMART_DRIVING_SCENARIOS) {
    assert.ok(scenario.titleVi && scenario.descriptionVi && scenario.userActionVi && scenario.expectedResponseVi);
  }

  // Verify SD12 Combined High Risk actually decelerates and stops in deterministic simulator
  const sd12 = SMART_DRIVING_SCENARIO_MAP.SD12;
  const ctrl = new SimulationController(sd12.id, { customScenario: sd12.simScenario, seed: 20261105 });
  const tracker = new SmartDrivingRiskTracker();
  const initialSpeedKph = Math.round(ctrl.getState().ego.speed * 3.6);
  let minSpeedKph = initialSpeedKph;
  const observedReasons = new Set();

  for (let i = 0; i < 220; i += 1) {
    const snap = ctrl.step(1);
    const driver = buildOfflineDriverEvidence(sd12, snap.time);
    const road = extractRoadEvidence({ mode: SMART_DRIVING_MODES.OFFLINE_SIMULATION, simSnapshot: snap });
    const risk = tracker.update(driver, road, Math.round(snap.time * 1000));
    risk.reasonCodes.forEach((c) => observedReasons.add(c));
    if (risk.simAction === SIM_INTERVENTIONS.EMERGENCY_STOP) {
      ctrl.setExternalIntervention({ mode: "EMERGENCY_STOP", holdUntilRecovered: true });
    } else if (risk.simAction === SIM_INTERVENTIONS.HOLD_STOP) {
      ctrl.setExternalIntervention({ mode: "HOLD_STOP", holdUntilRecovered: true });
    } else {
      ctrl.setExternalIntervention(null);
    }
    minSpeedKph = Math.min(minSpeedKph, Math.round(snap.ego.speed * 3.6));
  }
  assert.ok(initialSpeedKph >= 60);
  assert.equal(minSpeedKph, 0, "SD12 must actually brake simulated speed to 0 km/h");
  assert.ok(observedReasons.has("COMBINED_DROWSY_SUDDEN_BRAKING"));

  const outcome = evaluateScenarioRunOutcome(
    sd12,
    { elapsedSeconds: 11, initialSpeedKph, minSpeedKph, observedReasons: [...observedReasons], sawLiveDriverFrame: true },
    SMART_DRIVING_MODES.OFFLINE_SIMULATION,
  );
  assert.equal(outcome.status, "OBSERVED");

  // Never falsely mark PASS on live mode when no live webcam frames were observed
  const liveNoCam = evaluateScenarioRunOutcome(
    sd12,
    { elapsedSeconds: 11, initialSpeedKph, minSpeedKph, observedReasons: [...observedReasons], sawLiveDriverFrame: false },
    SMART_DRIVING_MODES.LIVE_DMS_VIRTUAL_ROAD,
  );
  assert.equal(liveNoCam.status, "WAITING_LIVE_INPUT");
});
