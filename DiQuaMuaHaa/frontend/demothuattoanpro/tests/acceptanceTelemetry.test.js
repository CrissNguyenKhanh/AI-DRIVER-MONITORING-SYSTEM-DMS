import test from "node:test";
import assert from "node:assert/strict";
import { AcceptanceRecorder } from "../src/dms/acceptanceTelemetry.js";
test("manual telemetry is opt-in, bounded and excludes arbitrary sensitive payloads",()=>{
  const r=new AcceptanceRecorder();r.sample(1000,"FORWARD",{});assert.equal(r.rows.length,0);
  r.start(1000);const runtime={driverId:"PRIVATE_CANARY",sessionId:123,image:"PRIVATE_CANARY",attention:{attention_state:"DROWSY",landmarks:"PRIVATE_CANARY",ear:{average:.2}},l2csGaze:{valid:true,yaw:20,embedding:"PRIVATE_CANARY"},alerts:{drowsy:3}};
  r.sample(1500,"EYES_CLOSED",runtime);const exported=r.export();assert.equal(exported.samples[0].warning,true);
  assert.ok(!JSON.stringify(exported).includes("PRIVATE_CANARY"));assert.ok(!("gaze_yaw" in exported.samples[0]));
  for(let i=0;i<1300;i++)r.sample(2000+i,"FORWARD",runtime);assert.equal(r.rows.length,1200);assert.equal(r.running,false);
});
test("angle output needs explicit opt-in; stop prevents further collection",()=>{
  const r=new AcceptanceRecorder();r.start(1000,true);r.sample(1100,"FORWARD",{l2csGaze:{yaw:12,pitch:NaN}});
  assert.equal(r.export().samples[0].gaze_yaw,12);assert.equal(r.export().samples[0].gaze_pitch,null);
  r.stop();r.sample(1200,"FORWARD",{});assert.equal(r.rows.length,1);
});
