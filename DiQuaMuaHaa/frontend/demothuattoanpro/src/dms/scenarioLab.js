import {TemporalFeatureEngine} from "./temporalFeatureEngine.js";
import {DriverStateFusion} from "./driverStateFusion.js";
import {DriverActionRecognizer} from "./driverActionRecognition.js";
import {GazeZoneTracker} from "./gazeZones.js";
import {ScenarioAlertPolicy} from "./scenarioAlertPolicy.js";
import {DriverInsightTracker} from "./driverInsights.js";

export const SCENARIO_NAMES=Object.freeze([
  "NORMAL","LONG_EYE_CLOSURE","REPEATED_YAWNING","LOOKING_AWAY",
  "PHONE_VISIBLE_EYES_FORWARD","PHONE_GAZE_TARGET_CANDIDATE","HAND_NEAR_PHONE",
  "MISSING_CAMERA_MODEL","RECOVERY_AFTER_WARNING","MULTIPLE_SIGNALS",
  "BLINK_ONLY","TALKING_NOT_YAWNING","LOOKING_DOWN_NO_PHONE",
  "PHONE_IN_HAND_EYES_FORWARD","PHONE_TARGET_UNKNOWN","HAND_GESTURE",
]);
const context={driverId:"synthetic-driver",streamId:"synthetic-stream",
  cameraId:"synthetic-camera",sessionId:"synthetic-session"};

/** Deterministic synthetic fixtures. They never enter production telemetry or alerts. */
export function syntheticScenario(name){
  if(!SCENARIO_NAMES.includes(name))throw new Error("unknown_scenario");
  const frames=[];
  for(let t=0;t<=5000;t+=250){
    const risk=t>=1000&&(name!=="RECOVERY_AFTER_WARNING"||t<3000);
    const closed=risk&&["LONG_EYE_CLOSURE","RECOVERY_AFTER_WARNING","MULTIPLE_SIGNALS"].includes(name);
    const yawn=name==="REPEATED_YAWNING"&&
      (t>=1000&&t<=2250||t>=3000&&t<=4250);
    const away=risk&&["LOOKING_AWAY","MULTIPLE_SIGNALS"].includes(name);
    const visible=["PHONE_VISIBLE_EYES_FORWARD","PHONE_GAZE_TARGET_CANDIDATE","HAND_NEAR_PHONE",
      "PHONE_IN_HAND_EYES_FORWARD","PHONE_TARGET_UNKNOWN"].includes(name);
    const handNear=["HAND_NEAR_PHONE","PHONE_IN_HAND_EYES_FORWARD","HAND_GESTURE"].includes(name);
    const grip=name==="PHONE_IN_HAND_EYES_FORWARD";
    const blink=name==="BLINK_ONLY"&&t>=1250&&t<=1500;
    const talking=name==="TALKING_NOT_YAWNING"&&t>=1000&&t<=3000;
    const unavailable=name==="MISSING_CAMERA_MODEL"&&t>=1000;
    const signals=[...(closed?["PROLONGED_EYE_CLOSURE"]:[]),...(yawn?["YAWNING"]:[]),
      ...(away?["DISTRACTED"]:[])];
    const landmarks=Array.from({length:21},(_,i)=>({x:handNear&&(i===0||grip&&[4,8].includes(i))?.2:.8,
      y:handNear&&(i===0||grip&&[4,8].includes(i))?.2:.8,z:0}));
    if(grip){
      landmarks[0]={x:.3,y:.3,z:0};
      landmarks[4]={x:.15,y:.2,z:0};
      landmarks[8]={x:.25,y:.2,z:0};
      landmarks[9]={x:.24,y:.26,z:0};
    }
    frames.push({context,nowMs:t,faceModelState:unavailable?"unavailable":"ready",
      attention:unavailable?null:{transport:{observation_timestamp_ms:t,context_key:JSON.stringify(context)},
        eye_state:closed||blink?"CLOSED":"OPEN",ear:{average:closed||blink?.1:.3},
        perclos:closed?.72:blink?.08:.03,perclos_coverage:.9,
        eye_calibration_quality:"READY",
        mouth:{mar:yawn?.7:talking?.35:.2,state:yawn?"YAWNING":talking?"OPEN":"CLOSED",
          duration_seconds:yawn?(t-(t<3000?1000:3000))/1000:0},
        head_pose:{yaw:away?28:0,pitch:0,roll:0,reason:"ok"},direction:away?"LEFT":"FORWARD",
        active_signals:signals},
      phone:{...context,available:!unavailable,sourceStatus:visible?"PHONE_DETECTED":"NO_PHONE",
        capturedAt:t,boxes:visible?[{x1:.15,y1:.15,x2:.25,y2:.25}]:[]},
      hand:{state:unavailable?"HAND_UNKNOWN":handNear?"HAND_DETECTED":"NO_HANDS",context:JSON.stringify(context),
        timestampMs:t,hands:handNear?[{landmarks}]:[]},
      gaze:{valid:!unavailable,context:JSON.stringify(context),timestampMs:t,
        direction:["PHONE_GAZE_TARGET_CANDIDATE","PHONE_TARGET_UNKNOWN","LOOKING_DOWN_NO_PHONE"].includes(name)?"DOWN":"FORWARD",yaw:0,pitch:0},
      gazeCalibration:{complete:!unavailable,quality:"REFERENCE_ONLY_UNVALIDATED"},
      candidate:name==="PHONE_GAZE_TARGET_CANDIDATE"?{
        validated:false,state:"POSSIBLE_PHONE_TARGET",contextKey:JSON.stringify(context),observedAtMs:t}:null,
      expectedState:unavailable?"UNKNOWN":closed&&away?"MULTIPLE_SIGNALS":
        closed||yawn?"FATIGUE_EVIDENCE":away?"DISTRACTION_EVIDENCE":
        t>=2250?"ATTENTIVE":null});
  }
  return frames;
}

export function replayScenario(events,{provenance="SYNTHETIC_DEMO",measurePerformance=false}={}){
  if(!Array.isArray(events)||!events.length)throw new Error("scenario_events_required");
  const temporal=new TemporalFeatureEngine(),fusion=new DriverStateFusion();
  const actions=new DriverActionRecognizer(),zones=new GazeZoneTracker(),policy=new ScenarioAlertPolicy();
  const insights=new DriverInsightTracker();
  const timeline=[],alertEvents=[],confusion={},errors={falsePositive:0,falseNegative:0,compared:0};
  const risks=new Set(["FATIGUE_EVIDENCE","DISTRACTION_EVIDENCE","MULTIPLE_SIGNALS"]);
  const started=measurePerformance?performance.now():null;
  for(const event of events){
    const features=temporal.update(event);
    const action=actions.update({context:event.context,nowMs:event.nowMs,hand:event.hand,phone:event.phone});
    const zone=zones.update({context:event.context,nowMs:event.nowMs,
      gaze:event.gaze,calibration:event.gazeCalibration});
    const state=fusion.update(features,{action,gazeZone:zone});
    const insight=insights.update(features,state,null);
    const alert=policy.update(state);
    const previousPhase=timeline.at(-1)?.alertPhase||"NONE";
    if(alert.phase!==previousPhase)alertEvents.push({timestampMs:event.nowMs,
      from:previousPhase,to:alert.phase,reason:alert.reason,severity:alert.severity,
      simulatedWarning:alert.simulatedWarning,productionAlertAuthorized:false});
    timeline.push({timestampMs:event.nowMs,state:state.state,reason:state.primaryReason,
      action:action.action,gazeZone:zone.zone,alertPhase:alert.phase,
      alertReason:alert.reason,alertSeverity:alert.severity,
      quality:insight.quality.status,anomaly:insight.anomaly.status,trend:insight.trend.status,
      explanation:insight.event.current.explanation,modelUnavailable:Object.entries(features.modelAvailability)
        .filter(([,status])=>status==="UNAVAILABLE").map(([name])=>name),
      eventTransition:insight.event.current.transitionFrom,
      simulatedWarning:alert.simulatedWarning,expectedState:event.expectedState??null});
    if(event.expectedState){
      confusion[event.expectedState]??={};
      confusion[event.expectedState][state.state]=(confusion[event.expectedState][state.state]||0)+1;
      errors.compared++;
      if(!risks.has(event.expectedState)&&risks.has(state.state))errors.falsePositive++;
      if(risks.has(event.expectedState)&&!risks.has(state.state))errors.falseNegative++;
    }
  }
  return {schema:"driver-scenario-lab-v2",provenance,validationStatus:
    provenance==="SYNTHETIC_DEMO"?"SYNTHETIC_NOT_REAL_VALIDATION":"UNVERIFIED_INPUT",
    productionAlerts:false,vehicleControl:false,timeline,confusionMatrix:confusion,
    errorAnalysis:errors,warningCount:policy.warningCount,
    modelOutputSource:"SYNTHETIC_INPUT_TO_RULE_BASELINE",candidateModel:"NONE_VALIDATED",
    processingMs:measurePerformance?Math.max(0,performance.now()-started):null,
    performanceScope:measurePerformance?"SCENARIO_REPLAY_ONLY_NO_MODEL_INFERENCE":null,
    eventHistory:insights.reasoner.events,alertEvents};
}
