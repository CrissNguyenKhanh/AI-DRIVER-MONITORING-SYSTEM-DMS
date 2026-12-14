import {DriverStateFusion} from "./driverStateFusion.js";
import {DRIVER_FEATURE_SCHEMA,driverContextKey} from "./temporalFeatureEngine.js";

export const WHAT_IF_KINDS=["REMOVE_PHONE","REMOVE_EYE_EVIDENCE","LOSE_GAZE_CALIBRATION","REDUCE_COVERAGE"];
const EYE_SIGNALS=new Set(["PROLONGED_EYE_CLOSURE","SUSTAINED_PARTIAL_CLOSURE","HIGH_PERCLOS"]);

/** Replays the actual rule predicate on a copy; never publishes an alert. */
export function analyzeCounterfactual(features,kind){
  if(features?.schema!==DRIVER_FEATURE_SCHEMA||!driverContextKey(features.context)||
    !Number.isFinite(features.window?.endMs))throw Error("what_if_features_unavailable");
  if(!WHAT_IF_KINDS.includes(kind))throw Error("unsupported_what_if");
  const copy=structuredClone(features);
  if(kind==="REMOVE_PHONE"){
    copy.values.phoneVisible=null;copy.values.phoneTargetCandidate="UNKNOWN";
    if(copy.freshness.phone)copy.freshness.phone.status="UNKNOWN";
  }else if(kind==="REMOVE_EYE_EVIDENCE"){
    copy.signals=(copy.signals||[]).filter(code=>!EYE_SIGNALS.has(code));
    copy.values.eyeState="UNKNOWN";copy.values.ear=null;copy.values.perclos=null;
    if(copy.freshness.eye)copy.freshness.eye.status="UNKNOWN";
    if(copy.coverage.eye)copy.coverage.eye={...copy.coverage.eye,observedMs:0,fraction:0};
  }else if(kind==="LOSE_GAZE_CALIBRATION"){
    copy.values.gazeDirection="UNKNOWN";copy.values.gazeValid=false;
    copy.values.phoneTargetCandidate="UNKNOWN";
    if(copy.freshness.gaze)copy.freshness.gaze.status="UNKNOWN";
  }else{
    for(const channel of ["eye","head"])
      if(copy.coverage[channel])copy.coverage[channel]={...copy.coverage[channel],observedMs:0,fraction:0};
  }
  const before=new DriverStateFusion().update(features);
  const after=new DriverStateFusion().update(copy);
  return {schema:"driver-what-if-v1",kind,observedAtMs:features.window.endMs,
    sourceModel:"EXPLAINABLE_RULE_BASELINE",moduleStatus:"EXPERIMENTAL",
    status:"HYPOTHETICAL_RULE_REPLAY_ONLY",
    before:{state:before.state,reason:before.primaryReason,reasonCodes:before.reasonCodes},
    after:{state:after.state,reason:after.primaryReason,reasonCodes:after.reasonCodes},
    changed:before.state!==after.state,causalClaim:false,productionAlerts:false,alertAuthorized:false};
}
