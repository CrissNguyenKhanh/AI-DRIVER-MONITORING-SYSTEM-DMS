import test from "node:test";
import assert from "node:assert/strict";
import {GestureController,handObservation,handVector,HAND_ACTIONS} from "../src/dms/handControl.js";
import {drawVision} from "../src/dms/visionGeometry.js";
const points=()=>Array.from({length:21},(_,i)=>({x:.3+i*.01,y:.4+i*.01,z:i*.001}));
const observation=(t=0,count=1)=>handObservation({multiHandLandmarks:Array.from({length:count},points),multiHandedness:[{label:"Left",score:.9}]},t,"camera");
const input=(t,label="open",other={})=>({observation:observation(t),classification:{label,prob:.95,timestampMs:t,context:"camera"},context:"camera",now:t,enabled:true,menuOpen:false,...other});
test("no hands, invalid landmarks, and left/right handedness semantics",()=>{
  assert.equal(observation(0,0).state,"NO_HANDS");assert.equal(observation().hands[0].handedness,"Right");
  assert.equal(observation().hands[0].handednessScore,.9);
  const bad=points();bad[0].x=NaN;assert.equal(handObservation({multiHandLandmarks:[bad]},0,"a").state,"HAND_UNKNOWN");
});
test("one hand has exact normalized wrist-relative 63 features; two hands cannot be a command",()=>{
  const vector=handVector(observation()); assert.equal(vector.length,63); assert.deepEqual(vector.slice(0,3),[0,0,0]);
  assert.equal(Math.max(...vector.map(Math.abs)),1);assert.equal(handVector(observation(0,2)),null);
});
test("all original mappings are retained",()=>{
  assert.deepEqual(HAND_ACTIONS,{open:"open_menu",no_sign:"close_menu",map:"maps",music:"music",phonecall:"phonecall"});
});
test("holding one gesture triggers one action after debounce, never one per frame",()=>{
  const c=new GestureController();let actions=[];
  for(let t=0;t<5000;t+=250){const r=c.update(input(t));if(r.action)actions.push(r.action);}
  assert.deepEqual(actions,["open_menu"]);
});
test("legacy open and V1 Open_Palm share one continuous dwell",()=>{
  const c=new GestureController();
  assert.equal(c.update(input(0,"open")).action,null);
  assert.equal(c.update(input(250,"Open_Palm")).action,null);
  assert.equal(c.update(input(500,"open")).action,null);
  assert.equal(c.update(input(750,"Open_Palm")).action,"open_menu");
});
test("low-confidence or disabled controls never act",()=>{
  for(const changes of [{enabled:false},{classification:{label:"open",prob:.5,timestampMs:1000,context:"camera"}}]){
    const c=new GestureController();c.update(input(0));assert.equal(c.update(input(1000,"open",changes)).action,null);
  }
});
test("rapid gestures reset debounce; app choices need the menu open",()=>{
  const c=new GestureController();c.update(input(0));c.update(input(250,"map"));
  assert.equal(c.update(input(500)).action,null);assert.equal(c.update(input(750)).action,null);
  const choice=new GestureController();choice.update(input(0,"music"));choice.update(input(250,"music"));choice.update(input(500,"music"));
  assert.equal(choice.update(input(750,"music")).action,null);
  assert.equal(choice.update(input(1000,"music",{menuOpen:true})).action,"music");
});
test("multiple hands, hand loss and stale landmarks clear confirmation",()=>{
  for(const obs of [observation(750,2),observation(750,0),observation(0)]){
    const c=new GestureController();c.update(input(0));c.update(input(250));c.update(input(500));
    assert.equal(c.update(input(1000,"open",{observation:obs})).action,null);
    assert.equal(c.update(input(1250)).action,null);
  }
});
test("reconnect and stale classifier cannot retain gesture authority",()=>{
  const c=new GestureController();c.update(input(0));c.update(input(250));c.update(input(500));
  assert.equal(c.update(input(750,"open",{context:"different"})).action,null);
  const old=input(2000);old.classification.timestampMs=0;assert.equal(c.update(old).action,null);
});
test("duplicates and out of order results cannot accumulate duration",()=>{
  const c=new GestureController();c.update(input(0));for(let i=0;i<20;i++)assert.equal(c.update(input(0)).action,null);
  c.update(input(250));assert.equal(c.update(input(100)).reason,"duplicate_or_old_sample");
});
test("cooldown prevents alternating gestures from repeating actions too soon",()=>{
  const c=new GestureController();for(const t of [0,250,500])c.update(input(t));
  assert.equal(c.update(input(750)).action,"open_menu");
  for(const t of [1000,1250,1500,1750]) assert.equal(c.update(input(t,"no_sign")).action,null);
  assert.equal(c.update(input(2250,"no_sign")).action,"close_menu");
});
test("hand canvas renders 21/42 points with current timestamp and clears stale",()=>{
  const ctx=Object.fromEntries(["clearRect","beginPath","closePath","moveTo","lineTo","stroke","arc","fill","strokeRect"].map(k=>[k,()=>{}]));
  for(const count of [1,2]){
    const base={width:800,height:400,videoWidth:640,videoHeight:480,now:100,hands:observation(100,count),mode:"hide"};
    assert.equal(drawVision(ctx,base).handPoints,count*21);assert.equal(drawVision(ctx,{...base,now:1000}).handPoints,0);
  }
});
