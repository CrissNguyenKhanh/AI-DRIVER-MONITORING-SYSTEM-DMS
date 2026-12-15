import test from "node:test";
import assert from "node:assert/strict";
import { faceCrop,GazeSmoother,GazeCalibration,PhoneGazeFusion,CALIBRATION_STEPS } from "../src/dms/l2csGaze.js";
import { projectGaze } from "../src/dms/gazeProjection.js";
const context={cameraId:"camera-a",streamId:"stream-a",driverId:"driver-a",sessionId:1},binding=JSON.stringify(context);
const vector=(yaw,pitch)=>{const y=yaw*Math.PI/180,p=pitch*Math.PI/180;return [-Math.cos(p)*Math.sin(y),-Math.sin(p),-Math.cos(p)*Math.cos(y)];};
const gaze=(t=1000,yaw=0,pitch=0)=>({valid:true,yaw,pitch,gaze_vector:vector(yaw,pitch),renderVector:vector(yaw,pitch),timestampMs:t,origin:{x:.5,y:.4},context:binding});
const face=t=>({state:"FACE_DETECTED",timestampMs:t});

test("face crop uses one reliable mesh, bounds square to video and rejects invalid geometry",()=>{
  const landmarks=Array.from({length:478},(_,i)=>({x:i%2?.3:.7,y:i%3?.3:.7,z:0}));
  const crop=faceCrop({state:"FACE_DETECTED",landmarks},640,480);
  assert.ok(crop.size>=50 && crop.x>=0 && crop.x+crop.size<=640 && crop.y+crop.size<=480);
  assert.equal(faceCrop({state:"NO_FACE",landmarks},640,480),null);
  assert.equal(faceCrop({state:"FACE_DETECTED",landmarks:landmarks.slice(0,400)},640,480),null);
  landmarks[1].x=NaN;assert.equal(faceCrop({state:"FACE_DETECTED",landmarks},640,480),null);
});
test("smoothing validates real vectors/angles, never creates confidence, resets unknown and camera",()=>{
  const smoother=new GazeSmoother();
  assert.equal(smoother.update(gaze(),binding,1000).direction,"FORWARD");
  const right=smoother.update(gaze(1200,-30),binding,1200);assert.equal(right.direction,"CAMERA_RIGHT");
  assert.equal(right.confidence,null);assert.ok(right.renderVector[0]>0 && right.renderVector[0]<right.gaze_vector[0]);
  assert.equal(smoother.update({...gaze(1400),valid:false},binding,1400).valid,false);
  assert.deepEqual(smoother.update(gaze(1600,-30),"camera-b",1600).renderVector,vector(-30,0));
  for(const value of [{...gaze(1800),gaze_vector:[1,1,1]},{...gaze(1800),yaw:NaN}]) assert.equal(smoother.update(value,binding,1800).valid,false);
});
test("gaze projection follows mirrored contain/cover/resize and clears on lost face/stale",()=>{
  const base={gaze:gaze(1000,-30,-20),observation:face(1000),now:1100,width:800,height:800,videoWidth:640,videoHeight:480,fit:"contain",mirrored:false};
  const a=projectGaze(base);assert.equal(a.start.x,400);assert.equal(a.start.y,340);assert.ok(a.end.x>a.start.x && a.end.y>a.start.y);
  assert.ok(projectGaze({...base,mirrored:true}).end.x<400);
  const cover=projectGaze({...base,fit:"cover"});assert.equal(cover.start.x,400);assert.equal(cover.start.y,320);
  const smaller=projectGaze({...base,width:400,height:400});assert.equal(smaller.start.x,200);assert.equal(smaller.start.y,170);
  assert.equal(projectGaze({...base,now:1800}),null);assert.equal(projectGaze({...base,observation:face(9999)}),null);
  assert.equal(projectGaze({...base,observation:{state:"NO_FACE"}}),null);
});
test("calibration requires distinct quality samples; six references never validate phone target",()=>{
  const wizard=new GazeCalibration();wizard.start(binding);let t=1000;
  const directions=[[0,0],[25,0],[-25,0],[0,25],[0,-25],[15,-20]];
  for(let i=0;i<6;i++){
    assert.equal(wizard.state().step,CALIBRATION_STEPS[i]);wizard.collect();
    for(let n=0;n<8;n++){t+=1000;wizard.update(gaze(t,...directions[i]),binding,t);}assert.equal(wizard.state().completed,i+1);
  }
  assert.equal(wizard.state().quality,"REFERENCE_ONLY_UNVALIDATED");assert.equal(wizard.state().targetValidated,false);
  wizard.update(gaze(t+1000),"new-session",t+1000);assert.equal(wizard.state().completed,0);
});
test("calibration ignores duplicate/future/invalid and rejects noisy or identical references",()=>{
  const wizard=new GazeCalibration();wizard.start(binding);wizard.collect();
  for(let i=0;i<10;i++)wizard.update(gaze(1000),binding,1000);assert.equal(wizard.state().samples,1);
  wizard.update({...gaze(1200),pitch:NaN},binding,1200);assert.equal(wizard.state().samples,1);
  wizard.update(gaze(99999),binding,1300);assert.equal(wizard.state().samples,1);
  let t=5000;
  for(let step=0;step<6;step++){wizard.collect();for(let i=0;i<8;i++){t+=300;wizard.update(gaze(t),binding,t);}}
  assert.equal(wizard.state().quality,"INSUFFICIENT_SEPARATION");
  wizard.reset();wizard.start(binding);wizard.collect();for(let i=0;i<20;i++){t+=300;wizard.update(gaze(t,i%2?30:-30),binding,t);}
  assert.equal(wizard.state().completed,0);
});
test("fusion cannot confirm from down/visible/calibration and enforces source/context timing",()=>{
  const gate=new PhoneGazeFusion(),phone={available:true,sourceStatus:"PHONE_DETECTED",capturedAt:1000,boxes:[{}],...context};
  const base={phone,gaze:{...gaze(),direction:"DOWN"},context,face:face(1000),now:1100,calibration:{complete:true}};
  assert.equal(gate.update(base).state,"GAZE_DOWN");assert.equal(gate.update(base).target,"UNKNOWN");assert.equal(gate.update(base).confirmed,false);
  assert.equal(gate.update({...base,phone:{...phone,sourceStatus:"NO_PHONE",boxes:[]}}).state,"PHONE_NOT_DETECTED");
  assert.equal(gate.update({...base,gaze:{...gaze(),direction:"FORWARD"}}).state,"GAZE_FORWARD");
  for(const patch of [{now:2000},{phone:{...phone,capturedAt:1500}},{phone:{...phone,streamId:"other"}},
    {context:{...context,sessionId:2}},{phone:{...phone,boxes:[{},{}]}},{face:{state:"NO_FACE"}},
    {gaze:{...gaze(600),direction:"DOWN"}},{gaze:{...gaze(),valid:false}}]) assert.equal(gate.update({...base,...patch}).state,"GAZE_TARGET_UNKNOWN");
});
