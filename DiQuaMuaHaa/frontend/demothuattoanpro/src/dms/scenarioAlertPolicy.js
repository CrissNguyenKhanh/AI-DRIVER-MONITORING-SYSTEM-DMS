import {DRIVER_STATES} from "./driverStateFusion.js";

const RISK=new Set([DRIVER_STATES.FATIGUE_EVIDENCE,DRIVER_STATES.DISTRACTION_EVIDENCE,
  DRIVER_STATES.MULTIPLE_SIGNALS]);

/** Offline scenario-only policy. Never connected to audio, Telegram or vehicle control. */
export class ScenarioAlertPolicy {
  constructor({warningDwellMs=1000,multipleSignalsDwellMs=500,
    recoveryDwellMs=1000,cooldownMs=2000,maxGapMs=750}={}){
    Object.assign(this,{warningDwellMs,multipleSignalsDwellMs,recoveryDwellMs,cooldownMs,maxGapMs});this.reset();
  }
  reset(){this.contextKey=null;this.phase="OBSERVING";this.riskSince=null;this.clearSince=null;
    this.last=null;this.warningCount=0;this.cooldownUntil=0;this.lastRisk=null;}
  update(fusion,{mode="SCENARIO_LAB"}={}){
    const now=fusion?.timestampMs,key=fusion?.contextKey;
    if(key!==this.contextKey||this.last!==null&&Number.isFinite(now)&&now<this.last){this.reset();this.contextKey=key;}
    const finish=(reason)=>({schema:"scenario-alert-lifecycle-v1",mode,
      phase:this.phase,reason,contextKey:key||null,observedAtMs:Number.isFinite(now)?now:null,
      simulatedWarning:mode==="SCENARIO_LAB"&&this.phase==="WARNING",
      severity:fusion?.state===DRIVER_STATES.MULTIPLE_SIGNALS?"MULTIPLE_SIGNALS":
        RISK.has(fusion?.state)?"SINGLE_SIGNAL":"NONE",
      warningCount:this.warningCount,cooldownUntilMs:this.cooldownUntil,
      audioAuthorized:false,vehicleControlAuthorized:false,productionAlertAuthorized:false});
    if(mode!=="SCENARIO_LAB")return finish("scenario_only");
    if(fusion?.schema!=="driver-state-fusion-v2"||!key||!Number.isFinite(now)||
       fusion.inferenceStatus!=="RULES_EVALUATED"){
      this.phase="OBSERVING";this.riskSince=null;this.clearSince=null;this.last=null;
      return finish("evidence_unavailable");
    }
    if(this.last!==null&&now<=this.last)return finish("duplicate_observation");
    if(this.last!==null&&now-this.last>this.maxGapMs){
      this.phase="OBSERVING";this.riskSince=null;this.clearSince=null;this.lastRisk=null;
    }
    this.last=now;
    if(RISK.has(fusion.state)&&fusion.evidenceSources?.length){
      if(this.lastRisk!==fusion.state||this.riskSince===null){this.riskSince=now;this.lastRisk=fusion.state;}
      this.clearSince=null;
      if(this.phase!=="WARNING")this.phase="EVIDENCE_ACCUMULATING";
      const dwell=fusion.state===DRIVER_STATES.MULTIPLE_SIGNALS?
        this.multipleSignalsDwellMs:this.warningDwellMs;
      if(now-this.riskSince>=dwell&&now>=this.cooldownUntil){
        if(this.phase!=="WARNING"){
          this.warningCount++;
          this.cooldownUntil=now+this.cooldownMs;
        }
        this.phase="WARNING";
      }
      return finish(this.phase==="WARNING"?"sustained_rule_evidence":"accumulating_rule_evidence");
    }
    if(fusion.state===DRIVER_STATES.ATTENTIVE){
      this.riskSince=null;this.lastRisk=null;
      if(["WARNING","RECOVERING"].includes(this.phase)){
        if(this.clearSince===null)this.clearSince=now;
        this.phase=now-this.clearSince>=this.recoveryDwellMs?"RESOLVED":"RECOVERING";
        if(this.phase==="RESOLVED")this.cooldownUntil=now+this.cooldownMs;
      }else if(this.phase!=="RESOLVED")this.phase="OBSERVING";
      return finish(this.phase==="RESOLVED"?"observed_recovery":"attentive_observation");
    }
    this.phase="OBSERVING";this.riskSince=null;this.clearSince=null;this.lastRisk=null;
    return finish("unknown_not_recovery");
  }
}
