import {DRIVER_FEATURE_SCHEMA,driverContextKey} from "./temporalFeatureEngine.js";

const finite=value=>typeof value==="number"&&Number.isFinite(value);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const RISK=new Set(["FATIGUE_EVIDENCE","DISTRACTION_EVIDENCE","MULTIPLE_SIGNALS"]);
const REASONS={
  PROLONGED_EYE_CLOSURE:["Eyes stayed closed in observed frames","Mắt nhắm kéo dài trong các khung đã quan sát"],
  SUSTAINED_PARTIAL_CLOSURE:["Partial eye closure persisted","Mắt khép một phần kéo dài"],
  HIGH_PERCLOS:["Observed eye closure share exceeded the existing rule","Tỷ lệ nhắm mắt quan sát được vượt quy tắc hiện tại"],
  YAWNING:["Mouth evidence indicates a yawn","Bằng chứng vùng miệng cho thấy ngáp"],
  DISTRACTED:["Head direction stayed away","Hướng đầu lệch kéo dài"],
  INSUFFICIENT_OBSERVATION_COVERAGE:["Eye or head observation is incomplete","Quan sát mắt hoặc đầu chưa đủ"],
  CURRENT_EYE_OR_HEAD_UNKNOWN:["Current eye or head observation is unknown","Quan sát mắt hoặc đầu hiện tại chưa rõ"],
  SESSION_OR_STREAM_UNAVAILABLE:["Driver session or stream is unavailable","Phiên tài xế hoặc luồng hình chưa có"],
  OBSERVED_ATTENTIVE_BASELINE:["Eyes and head are observed in an attentive state","Mắt và đầu đang được quan sát ở trạng thái tập trung"],
};

/** Rule-input quality, not detector confidence or a calibrated probability. */
export function assessEvidenceQuality(features,{action=null,gazeZone=null}={}){
  const valid=features?.schema===DRIVER_FEATURE_SCHEMA&&Boolean(driverContextKey(features.context));
  const reasons=[];
  if(!valid)reasons.push("CONTEXT_OR_SCHEMA_UNAVAILABLE");
  for(const channel of ["eye","head"]){
    if(features?.freshness?.[channel]?.status!=="FRESH")reasons.push(`${channel.toUpperCase()}_STALE_OR_MISSING`);
    const coverage=features?.coverage?.[channel];
    if(!coverage||coverage.observedMs<2000||coverage.fraction<0.6)
      reasons.push(`${channel.toUpperCase()}_COVERAGE_LOW`);
  }
  if(features?.modelAvailability?.faceMesh!=="READY")reasons.push("FACE_MODEL_UNAVAILABLE");
  if(features?.modelAvailability?.attention!=="READY")reasons.push("ATTENTION_UNAVAILABLE");
  if(features?.values?.eyeCalibrationQuality!=="READY")reasons.push("EYE_CALIBRATION_NOT_READY");
  if(finite(action?.evidence?.syncGapMs)&&action.evidence.syncGapMs>300)
    reasons.push("ACTION_SOURCE_SYNC_OUTSIDE_WINDOW");
  const requiredIssue=reasons.some(reason=>reason!=="ACTION_SOURCE_SYNC_OUTSIDE_WINDOW");
  const status=requiredIssue?"INSUFFICIENT":reasons.length?"DEGRADED":"SUFFICIENT_RULE_INPUT";
  const channelQuality=Object.fromEntries(["eye","mouth","head","phone","gaze","hand"].map(channel=>
    [channel,{freshness:features?.freshness?.[channel]?.status||"UNKNOWN",
      coverageFraction:finite(features?.coverage?.[channel]?.fraction)?features.coverage[channel].fraction:null,
      modelAvailability:features?.modelAvailability?.[["eye","mouth","head"].includes(channel)?"attention":channel]||"UNAVAILABLE"}]));
  return {schema:"driver-evidence-quality-v1",status,reasons,channelQuality,
    observedAtMs:valid?features.window?.endMs??null:null,
    source:"OBSERVATION_GATE",validationStatus:"HEURISTIC_UNVALIDATED",
    cameraAvailability:features?.modelAvailability?.faceMesh==="READY"?"OBSERVED_READY":"UNAVAILABLE",
    faceVisibility:features?.freshness?.eye?.status==="FRESH"?"OBSERVED":"UNKNOWN",
    handVisibility:features?.freshness?.hand?.status==="FRESH"?"OBSERVED":"UNKNOWN",
    landmarkQuality:features?.values?.eyeCalibrationQuality||"UNKNOWN",
    calibrationValidity:features?.modelAvailability?.gaze==="EXPERIMENTAL_REFERENCE"?"REFERENCE_ONLY_UNVALIDATED":"UNKNOWN",
    synchronizationQuality:finite(action?.evidence?.syncGapMs)?
      action.evidence.syncGapMs<=300?"WITHIN_ACTION_WINDOW":"OUTSIDE_ACTION_WINDOW":"UNKNOWN",
    candidateValidationStatus:action?.validationStatus||gazeZone?.validationStatus||"UNAVAILABLE",
    heuristicQuality:status,modelOutputScore:null,calibratedProbability:null,validatedEventDecision:null,
    alertAuthorized:false};
}

/** A deviation from a manually gathered session reference; no danger label. */
export function evaluatePersonalAnomaly(features,baseline){
  const key=driverContextKey(features?.context);
  const base={schema:"driver-anomaly-candidate-v1",contextKey:key,
    observedAtMs:features?.window?.endMs??null,source:"ROBUST_SESSION_REFERENCE",
    validationStatus:"UNVALIDATED_DIAGNOSTIC",alertAuthorized:false,
    modelOutputScore:null,calibratedProbability:null,deviations:[]};
  if(!key||baseline?.status!=="PERSONAL_REFERENCE_READY"||baseline.contextKey!==key||!baseline.profile)
    return {...base,status:"INSUFFICIENT_BASELINE",reason:"MANUAL_SESSION_REFERENCE_REQUIRED"};
  const q=assessEvidenceQuality(features);
  if(q.status!=="SUFFICIENT_RULE_INPUT"||features.values?.eyeCalibrationQuality!=="READY")
    return {...base,status:"UNKNOWN",reason:"OBSERVATION_QUALITY_INSUFFICIENT"};
  const p=baseline.profile,v=features.values;
  if(![v.ear,v.headYaw,v.headPitch,p.earMedian,p.earMad,p.headYaw,p.headPitch].every(finite))
    return {...base,status:"UNKNOWN",reason:"REQUIRED_SCALAR_MISSING"};
  // Floors prevent a nearly constant calibration from labeling tiny jitter anomalous.
  if(v.ear<p.earMedian-Math.max(0.06,3*1.4826*p.earMad))base.deviations.push("EAR_BELOW_SESSION_REFERENCE");
  if(Math.abs(v.headYaw-p.headYaw)>Math.max(12,3*(p.headYawStd||0)))
    base.deviations.push("HEAD_YAW_OUTSIDE_SESSION_REFERENCE");
  if(Math.abs(v.headPitch-p.headPitch)>Math.max(12,3*(p.headPitchStd||0)))
    base.deviations.push("HEAD_PITCH_OUTSIDE_SESSION_REFERENCE");
  return {...base,status:base.deviations.length?"ANOMALY_CANDIDATE":"BASELINE_NORMAL",
    reason:base.deviations.length?"OBSERVED_SCALAR_DEVIATION":"NO_SCALAR_DEVIATION"};
}

/** Session-reference compatibility only; this is not a trained OOD detector. */
export function assessDistributionShift(features,baseline,quality){
  const base={schema:"driver-distribution-shift-v1",status:"UNKNOWN",reason:"REFERENCE_UNAVAILABLE",
    validationStatus:"HEURISTIC_SESSION_REFERENCE_UNVALIDATED",sourceModel:"NONE",
    distanceFromSessionReference:null,calibratedErrorProbability:null,alertAuthorized:false};
  if(!driverContextKey(features?.context))return {...base,reason:"CONTEXT_UNAVAILABLE"};
  if(quality?.status!=="SUFFICIENT_RULE_INPUT")return {...base,status:"LOW_QUALITY",
    reason:"EVIDENCE_QUALITY_INSUFFICIENT"};
  if(baseline?.status!=="PERSONAL_REFERENCE_READY"||
    baseline.contextKey!==driverContextKey(features.context)||!baseline.profile)return base;
  const v=features.values||{},p=baseline.profile;
  if(![v.ear,v.headYaw,v.headPitch,p.earMedian,p.earMad,p.headYaw,p.headPitch].every(finite))
    return {...base,reason:"REFERENCE_FEATURES_MISSING"};
  const components=[Math.abs(v.ear-p.earMedian)/Math.max(.02,1.4826*p.earMad),
    Math.abs(v.headYaw-p.headYaw)/Math.max(5,p.headYawStd||0),
    Math.abs(v.headPitch-p.headPitch)/Math.max(5,p.headPitchStd||0)];
  const distance=Math.max(...components);
  return {...base,status:distance>3?"POSSIBLE_SHIFT":"IN_DISTRIBUTION",
    reason:distance>3?"SCALAR_SESSION_REFERENCE_DEVIATION":"WITHIN_SESSION_REFERENCE_BOUNDS",
    distanceFromSessionReference:distance};
}

/** Describes observed PERCLOS movement only; never predicts future fatigue. */
export class FatigueTrendTracker{
  constructor({historyMs=30000,minimumSpanMs=10000,minimumSamples=6,maxGapMs=3000}={}){
    Object.assign(this,{historyMs,minimumSpanMs,minimumSamples,maxGapMs});this.reset();
  }
  reset(){this.key=null;this.rows=[];this.lastMs=null;this.lastResult=null;}
  update(features){
    const key=driverContextKey(features?.context),now=features?.window?.endMs;
    if(key&&key===this.key&&finite(now)&&now===this.lastMs)return this.lastResult;
    if(key!==this.key||this.lastMs!==null&&
       (!finite(now)||now<this.lastMs||now-this.lastMs>this.maxGapMs)){
      this.reset();this.key=key;
    }
    const value=features?.values?.perclos,coverage=features?.values?.perclosCoverage;
    const valid=features?.schema===DRIVER_FEATURE_SCHEMA&&key&&finite(now)&&
      features.freshness?.eye?.status==="FRESH"&&features.modelAvailability?.faceMesh==="READY"&&
      features.modelAvailability?.attention==="READY"&&
      finite(value)&&value>=0&&value<=1&&finite(coverage)&&coverage>=0.5;
    if(!valid){this.rows=[];this.lastMs=finite(now)?now:null;
      return this.lastResult=this.snapshot("UNKNOWN","PERCLOS_MISSING_OR_INSUFFICIENT_COVERAGE");}
    this.rows.push({t:now,value});this.lastMs=now;
    this.rows=this.rows.filter(row=>row.t>=now-this.historyMs);
    if(this.rows.length<this.minimumSamples||now-this.rows[0].t<this.minimumSpanMs)
      return this.lastResult=this.snapshot("UNKNOWN","OBSERVATION_SPAN_TOO_SHORT");
    const mid=Math.floor(this.rows.length/2);
    const average=rows=>rows.reduce((sum,row)=>sum+row.value,0)/rows.length;
    const change=average(this.rows.slice(mid))-average(this.rows.slice(0,mid));
    const status=change>=0.08?"OBSERVED_RISING":change<=-0.08?"OBSERVED_FALLING":"OBSERVED_STABLE";
    return this.lastResult=this.snapshot(status,"OBSERVED_PERCLOS_CHANGE",change);
  }
  snapshot(status="UNKNOWN",reason="NO_OBSERVATION",change=null){
    return {schema:"driver-fatigue-trend-v1",contextKey:this.key,status,reason,
      observedSpanMs:this.rows.length?this.rows.at(-1).t-this.rows[0].t:0,
      sampleCount:this.rows.length,observedChange:change===null?null:clamp(change,-1,1),
      futureRiskProbability:null,predictedOnsetMs:null,alertAuthorized:false,
      validationStatus:"OBSERVED_TREND_ONLY_UNVALIDATED"};
  }
}

export class DriverEventReasoner{
  constructor({maxEvents=64}={}){this.maxEvents=maxEvents;this.reset();}
  reset(){this.key=null;this.lastState=null;this.lastMs=null;this.lastCurrent=null;this.events=[];}
  update(state,quality){
    const key=state?.contextKey??null,now=state?.timestampMs;
    if(key!==this.key||this.lastMs!==null&&(!finite(now)||now<this.lastMs)){
      this.reset();this.key=key;
    }
    if(key&&finite(now)&&now===this.lastMs)return {current:this.lastCurrent,timeline:[...this.events]};
    const code=state?.primaryReason||"SESSION_OR_STREAM_UNAVAILABLE";
    const [en,vi]=REASONS[code]||["Observed rule state changed","Trạng thái theo quy tắc đã thay đổi"];
    const event={schema:"driver-reasoned-event-v1",contextKey:key,observedAtMs:finite(now)?now:null,
      state:state?.state||"UNKNOWN",reasonCode:code,evidenceSources:(state?.evidenceSources||[]).map(item=>item.code),
      quality:quality?.status||"INSUFFICIENT",explanation:{en,vi},
      sourceModel:state?.sourceModel||"UNAVAILABLE",
      sourceChannels:(state?.evidenceSources||[]).map(item=>item.source),
      recoveryStatus:state?.recoveryState||"NONE",alertSeverity:"NOT_ASSESSED_NO_PRODUCTION_ALERT",
      transitionFrom:this.lastState||"NONE",evidenceHistory:(state?.evidenceSources||[]).map(item=>({
        code:item.code,source:item.source,timestampMs:item.timestampMs,ageMs:item.ageMs})),
      source:"EXPLAINABLE_RULE_BASELINE",validationStatus:"UNVALIDATED_DIAGNOSTIC",alertAuthorized:false};
    if(key&&finite(now)&&now!==this.lastMs&&event.state!==this.lastState){
      this.events.push(event);if(this.events.length>this.maxEvents)this.events.shift();
    }
    this.lastState=event.state;this.lastMs=finite(now)?now:null;this.lastCurrent=event;
    return {current:event,timeline:[...this.events]};
  }
}

export class DriverInsightTracker{
  constructor(){this.trend=new FatigueTrendTracker();this.reasoner=new DriverEventReasoner();}
  reset(){this.trend.reset();this.reasoner.reset();}
  update(features,state,baseline){
    const quality=assessEvidenceQuality(features,{action:state?.actionCandidate,gazeZone:state?.gazeZone});
    const anomaly=evaluatePersonalAnomaly(features,baseline);
    const distributionShift=assessDistributionShift(features,baseline,quality);
    const trend=this.trend.update(features);
    const event=this.reasoner.update(state,quality);
    return {schema:"driver-insights-v1",quality,anomaly,distributionShift,trend,event,
      safetyAction:"NONE",riskObserved:RISK.has(state?.state),productionAlerts:false};
  }
}
