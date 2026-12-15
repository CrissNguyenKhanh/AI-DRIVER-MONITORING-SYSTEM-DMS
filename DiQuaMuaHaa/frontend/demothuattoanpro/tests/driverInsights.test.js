import test from "node:test";
import assert from "node:assert/strict";
import {DRIVER_FEATURE_SCHEMA,driverContextKey} from "../src/dms/temporalFeatureEngine.js";
import {assessEvidenceQuality,evaluatePersonalAnomaly,assessDistributionShift,FatigueTrendTracker,DriverEventReasoner} from "../src/dms/driverInsights.js";

const context={driverId:"d",streamId:"s",cameraId:"c",sessionId:"a"};
const feature=(t,overrides={})=>({schema:DRIVER_FEATURE_SCHEMA,context,window:{endMs:t},
  freshness:{eye:{status:"FRESH"},head:{status:"FRESH"}},
  coverage:{eye:{observedMs:3000,fraction:.9},head:{observedMs:3000,fraction:.9}},
  modelAvailability:{faceMesh:"READY",attention:"READY"},
  values:{eyeCalibrationQuality:"READY",ear:.3,headYaw:0,headPitch:0,perclos:.2,perclosCoverage:.8},...overrides});
const baseline={status:"PERSONAL_REFERENCE_READY",contextKey:driverContextKey(context),
  profile:{earMedian:.3,earMad:.004,headYaw:0,headYawStd:1,headPitch:0,headPitchStd:1}};

test("quality abstains on missing evidence and never fabricates a probability",()=>{
  const good=assessEvidenceQuality(feature(3000));
  assert.equal(good.status,"SUFFICIENT_RULE_INPUT");
  assert.equal(good.calibratedProbability,null);
  assert.equal(good.validatedEventDecision,null);
  const missing=feature(4000,{freshness:{eye:{status:"UNKNOWN"},head:{status:"FRESH"}}});
  assert.equal(assessEvidenceQuality(missing).status,"INSUFFICIENT");
  assert.equal(evaluatePersonalAnomaly(missing,baseline).status,"UNKNOWN");
  assert.equal(evaluatePersonalAnomaly(feature(3000),null).status,"INSUFFICIENT_BASELINE");
  assert.equal(assessEvidenceQuality(feature(3000,{values:{...feature(0).values,eyeCalibrationQuality:"COLLECTING"}})).status,
    "INSUFFICIENT");
  assert.equal(assessEvidenceQuality(feature(3000),{action:{evidence:{syncGapMs:400}}}).status,"DEGRADED");
});

test("session anomaly is a bounded scalar candidate, isolated by context",()=>{
  const candidate=evaluatePersonalAnomaly(feature(3000,{values:{...feature(0).values,ear:.20}}),baseline);
  assert.equal(candidate.status,"ANOMALY_CANDIDATE");
  assert.deepEqual(candidate.deviations,["EAR_BELOW_SESSION_REFERENCE"]);
  assert.equal(candidate.alertAuthorized,false);
  assert.equal(evaluatePersonalAnomaly(feature(3000,{context:{...context,sessionId:"other"}}),baseline).status,
    "INSUFFICIENT_BASELINE");
});

test("session-reference shift abstains on poor quality and never returns error probability",()=>{
  const normal=feature(3000),quality=assessEvidenceQuality(normal);
  assert.equal(assessDistributionShift(normal,baseline,quality).status,"IN_DISTRIBUTION");
  assert.equal(assessDistributionShift(normal,baseline,quality).calibratedErrorProbability,null);
  assert.equal(assessDistributionShift(normal,null,quality).status,"UNKNOWN");
  const shifted=feature(3000,{values:{...normal.values,headYaw:28}});
  assert.equal(assessDistributionShift(shifted,baseline,assessEvidenceQuality(shifted)).status,"POSSIBLE_SHIFT");
  const poor=feature(3000,{freshness:{eye:{status:"UNKNOWN"},head:{status:"FRESH"}}});
  assert.equal(assessDistributionShift(poor,baseline,assessEvidenceQuality(poor)).status,"LOW_QUALITY");
});

test("fatigue trend describes only observed PERCLOS and clears on gaps",()=>{
  const tracker=new FatigueTrendTracker();
  let result;
  for(let t=0;t<=12000;t+=2000)result=tracker.update(feature(t,{values:{...feature(0).values,perclos:t/20000}}));
  assert.equal(result.status,"OBSERVED_RISING");
  assert.equal(result.futureRiskProbability,null);
  result=tracker.update(feature(14000,{values:{...feature(0).values,perclos:null}}));
  assert.equal(result.status,"UNKNOWN");
  assert.equal(result.sampleCount,0);
});

test("fatigue trend ignores duplicate timestamps and refuses sparse history",()=>{
  const tracker=new FatigueTrendTracker();
  const first=tracker.update(feature(0));
  assert.deepEqual(tracker.update(feature(0,{values:{...feature(0).values,perclos:.9}})),first);
  assert.equal(tracker.update(feature(4000)).sampleCount,1);
  assert.equal(tracker.update(feature(6000,{modelAvailability:{faceMesh:"READY",attention:"UNAVAILABLE"}})).status,"UNKNOWN");
  assert.equal(tracker.update(feature(8000)).sampleCount,1);
});

test("event reasoner records transitions only and explains observed reasons",()=>{
  const reasoner=new DriverEventReasoner({maxEvents:2}),key=driverContextKey(context);
  const state=(t,value,reason)=>({contextKey:key,timestampMs:t,state:value,primaryReason:reason,
    evidenceSources:reason==="DISTRACTED"?[{code:reason}]:[]});
  reasoner.update(state(100,"UNKNOWN","INSUFFICIENT_OBSERVATION_COVERAGE"));
  reasoner.update(state(200,"UNKNOWN","INSUFFICIENT_OBSERVATION_COVERAGE"));
  const risk=reasoner.update(state(300,"DISTRACTION_EVIDENCE","DISTRACTED"),{status:"SUFFICIENT_RULE_INPUT"});
  assert.equal(risk.timeline.length,2);
  assert.match(risk.current.explanation.vi,/Hướng đầu/);
  assert.equal(risk.current.alertAuthorized,false);
  assert.equal(reasoner.update({...state(400,"ATTENTIVE","OBSERVED_ATTENTIVE_BASELINE"),contextKey:"other"}).timeline.length,1);
});
