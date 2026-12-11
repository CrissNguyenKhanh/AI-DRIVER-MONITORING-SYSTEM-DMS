import test from 'node:test';
import assert from 'node:assert/strict';
import {PhoneObservationHistory,pairedTargetGeometry,referenceGazeZone} from '../src/dms/phoneSynchronization.js';
import {PhoneGazeFusion,captureGazeCrop} from '../src/dms/l2csGaze.js';
const context={cameraId:'camera',streamId:'stream',driverId:'driver',sessionId:1};
const gaze={valid:true,timestampMs:1000,context:JSON.stringify(context),direction:'DOWN',yaw:0,pitch:-20};
const phone=(t,id=1)=>({...context,available:true,capturedAt:t,frameId:id,sourceStatus:'PHONE_DETECTED',boxes:[{}]});
test('CPU delayed gaze pairs nearest capture rather than newest arrival, without claiming a target',()=>{
  const history=new PhoneObservationHistory(),latest=phone(1400,3);
  [phone(1000),phone(1200,2),latest].forEach(p=>history.push(p));
  const selected=history.select(gaze,context,1450,latest);
  assert.equal(selected.capturedAt,1000);
  const gate=new PhoneGazeFusion(),base={gaze,context,face:{state:'FACE_DETECTED',timestampMs:1400},now:1450};
  assert.equal(gate.update({...base,phone:latest}).state,'GAZE_TARGET_UNKNOWN');
  assert.equal(gate.update({...base,phone:selected}).state,'GAZE_DOWN');
  assert.equal(gate.update({...base,phone:selected}).confirmed,false);
});
test('history rejects expired, future, invalid, out-of-order and cross-camera/session sources',()=>{
  const history=new PhoneObservationHistory(),latest=phone(1400,3);
  history.push(phone(1000));history.push(latest);history.push(phone(900,4));
  assert.equal(history.rows.length,2);
  for(const [g,c,n,p] of [[gaze,context,1800,latest],[gaze,context,1100,latest],
    [gaze,{...context,sessionId:2},1450,latest],[{...gaze,timestampMs:9999},context,1450,latest],
    [gaze,context,1450,{...latest,available:false}]])assert.equal(history.select(g,c,n,p),null);
  history.push({...phone(1500,4),available:false});assert.equal(history.rows.length,0);
  for(let i=0;i<30;i++)history.push(phone(2000+i*10,i+1));assert.ok(history.rows.length<=8);
  history.push({...phone(2500,40),cameraId:'new'});assert.equal(history.rows.length,1);
});
test('study geometry requires a single synchronized valid box and eye origin without confirming a target',()=>{
  const observation={...phone(1000),boxes:[{x1:.3,y1:.4,x2:.5,y2:.7}]};
  const eyes={...gaze,origin:{x:.45,y:.35}};
  const result=pairedTargetGeometry(observation,eyes,context,1100);
  assert.deepEqual(result,{phoneFrameId:1,phoneBox:{x1:.3,y1:.4,x2:.5,y2:.7},gazeOrigin:{x:.45,y:.35}});
  assert.equal('confirmed' in result,false);
  for(const [p,g,c,n] of [
    [{...observation,boxes:[...observation.boxes,...observation.boxes]},eyes,context,1100],
    [{...observation,boxes:[{x1:.7,y1:.4,x2:.5,y2:.7}]},eyes,context,1100],
    [{...observation,available:false},eyes,context,1100],
    [{...observation,sessionId:2},eyes,context,1100],
    [observation,{...eyes,origin:{x:1.2,y:.35}},context,1100],
    [observation,{...eyes,timestampMs:1400},context,1400],
    [observation,eyes,context,1800],
    [observation,eyes,{...context,sessionId:2},1100],
  ])assert.equal(pairedTargetGeometry(p,g,c,n),null);
});
test('reference zones abstain without separated calibration, at overlaps and outside references; no PHONE zone',()=>{
  const refs={FORWARD:{yaw:0,pitch:0,spread:1},LEFT:{yaw:25,pitch:0,spread:1},RIGHT:{yaw:-25,pitch:0,spread:1},
    UP:{yaw:0,pitch:25,spread:1},DOWN:{yaw:0,pitch:-25,spread:1},PHONE_REFERENCE:{yaw:0,pitch:-20,spread:1}};
  const calibration={quality:'REFERENCE_ONLY_UNVALIDATED',references:refs};
  assert.equal(referenceGazeZone({...gaze,pitch:-25},calibration,context,1100).zone,'REFERENCE_DOWN');
  assert.equal(referenceGazeZone(gaze,calibration,context,1100).zone,'UNKNOWN');
  assert.equal(referenceGazeZone({...gaze,pitch:0},calibration,context,1100).validated,false);
  for(const c of [null,{...calibration,quality:'INSUFFICIENT_SEPARATION'}, {...calibration,references:{...refs,LEFT:refs.FORWARD}}])
    assert.equal(referenceGazeZone({...gaze,pitch:0},c,context,1100).zone,'UNKNOWN');
  assert.equal(referenceGazeZone(gaze,calibration,{...context,sessionId:3},1100).zone,'UNKNOWN');
});
test('paused or ended gaze capture cannot create a newly timestamped image',()=>{
  const base={srcObject:{},readyState:4,currentTime:10};
  for(const patch of [{paused:true},{ended:true},{currentTime:NaN}])assert.equal(captureGazeCrop({...base,...patch},{timestampMs:1000},1000),null);
});
