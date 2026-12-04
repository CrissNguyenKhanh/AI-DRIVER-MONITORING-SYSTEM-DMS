const nonnegative = (value) => Number.isFinite(value) ? Math.max(0, value) : 0;

// Preserve the V5 runtime API used by alarm durations and the legacy progress display.
export function drowsinessEvidence(metrics = {}) {
  const signals = metrics.active_signals || [];
  const closedSeconds = nonnegative(metrics.eye_closed_duration_seconds);
  const partialSeconds = nonnegative(metrics.partial_eye_closure_duration_seconds);
  const active = metrics.attention_state === "DROWSY" || signals.some(signal =>
    ["PROLONGED_EYE_CLOSURE", "SUSTAINED_PARTIAL_CLOSURE", "HIGH_PERCLOS"].includes(signal));
  const closureThreshold = metrics.thresholds?.prolonged_closure_seconds || 2;
  const partialThreshold = metrics.thresholds?.partial_closure_seconds || 4;
  return { active, closedSeconds, partialSeconds, durationSeconds: Math.max(closedSeconds, partialSeconds),
    observationSeconds: nonnegative(metrics.perclos_observed_seconds),
    perclosRatio: Number.isFinite(metrics.perclos) ? metrics.perclos : null,
    progressPercent: Math.min(100, 100 * Math.max(closedSeconds / closureThreshold, partialSeconds / partialThreshold)),
    severity: metrics.attention_state === "HIGH_RISK" ? "HIGH" : active ? "WARNING" : "NONE",
    reason: signals.filter(s => ["PROLONGED_EYE_CLOSURE", "SUSTAINED_PARTIAL_CLOSURE", "HIGH_PERCLOS"].includes(s)).join(", "),
  };
}

const SIGNALS=['PROLONGED_EYE_CLOSURE','SUSTAINED_PARTIAL_CLOSURE','HIGH_PERCLOS','YAWNING','DISTRACTED'];
const finite=value=>Number.isFinite(value)?value:null;
const fresh=(stamp,now)=>Number.isFinite(stamp) && stamp<=now && now-stamp<=750;
/** Explain existing server decisions; never calculate a new fatigue/safety score. */
export function fatigueEvidence(runtime,now){
  const m=runtime.attention || {},face=runtime.observationRef?.current;
  const valid=face?.state==='FACE_DETECTED' && fresh(face.timestampMs,now) &&
    fresh(m.transport?.observation_timestamp_ms,now) && ['NORMAL','DROWSY','YAWNING','DISTRACTED','HIGH_RISK'].includes(m.attention_state);
  return {available:valid,state:valid?m.attention_state:'UNKNOWN',reason:valid?'server_evidence':'observation_unavailable',
    signals:valid?(m.active_signals || []).filter(s=>SIGNALS.includes(s)):[],
    closedSeconds:valid?finite(m.eye_closed_duration_seconds):null,partialSeconds:valid?finite(m.partial_eye_closure_duration_seconds):null,
    perclos:valid?finite(m.perclos):null,observedSeconds:valid?finite(m.perclos_observed_seconds):null,
    windowSeconds:finite(m.perclos_window_seconds),calibrated:valid && m.eye_calibration_ready===true,
    confidence:null,score:null};
}

const SEVERITY={INFO:0,CAUTION:1,WARNING:2,CRITICAL:3};
/** Presentation lifecycle for qualified sources. Acknowledge never dismisses the underlying source/audio. */
export class AlertEvidenceManager {
  constructor(){this.reset();}
  reset(){this.context=null;this.active=new Map();this.history=[];this.sequence=0;}
  update(runtime,now){
    const context=JSON.stringify(runtime.getVisionContext?.() || {});
    if(context!==this.context){this.reset();this.context=context;}
    const evidence=fatigueEvidence(runtime,now),sources=[];
    const add=(type,severity,reason,source)=>sources.push({type,severity,reason,source});
    if(runtime.sessionId && evidence.available){
      for(const signal of evidence.signals)add(signal,evidence.state==='HIGH_RISK'?'CRITICAL':signal==='YAWNING'?'CAUTION':'WARNING',signal,'backend_attention');
      const p=runtime.phoneAttention,g=runtime.l2csGaze;
      if(p?.warning===true && p.gazeToPhone==='CONFIRMED' && p.reason==='qualified_target_evidence' && g?.valid && fresh(g.timestampMs,now))
        add('PHONE_DISTRACTION','WARNING','qualified_target_evidence','validated_target_adapter');
    }
    const cameraOn=['auth','locked','active'].includes(runtime.status);
    if(cameraOn && !evidence.available)add('OBSERVATION_UNAVAILABLE','CAUTION','observation_unavailable','pipeline_health');
    if(cameraOn && !runtime.sessionId)add('IDENTITY_UNVERIFIED','INFO','server_session_required','authorization');
    const types=new Set(sources.map(s=>s.type));
    for(const [type,record] of this.active)if(!types.has(type)){
      this.history.unshift({...record,resolvedAt:now,status:'RESOLVED'});this.active.delete(type);
    }
    for(const source of sources){
      const held=this.active.get(source.type);
      if(held){held.severity=source.severity;continue;}
      this.active.set(source.type,{...source,id:++this.sequence,timestamp:now,sessionId:runtime.sessionId || null,
        observationTimestamp:runtime.attention?.transport?.observation_timestamp_ms ?? null,
        confidence:null,quality:evidence.available?'SERVER_OBSERVATION':'UNAVAILABLE',acknowledged:false,
        cooldown:'SOURCE_RELEASE_REQUIRED',status:'ACTIVE',resolvedAt:null});
    }
    this.history=this.history.slice(0,100);
    return this.state(evidence);
  }
  acknowledge(id){for(const record of this.active.values())if(record.id===id)record.acknowledged=true;}
  state(evidence){return {evidence,active:[...this.active.values()].map(v=>({...v})).sort((a,b)=>SEVERITY[b.severity]-SEVERITY[a.severity]),history:this.history.map(v=>({...v}))};}
}
