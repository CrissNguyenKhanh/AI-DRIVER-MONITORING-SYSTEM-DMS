import test from "node:test";
import assert from "node:assert/strict";
import { DriverGazeEstimator, irisGeometry } from "../src/dms/driverGaze.js";
const face=(stamp=0,dx=0,dy=0)=>{const landmarks=Array.from({length:478},()=>({x:.5,y:.5,z:0}));
  for(const [outer,inner,top,bottom,iris,x] of [[33,133,159,145,468,.3],[362,263,386,374,473,.6]]){
    landmarks[outer]={x,y:.4,z:0}; landmarks[inner]={x:x+.1,y:.4,z:0};
    landmarks[top]={x:x+.05,y:.38,z:0}; landmarks[bottom]={x:x+.05,y:.42,z:0};
    landmarks[iris]={x:x+.05+dx*.1,y:.4+dy*.04,z:0};}
  return {state:"FACE_DETECTED",timestampMs:stamp,landmarks};};
const calibrated=()=>{const estimator=new DriverGazeEstimator(); estimator.startCalibration("camera-a");
  for(let t=0;t<=1650;t+=150) estimator.update(face(t),"camera-a",t); return estimator;};
test("gaze requires 478 valid open binocular iris geometry; 468 stays unknown",()=>{
  const input=face(); assert.ok(irisGeometry(input)); input.landmarks=input.landmarks.slice(0,468); assert.equal(irisGeometry(input),null);
  const closed=face(); closed.landmarks[145]=closed.landmarks[159]; assert.equal(irisGeometry(closed),null);
});
test("calibration needs distinct stable timestamped samples and never implies target validation",()=>{
  const e=new DriverGazeEstimator(); e.startCalibration("camera-a");
  for(let i=0;i<30;i++) assert.equal(e.update(face(0),"camera-a",0).calibrated,false);
  const result=calibrated().update(face(1800),"camera-a",1800);
  assert.equal(result.direction,"FORWARD"); assert.equal(result.targetValidated,false); assert.equal(result.target,"UNKNOWN");
});
test("relative iris down/away is not phone gaze and returns with hysteresis",()=>{
  const e=calibrated(); assert.equal(e.update(face(1800,0,.3),"camera-a",1800).direction,"LOOKING_DOWN");
  assert.equal(e.update(face(1950,.3,0),"camera-a",1950).direction,"AWAY");
  assert.equal(e.update(face(2100),"camera-a",2100).direction,"FORWARD");
});
test("stale, camera change and invalid eyes never retain valid gaze",()=>{
  const e=calibrated(); assert.equal(e.update(face(1800),"camera-a",3000).valid,false);
  assert.equal(e.update(face(3100),"camera-b",3100).calibrated,false);
  const input=face(3200); input.landmarks[468].x=NaN; assert.equal(e.update(input,"camera-b",3200).valid,false);
});
test("prolonged face loss clears neutral calibration instead of lending it to the next face",()=>{
  const e=calibrated();
  e.update({state:"NO_FACE",timestampMs:2000,landmarks:[]},"camera-a",2000);
  e.update({state:"NO_FACE",timestampMs:4250,landmarks:[]},"camera-a",4250);
  const next=e.update(face(4500),"camera-a",4500);
  assert.equal(next.valid,false); assert.equal(next.calibrated,false);
});
