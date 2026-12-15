import test from "node:test";
import assert from "node:assert/strict";
import {observeObjects} from "../src/dms/objectRecognition.js";

const context={driverId:"d",streamId:"s",cameraId:"c",sessionId:"a"};
const phone=t=>({...context,available:true,sourceStatus:"PHONE_DETECTED",capturedAt:t,
  boxes:[{x1:.1,y1:.2,x2:.2,y2:.4}]});

test("phone-only adapter never invents cup, food, or other-object detections",()=>{
  const result=observeObjects({context,nowMs:100,phone:phone(100)});
  assert.equal(result.classes.PHONE.status,"EXPERIMENTAL");
  assert.equal(result.classes.PHONE.boxes.length,1);
  for(const name of ["CUP_OR_BOTTLE","FOOD","OTHER_OBJECT"]){
    assert.equal(result.classes[name].status,"MODEL_UNAVAILABLE");
    assert.deepEqual(result.classes[name].boxes,[]);
  }
  assert.equal(result.alertAuthorized,false);
});

test("stale, crossed and malformed phone detections abstain",()=>{
  for(const observation of [phone(-1000),{...phone(100),sessionId:"wrong"},
    {...phone(100),boxes:[{x1:.3,y1:.2,x2:.1,y2:.4}]}]){
    assert.equal(observeObjects({context,nowMs:100,phone:observation}).classes.PHONE.status,
      "INSUFFICIENT_EVIDENCE");
  }
});
