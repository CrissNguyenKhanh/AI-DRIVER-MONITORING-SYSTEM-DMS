import {driverContextKey,DRIVER_FEATURE_SCHEMA} from "./temporalFeatureEngine.js";

const finite=value=>typeof value==="number"&&Number.isFinite(value);
const mean=items=>items.reduce((sum,value)=>sum+value,0)/items.length;
const spread=items=>Math.sqrt(mean(items.map(value=>(value-mean(items))**2)));
const median=items=>{const sorted=[...items].sort((a,b)=>a-b);const mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;};

/** Explicit, session-local diagnostic calibration. Never changes backend alert thresholds. */
export class PersonalBaseline {
  constructor({minimumSamples=12,minimumSpanMs=3000,maxGapMs=750}={}){
    Object.assign(this,{minimumSamples,minimumSpanMs,maxGapMs});this.reset();
  }
  reset(){this.key=null;this.status="GLOBAL_FALLBACK";this.rows=[];this.last=null;
    this.profile=null;this.reason="calibration_not_requested";}
  start(context){this.reset();this.key=driverContextKey(context);
    if(this.key){this.status="COLLECTING";this.reason="manual_calibration_started";}
    return this.snapshot();}
  update(features){
    const key=driverContextKey(features?.context);
    if(key!==this.key){this.reset();this.key=key;}
    if(this.status!=="COLLECTING")return this.snapshot();
    const now=features?.window?.endMs,values=features?.values;
    const qualified=features?.schema===DRIVER_FEATURE_SCHEMA&&finite(now)&&
      features.freshness?.eye?.status==="FRESH"&&features.freshness?.head?.status==="FRESH"&&
      values?.eyeCalibrationQuality==="READY"&&values.eyeState==="OPEN"&&
      values.headDirection==="FORWARD"&&(!features.signals||features.signals.length===0)&&
      [values.ear,values.headYaw,values.headPitch,values.headRoll].every(finite);
    if(!qualified||this.last!==null&&(now<=this.last||now-this.last>this.maxGapMs)){
      this.rows=[];this.last=null;this.reason="waiting_for_fresh_stable_attentive_evidence";
      return this.snapshot();
    }
    this.rows.push({t:now,ear:values.ear,yaw:values.headYaw,
      pitch:values.headPitch,roll:values.headRoll,
      blinkRate:finite(values.blinkCountLastMinute)?values.blinkCountLastMinute:null});
    this.last=now;
    if(this.rows.length>=this.minimumSamples&&now-this.rows[0].t>=this.minimumSpanMs){
      const ear=this.rows.map(row=>row.ear),yaw=this.rows.map(row=>row.yaw),
        pitch=this.rows.map(row=>row.pitch),roll=this.rows.map(row=>row.roll);
      if(spread(ear)>0.04||spread(yaw)>8||spread(pitch)>8||spread(roll)>8){
        this.status="INVALID_VARIANCE";this.reason="unstable_calibration";this.rows=[];
      }else{
        this.profile={earMean:mean(ear),earStd:spread(ear),earMedian:median(ear),
          earMad:median(ear.map(value=>Math.abs(value-median(ear)))),
          headYaw:mean(yaw),headYawStd:spread(yaw),
          headPitch:mean(pitch),headPitchStd:spread(pitch),
          headRoll:mean(roll),headRollStd:spread(roll),
          blinkFrequencyPerMinute:null};
        this.status="PERSONAL_REFERENCE_READY";
        this.reason="session_reference_only_unvalidated";
        this.rows=[];
      }
    }
    return this.snapshot();
  }
  snapshot(){return {schema:"driver-personal-baseline-v1",contextKey:this.key,status:this.status,
    source:this.status==="PERSONAL_REFERENCE_READY"?"SESSION_PERSONAL_REFERENCE":"GLOBAL_FALLBACK",
    reason:this.reason,samplesCollected:this.rows.length,
    profile:this.profile?{...this.profile}:null,persisted:false,
    appliedToSafetyAlerts:false,validationStatus:"UNVALIDATED_DIAGNOSTIC"};}
}
