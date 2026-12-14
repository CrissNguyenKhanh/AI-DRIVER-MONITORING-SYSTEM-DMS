import test from "node:test";
import assert from "node:assert/strict";
import {analyzeCounterfactual} from "../src/dms/counterfactual.js";

const context={driverId:"d",streamId:"s",cameraId:"c",sessionId:"a"};
const feature=()=>({schema:"driver-temporal-features-v2",context,window:{endMs:5000},
  signals:["PROLONGED_EYE_CLOSURE"],freshness:{eye:{status:"FRESH",timestampMs:5000},
    head:{status:"FRESH",timestampMs:5000},phone:{status:"FRESH",timestampMs:5000},
    gaze:{status:"FRESH",timestampMs:5000}},
  coverage:{eye:{observedMs:3000,fraction:.8},head:{observedMs:3000,fraction:.8}},
  values:{eyeState:"CLOSED",ear:.1,perclos:.7,headDirection:"FORWARD",phoneVisible:true,
    gazeDirection:"DOWN",gazeValid:true,phoneTargetCandidate:"POSSIBLE_PHONE_TARGET"}});

test("what-if replays real rule predicates on a copy with no alert authorization",()=>{
  const source=feature(),before=structuredClone(source);
  const phone=analyzeCounterfactual(source,"REMOVE_PHONE");
  assert.equal(phone.before.state,"FATIGUE_EVIDENCE");
  assert.equal(phone.after.state,"FATIGUE_EVIDENCE");
  const eye=analyzeCounterfactual(source,"REMOVE_EYE_EVIDENCE");
  assert.equal(eye.after.state,"UNKNOWN");
  assert.equal(eye.changed,true);
  assert.equal(eye.alertAuthorized,false);
  assert.equal(eye.causalClaim,false);
  assert.deepEqual(source,before);
});

test("what-if refuses missing real features and unsupported edits",()=>{
  assert.throws(()=>analyzeCounterfactual(null,"REMOVE_PHONE"),/features_unavailable/);
  assert.throws(()=>analyzeCounterfactual(feature(),"FAKE_RISK"),/unsupported/);
});
