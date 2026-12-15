import test from "node:test";
import assert from "node:assert/strict";
import {VirtualHandController} from "../src/dms/virtualHand.js";
import {headPresentation} from "../src/dms/headPresentation.js";
import {PhoneGazeFusion} from "../src/dms/l2csGaze.js";

const obs=(t,{x=.5,y=.5,pinch=false,count=1,context="a",side="Right"}={})=>{
  const points=Array.from({length:21},()=>({x:.5,y:.6,z:0}));
  points[5]={x:.4,y:.6,z:0};points[17]={x:.6,y:.6,z:0};
  points[8]={x,y,z:0};points[4]={x:x+(pinch?.02:.15),y,z:0};
  return {state:count?"HAND_DETECTED":"NO_HANDS",context,timestampMs:t,
    hands:Array.from({length:count},()=>({landmarks:points,handedness:side}))};
};
const step=(c,t,options={},settings={})=>c.update({now:t,observation:obs(t,options),context:"a",enabled:true,open:true,...settings});

test("virtual pointer is mirrored on the separate UI surface and sensitivity is bounded",()=>{
  const c=new VirtualHandController();
  const v=step(c,0,{x:.8});assert.ok(Math.abs(v.pointer.x-.2)<1e-9);assert.equal(v.hover,"maps");
  assert.equal(step(c,100,{x:.8},{gain:1.8}).pointer.x,0);
});
test("hover then sustained pinch selects once; release and cooldown are required to select again",()=>{
  const c=new VirtualHandController(), actions=[];
  for(let t=0;t<=2600;t+=100){const r=step(c,t,{pinch:t>=700});if(r.action)actions.push(r.action);}
  assert.deepEqual(actions,["music"]);
  step(c,2700);step(c,2800,{pinch:true});assert.equal(step(c,3000,{pinch:true}).action,"music");
});
test("pinching without hover duration cannot select, moving target restarts dwell",()=>{
  const c=new VirtualHandController();for(let t=0;t<=500;t+=100)assert.equal(step(c,t,{pinch:true}).action,null);
  assert.equal(step(c,600,{x:.8,pinch:true}).progress,0);
  assert.equal(step(c,700,{x:.8,pinch:true}).action,null);
});
test("two hands and hand loss clear pointer immediately and close after timeout",()=>{
  for(const count of [0,2]){
    const c=new VirtualHandController();step(c,0);const lost=step(c,100,{count});
    assert.equal(lost.pointer,null);assert.equal(lost.action,null);
    assert.equal(step(c,1300,{count}).action,"close_menu");
  }
});
test("disabled, new context, stale and duplicate observations cannot select",()=>{
  const c=new VirtualHandController();step(c,0);
  assert.equal(step(c,100,{}, {context:"new"}).action,"close_menu");
  assert.equal(step(c,200,{pinch:true},{enabled:false}).pointer,null);
  step(c,300);for(let t=400;t<1100;t+=100){const r=step(c,t,{pinch:true},{observation:obs(300,{pinch:true})});assert.equal(r.action,null);}
  assert.equal(step(c,1500,{}, {observation:obs(300)}).pointer,null);
});
test("unqualified classifier can move a pointer but cannot accumulate selection",()=>{
  const c=new VirtualHandController();
  for(let t=0;t<2500;t+=100){const r=step(c,t,{pinch:true},{qualified:false});assert.equal(r.action,null);assert.equal(r.progress,0);}
});
test("malformed or tiny hands clear pointer and eventually close, never leave a phantom selection",()=>{
  for(const mode of ["tiny","nan"]){
    const c=new VirtualHandController();step(c,0);const bad=obs(100);
    if(mode==="tiny")bad.hands[0].landmarks[17]={...bad.hands[0].landmarks[5]};
    else bad.hands[0].landmarks[8].x=NaN;
    assert.equal(step(c,100,{}, {observation:bad}).pointer,null);
    bad.timestampMs=1300;assert.equal(step(c,1300,{}, {observation:bad}).action,"close_menu");
  }
});
test("lost timeout is measured from capture time rather than delayed callback arrival",()=>{
  const c=new VirtualHandController();
  step(c,500,{}, {observation:obs(0)});
  assert.equal(step(c,1300,{count:0}).action,"close_menu");
});
test("head renders only current reliable pose and clears on lost face, low confidence and stale",()=>{
  const sample={now:200,observation:{state:"FACE_DETECTED",timestampMs:100},metrics:{direction:"FORWARD",eye_state:"CLOSED",
    head_pose:{yaw:20,pitch:10,roll:-5,confidence:.9,reason:"ok"}}};
  const v=headPresentation(sample);assert.equal(v.valid,true);assert.equal(v.eyes,"CLOSED");
  assert.ok(v.rotation[0]>0 && v.rotation[1]<0 && v.rotation[2]<0);
  assert.deepEqual(headPresentation({...sample,now:900}).rotation,[0,0,0]);
  assert.equal(headPresentation({...sample,now:900}).state,"NO FACE");
  assert.equal(headPresentation({...sample,metrics:{...sample.metrics,head_pose:{...sample.metrics.head_pose,confidence:.1}}}).state,"POSE UNKNOWN");
});
test("head uses genuine fresh gaze vector and rejects NaN or stale gaze",()=>{
  const sample={now:200,observation:{state:"FACE_DETECTED",timestampMs:100},gaze:{valid:true,timestampMs:100,renderVector:[.2,-.1,-.97]}};
  assert.deepEqual(headPresentation(sample).gaze,[-.2,.1,.97]);
  assert.equal(headPresentation({...sample,gaze:{...sample.gaze,renderVector:[NaN,0,-1]}}).gaze,null);
  assert.equal(headPresentation({...sample,gaze:{...sample.gaze,timestampMs:-1000}}).gaze,null);
});
test("phone fusion cannot carry a phone observation across a session boundary",()=>{
  const context={cameraId:"c",streamId:"s",driverId:"d",sessionId:2};
  const r=new PhoneGazeFusion().update({now:100,context,face:{state:"FACE_DETECTED",timestampMs:100},
    gaze:{valid:true,context:JSON.stringify(context),timestampMs:100,direction:"DOWN"},
    phone:{...context,sessionId:1,capturedAt:100,available:true,sourceStatus:"PHONE_DETECTED",boxes:[{}]}});
  assert.equal(r.state,"GAZE_TARGET_UNKNOWN");assert.equal(r.confirmed,false);
});
