import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizePreferences,loadPreferences,savePreferences,demoControlsAllowed} from '../src/cockpit/productPreferences.js';
import {MESSAGES,translate} from '../src/cockpit/productMessages.js';
import {SESSION_ALERT_TYPES,normalizeSession,sessionSummary,filterSessions,sessionsCsv,csvCell,serverDate,reportDates,formatSessionDuration,savedAlertTotal} from '../src/cockpit/sessionReport.js';
import {LocalAlertSpeech} from '../src/dms/alertSpeech.js';
test('preference allowlist never stores identity, tokens or telemetry; corrupted storage degrades to defaults',()=>{
  const p=sanitizePreferences({locale:'ko',volume:9,mode:'driving',muted:true,driverId:'SECRET',image:'SECRET',token:'SECRET'});
  assert.equal(p.locale,'ko');assert.equal(p.volume,1);assert.equal(p.mode,'driving');assert.ok(!JSON.stringify(p).includes('SECRET'));
  assert.equal(loadPreferences({getItem:()=>'{bad'}).locale,'vi');assert.equal(loadPreferences({getItem:()=>{throw Error();}}).locale,'vi');
  assert.equal(savePreferences({setItem:()=>{throw Error();}},p),false);
  assert.equal(demoControlsAllowed(p,true),false);assert.equal(demoControlsAllowed({...p,mode:'engineering'},false),false);
  assert.equal(demoControlsAllowed({...p,mode:'engineering'},true),true);
});
test('all V7 catalog keys have VI/EN/KO strings with consistent placeholders and no missing fallback keys',()=>{
  for(const [key,values] of Object.entries(MESSAGES)){
    assert.equal(values.length,3,key);assert.ok(values.every(v=>typeof v==='string' && v.trim()),key);
    const placeholders=s=>s.match(/\{\w+\}/g)||[];
    assert.deepEqual(placeholders(values[0]),placeholders(values[1]),key);assert.deepEqual(placeholders(values[0]),placeholders(values[2]),key);
  }
  assert.ok(translate('en','recentOnly',{count:2}).includes('2'));assert.equal(translate('ko','settings'),'설정');
});
test('reports preserve the backend alert contract; invalid/missing fields never become data or a safety score',()=>{
  assert.deepEqual(SESSION_ALERT_TYPES,['drowsy','yawning','distraction','phone','smoking','high_risk','identity_lock','landmark_risk','other']);
  const a=normalizeSession({session_id:1,driver_id:'PRIVATE',label:'=EXFIL',started_at:'2026-11-28 10:00:00',ended_at:'2026-11-28 10:30:00',alerts:{drowsy:2,phone:0,high_risk:1,identity_lock:1,landmark_risk:3,other:4,unsupported_event:999}});
  const b=normalizeSession({session_id:2,started_at:'bad',alerts:{drowsy:-1,phone:NaN}});
  assert.equal(a.durationSeconds,1800);assert.equal(a.started,Date.parse('2026-11-28T10:00:00Z'));assert.equal(b.durationSeconds,null);
  assert.equal(normalizeSession({session_id:'1'}),null);assert.equal(serverDate('2026-99-99 00:00:00'),null);
  assert.equal(serverDate('2026-02-30 00:00:00'),null);assert.notEqual(serverDate('2024-02-29 00:00:00'),null);
  const summary=sessionSummary([a,b]);assert.equal(summary.durationSeconds,1800);assert.equal(summary.coverage,null);assert.equal(summary.safetyScore,null);
  assert.equal(filterSessions([a,b],{query:'1',status:'ENDED'}).length,1);assert.equal(filterSessions([a,b],{status:'OPEN'}).length,1);
  assert.deepEqual(a.alerts,{drowsy:2,phone:0,high_risk:1,identity_lock:1,landmark_risk:3,other:4});
  const csv=sessionsCsv([a,b]);assert.ok(!csv.includes('PRIVATE'));assert.ok(!csv.includes('EXFIL'));assert.ok(!csv.includes('unsupported_event'));assert.ok(!csv.includes('999'));assert.ok(csv.includes('1800'));
  for(const type of SESSION_ALERT_TYPES)assert.ok(csv.includes(type),`missing CSV column ${type}`);
  assert.ok(csvCell('=HYPERLINK("bad")').startsWith('"\''));assert.ok(csvCell('  @SUM(A1)').startsWith('"\''));
  assert.equal(sessionSummary([b]).durationSeconds,null);assert.deepEqual(sessionSummary([b]).days,{});
  assert.ok(!sessionsCsv([b]).split('\r\n')[1].includes('"0"'),'missing counts are empty, not invented zeros');
});
test('report search and daily grouping use the same local date while CSV stays UTC',()=>{
  const first=normalizeSession({session_id:17,started_at:'2026-11-27 23:15:00',ended_at:'2026-11-28 00:25:00',alerts:{high_risk:2}});
  const second=normalizeSession({session_id:117,started_at:'2026-11-28T02:00:00Z',ended_at:'bad',alerts:{drowsy:0}});
  const dates=reportDates('vi-VN','Asia/Ho_Chi_Minh');
  const items=[first,second];
  assert.deepEqual(filterSessions(items,{query:'#17',dates}),[first]);
  assert.deepEqual(filterSessions(items,{query:dates.format(first.started),dates}),[first]);
  assert.deepEqual(filterSessions(items,{query:'2026-11-28',status:'ENDED',dates}),[first]);
  assert.deepEqual(filterSessions(items,{status:'UNKNOWN',dates}),[second]);
  assert.deepEqual(sessionSummary(items,dates.dayKey).days,{'2026-11-28':2});
  assert.ok(sessionsCsv(items).includes('2026-11-27T23:15:00.000Z'));
  assert.equal(formatSessionDuration(first.durationSeconds),'01:10:00');
  assert.equal(formatSessionDuration(second.durationSeconds),'—');
  assert.equal(serverDate('2026-11-28 24:00:00'),null);
  assert.equal(savedAlertTotal({}),null);
  assert.equal(savedAlertTotal({drowsy:0}),0);
});
test('localized speech accepts only local voices and bound static text, rate limits held warnings, cancels on release',()=>{
  let time=1000;const utterances=[],cancelled=[];
  const synth={getVoices:()=>[{lang:'ko-KR',localService:false}],speak:u=>utterances.push(u),cancel:()=>cancelled.push(true)};
  const s=new LocalAlertSpeech({synth,utterance:text=>({text}),now:()=>time});
  assert.equal(s.speak('drowsy',{locale:'ko'}),'LOCAL_VOICE_UNAVAILABLE');assert.equal(utterances.length,0);
  synth.getVoices=()=>[{lang:'ko-KR',localService:true}];assert.equal(s.speak('drowsy',{locale:'ko',volume:.2}),'LOCAL_VOICE_QUEUED');
  assert.equal(utterances.length,1);assert.equal(utterances[0].volume,.2);assert.equal(s.speak('drowsy',{locale:'ko'}),'COOLDOWN');
  time+=16000;s.speak('drowsy',{locale:'ko'});assert.equal(utterances.length,2);s.cancel();assert.ok(cancelled.length>=2);
  assert.equal(s.speak('not-an-alert',{locale:'ko'}),'UNAVAILABLE');assert.equal(utterances.length,2);
});
