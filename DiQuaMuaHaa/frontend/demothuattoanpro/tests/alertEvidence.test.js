import test from 'node:test';
import assert from 'node:assert/strict';
import {fatigueEvidence,AlertEvidenceManager} from '../src/dms/alertEvidence.js';
const runtime=(stamp=1000)=>({status:'active',sessionId:1,wsConnected:false,getVisionContext:()=>({cameraId:'a',sessionId:1}),
  observationRef:{current:{state:'FACE_DETECTED',timestampMs:stamp}},attention:{attention_state:'DROWSY',active_signals:['PROLONGED_EYE_CLOSURE'],
    transport:{observation_timestamp_ms:stamp},eye_closed_duration_seconds:2.1,perclos:.4,perclos_observed_seconds:10,perclos_window_seconds:60}});
test('fatigue explains existing signals with no invented score, independently of phone socket health',()=>{
  const e=fatigueEvidence(runtime(),1100);assert.equal(e.available,true);assert.deepEqual(e.signals,['PROLONGED_EYE_CLOSURE']);
  assert.equal(e.score,null);assert.equal(e.confidence,null);assert.equal(e.observedSeconds,10);
  for(const now of [999,1800])assert.equal(fatigueEvidence(runtime(),now).state,'UNKNOWN');
  const r=runtime();r.attention.transport={};assert.equal(fatigueEvidence(r,1100).available,false);
});
test('held alerts deduplicate, acknowledgement cannot erase evidence, resolution and context reset are explicit',()=>{
  const m=new AlertEvidenceManager(),r=runtime();let s=m.update(r,1000);assert.equal(s.active.length,1);
  const id=s.active[0].id;m.acknowledge(id);s=m.update(r,1100);assert.equal(s.active[0].id,id);assert.equal(s.active[0].acknowledged,true);
  s=m.update(r,1800);assert.ok(s.history.some(v=>v.type==='PROLONGED_EYE_CLOSURE' && v.status==='RESOLVED'));
  r.getVisionContext=()=>({cameraId:'b',sessionId:2});assert.equal(m.update(r,1900).history.length,0);
});
test('visibility, unqualified phone warning and missing session cannot invent a phone alert',()=>{
  for(const patch of [{phoneAttention:{warning:true,gazeToPhone:'UNKNOWN'}},{sessionId:null}]){
    const r={...runtime(),...patch};assert.ok(!new AlertEvidenceManager().update(r,1100).active.some(v=>v.type==='PHONE_DISTRACTION'));
  }
});
