import test from "node:test";
import assert from "node:assert/strict";
import { PhoneTargetCandidate } from "../src/dms/phoneTargetCandidate.js";

const context={cameraId:"camera",streamId:"stream",driverId:"driver",sessionId:"session"};
const sample=(now,changes={})=>({now,context,phone:{...context,available:true,sourceStatus:"PHONE_DETECTED",
  capturedAt:now,frameId:now+1,boxes:[{x1:.3,y1:.4,x2:.6,y2:.8}]},
  gaze:{valid:true,direction:"DOWN",timestampMs:now,context:JSON.stringify(context),origin:{x:.5,y:.4}},
  face:{state:"FACE_DETECTED",timestampMs:now},...changes});

test("phone target candidate distinguishes visible, forward, down and no-phone observations",()=>{
  const candidate=new PhoneTargetCandidate();
  assert.equal(candidate.update(sample(0)).state,"POSSIBLE_PHONE_TARGET");
  const forward=sample(250);forward.gaze.direction="FORWARD";
  assert.equal(candidate.update(forward).state,"PHONE_VISIBLE_GAZE_FORWARD");
  const other=sample(500);other.gaze.direction="CAMERA_LEFT";
  assert.equal(candidate.update(other).state,"PHONE_VISIBLE_GAZE_OTHER");
  const none=sample(750);none.phone.sourceStatus="NO_PHONE";none.phone.boxes=[];
  assert.equal(candidate.update(none).state,"LOOKING_DOWN_NO_PHONE");
  none.gaze.direction="FORWARD";
  assert.equal(candidate.update(none).state,"NO_PHONE");
});

test("candidate timer uses new synchronized frames and resets after context or evidence loss",()=>{
  const candidate=new PhoneTargetCandidate();
  candidate.update(sample(0));
  assert.equal(candidate.update(sample(250)).durationSeconds,.25);
  assert.equal(candidate.update(sample(250)).durationSeconds,.25);
  const stale=sample(1500);stale.phone.capturedAt=250;
  assert.equal(candidate.update(stale).state,"UNKNOWN");
  assert.equal(candidate.update(sample(1750)).durationSeconds,0);
  const changed={...context,streamId:"next"};
  const newer=sample(2000,{context:changed});Object.assign(newer.phone,changed);newer.gaze.context=JSON.stringify(changed);
  assert.equal(candidate.update(newer).durationSeconds,0);
});

test("ambiguous, unsynchronized and uncalibrated evidence abstains without warning",()=>{
  const candidate=new PhoneTargetCandidate();
  const ambiguous=sample(1000);ambiguous.phone.boxes.push({...ambiguous.phone.boxes[0]});
  assert.equal(candidate.update(ambiguous).state,"UNKNOWN");
  const delayed=sample(1500);delayed.gaze.timestampMs=1100;
  assert.equal(candidate.update(delayed).reason,"sources_not_synchronized");
  const invalid=sample(2000);invalid.gaze.valid=false;
  assert.equal(candidate.update(invalid).reason,"gaze_unavailable");
  const result=candidate.update(sample(2250));
  assert.equal(result.validated,false);assert.equal(result.warning,false);
  assert.equal(result.label,"EXPERIMENTAL / NOT VALIDATED");
});
