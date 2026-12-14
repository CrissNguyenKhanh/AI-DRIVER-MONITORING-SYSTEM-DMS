import test from "node:test";
import assert from "node:assert/strict";
import {DriverActionRecognizer} from "../src/dms/driverActionRecognition.js";
import {GazeZoneTracker} from "../src/dms/gazeZones.js";
import {TemporalFeatureEngine} from "../src/dms/temporalFeatureEngine.js";

const context={driverId:"driver-A",streamId:"stream-A",cameraId:"camera-A",sessionId:"session-A"};
const hand=(t,x=.8,y=.8)=>({state:"HAND_DETECTED",context:JSON.stringify(context),timestampMs:t,
  hands:[{landmarks:Array.from({length:21},()=>({x,y,z:0}))}]});
const grippingHand=t=>{
  const observation=hand(t,.3,.3);
  observation.hands[0].landmarks[4]={x:.15,y:.2,z:0};
  observation.hands[0].landmarks[8]={x:.25,y:.2,z:0};
  observation.hands[0].landmarks[9]={x:.24,y:.26,z:0};
  return observation;
};
const phone=t=>({...context,available:true,sourceStatus:"PHONE_DETECTED",capturedAt:t,
  boxes:[{x1:.15,y1:.15,x2:.25,y2:.25}]});
const gaze=(t,direction="FORWARD")=>({valid:true,context:JSON.stringify(context),timestampMs:t,
  direction,yaw:direction==="FORWARD"?0:10,pitch:0});
const calibration={complete:true,quality:"REFERENCE_ONLY_UNVALIDATED"};

test("action candidate requires sustained synchronized geometry and never authorizes alert",()=>{
  const engine=new DriverActionRecognizer();
  const frame=(t,handValue)=>engine.update({context,nowMs:t,hand:handValue,phone:phone(t)});
  assert.equal(frame(0,grippingHand(0)).action,"UNKNOWN");
  assert.equal(frame(250,grippingHand(250)).reason,"evidence_accumulating");
  const result=frame(500,grippingHand(500));
  assert.equal(result.action,"PHONE_IN_HAND");
  assert.equal(result.evidence.opposingFingertips,true);
  assert.equal(result.alertAuthorized,false);
  assert.equal(result.classificationStatus,"CANDIDATE_ONLY");
  assert.equal(frame(750,hand(750,.8,.8)).action,"NO_RECOGNIZED_ACTION");
});

test("action ignores stale, crossed, ambiguous, and duplicate evidence",()=>{
  const engine=new DriverActionRecognizer();
  const input=(t,overrides={})=>engine.update({context,nowMs:t,hand:hand(t,.2,.2),phone:phone(t),...overrides});
  assert.equal(input(0).action,"UNKNOWN");
  assert.equal(input(0).reason,"duplicate_or_old_observation");
  assert.equal(input(1000,{hand:hand(0,.2,.2)}).action,"UNKNOWN");
  assert.equal(input(1250,{phone:{...phone(1250),sessionId:"B"}}).action,"UNKNOWN");
  assert.equal(input(1500,{phone:{...phone(1500),boxes:[phone(1500).boxes[0],phone(1500).boxes[0]]}}).action,"UNKNOWN");
  assert.equal(input(1750,{context:{...context,streamId:"other"}}).action,"UNKNOWN");
});

test("phone near ear needs independent face and hand geometry; old face cannot trigger",()=>{
  const engine=new DriverActionRecognizer({minDwellMs:0});
  const landmarks=Array.from({length:468},()=>({x:.5,y:.5,z:0}));
  landmarks[234]={x:.2,y:.2,z:0};
  const face=t=>({state:"FACE_DETECTED",context:JSON.stringify(context),timestampMs:t,landmarks});
  const input=(t,faceValue)=>engine.update({context,nowMs:t,hand:grippingHand(t),phone:phone(t),face:faceValue});
  assert.equal(input(0,face(0)).action,"PHONE_NEAR_EAR");
  assert.equal(input(1000,face(0)).action,"PHONE_IN_HAND");
});

test("overlapping fingertips and relative hand motion cannot imply a grip",()=>{
  const engine=new DriverActionRecognizer();
  for(const t of [0,250,500]){
    const result=engine.update({context,nowMs:t,hand:hand(t,.2,.2),phone:phone(t)});
    if(t===500){assert.equal(result.action,"PHONE_NEAR_HAND");
      assert.equal(result.evidence.phoneGripCandidate,false);}
  }
  engine.reset();
  engine.update({context,nowMs:1000,hand:grippingHand(1000),phone:phone(1000)});
  const shifted=grippingHand(1250);
  shifted.hands[0].landmarks[0]={x:.45,y:.3,z:0};
  const result=engine.update({context,nowMs:1250,hand:shifted,phone:phone(1250)});
  assert.equal(result.evidence.gripMotionConsistent,false);
  assert.equal(result.action,"UNKNOWN");
});

test("reference gaze zones record dwell and recovery, never phone fixation",()=>{
  const tracker=new GazeZoneTracker();
  const input=(t,direction,cal=calibration)=>tracker.update({context,nowMs:t,gaze:gaze(t,direction),calibration:cal});
  assert.equal(input(0,"FORWARD").zone,"FORWARD_REFERENCE");
  assert.equal(input(250,"FORWARD").dwellMs,250);
  assert.equal(input(500,"DOWN").zone,"DOWN_REFERENCE");
  const recovered=input(750,"FORWARD");
  assert.equal(recovered.transitionCount,2);
  assert.equal(recovered.recoveryToForwardReference,true);
  assert.equal(recovered.phoneFixationConfirmed,false);
  assert.equal(input(1000,"DOWN",{complete:false}).zone,"UNKNOWN");
  assert.equal(input(1250,"DOWN",{complete:false}).missingGazeDurationMs,250);
  assert.equal(tracker.update({context:{...context,cameraId:"new"},nowMs:1500}).transitionCount,0);
});

test("camera reference heatmap counts missing time without claiming screen fixation",()=>{
  const tracker=new GazeZoneTracker();
  tracker.update({context,nowMs:0,gaze:gaze(0),calibration});
  const forward=tracker.update({context,nowMs:250,gaze:gaze(250),calibration});
  assert.equal(forward.referenceHeatmap.timeSpentMs.FORWARD_REFERENCE,250);
  const missing=tracker.update({context,nowMs:500,gaze:{...gaze(500),valid:false},calibration});
  assert.equal(missing.referenceHeatmap.timeSpentMs.UNKNOWN,250);
  assert.equal(missing.referenceHeatmap.unknownCoverage,.5);
  assert.equal(missing.referenceHeatmap.spatialAccuracy,"NOT_VALIDATED");
  assert.equal(missing.phoneFixationConfirmed,false);
});

test("temporal short/medium/long windows reset on stream change and missing evidence",()=>{
  const engine=new TemporalFeatureEngine();
  const attention=t=>({transport:{observation_timestamp_ms:t,context_key:JSON.stringify(context)},
    eye_state:"OPEN",ear:{average:.3},mouth:{mar:.2,state:"CLOSED"},
    head_pose:{yaw:0,pitch:0,roll:0,reason:"ok"},direction:"FORWARD",active_signals:[]});
  for(let t=0;t<=12000;t+=250) engine.update({context,nowMs:t,attention:attention(t),faceModelState:"ready"});
  const result=engine.update({context,nowMs:12250,attention:attention(12250),faceModelState:"ready"});
  assert.equal(result.temporalWindows.short.coverage.eye.observedMs,2000);
  assert.equal(result.temporalWindows.medium.coverage.eye.observedMs,10000);
  assert.equal(result.temporalWindows.long.coverage.eye.observedMs,12250);
  const missing=engine.update({context,nowMs:12500,attention:attention(11000),faceModelState:"ready"});
  assert.equal(missing.temporalWindows.long.coverage.eye.observedMs,0);
  assert.equal(engine.update({context:{...context,streamId:"new"},nowMs:12750,
    attention:attention(12750),faceModelState:"ready"}).temporalWindows.long.coverage.eye.observedMs,0);
});

test("invalid negative and future timestamps cannot enter feature history",()=>{
  const engine=new TemporalFeatureEngine();
  const attention=t=>({transport:{observation_timestamp_ms:t,context_key:JSON.stringify(context)},
    eye_state:"OPEN",ear:{average:.3},mouth:{mar:.2,state:"CLOSED"},
    head_pose:{yaw:0,pitch:0,roll:0,reason:"ok"},direction:"FORWARD",active_signals:[]});
  assert.equal(engine.update({context,nowMs:100,attention:attention(-1),
    faceModelState:"ready"}).values.eyeState,"UNKNOWN");
  assert.equal(engine.update({context,nowMs:150,attention:attention(151),
    faceModelState:"ready"}).values.eyeState,"UNKNOWN");
  assert.equal(engine.update({context,nowMs:200,attention:attention(200),
    faceModelState:"ready"}).coverage.eye.observedMs,0);
});
