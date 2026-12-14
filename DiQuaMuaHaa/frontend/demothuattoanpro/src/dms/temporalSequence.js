import {DRIVER_FEATURE_SCHEMA,driverContextKey} from "./temporalFeatureEngine.js";

export const TEMPORAL_SEQUENCE_SCHEMA="driver-temporal-sequence-v1";
const CHANNELS=["ear","mar","headYaw","phoneVisible","gazeDirection","handActive"];
const SIZES={short:2000,medium:10000,long:30000};
const fresh=(value,now)=>Number.isFinite(value?.timestampMs)&&value.timestampMs>=0&&
  value.timestampMs<=now&&now-value.timestampMs<=750&&value.status==="FRESH";

/** Fixed-rate scalar sequence for offline temporal candidates; no ML inference. */
export class TemporalSequenceBuffer {
  constructor({stepMs=250,maxRows=120}={}){this.stepMs=stepMs;this.maxRows=maxRows;this.reset();}
  reset(){this.key=null;this.lastTime=null;this.rows=[];}
  update(features){
    const key=features?.schema===DRIVER_FEATURE_SCHEMA?driverContextKey(features.context):null;
    const now=features?.window?.endMs;
    if(!key||!Number.isFinite(now)||now<0){this.reset();return this.summary(null);}
    if(key!==this.key||this.lastTime!==null&&now<this.lastTime){this.reset();this.key=key;}
    const bucket=Math.floor(now/this.stepMs)*this.stepMs;
    if(this.lastTime!==null&&bucket<=this.lastTime)return this.summary(bucket);
    const values=features.values||{},freshness=features.freshness||{};
    const valid={ear:fresh(freshness.eye,now)&&Number.isFinite(values.ear),
      mar:fresh(freshness.mouth,now)&&Number.isFinite(values.mar),
      headYaw:fresh(freshness.head,now)&&Number.isFinite(values.headYaw),
      phoneVisible:fresh(freshness.phone,now)&&typeof values.phoneVisible==="boolean",
      gazeDirection:fresh(freshness.gaze,now)&&["FORWARD","DOWN","CAMERA_LEFT","CAMERA_RIGHT","UP"].includes(values.gazeDirection),
      handActive:fresh(freshness.hand,now)&&typeof values.handActive==="boolean"};
    const row={tMs:bucket,mask:Object.fromEntries(CHANNELS.map(name=>[name,valid[name]])),
      values:Object.fromEntries(CHANNELS.map(name=>[name,valid[name]?values[name]:null]))};
    this.rows.push(row);this.rows=this.rows.filter(item=>item.tMs>bucket-this.stepMs*this.maxRows).slice(-this.maxRows);
    this.lastTime=bucket;
    return this.summary(bucket);
  }
  window(durationMs){
    const end=this.lastTime;
    if(end===null)return [];
    const byTime=new Map(this.rows.map(row=>[row.tMs,row]));
    const slots=[];
    for(let t=end-durationMs+this.stepMs;t<=end;t+=this.stepMs)
      slots.push(byTime.get(t)||{tMs:t,mask:Object.fromEntries(CHANNELS.map(name=>[name,false])),
        values:Object.fromEntries(CHANNELS.map(name=>[name,null]))});
    return slots;
  }
  summary(now){
    const windows={};
    for(const [name,durationMs] of Object.entries(SIZES)){
      const slots=this.window(durationMs);
      const coverage=Object.fromEntries(CHANNELS.map(channel=>[channel,
        slots.length?slots.filter(row=>row.mask[channel]).length/slots.length:0]));
      windows[name]={durationMs,sampleCount:slots.filter(row=>Object.values(row.mask).some(Boolean)).length,
        expectedSamples:durationMs/this.stepMs,coverage,
        usableForCandidate:coverage.ear>=.6&&coverage.headYaw>=.6};
    }
    return {schema:TEMPORAL_SEQUENCE_SCHEMA,contextKey:this.key,observedAtMs:now,
      stepMs:this.stepMs,windows,moduleStatus:"BLOCKED",modelStatus:"BLOCKED_NO_INDEPENDENT_DATA",
      inferenceStatus:"NOT_RUN",alertAuthorized:false};
  }
  extract(durationMs=10000){
    if(!Object.values(SIZES).includes(durationMs))throw Error("unsupported_sequence_window");
    return {schema:TEMPORAL_SEQUENCE_SCHEMA,stepMs:this.stepMs,durationMs,
      bins:this.window(durationMs).map(row=>({tMs:row.tMs,mask:{...row.mask},values:{...row.values}}))};
  }
}
