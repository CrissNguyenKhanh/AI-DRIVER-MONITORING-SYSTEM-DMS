import { pairedTargetGeometry } from "./phoneSynchronization.js";

/** Experimental image-space observation. It never confirms fixation or emits an alert. */
export class PhoneTargetCandidate {
  constructor({maxAgeMs=750,syncMs=300,maxGapMs=1000}={}) {
    Object.assign(this,{maxAgeMs,syncMs,maxGapMs}); this.reset();
  }
  reset() { this.context=null; this.since=null; this.lastStamp=null; }
  update({phone={},gaze={},face={},context,now}) {
    const key=JSON.stringify(context);
    if(key!==this.context){this.reset();this.context=key;}
    const result=(state,reason,durationSeconds=0)=>({state,reason,durationSeconds,
      contextKey:key,observedAtMs:now,
      validated:false,warning:false,label:"EXPERIMENTAL / NOT VALIDATED"});
    const unknown=reason=>{this.since=null;this.lastStamp=null;return result("UNKNOWN",reason);};
    const fresh=t=>Number.isFinite(t) && t>=0 && t<=now && now-t<=this.maxAgeMs;
    if(!context?.sessionId || !["cameraId","streamId","driverId"].every(k=>context[k])) return unknown("session_or_camera_unavailable");
    if(phone.available!==true || !fresh(phone.capturedAt) ||
      !["cameraId","streamId","driverId","sessionId"].every(k=>String(phone[k])===String(context[k])))
      return unknown("phone_unavailable_or_stale");
    if(phone.sourceStatus==="NO_PHONE" && !phone.boxes?.length){
      this.since=null;this.lastStamp=null;
      return result(gaze.valid && fresh(gaze.timestampMs) && gaze.context===key && gaze.direction==="DOWN"
        ? "LOOKING_DOWN_NO_PHONE" : "NO_PHONE","no_phone_detection");
    }
    if(phone.sourceStatus!=="PHONE_DETECTED" || phone.boxes?.length!==1) return unknown("phone_detection_uncertain");
    if(face.state!=="FACE_DETECTED" || !fresh(face.timestampMs)) return unknown("face_unavailable");
    if(!gaze.valid || !fresh(gaze.timestampMs) || gaze.context!==key) return unknown("gaze_unavailable");
    if(Math.abs(phone.capturedAt-gaze.timestampMs)>this.syncMs) return unknown("sources_not_synchronized");
    if(gaze.direction==="FORWARD") { this.since=null;this.lastStamp=null;
      return result("PHONE_VISIBLE_GAZE_FORWARD","forward_not_phone_distraction"); }
    if(gaze.direction!=="DOWN") { this.since=null;this.lastStamp=null;
      return result("PHONE_VISIBLE_GAZE_OTHER","gaze_not_down"); }
    if(!pairedTargetGeometry(phone,gaze,context,now)) return unknown("geometry_unavailable");
    const stamp=Math.min(phone.capturedAt,gaze.timestampMs);
    if(this.lastStamp!==null && stamp<this.lastStamp) return unknown("out_of_order_evidence");
    if(this.lastStamp===null || stamp-this.lastStamp>this.maxGapMs) this.since=stamp;
    if(this.lastStamp===null || stamp>this.lastStamp) this.lastStamp=stamp;
    return result("POSSIBLE_PHONE_TARGET","image_space_candidate_only",
      Math.max(0,(this.lastStamp-this.since)/1000));
  }
}
