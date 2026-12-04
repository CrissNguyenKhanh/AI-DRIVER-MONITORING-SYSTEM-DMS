export const PHONE_ATTENTION_WARNING_MS = 2500; // Experimental, not a validated human threshold.
const sameContext=(a,b)=>a && b && ["cameraId","streamId","driverId"].every(key=>a[key] && a[key]===b[key]) &&
  (!("sessionId" in a || "sessionId" in b) || Boolean(a.sessionId && a.sessionId===b.sessionId));

/** Visibility is not distraction. Production has no validated target adapter configured.
 * Future adapters require independent evaluation; this constructor is not a UI/API toggle.
 */
export class PhoneAttentionAnalyzer {
  constructor({ warningMs=PHONE_ATTENTION_WARNING_MS, cooldownMs=3000, maxAgeMs=750,
    syncMs=300, maxGapMs=500, targetAdapter=null }={}) {
    Object.assign(this,{warningMs,cooldownMs,maxAgeMs,syncMs,maxGapMs,targetAdapter}); this.reset();
  }
  reset(){ this.context=null; this.since=null; this.lastEvidence=null; this.target=null; this.warning=false; this.cooldownUntil=0; }
  update({now,context,phone={},gaze={},face={},pose={},calibration={}}) {
    if(!sameContext(this.context,context)){ this.reset(); this.context=context ? {...context} : null; }
    const fresh=t=>Number.isFinite(t) && t<=now && now-t<=this.maxAgeMs;
    const finish=(state,reason,available=true,durationMs=0)=>{
      if(state!=="GAZE_AT_PHONE_CONFIRMED" && state!=="PHONE_DISTRACTION_WARNING"){
        if(this.warning) this.cooldownUntil=now+this.cooldownMs;
        this.since=null; this.lastEvidence=null; this.target=null;
      }
      this.warning=state==="PHONE_DISTRACTION_WARNING";
      return {state,reason,available,warning:this.warning,durationSeconds:durationMs/1000,
        thresholdSeconds:this.warningMs/1000,cooldownRemainingSeconds:Math.max(0,(this.cooldownUntil-now)/1000),
        gazeToPhone:["GAZE_AT_PHONE_CONFIRMED","PHONE_DISTRACTION_WARNING"].includes(state) ? "CONFIRMED" :
          state==="PHONE_VISIBLE" && gaze.direction==="FORWARD" && gaze.valid ? "UNCONFIRMED" : "UNKNOWN"};
    };
    if(!Number.isFinite(now) || !sameContext(phone,context) || !fresh(phone.capturedAt) || phone.available!==true)
      return finish("GAZE_TARGET_UNKNOWN","phone_unavailable_or_stale",false);
    if(phone.sourceStatus==="NO_PHONE" && !(phone.boxes?.length)) return finish("NO_PHONE","no_phone_detection");
    if(phone.sourceStatus!=="PHONE_DETECTED") return finish("GAZE_TARGET_UNKNOWN","phone_detection_uncertain");
    if(phone.boxes?.length!==1) return finish("GAZE_TARGET_UNKNOWN","ambiguous_phone_targets");
    const box=phone.boxes[0];
    if(!Number.isSafeInteger(phone.frameId) || phone.frameId<=0 ||
      ![box.x1,box.y1,box.x2,box.y2].every(v=>Number.isFinite(v) && v>=0 && v<=1) || box.x2<=box.x1 || box.y2<=box.y1)
      return finish("GAZE_TARGET_UNKNOWN","phone_detection_invalid");
    if(face.state!=="FACE_DETECTED" || !fresh(face.timestampMs)) return finish("GAZE_TARGET_UNKNOWN","face_unavailable");
    if(gaze.calibrating) return finish("GAZE_EVALUATING","gaze_calibrating");
    if(!gaze.valid || !fresh(gaze.timestampMs)) return finish("GAZE_TARGET_UNKNOWN","gaze_unavailable");
    if(Math.abs(gaze.timestampMs-phone.capturedAt)>this.syncMs) return finish("GAZE_TARGET_UNKNOWN","sources_not_synchronized");
    if(gaze.direction==="FORWARD") return finish("PHONE_VISIBLE","forward_not_phone_distraction");
    const adapter=this.targetAdapter;
    if(!adapter?.evaluationId || adapter.validated!==true || typeof adapter.associate!=="function")
      return finish("GAZE_TARGET_UNKNOWN","target_adapter_unavailable");
    let evidence;
    try { evidence=adapter.associate({phone,gaze,face,context,pose,calibration}); }
    catch { return finish("GAZE_TARGET_UNKNOWN","target_adapter_failed"); }
    const confidenceThreshold=this.since===null ? .8 : .7;
    if(evidence?.confirmed!==true || !sameContext(evidence,context) || !evidence.targetId ||
      evidence.phoneFrameId!==phone.frameId || evidence.gazeTimestampMs!==gaze.timestampMs ||
      !Number.isFinite(evidence.confidence) || evidence.confidence<confidenceThreshold || evidence.confidence>1)
      return finish("GAZE_TARGET_UNKNOWN","target_evidence_invalid");
    const stamp=Math.min(phone.capturedAt,gaze.timestampMs);
    if(this.lastEvidence!==null && stamp<this.lastEvidence) return finish("GAZE_TARGET_UNKNOWN","out_of_order_evidence");
    if(now<this.cooldownUntil) return finish("PHONE_VISIBLE","cooldown");
    if(this.lastEvidence===null || stamp-this.lastEvidence>this.maxGapMs || this.target!==evidence.targetId) this.since=stamp;
    this.lastEvidence=stamp; this.target=evidence.targetId;
    const duration=Math.max(0,stamp-this.since);
    return finish(duration>=this.warningMs ? "PHONE_DISTRACTION_WARNING" : "GAZE_AT_PHONE_CONFIRMED","qualified_target_evidence",true,duration);
  }
}
