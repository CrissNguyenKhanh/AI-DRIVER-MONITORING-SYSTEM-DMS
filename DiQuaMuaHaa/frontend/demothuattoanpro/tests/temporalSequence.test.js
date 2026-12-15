import test from "node:test";
import assert from "node:assert/strict";
import {TemporalSequenceBuffer} from "../src/dms/temporalSequence.js";

const context={driverId:"d",streamId:"s",cameraId:"c",sessionId:"a"};
const channels=["eye","mouth","head","phone","gaze","hand"];
const feature=(t,active=true,ctx=context)=>({schema:"driver-temporal-features-v2",context:ctx,
  window:{endMs:t},freshness:Object.fromEntries(channels.map(name=>[name,
    {timestampMs:t,status:active?"FRESH":"UNKNOWN"}])),
  values:{ear:.3,mar:.2,headYaw:0,phoneVisible:false,gazeDirection:"FORWARD",handActive:false}});

test("fixed temporal windows mask missing bins and never infer a model decision",()=>{
  const buffer=new TemporalSequenceBuffer();
  for(let t=0;t<=2000;t+=250)buffer.update(feature(t));
  const summary=buffer.update(feature(2000));
  assert.equal(summary.windows.short.coverage.ear,1);
  assert.equal(summary.windows.medium.expectedSamples,40);
  assert.equal(summary.windows.medium.usableForCandidate,false);
  assert.equal(summary.modelStatus,"BLOCKED_NO_INDEPENDENT_DATA");
  assert.equal(summary.alertAuthorized,false);
  const missing=buffer.update(feature(2250,false));
  assert.equal(missing.windows.short.coverage.ear,.875);
  const seq=buffer.extract(2000);
  assert.equal(seq.bins.length,8);
  assert.equal(seq.bins.at(-1).mask.ear,false);
  assert.equal(seq.bins.at(-1).values.ear,null);
});

test("sequence gaps, context switches and clock rollback clear history",()=>{
  const buffer=new TemporalSequenceBuffer();
  buffer.update(feature(0));buffer.update(feature(250));
  const gap=buffer.update(feature(2000));
  assert.equal(gap.windows.short.sampleCount,2);
  assert.equal(gap.windows.short.coverage.eye,undefined);
  assert.equal(gap.windows.short.coverage.ear,.25);
  const switched=buffer.update(feature(2250,true,{...context,cameraId:"new"}));
  assert.equal(switched.windows.short.sampleCount,1);
  const rolled=buffer.update(feature(100,true,{...context,cameraId:"new"}));
  assert.equal(rolled.windows.short.sampleCount,1);
});
