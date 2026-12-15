import {driverContextKey} from "./temporalFeatureEngine.js";

export const GAZE_ZONE_SCHEMA="gaze-reference-zones-v1";
const ZONES={FORWARD:"FORWARD_REFERENCE",CAMERA_LEFT:"LEFT_REFERENCE",
  CAMERA_RIGHT:"RIGHT_REFERENCE",DOWN:"DOWN_REFERENCE",UP:"UP_REFERENCE"};

/** Camera-relative reference zones; no claim about mirrors, road targets or phone fixation. */
export class GazeZoneTracker {
  constructor({maxAgeMs=750,maxGapMs=750}={}){this.maxAgeMs=maxAgeMs;this.maxGapMs=maxGapMs;this.reset();}
  reset(){this.key=null;this.zone="UNKNOWN";this.last=null;this.dwellMs=0;this.transitions=0;
    this.missingSince=null;this.recovery=false;this.samples=0;this.yawSum=0;this.yawSq=0;
    this.accountAt=null;this.accountZone="UNKNOWN";
    this.timeSpentMs=Object.fromEntries([...Object.values(ZONES),"UNKNOWN"].map(zone=>[zone,0]));}
  update({context,nowMs,gaze,calibration}={}){
    if(!Number.isFinite(nowMs)||nowMs<0) throw new Error("invalid_gaze_time");
    const key=driverContextKey(context);
    if(key!==this.key||this.last!==null&&nowMs<this.last){this.reset();this.key=key;}
    const stamp=gaze?.timestampMs;
    const valid=key&&calibration?.complete===true&&
      calibration.quality==="REFERENCE_ONLY_UNVALIDATED"&&gaze?.valid===true&&
      gaze.context===JSON.stringify(context)&&Number.isFinite(stamp)&&stamp>=0&&
      stamp<=nowMs&&nowMs-stamp<=this.maxAgeMs&&ZONES[gaze.direction]&&
      Number.isFinite(gaze.yaw)&&Number.isFinite(gaze.pitch);
    if(this.accountAt!==null&&nowMs>this.accountAt){
      const elapsed=nowMs-this.accountAt;
      const observed=valid&&stamp>this.last&&elapsed<=this.maxGapMs&&
        this.accountZone!=="UNKNOWN";
      this.timeSpentMs[observed?this.accountZone:"UNKNOWN"]+=elapsed;
    }
    this.accountAt=nowMs;this.accountZone=valid?ZONES[gaze.direction]:"UNKNOWN";
    const previous=this.zone;
    this.recovery=false;
    if(!valid){if(this.missingSince===null)this.missingSince=nowMs;this.zone="UNKNOWN";
      this.last=null;this.dwellMs=0;this.samples=0;this.yawSum=0;this.yawSq=0;
    }else if(this.last===null||stamp>this.last){
      const zone=ZONES[gaze.direction];
      const continuous=this.last!==null&&stamp-this.last<=this.maxGapMs;
      if(zone!==previous||!continuous){
        if(previous!=="UNKNOWN"&&zone!==previous)this.transitions++;
        this.dwellMs=0;this.samples=0;this.yawSum=0;this.yawSq=0;
      }else this.dwellMs+=stamp-this.last;
      this.recovery=zone==="FORWARD_REFERENCE"&&previous!=="UNKNOWN"&&previous!==zone;
      this.zone=zone;this.last=stamp;this.missingSince=null;
      this.samples++;this.yawSum+=gaze.yaw;this.yawSq+=gaze.yaw*gaze.yaw;
    }
    const variance=this.samples>1?Math.max(0,this.yawSq/this.samples-(this.yawSum/this.samples)**2):null;
    const totalMs=Object.values(this.timeSpentMs).reduce((sum,value)=>sum+value,0);
    return {schema:GAZE_ZONE_SCHEMA,zone:this.zone,contextKey:key,observedAtMs:valid?stamp:null,
      dwellMs:this.dwellMs,transitionCount:this.transitions,
      gazeStabilityYawStd:variance===null?null:Math.sqrt(variance),
      missingGazeDurationMs:this.missingSince===null?0:nowMs-this.missingSince,
      calibrationQuality:valid?calibration.quality:"UNAVAILABLE",
      referenceHeatmap:{scope:"SESSION_CAMERA_REFERENCE_ONLY",timeSpentMs:{...this.timeSpentMs},
        distribution:Object.fromEntries(Object.entries(this.timeSpentMs).map(([zone,ms])=>
          [zone,totalMs>0?ms/totalMs:0])),totalMs,unknownCoverage:totalMs>0?
          this.timeSpentMs.UNKNOWN/totalMs:1,spatialAccuracy:"NOT_VALIDATED"},
      recoveryToForwardReference:this.recovery&&valid,
      moduleStatus:valid?"EXPERIMENTAL":"INSUFFICIENT_EVIDENCE",
      validationStatus:"CAMERA_REFERENCE_UNVALIDATED",phoneFixationConfirmed:false,
      alertAuthorized:false};
  }
}
