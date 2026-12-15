import test from "node:test";
import assert from "node:assert/strict";
import { videoTransform, drawVision } from "../src/dms/visionGeometry.js";
const canvas=()=>{const calls=[]; return {calls,...Object.fromEntries(["clearRect","beginPath","closePath","moveTo","lineTo","stroke","arc","fill","strokeRect"].map(name=>[name,(...args)=>calls.push([name,...args])]))};};
const points=()=>Array.from({length:478},(_,i)=>({x:.3+(i%20)/50,y:.25+Math.floor(i/20)/50,z:0}));
const options=()=>({width:800,height:400,videoWidth:640,videoHeight:480,now:100,observation:{state:"FACE_DETECTED",timestampMs:100,landmarks:points()}});
test("contain, cover and mirroring account for letterbox/crop and resize",()=>{
  assert.deepEqual(videoTransform(options()).point({x:0,y:0}),{x:800-(800-400*4/3)/2,y:0});
  assert.deepEqual(videoTransform({...options(),mirrored:false}).point({x:1,y:.5}),{x:(800+400*4/3)/2,y:200});
  assert.deepEqual(videoTransform({...options(),fit:"cover",mirrored:false}).point({x:0,y:0}),{x:0,y:-100});
  assert.deepEqual(videoTransform({...options(),width:400,height:800}).point({x:.5,y:.5}),{x:200,y:400});
  assert.equal(videoTransform({...options(),videoWidth:0}),null);
});
test("full mesh draws real 478 or 468 points without requiring iris or valid metrics",()=>{
  for(const size of [468,478]){const ctx=canvas(),data=options(); data.observation.landmarks=data.observation.landmarks.slice(0,size);
    assert.equal(drawVision(ctx,data).points,size); assert.ok(ctx.calls.some(c=>c[0]==="arc"));}
});
test("stale, missing and multiple faces clear previous pixels instead of retaining geometry",()=>{
  for(const state of ["NO_FACE","FACE_UNRELIABLE","FACE_DETECTED"]){const ctx=canvas(),data=options(); data.observation.state=state; data.now=900;
    assert.equal(drawVision(ctx,data).points,0); assert.equal(ctx.calls[0][0],"clearRect"); assert.equal(ctx.calls.some(c=>c[0]==="arc"),false);}
});
test("overlay modes, invalid point and missing head pose are safe",()=>{
  for(const mode of ["full","eyes","mouth","pose","hide"]){const data=options(); data.mode=mode; data.observation.landmarks[468]={x:NaN,y:0};
    const ctx=canvas(); assert.doesNotThrow(()=>drawVision(ctx,data));
    assert.ok(ctx.calls.flat().every(v=>typeof v!=="number" || Number.isFinite(v)));
    if(mode==="hide") assert.equal(ctx.calls.length,1);}
});
test("phone boxes use same video mapping, expire, and remain independent of face overlay mode",()=>{
  const data=options(); data.phone={available:true,capturedAt:100,boxes:[{x1:.2,y1:.3,x2:.4,y2:.6}]};
  assert.equal(drawVision(canvas(),data).boxes,1);
  assert.equal(drawVision(canvas(),{...data,now:900}).boxes,0);
  assert.equal(drawVision(canvas(),{...data,mode:"hide"}).boxes,1);
  assert.equal(drawVision(canvas(),{...data,mode:"hide",boxes:false}).boxes,0);
});
