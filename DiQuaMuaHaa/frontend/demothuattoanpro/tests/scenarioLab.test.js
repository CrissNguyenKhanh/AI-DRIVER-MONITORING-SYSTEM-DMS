import test from "node:test";
import assert from "node:assert/strict";
import {SCENARIO_NAMES,syntheticScenario,replayScenario} from "../src/dms/scenarioLab.js";
import {ScenarioAlertPolicy} from "../src/dms/scenarioAlertPolicy.js";

test("all synthetic fixtures replay deterministically and remain separated from production",()=>{
  assert.equal(SCENARIO_NAMES.length,16);
  for(const name of SCENARIO_NAMES){
    const first=replayScenario(syntheticScenario(name));
    const again=replayScenario(syntheticScenario(name));
    assert.deepEqual(first,again,name);
    assert.equal(first.provenance,"SYNTHETIC_DEMO");
    assert.equal(first.productionAlerts,false);
    assert.equal(first.vehicleControl,false);
    assert.equal(first.timeline.length,21);
  }
});

test("scenario lab distinguishes phone visibility, hand candidate, missing model and recovery",()=>{
  const forward=replayScenario(syntheticScenario("PHONE_VISIBLE_EYES_FORWARD"));
  assert.equal(forward.timeline.at(-1).state,"ATTENTIVE");
  assert.equal(forward.warningCount,0);
  const target=replayScenario(syntheticScenario("PHONE_GAZE_TARGET_CANDIDATE"));
  assert.equal(target.timeline.at(-1).state,"ATTENTIVE");
  assert.equal(target.timeline.at(-1).gazeZone,"DOWN_REFERENCE");
  const hand=replayScenario(syntheticScenario("HAND_NEAR_PHONE"));
  assert.equal(hand.timeline.at(-1).action,"PHONE_NEAR_HAND");
  const missing=replayScenario(syntheticScenario("MISSING_CAMERA_MODEL"));
  assert.equal(missing.timeline.at(-1).state,"UNKNOWN");
  assert.ok(missing.timeline.at(-1).modelUnavailable.includes("hand"));
  const recovery=replayScenario(syntheticScenario("RECOVERY_AFTER_WARNING"));
  assert.equal(recovery.warningCount,1);
  assert.equal(recovery.timeline.at(-1).state,"ATTENTIVE");
  assert.ok(recovery.timeline.some(row=>row.alertPhase==="RECOVERING"));
  assert.ok(recovery.alertEvents.some(row=>row.to==="WARNING"&&row.simulatedWarning));
  assert.ok(recovery.alertEvents.some(row=>row.to==="RESOLVED"&&row.reason==="observed_recovery"));
  assert.ok(recovery.alertEvents.every(row=>row.productionAlertAuthorized===false));
});

test("scenario policy deduplicates warning and requires fresh recovery",()=>{
  const policy=new ScenarioAlertPolicy({warningDwellMs:500,recoveryDwellMs:500});
  const fusion=(t,state="FATIGUE_EVIDENCE")=>({schema:"driver-state-fusion-v2",
    contextKey:"context",timestampMs:t,inferenceStatus:"RULES_EVALUATED",state,
    evidenceSources:state==="FATIGUE_EVIDENCE"?[{code:"PROLONGED_EYE_CLOSURE"}]:[]});
  assert.equal(policy.update(fusion(0)).phase,"EVIDENCE_ACCUMULATING");
  assert.equal(policy.update(fusion(500)).phase,"WARNING");
  assert.equal(policy.update(fusion(500)).warningCount,1);
  assert.equal(policy.update(fusion(750)).warningCount,1);
  assert.equal(policy.update(fusion(1000,"ATTENTIVE")).phase,"RECOVERING");
  assert.equal(policy.update(fusion(1250,"UNKNOWN")).phase,"OBSERVING");
  assert.equal(policy.update(fusion(1500,"ATTENTIVE")).phase,"OBSERVING");
  const disabled=policy.update(fusion(1750),{mode:"PRODUCTION"});
  assert.equal(disabled.simulatedWarning,false);
  assert.equal(disabled.audioAuthorized,false);
});

test("multiple concurrent signals escalate simulated severity without repeated warning",()=>{
  const report=replayScenario(syntheticScenario("MULTIPLE_SIGNALS"));
  assert.equal(report.timeline.at(-1).state,"MULTIPLE_SIGNALS");
  assert.equal(report.warningCount,1);
  assert.ok(report.timeline.some(row=>row.alertPhase==="WARNING"));
  assert.equal(report.productionAlerts,false);
});

test("ground truth comparison reports confusion and errors only for supplied labels",()=>{
  const events=syntheticScenario("LONG_EYE_CLOSURE");
  const result=replayScenario(events);
  assert.equal(result.errorAnalysis.compared,events.filter(row=>row.expectedState).length);
  assert.ok(result.confusionMatrix.FATIGUE_EVIDENCE);
  assert.equal(result.validationStatus,"SYNTHETIC_NOT_REAL_VALIDATION");
});

test("Scenario Lab 2.0 keeps benign lookalikes and unknown target separate",()=>{
  for(const name of ["BLINK_ONLY","TALKING_NOT_YAWNING","LOOKING_DOWN_NO_PHONE",
    "PHONE_TARGET_UNKNOWN","HAND_GESTURE"]){
    const report=replayScenario(syntheticScenario(name));
    assert.equal(report.timeline.at(-1).state,"ATTENTIVE",name);
    assert.equal(report.warningCount,0,name);
    assert.equal(report.timeline.at(-1).expectedState,"ATTENTIVE");
  }
  const phone=replayScenario(syntheticScenario("PHONE_IN_HAND_EYES_FORWARD"));
  assert.equal(phone.timeline.at(-1).action,"PHONE_IN_HAND");
  assert.equal(phone.timeline.at(-1).state,"ATTENTIVE");
  assert.equal(phone.productionAlerts,false);
  assert.equal(phone.candidateModel,"NONE_VALIDATED");
  assert.equal(phone.processingMs,null);
  assert.ok(phone.eventHistory.length>0);
});

test("replay timing is scoped to synthetic rules, never model inference",()=>{
  const report=replayScenario(syntheticScenario("NORMAL"),{measurePerformance:true});
  assert.ok(report.processingMs>=0);
  assert.equal(report.performanceScope,"SCENARIO_REPLAY_ONLY_NO_MODEL_INFERENCE");
});
