import test from 'node:test';
import assert from 'node:assert/strict';
import {DeadlineAwareInferenceController,edgeRuntimeCapabilities} from '../src/dms/edgeRuntime.js';

test('deadline controller caps request pressure from measured p95 without changing the freshness deadline',()=>{
  const controller=new DeadlineAwareInferenceController({targetFps:5,deadlineMs:750});
  for(const latency of [350,380,400]){controller.observeLatency(latency);controller.observeOutcome('accepted');}
  const state=controller.snapshot();
  assert.equal(state.state,'HEALTHY');
  assert.equal(state.intervalMs,500);
  assert.equal(state.effectiveFps,2);
  assert.equal(state.deadlineMs,750);
});

test('deadline pressure constrains rate and repeated stale evidence enters bounded probe mode',()=>{
  const constrained=new DeadlineAwareInferenceController({targetFps:5,deadlineMs:750});
  for(const latency of [610,650,700]){constrained.observeLatency(latency);constrained.observeOutcome('accepted');}
  assert.equal(constrained.snapshot().state,'CONSTRAINED');
  assert.equal(constrained.snapshot().intervalMs,875);
  const degraded=new DeadlineAwareInferenceController({targetFps:5,deadlineMs:750});
  for(const latency of [760,800,820]){degraded.observeLatency(latency);degraded.observeOutcome('stale');}
  const state=degraded.snapshot();
  assert.equal(state.state,'DEGRADED');
  assert.equal(state.intervalMs,2000);
  assert.equal(state.effectiveFps,.5);
});

test('transport failures back off even before the first latency sample',()=>{
  const controller=new DeadlineAwareInferenceController({targetFps:5,deadlineMs:750});
  controller.observeOutcome('error');
  const state=controller.snapshot();
  assert.equal(state.p95Ms,null);
  assert.equal(state.state,'DEGRADED');
  assert.equal(state.intervalMs,2000);
  assert.equal(state.deadlineMs,750);
});

test('fixed benchmark mode honors the selected rate and invalid samples cannot poison scheduling',()=>{
  const controller=new DeadlineAwareInferenceController({targetFps:5});
  controller.observeLatency(NaN);controller.observeLatency(-1);controller.observeLatency(100_000);
  controller.observeOutcome('made_up');
  assert.deepEqual(controller.snapshot(false),{
    mode:'FIXED',state:'FIXED',targetFps:5,effectiveFps:5,intervalMs:200,deadlineMs:750,
    p95Ms:null,staleRatio:0,errorRatio:0,samples:0,
  });
});

test('edge readiness uses low-entropy feature presence and never requests adapter details',()=>{
  let adapterRequests=0;
  const scope={navigator:{gpu:{requestAdapter(){adapterRequests++;}},ml:{}},VideoFrame:class {},OffscreenCanvas:class {},
    Worker:class {},crossOriginIsolated:true,PerformanceObserver:{supportedEntryTypes:['longtask']}};
  assert.deepEqual(edgeRuntimeCapabilities(scope),{
    currentInference:'SERVER_CPU',webgpu:true,webnn:true,webcodecs:true,offscreenCanvas:true,
    crossOriginIsolated:true,longTaskObserver:true,
  });
  assert.equal(adapterRequests,0);
});
