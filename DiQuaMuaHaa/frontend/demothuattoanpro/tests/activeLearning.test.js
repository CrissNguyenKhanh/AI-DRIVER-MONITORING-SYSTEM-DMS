import test from "node:test";
import assert from "node:assert/strict";
import {ActiveLearningRecorder} from "../src/dms/activeLearning.js";
import {DriverActionRecognizer} from "../src/dms/driverActionRecognition.js";
import {driverContextKey} from "../src/dms/temporalFeatureEngine.js";

const context={driverId:"real-id-must-not-export",streamId:"stream",cameraId:"camera",sessionId:"session"};
const tokens={participantToken:`p-${"a".repeat(32)}`,sessionToken:`s-${"b".repeat(32)}`,
  recordingToken:`r-${"c".repeat(32)}`};
function candidate(t){
  return {contextKey:driverContextKey(context),observedAtMs:t,action:"PHONE_IN_HAND",
    reason:"opposing_fingertips_and_consistent_motion",classificationStatus:"CANDIDATE_ONLY",
    evidence:{schema:"driver-action-features-v2",handCount:1,phoneConfidence:.8,
      wristX:.3,wristY:.3,wristMotionPerSecond:0,phoneMotionPerSecond:0,
      relativeMotionPerSecond:0,headYaw:0,headPitch:0,headRoll:0,syncGapMs:20,
      phoneVisible:true,handNearPhone:true,phoneGripCandidate:true,
      opposingFingertips:true,gripMotionConsistent:true,phoneNearFace:false,
      faceReferenceAvailable:false,controlEvent:false,gazeDirection:"UNKNOWN",
      phoneBox:{x1:.1,y1:.1,x2:.2,y2:.2},visibility:"OBSERVED",occlusion:"NOT_ASSESSED",
      landmarks:[{x:.1,y:.1}]}};
}
test("action study requires opt-in and exports only allowlisted scalar research data",()=>{
  const study=new ActiveLearningRecorder();
  assert.throws(()=>study.start({nowMs:0,consent:false,stationary:true,...tokens,context}),/consent/);
  study.start({nowMs:0,consent:true,stationary:true,...tokens,context});
  study.capture({nowMs:1000,context,candidate:candidate(1000)});
  assert.throws(()=>study.capture({nowMs:1100,context,candidate:candidate(1100)}),/overlapping/);
  study.stop();
  assert.throws(()=>study.annotate(0,"PHONE_IN_HAND",tokens.participantToken),/independent/);
  study.annotate(0,"PHONE_IN_HAND","observer-01");
  const exported=study.export();
  assert.equal(exported.windows[0].truth,"PHONE_IN_HAND");
  assert.equal(exported.trainingEligible,false);
  assert.equal(exported.split,"UNASSIGNED_GROUPED_CURATION_REQUIRED");
  const serialized=JSON.stringify(exported);
  for(const forbidden of ["real-id-must-not-export","phoneBox","landmarks","wristX\":0.3"])
    assert.equal(serialized.includes(forbidden),false,forbidden);
  study.clear();
  assert.equal(study.rows.length,0);
  assert.throws(()=>study.export(),/stop_with_samples/);
});

test("action study rejects stale, wrong-context and missing candidate evidence",()=>{
  const study=new ActiveLearningRecorder();
  study.start({nowMs:0,consent:true,stationary:true,...tokens,context});
  assert.throws(()=>study.capture({nowMs:1000,context,candidate:candidate(0)}),/stale/);
  assert.throws(()=>study.capture({nowMs:1000,context,candidate:{...candidate(1000),evidence:null}}),/features/);
  assert.throws(()=>study.capture({nowMs:1000,context:{...context,sessionId:"changed"},
    candidate:candidate(1000)}),/context_changed/);
  assert.equal(study.running,false);
});

test("runtime action v2 and study feature schema stay aligned",()=>{
  const action=new DriverActionRecognizer().update({context,nowMs:0});
  assert.equal(action.schema,"driver-action-candidate-v2");
});
