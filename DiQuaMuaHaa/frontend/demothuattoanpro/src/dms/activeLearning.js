import {ACTION_FEATURE_SCHEMA,DRIVER_ACTIONS} from "./driverActionRecognition.js";
import {driverContextKey} from "./temporalFeatureEngine.js";
import {validParticipantToken} from "./phoneStudy.js";

export const ACTION_TRUTH=[...new Set(Object.values(DRIVER_ACTIONS).filter(value=>value!=="UNKNOWN")),"UNOBSERVABLE"];
const numericFields=["handCount","phoneConfidence","wristMotionPerSecond",
  "phoneMotionPerSecond","relativeMotionPerSecond","headYaw","headPitch","headRoll","syncGapMs"];
const booleanFields=["phoneVisible","handNearPhone","phoneGripCandidate",
  "opposingFingertips","gripMotionConsistent","phoneNearFace","faceReferenceAvailable","controlEvent"];
const directions=["FORWARD","DOWN","CAMERA_LEFT","CAMERA_RIGHT","UP","UNKNOWN"];
const observerValid=value=>typeof value==="string"&&/^[a-z0-9-]{8,64}$/i.test(value);

function scalarFeatures(source){
  if(source?.schema!==ACTION_FEATURE_SCHEMA)return null;
  const features={schema:ACTION_FEATURE_SCHEMA,wristX:null,wristY:null};
  for(const name of numericFields){
    const value=source[name];
    if(value!==null && value!==undefined && !Number.isFinite(value))return null;
    features[name]=Number.isFinite(value)?value:null;
  }
  for(const name of booleanFields){
    if(typeof source[name]!=="boolean")return null;
    features[name]=source[name];
  }
  features.gazeDirection=directions.includes(source.gazeDirection)?source.gazeDirection:"UNKNOWN";
  features.visibility="OBSERVED";
  features.occlusion="NOT_ASSESSED";
  return features;
}

/** Explicit stationary opt-in. Only allowlisted scalar windows live in RAM. */
export class ActiveLearningRecorder {
  constructor(){this.clear();}
  clear(){this.running=false;this.meta=null;this.contextKey=null;this.startedAt=null;this.rows=[];
    this.reason="CLEARED";}
  start({nowMs,consent,stationary,participantToken,sessionToken,recordingToken,context}){
    if(consent!==true||stationary!==true||!validParticipantToken(participantToken)||
      !/^s-[a-f0-9]{32}$/.test(sessionToken)||!/^r-[a-f0-9]{32}$/.test(recordingToken)||
      !Number.isFinite(nowMs)||nowMs<0||!driverContextKey(context))
      throw Error("consent_stationary_tokens_and_context_required");
    this.clear();this.running=true;this.reason="CAPTURING";this.startedAt=nowMs;
    this.contextKey=driverContextKey(context);
    this.meta={schema:"driver-action-study-v1",participant_token:participantToken,
      session_token:sessionToken,recording_token:recordingToken,consent:true,stationary:true,
      source:"live_local_unverified",validationStatus:"RESEARCH_ONLY_NOT_VALIDATED"};
  }
  stop(reason="USER_STOP"){if(this.running){this.running=false;this.reason=reason;}}
  capture({nowMs,context,candidate}){
    if(!this.running)throw Error("study_not_running");
    if(driverContextKey(context)!==this.contextKey){this.stop("CONTEXT_CHANGED");throw Error("context_changed");}
    if(!Number.isFinite(nowMs)||nowMs<this.startedAt||nowMs-this.startedAt>600000||this.rows.length>=120){
      this.stop("LIMIT_OR_CLOCK");throw Error("study_limit_or_clock");
    }
    if(candidate?.contextKey!==this.contextKey||candidate?.classificationStatus!=="CANDIDATE_ONLY"||
      !Number.isFinite(candidate.observedAtMs)||candidate.observedAtMs>nowMs||
      nowMs-candidate.observedAtMs>750||!Object.values(DRIVER_ACTIONS).includes(candidate.action))
      throw Error("candidate_unavailable_or_stale");
    const features=scalarFeatures(candidate.evidence);
    if(!features)throw Error("scalar_features_unavailable");
    const start=Math.round(nowMs-this.startedAt);
    if(this.rows.length&&start<this.rows.at(-1).end_ms)throw Error("overlapping_window");
    const row={start_ms:start,end_ms:start+500,candidate_action:candidate.action,
      candidate_reason:candidate.reason,features,truth:null,annotationStatus:"UNLABELED"};
    this.rows.push(row);
    return {index:this.rows.length-1,action:row.candidate_action};
  }
  annotate(index,truth,observerToken){
    if(this.running)throw Error("stop_before_annotation");
    if(!Number.isSafeInteger(index)||!this.rows[index]||!ACTION_TRUTH.includes(truth)||
      !observerValid(observerToken)||observerToken===this.meta?.participant_token)
      throw Error("independent_annotation_required");
    this.rows[index].truth=truth;
    this.rows[index].observer_token=observerToken;
    this.rows[index].annotationStatus="OBSERVER_REPORTED_UNVERIFIED";
  }
  export(){
    if(this.running||!this.meta||!this.rows.length)throw Error("stop_with_samples_before_export");
    return {...this.meta,stop_reason:this.reason,trainingEligible:false,
      split:"UNASSIGNED_GROUPED_CURATION_REQUIRED",promotionAllowed:false,
      windows:this.rows.map(row=>({...row,features:{...row.features}}))};
  }
}
