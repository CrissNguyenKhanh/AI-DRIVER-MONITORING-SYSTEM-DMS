import test from "node:test";
import assert from "node:assert/strict";
import {PersonalBaseline} from "../src/dms/personalBaseline.js";
import {DRIVER_FEATURE_SCHEMA} from "../src/dms/temporalFeatureEngine.js";

const context={driverId:"driver",streamId:"stream",cameraId:"camera",sessionId:"session"};
const sample=(t,extra={})=>({schema:DRIVER_FEATURE_SCHEMA,context,
  window:{endMs:t},freshness:{eye:{status:"FRESH"},head:{status:"FRESH"}},signals:[],
  values:{eyeCalibrationQuality:"READY",eyeState:"OPEN",headDirection:"FORWARD",
    ear:.3,headYaw:0,headPitch:0,headRoll:0,blinkCountLastMinute:12,...extra}});

test("personal baseline requires explicit request and stable healthy evidence",()=>{
  const baseline=new PersonalBaseline();
  assert.equal(baseline.update(sample(0)).source,"GLOBAL_FALLBACK");
  baseline.start(context);
  for(let t=0;t<3000;t+=250)baseline.update(sample(t));
  const ready=baseline.update(sample(3000));
  assert.equal(ready.status,"PERSONAL_REFERENCE_READY");
  assert.ok(Math.abs(ready.profile.earMean-.3)<1e-9);
  assert.equal(ready.profile.blinkFrequencyPerMinute,null);
  assert.equal(ready.persisted,false);
  assert.equal(ready.appliedToSafetyAlerts,false);
});

test("abnormal startup and context change cannot seed a healthy profile",()=>{
  const baseline=new PersonalBaseline();baseline.start(context);
  for(let t=0;t<=3000;t+=250)baseline.update(sample(t,{eyeState:"CLOSED"}));
  assert.equal(baseline.snapshot().status,"COLLECTING");
  assert.equal(baseline.snapshot().profile,null);
  assert.equal(baseline.update({...sample(3250),context:{...context,streamId:"other"}}).status,"GLOBAL_FALLBACK");
});

test("large variance invalidates session calibration",()=>{
  const baseline=new PersonalBaseline();baseline.start(context);
  for(let t=0;t<=3000;t+=250)baseline.update(sample(t,{ear:t%500===0?.3:.5}));
  assert.equal(baseline.snapshot().status,"INVALID_VARIANCE");
  assert.equal(baseline.snapshot().profile,null);
});
