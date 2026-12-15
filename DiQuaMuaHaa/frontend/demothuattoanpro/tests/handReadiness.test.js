import test from "node:test";
import assert from "node:assert/strict";
import { handReadiness } from "../src/cockpit/handReadiness.js";

const ready = { cameraOn:true, sessionId:"test-session", status:"active", prefs:{mode:"engineering",lowPower:false},
  stationaryDemo:true, hand:{modelState:"ready",state:"HAND_DETECTED",hands:[{}],
    settings:{tracking:true,enabled:true,minConfidence:.75,debounceMs:600},gesture:{label:"open",prob:.9},durationMs:300,menuOpen:false} };

test("hand gate explains every condition without bypassing it", () => {
  const cases = [
    [{cameraOn:false},"CAMERA_OFF"], [{sessionId:null},"SESSION_REQUIRED"],
    [{prefs:{mode:"driving",lowPower:false}},"ENGINEERING_REQUIRED"],
    [{stationaryDemo:false},"STATIONARY_REQUIRED"],
    [{prefs:{mode:"engineering",lowPower:true}},"LOW_POWER"],
    [{hand:{...ready.hand,settings:{...ready.hand.settings,tracking:false}}},"TRACKING_OFF"],
    [{hand:{...ready.hand,modelState:"initialization_failed"}},"MODEL_UNAVAILABLE"],
    [{hand:{...ready.hand,settings:{...ready.hand.settings,enabled:false}}},"CONTROL_OFF"],
    [{hand:{...ready.hand,state:"HAND_UNKNOWN",hands:[]}},"HAND_MISSING"],
    [{hand:{...ready.hand,hands:[{},{}]}},"TWO_HANDS"],
    [{hand:{...ready.hand,classifierState:"unavailable"}},"CLASSIFIER_UNAVAILABLE"],
    [{hand:{...ready.hand,gesture:{label:"open",prob:.5}}},"LOW_CONFIDENCE"],
  ];
  for (const [change,code] of cases) assert.equal(handReadiness({...ready,...change}).code,code);
  assert.equal(handReadiness(ready).code,"OPEN_PROGRESS");
  assert.equal(handReadiness({...ready,hand:{...ready.hand,gesture:{label:"Open_Palm",prob:.9}}}).code,"OPEN_PROGRESS");
  assert.equal(handReadiness({...ready,hand:{...ready.hand,menuOpen:true}}).code,"READY");
});
