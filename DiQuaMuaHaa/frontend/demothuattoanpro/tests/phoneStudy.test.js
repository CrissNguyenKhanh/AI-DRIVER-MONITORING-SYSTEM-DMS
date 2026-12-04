import test from 'node:test';
import assert from 'node:assert/strict';
import {PhoneStudyRecorder,PHONE_STUDY_SCENARIOS} from '../src/dms/phoneStudy.js';
const config={now:1000,consent:true,stationary:true,participantToken:`p-${'1'.repeat(32)}`,recordingToken:`r-${'2'.repeat(32)}`,context:'private context',synthetic:true};
test('phone study requires both explicit consents and pseudonymous groups; never treats scenario as truth',()=>{
  for(const patch of [{consent:false},{stationary:false},{participantToken:'real-driver'},{recordingToken:'session-12'},{now:NaN}])assert.throws(()=>new PhoneStudyRecorder().start({...config,...patch}));
  const recorder=new PhoneStudyRecorder();recorder.start(config);
  recorder.sample(1500,'LOOK_PHONE',{},config.context);
  assert.throws(()=>recorder.export());recorder.stop();
  assert.equal(recorder.export().samples[0].target_prediction,'UNKNOWN');assert.equal(recorder.export().synthetic,true);
  assert.ok(recorder.annotationTemplate().endsWith('1000,,,\n'));
  assert.equal(PHONE_STUDY_SCENARIOS.length,10);assert.ok(PHONE_STUDY_SCENARIOS.includes('PHONE_POSITION_CHANGED'));
});
test('phone study scalar allowlist excludes identity, face images and secrets; context change stops collection',()=>{
  const recorder=new PhoneStudyRecorder();recorder.start(config);
  const secret='PRIVATE_NOT_FOR_EXPORT';
  recorder.sample(1500,'ROAD',{driverId:secret,sessionId:secret,image:secret,landmarks:[secret],
    l2csGaze:{yaw:12,pitch:NaN,gaze_vector:[secret],settings:{token:secret},performance:{requested:4,stale:1}},
    phone:{status:'PHONE_DETECTED',image:secret,confidence:.8},phoneAttention:{warning:false}},config.context);
  recorder.sample(1700,'ROAD',{},config.context);assert.equal(recorder.rows.length,1);
  recorder.sample(2000,'ROAD',{},'new context');assert.equal(recorder.running,false);
  const data=recorder.export();assert.equal(data.stop_reason,'CONTEXT_CHANGED');
  assert.equal(data.samples[0].gaze_pitch,null);assert.equal(data.samples[0].gaze_yaw,12);
  assert.ok(!JSON.stringify(data).includes(secret));assert.ok(!JSON.stringify(data).includes(config.context));
  recorder.clear();assert.equal(recorder.rows.length,0);assert.equal(recorder.meta,null);assert.equal(recorder.reason,'CLEARED');assert.throws(()=>recorder.export());
});
test('phone study is bounded by duration, sample count and backward clock',()=>{
  for(const time of [999,601001,Infinity]){
    const recorder=new PhoneStudyRecorder();recorder.start(config);recorder.sample(time,'ROAD',{},config.context);assert.equal(recorder.running,false);
  }
  const recorder=new PhoneStudyRecorder();recorder.start(config);
  for(let i=0;i<1202;i++)recorder.sample(1000+i*500,'ROAD',{},config.context);
  assert.equal(recorder.rows.length,1200);assert.equal(recorder.running,false);
});

test('effect cleanup preserves the first recording stop reason for export',()=>{
  const stops=[
    ['CONTEXT_CHANGED',recorder=>recorder.sample(1500,'ROAD',{},'changed')],
    ['LIMIT_OR_CLOCK',recorder=>recorder.sample(601001,'ROAD',{},config.context)],
    ['MODE_CHANGED',recorder=>recorder.stop('MODE_CHANGED')],
    ['USER_STOP',recorder=>recorder.stop()],
  ];
  for(const [reason,end] of stops){
    const recorder=new PhoneStudyRecorder();
    recorder.start(config);
    end(recorder);
    recorder.stop();
    assert.equal(recorder.export().stop_reason,reason);
    recorder.clear();
    assert.equal(recorder.reason,'CLEARED');
  }
});
