import test from "node:test";
import assert from "node:assert/strict";
import {TemporalFeatureEngine} from "../src/dms/temporalFeatureEngine.js";
import {DriverStateFusion} from "../src/dms/driverStateFusion.js";

const context = {driverId:"driver-A",streamId:"stream-A",cameraId:"camera-A",sessionId:"session-A"};
const attention = (t, extra={}) => ({
  transport:{observation_timestamp_ms:t,context_key:JSON.stringify(context)},eye_state:"OPEN",ear:{average:.3},
  mouth:{mar:.2,state:"CLOSED",duration_seconds:0},
  head_pose:{yaw:0,pitch:0,roll:0,reason:"ok"},direction:"FORWARD",active_signals:[],
  ...extra,
});
const frame = (engine, t, extra={}) => engine.update({context,nowMs:t,attention:attention(t),faceModelState:"ready",...extra});

test("normal requires continuous observed eye and head coverage", () => {
  const engine=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  assert.equal(fusion.update(frame(engine,0)).state,"UNKNOWN");
  for(let t=250;t<=2000;t+=250) frame(engine,t);
  const result=fusion.update(frame(engine,2250));
  assert.equal(result.state,"ATTENTIVE");
  assert.equal(result.alertAuthorized,false);
  assert.equal(result.validationStatus,"BASELINE_SYNTHETIC_ONLY");
  assert.equal(result.observationCoverage.eye.observedMs,2250);
});

test("fresh backend evidence creates explainable fatigue, distraction and multi-risk states", () => {
  const engine=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  const risk=(t,signals,eye="CLOSED")=>fusion.update(frame(engine,t,{attention:attention(t,{
    eye_state:eye,active_signals:signals,direction:"LEFT",mouth:{mar:.5,state:"YAWNING",duration_seconds:2},
  })}));
  assert.equal(risk(0,["PROLONGED_EYE_CLOSURE"]).state,"FATIGUE_EVIDENCE");
  assert.equal(risk(250,["DISTRACTED"],"OPEN").state,"DISTRACTION_EVIDENCE");
  const both=risk(500,["YAWNING","DISTRACTED"],"OPEN");
  assert.equal(both.state,"MULTIPLE_SIGNALS");
  assert.deepEqual(both.evidenceSources.map(item=>item.source),["mouth","head"]);
  assert.equal(both.evidenceSources[0].timestampMs,500);
  assert.equal(both.recoveryState,"NONE");
});

test("missing or stale observations never become attentive", () => {
  const engine=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  for(let t=0;t<=2500;t+=250) fusion.update(frame(engine,t));
  const stale=engine.update({context,nowMs:4000,attention:attention(2500),faceModelState:"ready"});
  assert.equal(fusion.update(stale).state,"UNKNOWN");
  assert.equal(stale.values.eyeState,"UNKNOWN");
  assert.equal(stale.modelAvailability.attention,"UNAVAILABLE");
  assert.equal(engine.update({context,nowMs:4050,attention:attention(4050),
    faceModelState:"initialization_failed"}).values.eyeState,"UNKNOWN");
  const missing=engine.update({context,nowMs:4100,attention:attention(4100,{
    eye_state:"UNKNOWN",ear:{average:null},head_pose:{reason:"unavailable"},direction:"UNKNOWN"}),
    faceModelState:"ready"});
  assert.equal(missing.values.eyeState,"UNKNOWN");
  assert.equal(missing.freshness.head.status,"UNKNOWN");
  assert.equal(engine.update({context:{...context,sessionId:"session-B"},nowMs:4250,
    attention:attention(4250)}).coverage.eye.observedMs,0);
  assert.equal(engine.update({context:{...context,sessionId:"session-B"},nowMs:4500,
    attention:attention(4500),faceModelState:"ready"}).values.eyeState,"UNKNOWN");
});

test("phone and experimental target do not create distraction or phone alert", () => {
  const engine=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  const phone={...context,available:true,sourceStatus:"PHONE_DETECTED",capturedAt:0,prob:.8};
  const gaze={valid:true,context:JSON.stringify(context),timestampMs:0,direction:"DOWN",yaw:0,pitch:20};
  const result=fusion.update(frame(engine,0,{phone,gaze,
    gazeCalibration:{complete:true,quality:"REFERENCE_ONLY_UNVALIDATED"},
    candidate:{state:"POSSIBLE_PHONE_TARGET",validated:false,contextKey:JSON.stringify(context),observedAtMs:0}}));
  assert.equal(result.state,"UNKNOWN");
  assert.equal(result.features.phoneVisible,true);
  assert.equal(result.features.gazeDirection,"DOWN");
  assert.equal(result.alertAuthorized,false);
  assert.ok(result.reasonCodes.includes("PHONE_TARGET_EXPERIMENTAL"));
  const uncalibrated=frame(engine,125,{phone:{...phone,capturedAt:125},gaze:{...gaze,timestampMs:125},
    gazeCalibration:{complete:false}});
  assert.equal(uncalibrated.values.gazeDirection,"UNKNOWN");
  const oldCandidate=frame(engine,200,{phone:{...phone,capturedAt:200},gaze:{...gaze,timestampMs:200},
    gazeCalibration:{complete:true,quality:"REFERENCE_ONLY_UNVALIDATED"},
    candidate:{state:"POSSIBLE_PHONE_TARGET",validated:false,contextKey:"old-session",observedAtMs:200}});
  assert.equal(oldCandidate.values.phoneTargetCandidate,"UNKNOWN");
  const wrong=frame(engine,250,{phone:{...phone,capturedAt:250,sessionId:"other"}});
  assert.equal(wrong.freshness.phone.status,"UNKNOWN");
  assert.equal(wrong.values.phoneVisible,null);
});

test("phone visible with forward gaze and hand activity remain diagnostic", () => {
  const engine=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  const phone={...context,available:true,sourceStatus:"PHONE_DETECTED",capturedAt:0,prob:.9};
  const gaze={valid:true,context:JSON.stringify(context),timestampMs:0,direction:"FORWARD",yaw:0,pitch:0};
  const hand={context:JSON.stringify(context),timestampMs:0,state:"HAND_DETECTED",hands:[{}]};
  const result=fusion.update(frame(engine,0,{phone,gaze,hand,
    gazeCalibration:{complete:true,quality:"REFERENCE_ONLY_UNVALIDATED"}}));
  assert.equal(result.state,"UNKNOWN");
  assert.equal(result.features.phoneVisible,true);
  assert.equal(result.features.handActive,true);
  assert.ok(result.reasonCodes.includes("PHONE_VISIBLE_ONLY"));
  assert.equal(result.alertAuthorized,false);
});

test("recovery is observed only after enough fresh normal evidence", () => {
  const engine=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  fusion.update(frame(engine,0,{attention:attention(0,{eye_state:"CLOSED",active_signals:["PROLONGED_EYE_CLOSURE"]})}));
  assert.equal(fusion.update(frame(engine,250)).recoveryState,"AWAITING_CLEAR_EVIDENCE");
  for(let t=500;t<2000;t+=250) fusion.update(frame(engine,t));
  const recovered=fusion.update(frame(engine,2000));
  assert.equal(recovered.state,"ATTENTIVE");
  assert.equal(recovered.recoveryState,"RECOVERED");
});
