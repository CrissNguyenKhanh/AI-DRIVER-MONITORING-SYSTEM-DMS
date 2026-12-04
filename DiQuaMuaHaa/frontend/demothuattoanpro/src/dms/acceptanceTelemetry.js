export const ACCEPTANCE_SCENARIOS=["FORWARD","BLINK","EYES_CLOSED","PARTIAL_EYES","YAWN","HEAD_TURN","FACE_LOST","PHONE_VISIBLE_FORWARD","DOWN_NO_PHONE","LOOK_PHONE","HAND_LEFT","HAND_RIGHT","GESTURES","RECONNECT","AUDIO","RETURNING_DRIVER"];
const known=(value,values)=>values.includes(value)?value:"UNKNOWN";
const number=value=>Number.isFinite(value)?value:null;
/** Local, opt-in, bounded scalars. Never spread source payloads into records. */
export class AcceptanceRecorder {
  constructor(){this.rows=[];this.startMs=null;this.running=false;this.includeAngles=false;}
  start(now,includeAngles=false){this.rows=[];this.startMs=now;this.running=true;this.includeAngles=includeAngles;}
  stop(){this.running=false;}
  sample(now,scenario,runtime){
    if(!this.running || this.rows.length>=1200 || !Number.isFinite(now) || now<this.startMs){this.stop();return;}
    const metrics=runtime.attention||{},gaze=runtime.l2csGaze||{},hand=runtime.hand||{};
    const row={sample_index:this.rows.length,t_ms:Math.round(now-this.startMs),scenario:known(scenario,ACCEPTANCE_SCENARIOS),
      face:known(runtime.faceState?.state,["FACE_DETECTED","NO_FACE","FACE_PARTIAL","FACE_UNRELIABLE","MODEL_UNAVAILABLE","CAMERA_UNAVAILABLE"]),
      attention:known(metrics.attention_state,["NORMAL","DROWSY","YAWNING","DISTRACTED","HIGH_RISK","UNKNOWN"]),
      eyes:known(metrics.eye_state,["OPEN","PARTIAL","CLOSED","UNKNOWN"]),mouth:known(metrics.mouth?.state,["CLOSED","MOUTH_OPEN","YAWNING","COOLDOWN","UNKNOWN"]),
      phone:known(runtime.phone?.status,["PHONE_DETECTED","NO_PHONE","LOW_CONFIDENCE","MODEL_UNAVAILABLE","STREAM_ERROR","AWAITING_FRAME"]),
      phone_warning:runtime.phoneAttention?.warning===true,gaze_valid:gaze.valid===true,
      gesture:known(hand.gesture?.label,["open","no_sign","map","music","phonecall"]),
      warning:Object.values(runtime.alerts||{}).some(v=>typeof v==="number" && v>0) || runtime.phoneAttention?.warning===true,
      audio:known(runtime.audio?.state,["RUNNING","SUSPENDED","UNAVAILABLE","UNINITIALIZED","CLOSED"]),
      face_fps:number(runtime.faceMeshFps),hands_fps:number(hand.fps),gaze_fps:number(gaze.fps),gaze_latency_ms:number(gaze.inference_ms),
      attention_latency_ms:number(metrics.transport?.latency_ms),gaze_stale_rejections:number(gaze.performance?.stale)};
    if(this.includeAngles){row.gaze_yaw=number(gaze.yaw);row.gaze_pitch=number(gaze.pitch);row.pose_yaw=number(metrics.head_pose?.yaw);row.pose_pitch=number(metrics.head_pose?.pitch);}
    this.rows.push(row);
  }
  export(){return {schema:"dms-acceptance-v1",scope:"opt-in stationary manual test; no images/landmarks/identity",includes_angles:this.includeAngles,samples:this.rows.map(row=>({...row}))};}
}
