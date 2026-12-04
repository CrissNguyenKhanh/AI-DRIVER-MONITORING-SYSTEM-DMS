import test from "node:test";
import assert from "node:assert/strict";
import { PhoneAttentionAnalyzer } from "../src/dms/phoneAttention.js";
import { diagnosticSnapshot } from "../src/dms/diagnostics.js";
import { attentionPresentation } from "../src/cockpit/cockpitState.js";
const context={cameraId:"camera-a",streamId:"stream-a",driverId:"driver-a"};
const sample=(now,overrides={})=>({now,context,phone:{...context,available:true,sourceStatus:"PHONE_DETECTED",capturedAt:now,frameId:now+1,boxes:[{x1:.4,y1:.4,x2:.6,y2:.8}]},
  gaze:{valid:true,direction:"LOOKING_DOWN",timestampMs:now},face:{state:"FACE_DETECTED",timestampMs:now},...overrides});
// Qualified evidence is synthetic. This adapter is NEVER instantiated by the live application.
const adapter={validated:true,evaluationId:"synthetic-unit-fixture-only",associate:({phone,gaze,context})=>({
  ...context,confirmed:true,confidence:.95,targetId:"phone-a",phoneFrameId:phone.frameId,gazeTimestampMs:gaze.timestampMs})};
const qualified=()=>new PhoneAttentionAnalyzer({targetAdapter:adapter});
const sustain=(analyzer,from=0,to=2500)=>{let result; for(let t=from;t<=to;t+=250) result=analyzer.update(sample(t)); return result;};

test("TC01 held phone with forward eyes never warns",()=>{
  const analyzer=qualified(); for(let t=0;t<10000;t+=250) assert.equal(analyzer.update(sample(t,{gaze:{valid:true,direction:"FORWARD",timestampMs:t}})).warning,false);
});
test("TC02 phone in image alone cannot elevate attention warning or phone audio/log signal",()=>{
  const analyzer=new PhoneAttentionAnalyzer(); assert.equal(sustain(analyzer,0,10000).warning,false);
  assert.equal(attentionPresentation({attention_state:"NORMAL"},{status:"PHONE_DETECTED"},true).level,"normal");
});
test("TC03 down without phone is not phone distraction",()=>{
  const data=sample(0); data.phone.sourceStatus="NO_PHONE"; data.phone.boxes=[];
  assert.equal(qualified().update(data).state,"NO_PHONE");
});
test("TC04 qualified gaze shorter than experimental 2.5 seconds is unalarmed",()=>{
  const result=sustain(qualified(),0,2250); assert.equal(result.state,"GAZE_AT_PHONE_CONFIRMED"); assert.equal(result.warning,false);
});
test("TC05 continuous qualified synchronized evidence crosses actual timestamp threshold",()=>{
  const analyzer=qualified(); const result=sustain(analyzer);
  assert.equal(result.state,"PHONE_DISTRACTION_WARNING"); assert.equal(result.durationSeconds,2.5);
  for(let i=0;i<50;i++) assert.equal(analyzer.update(sample(2500)).durationSeconds,2.5);
});
test("TC06 gaze UNKNOWN and missing target adapter stay unknown even with visible phone",()=>{
  assert.equal(qualified().update(sample(0,{gaze:{valid:false,direction:"UNKNOWN",timestampMs:0}})).gazeToPhone,"UNKNOWN");
  assert.equal(sustain(new PhoneAttentionAnalyzer()).reason,"target_adapter_unavailable");
});
test("TC07 face lost or multiple faces resets sustained evidence",()=>{
  for(const state of ["NO_FACE","FACE_UNRELIABLE"]){const analyzer=qualified(); sustain(analyzer,0,2000);
    assert.equal(analyzer.update(sample(2100,{face:{state,timestampMs:2100}})).warning,false);
    assert.equal(analyzer.update(sample(2250)).durationSeconds,0);}
});
test("TC08 reconnect, driver and stream changes cannot inherit previous duration",()=>{
  for(const key of ["cameraId","driverId","streamId"]){const analyzer=qualified(); sustain(analyzer,0,2000);
    const data=sample(2250); data.context={...context,[key]:"different"}; Object.assign(data.phone,data.context);
    assert.equal(analyzer.update(data).durationSeconds,0);}
});
test("TC09 stale, out of order and desynchronized evidence never accrues",()=>{
  const analyzer=qualified(); sustain(analyzer,0,1000);
  assert.equal(analyzer.update(sample(500)).warning,false);
  const old=sample(2000); old.phone.capturedAt=1000; assert.equal(analyzer.update(old).available,false);
  const delayed=sample(2500); delayed.gaze.timestampMs=2100; assert.equal(analyzer.update(delayed).reason,"sources_not_synchronized");
});
test("TC10 ambiguous phones or another camera/driver cannot be paired",()=>{
  const analyzer=qualified(), data=sample(0); data.phone.boxes.push(data.phone.boxes[0]);
  assert.equal(analyzer.update(data).reason,"ambiguous_phone_targets");
  data.phone.boxes.pop(); data.phone.driverId="other";
  assert.equal(analyzer.update(data).available,false);
});
test("TC11 return to road releases warning immediately and cooldown prevents repeat spam",()=>{
  const analyzer=qualified(); assert.equal(sustain(analyzer).warning,true);
  assert.equal(analyzer.update(sample(2750,{gaze:{valid:true,direction:"FORWARD",timestampMs:2750}})).warning,false);
  assert.equal(analyzer.update(sample(3000)).reason,"cooldown");
  assert.equal(sustain(analyzer,5750,8000).warning,false);
  assert.equal(analyzer.update(sample(8250)).warning,true);
});
test("TC12 missing model remains unavailable, not NO_PHONE or a warning",()=>{
  const analyzer=qualified(),data=sample(0); data.phone.available=false; data.phone.sourceStatus="MODEL_UNAVAILABLE";
  assert.equal(analyzer.update(data).state,"GAZE_TARGET_UNKNOWN"); assert.equal(analyzer.update(data).available,false);
});
test("a long evidence gap and incorrect target frame binding reset confirmation",()=>{
  const analyzer=qualified(); sustain(analyzer,0,1500);
  assert.equal(analyzer.update(sample(2500)).durationSeconds,0);
  const wrong=new PhoneAttentionAnalyzer({targetAdapter:{...adapter,associate:()=>({...context,confirmed:true,confidence:1,targetId:"a",phoneFrameId:-1})}});
  assert.equal(wrong.update(sample(0)).reason,"target_evidence_invalid");
});
test("malformed phone box or frame id cannot become qualified evidence",()=>{
  const data=sample(0); data.phone.frameId="1";
  assert.equal(qualified().update(data).reason,"phone_detection_invalid");
  data.phone.frameId=1; data.phone.boxes[0].x1=NaN;
  assert.equal(qualified().update(data).warning,false);
});
test("gaze diagnostic export keeps scalar evidence and rejects arbitrary reasons or biometric payloads",()=>{
  const result=diagnosticSnapshot({gaze:{valid:true,direction:"LOOKING_DOWN",horizontal:.2,landmarks:[1],token:"private-test-value",reason:"private-test-value"},
    phoneAttention:{state:"GAZE_TARGET_UNKNOWN",durationSeconds:0,warning:false,reason:"private-test-value",image:"private-test-value"}});
  assert.equal(result.gaze_direction,"LOOKING_DOWN"); assert.equal(result.iris_horizontal_offset,.2);
  assert.equal(JSON.stringify(result).includes("private-test-value"),false); assert.equal(result.phone_warning,false);
});
