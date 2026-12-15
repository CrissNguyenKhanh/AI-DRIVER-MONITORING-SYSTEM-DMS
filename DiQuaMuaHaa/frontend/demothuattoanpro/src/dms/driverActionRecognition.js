import {driverContextKey} from "./temporalFeatureEngine.js";

export const ACTION_SCHEMA = "driver-action-candidate-v2";
export const ACTION_FEATURE_SCHEMA = "driver-action-features-v2";
export const DRIVER_ACTIONS = Object.freeze({
  PHONE_NEAR_HAND:"PHONE_NEAR_HAND", HAND_NEAR_PHONE:"PHONE_NEAR_HAND", PHONE_IN_HAND:"PHONE_IN_HAND",
  PHONE_NEAR_EAR:"PHONE_NEAR_EAR", HAND_NEAR_FACE:"HAND_NEAR_FACE",
  INTERACTING_WITH_CONTROLS:"INTERACTING_WITH_CONTROLS",
  NO_RECOGNIZED_ACTION:"NO_RECOGNIZED_ACTION", UNKNOWN:"UNKNOWN",
});
const validTime=(t,now,maxAge)=>Number.isFinite(t)&&t>=0&&t<=now&&now-t<=maxAge;
const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
const boxValid=b=>b&&[b.x1,b.y1,b.x2,b.y2].every(Number.isFinite)&&
  b.x1>=0&&b.y1>=0&&b.x2<=1&&b.y2<=1&&b.x2>b.x1&&b.y2>b.y1;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const boxDistance=(p,b)=>Math.hypot(Math.max(b.x1-p.x,0,p.x-b.x2),Math.max(b.y1-p.y,0,p.y-b.y2));
const center=b=>({x:(b.x1+b.x2)/2,y:(b.y1+b.y2)/2});
// Opposing fingertips on the two edges is stronger evidence than two points
// merely falling inside the detector box. It still cannot prove a real grip.
function opposingFingertips(hand,box){
  const thumb=hand.landmarks[4],index=hand.landmarks[8],wrist=hand.landmarks[0];
  const middleMcp=hand.landmarks[9],width=box.x2-box.x1,height=box.y2-box.y1;
  if(distance(wrist,middleMcp)<0.025)return false;
  const horizontal=Math.abs(thumb.x-index.x)>=Math.max(0.035,width*0.45)&&
    Math.abs(thumb.y-index.y)<=Math.max(0.06,height*0.7)&&
    [thumb,index].some(p=>Math.abs(p.x-box.x1)<=0.04)&&
    [thumb,index].some(p=>Math.abs(p.x-box.x2)<=0.04)&&
    [thumb,index].every(p=>p.y>=box.y1-0.04&&p.y<=box.y2+0.04);
  const vertical=Math.abs(thumb.y-index.y)>=Math.max(0.035,height*0.45)&&
    Math.abs(thumb.x-index.x)<=Math.max(0.06,width*0.7)&&
    [thumb,index].some(p=>Math.abs(p.y-box.y1)<=0.04)&&
    [thumb,index].some(p=>Math.abs(p.y-box.y2)<=0.04)&&
    [thumb,index].every(p=>p.x>=box.x1-0.04&&p.x<=box.x2+0.04);
  return horizontal||vertical;
}

/** Transient geometry only: no raw frame, landmarks, or identity is stored. */
export class DriverActionRecognizer {
  constructor({maxAgeMs=750,syncMs=300,minDwellMs=500,maxGapMs=750}={}) {
    Object.assign(this,{maxAgeMs,syncMs,minDwellMs,maxGapMs});this.reset();
  }
  reset(){this.key=null;this.label=null;this.since=null;this.last=null;this.lastWrist=null;this.lastWristAt=null;this.lastPhoneCenter=null;}
  update({context,nowMs,hand,phone,face,control,headPose,gaze}={}){
    if(!Number.isFinite(nowMs)||nowMs<0) throw new Error("invalid_action_time");
    const key=driverContextKey(context);
    if(key!==this.key||this.last!==null&&nowMs<this.last){this.reset();this.key=key;}
    const result=(action,reason,geometry=null,dwellMs=0)=>({schema:ACTION_SCHEMA,
      action,reason,contextKey:key,observedAtMs:nowMs,dwellMs,
      evidence:geometry,validationStatus:"RULE_CANDIDATE_UNVALIDATED",
      moduleStatus:action===DRIVER_ACTIONS.UNKNOWN?"INSUFFICIENT_EVIDENCE":"EXPERIMENTAL",
      classificationStatus:"CANDIDATE_ONLY",attentionDecision:"NOT_ASSESSED",alertAuthorized:false,
      sourceModel:"HAND_PHONE_FACE_RULE_V2",
      uncertaintyReason:action===DRIVER_ACTIONS.UNKNOWN?reason:"NO_INDEPENDENT_ACTION_VALIDATION"});
    const unknown=reason=>{this.label=null;this.since=null;this.last=null;
      this.lastWrist=null;this.lastWristAt=null;this.lastPhoneCenter=null;
      return result(DRIVER_ACTIONS.UNKNOWN,reason);};
    if(!key) return unknown("context_unavailable");
    if(hand?.context!==JSON.stringify(context)||!validTime(hand.timestampMs,nowMs,this.maxAgeMs)||
       !["HAND_DETECTED","NO_HANDS"].includes(hand.state)) return unknown("hand_unavailable_or_stale");
    if(!["PHONE_DETECTED","NO_PHONE"].includes(phone?.sourceStatus)||phone.available!==true||
       !validTime(phone.capturedAt,nowMs,this.maxAgeMs)||
       !["driverId","streamId","cameraId","sessionId"].every(k=>String(phone[k])===String(context[k])))
      return unknown("phone_unavailable_or_stale");
    if(Math.abs(hand.timestampMs-phone.capturedAt)>this.syncMs) return unknown("sources_not_synchronized");
    const boxes=phone.sourceStatus==="PHONE_DETECTED"?phone.boxes:[];
    if(phone.sourceStatus==="PHONE_DETECTED"&&(!Array.isArray(boxes)||boxes.length!==1||!boxValid(boxes[0])))
      return unknown("phone_box_ambiguous_or_invalid");
    const hands=hand.hands||[];
    if(hand.state==="HAND_DETECTED"&&(!hands.length||hands.length>2||hands.some(h=>
       !Array.isArray(h.landmarks)||h.landmarks.length!==21||!h.landmarks.every(point))))
      return unknown("hand_geometry_invalid");
    const handPoints=hands.flatMap(h=>[h.landmarks[0],h.landmarks[4],h.landmarks[8],h.landmarks[12]]);
    const box=boxes?.[0]||null;
    const nearPhone=box?handPoints.some(p=>boxDistance(p,box)<=0.09):false;
    const gripGeometry=box?hands.some(h=>opposingFingertips(h,box)):false;
    const faceLive=face?.context===JSON.stringify(context)&&face.state==="FACE_DETECTED"&&
      validTime(face.timestampMs,nowMs,this.maxAgeMs)&&
      Array.isArray(face.landmarks)&&face.landmarks.length>=455&&
      [1,152,234,454].every(i=>point(face.landmarks[i]))&&
      Math.abs(face.timestampMs-hand.timestampMs)<=this.syncMs;
    const left=faceLive?face.landmarks[234]:null,right=faceLive?face.landmarks[454]:null;
    const cheekNearPhone=box&&faceLive&&[left,right].some(p=>boxDistance(p,box)<=0.075);
    const nearFace=faceLive&&handPoints.some(p=>[left,right,face.landmarks[1]].some(f=>distance(p,f)<=0.09));
    const controlLive=control?.contextKey===key&&control.action&&
      validTime(control.timestampMs,nowMs,this.maxAgeMs)&&
      Math.abs(control.timestampMs-hand.timestampMs)<=this.syncMs;
    const stamp=Math.max(hand.timestampMs,phone.capturedAt);
    if(this.last!==null&&stamp<=this.last) return unknown("duplicate_or_old_observation");
    const wrist=hands.length===1?hands[0].landmarks[0]:null;
    const phoneCenter=box?center(box):null;
    const continuous=wrist&&this.lastWrist&&this.lastWristAt!==null&&
      stamp>this.lastWristAt&&stamp-this.lastWristAt<=this.maxGapMs;
    const wristMotion=continuous?distance(wrist,this.lastWrist)/((stamp-this.lastWristAt)/1000):null;
    const phoneMotion=continuous&&phoneCenter&&this.lastPhoneCenter?
      distance(phoneCenter,this.lastPhoneCenter)/((stamp-this.lastWristAt)/1000):null;
    const relativeMotion=continuous&&phoneCenter&&this.lastPhoneCenter?
      distance({x:phoneCenter.x-wrist.x,y:phoneCenter.y-wrist.y},
        {x:this.lastPhoneCenter.x-this.lastWrist.x,y:this.lastPhoneCenter.y-this.lastWrist.y})/
        ((stamp-this.lastWristAt)/1000):null;
    const gripMotionConsistent=relativeMotion===null||relativeMotion<=0.18;
    const grip=gripGeometry&&gripMotionConsistent;
    let label=DRIVER_ACTIONS.NO_RECOGNIZED_ACTION,reason="no_rule_matched";
    if(controlLive){label=DRIVER_ACTIONS.INTERACTING_WITH_CONTROLS;reason="qualified_control_event";}
    else if(cheekNearPhone&&grip){label=DRIVER_ACTIONS.PHONE_NEAR_EAR;reason="grip_and_lateral_face_geometry";}
    else if(grip){label=DRIVER_ACTIONS.PHONE_IN_HAND;reason="opposing_fingertips_and_consistent_motion";}
    else if(nearPhone){label=DRIVER_ACTIONS.HAND_NEAR_PHONE;reason="hand_point_near_phone_box";}
    else if(nearFace){label=DRIVER_ACTIONS.HAND_NEAR_FACE;reason="hand_point_near_face_reference";}
    this.lastWrist=wrist?{x:wrist.x,y:wrist.y}:null;this.lastWristAt=stamp;
    this.lastPhoneCenter=phoneCenter;
    if(label!==this.label||this.last!==null&&stamp-this.last>this.maxGapMs){this.label=label;this.since=stamp;}
    this.last=stamp;
    const dwellMs=stamp-this.since;
    // A single accidental overlap must not claim a recognized action.
    const action=label===DRIVER_ACTIONS.NO_RECOGNIZED_ACTION||controlLive||dwellMs>=this.minDwellMs?
      label:DRIVER_ACTIONS.UNKNOWN;
    const poseLive=headPose?.contextKey===key&&headPose.reason==="ok"&&
      [headPose.yaw,headPose.pitch,headPose.roll].every(Number.isFinite)&&
      validTime(headPose.timestampMs,nowMs,this.maxAgeMs)&&
      Math.abs(headPose.timestampMs-stamp)<=this.syncMs;
    const gazeLive=gaze?.context===JSON.stringify(context)&&gaze.valid===true&&
      validTime(gaze.timestampMs,nowMs,this.maxAgeMs)&&Math.abs(gaze.timestampMs-stamp)<=this.syncMs;
    return result(action,action===DRIVER_ACTIONS.UNKNOWN?"evidence_accumulating":reason,
      {schema:ACTION_FEATURE_SCHEMA,handCount:hands.length,phoneVisible:Boolean(box),
        phoneBox:box?{...box}:null,phoneConfidence:Number.isFinite(phone.prob)?phone.prob:null,
        wristX:wrist?.x??null,wristY:wrist?.y??null,wristMotionPerSecond:wristMotion,
        phoneMotionPerSecond:phoneMotion,relativeMotionPerSecond:relativeMotion,
        handNearPhone:nearPhone,phoneGripCandidate:grip,opposingFingertips:gripGeometry,
        gripMotionConsistent,phoneNearFace:Boolean(cheekNearPhone),
        faceReferenceAvailable:Boolean(faceLive),headYaw:poseLive?headPose.yaw??null:null,
        headPitch:poseLive?headPose.pitch??null:null,headRoll:poseLive?headPose.roll??null:null,
        gazeDirection:gazeLive?gaze.direction:"UNKNOWN",controlEvent:Boolean(controlLive),
        syncGapMs:Math.abs(hand.timestampMs-phone.capturedAt),
        visibility:"OBSERVED",occlusion:"NOT_ASSESSED"},dwellMs);
  }
}
