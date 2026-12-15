export const PHONE_STUDY_SCENARIOS=['ROAD','LOOK_PHONE','HOLD_PHONE_FORWARD','DOWN_NO_PHONE','OTHER_OBJECT_NEAR_PHONE',
  'PHONE_OCCLUDES_FACE','LOW_LIGHT','GLASSES','CAMERA_ANGLE_CHANGED','PHONE_POSITION_CHANGED'];
const tokenPattern=/^[pr]-[a-f0-9]{32}$/;
export const validParticipantToken=value=>typeof value==='string' && /^p-[a-f0-9]{32}$/.test(value);
export function studyToken(prefix){return `${prefix}-${crypto.randomUUID().replaceAll('-','')}`;}
const finite=value=>Number.isFinite(value) ? value : null;
const unit=value=>Number.isFinite(value) && value>=0 && value<=1 ? value : null;
const known=(value,allowed)=>allowed.includes(value) ? value : 'UNKNOWN';

/** Explicit opt-in, RAM only, scalar allowlist. Task/scenario is never a ground-truth label. */
export class PhoneStudyRecorder {
  constructor(){this.rows=[];this.running=false;this.meta=null;this.reason='NOT_STARTED';}
  start({now,consent,stationary,participantToken,recordingToken,context,synthetic=false}){
    if(consent!==true || stationary!==true || !validParticipantToken(participantToken) ||
      typeof recordingToken!=='string' || !tokenPattern.test(recordingToken) || !recordingToken.startsWith('r-') ||
      !Number.isFinite(now) || !context)throw Error('consent_stationary_and_pseudonymous_tokens_required');
    this.rows=[];this.started=now;this.context=context;this.running=true;this.reason='RECORDING';
    this.meta={schema:'dms-phone-study-v2',participant_token:participantToken,recording_token:recordingToken,
      consent:true,stationary:true,synthetic:synthetic===true,ground_truth:'SEPARATE_INDEPENDENT_OBSERVER_REQUIRED'};
  }
  stop(reason='USER_STOP'){
    if(!this.running)return;
    this.running=false;
    this.reason=reason;
  }
  clear(){
    this.stop();
    this.reason='CLEARED';
    this.rows=[];
    this.meta=null;
    this.context=null;
    this.started=null;
  }
  sample(now,scenario,runtime,context){
    if(!this.running)return;
    if(context!==this.context){this.stop('CONTEXT_CHANGED');return;}
    if(!Number.isFinite(now) || now<this.started || now-this.started>600000 || this.rows.length>=1200){this.stop('LIMIT_OR_CLOCK');return;}
    if(this.rows.length && now-this.started-this.rows.at(-1).t_ms<500)return;
    const g=runtime.l2csGaze || {},p=runtime.phone || {},a=runtime.phoneAttention || {},sync=g.synchronization || {};
    const geometry=sync.targetGeometry || {},box=geometry.phoneBox || {},origin=geometry.gazeOrigin || {};
    const geometryValid=Number.isSafeInteger(geometry.phoneFrameId) && geometry.phoneFrameId>0 &&
      [box.x1,box.y1,box.x2,box.y2,origin.x,origin.y].every(v=>unit(v)!==null) &&
      box.x2>box.x1 && box.y2>box.y1;
    this.rows.push({sample_index:this.rows.length,t_ms:Math.round(now-this.started),
      scenario:known(scenario,PHONE_STUDY_SCENARIOS),face:known(runtime.faceState?.state,['FACE_DETECTED','NO_FACE','FACE_PARTIAL','FACE_UNRELIABLE']),
      phone_prediction:known(p.status,['PHONE_DETECTED','NO_PHONE','LOW_CONFIDENCE','MODEL_UNAVAILABLE','STREAM_ERROR','AWAITING_FRAME']),
      phone_confidence:finite(p.confidence),phone_inference_ms:finite(p.inferenceMs),
      target_prediction:a.gazeToPhone==='CONFIRMED' && a.reason==='qualified_target_evidence' ? 'PHONE' : 'UNKNOWN',
      phone_warning:a.warning===true,general_attention:known(runtime.attention?.attention_state,['NORMAL','DROWSY','YAWNING','DISTRACTED','HIGH_RISK']),
      gaze_valid:g.valid===true,gaze_yaw:finite(g.yaw),gaze_pitch:finite(g.pitch),
      reference_zone:known(g.zone?.zone,['REFERENCE_FORWARD','REFERENCE_LEFT','REFERENCE_RIGHT','REFERENCE_UP','REFERENCE_DOWN']),
      gaze_inference_ms:finite(g.inference_ms),gaze_request_hz:finite(g.requestFps),gaze_accepted_hz:finite(g.fps),
      gaze_age_ms:finite(sync.gazeAgeMs),phone_age_ms:finite(sync.phoneAgeMs),sync_gap_ms:finite(sync.gapMs),
      paired_phone_frame_id:geometryValid ? geometry.phoneFrameId : null,
      phone_box_x1:geometryValid ? box.x1 : null,phone_box_y1:geometryValid ? box.y1 : null,
      phone_box_x2:geometryValid ? box.x2 : null,phone_box_y2:geometryValid ? box.y2 : null,
      gaze_origin_x:geometryValid ? origin.x : null,gaze_origin_y:geometryValid ? origin.y : null,
      gaze_requested:finite(g.performance?.requested),gaze_accepted:finite(g.performance?.accepted),
      gaze_stale_drops:finite(g.performance?.stale),gaze_errors:finite(g.performance?.errors),
      fusion:known(g.fusion?.state,['PHONE_NOT_DETECTED','PHONE_VISIBLE','GAZE_FORWARD','GAZE_DOWN','GAZE_TARGET_UNKNOWN'])});
  }
  export(){
    if(this.running || !this.meta)throw Error('stop_before_export');
    return {...this.meta,stop_reason:this.reason,samples:this.rows.map(row=>({...row}))};
  }
  annotationTemplate(){
    if(this.running || !this.meta)throw Error('stop_before_export');
    return 'recording_token,start_ms,end_ms,target_truth,phone_visible_truth,observer_token\n'+
      `${this.meta.recording_token},0,${(this.rows.at(-1)?.t_ms || 0)+500},,,\n`;
  }
}
