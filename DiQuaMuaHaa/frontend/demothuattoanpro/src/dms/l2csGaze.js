export function faceCrop(observation, width, height) {
  if(observation?.state!=="FACE_DETECTED" || ![468,478].includes(observation.landmarks?.length) || width<32 || height<32) return null;
  const points=observation.landmarks;
  if(!points.every(p=>[p.x,p.y].every(Number.isFinite) && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1)) return null;
  const xs=points.map(p=>p.x*width),ys=points.map(p=>p.y*height);
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  const size=Math.min(width,height,Math.max(right-left,bottom-top)*1.25);
  if(size<50) return null;
  return {x:Math.max(0,Math.min(width-size,(left+right-size)/2)),y:Math.max(0,Math.min(height-size,(top+bottom-size)/2)),size,
    origin:{x:(points[33].x+points[263].x)/2,y:(points[33].y+points[263].y)/2}};
}

export function captureGazeCrop(video, observation, now=performance.now()) {
  if(!video?.srcObject || video.readyState<2 || video.paused || video.ended || !Number.isFinite(video.currentTime) ||
    !Number.isFinite(observation?.timestampMs) || now-observation.timestampMs>350 || observation.timestampMs>now) return null;
  const crop=faceCrop(observation,video.videoWidth,video.videoHeight); if(!crop) return null;
  const canvas=document.createElement("canvas"); canvas.width=224;canvas.height=224;
  canvas.getContext("2d").drawImage(video,crop.x,crop.y,crop.size,crop.size,0,0,224,224);
  return {image:canvas.toDataURL("image/jpeg",.85),timestampMs:now,origin:crop.origin};
}

export function unknownGaze(reason="disabled") { return {valid:false,reason,status:"GAZE_UNKNOWN",yaw:null,pitch:null,gaze_vector:null,confidence:null}; }

/** Rendering-only smoothing, never target evidence. Reset at every camera/session boundary. */
export class GazeSmoother {
  constructor({maxAgeMs=750}={}) {this.maxAgeMs=maxAgeMs;this.reset();}
  reset(){this.context=null;this.last=null;this.vector=null;}
  update(value,context,now){
    if(context!==this.context){this.reset();this.context=context;}
    const vector=value?.gaze_vector;
    if(!value?.valid || !Number.isFinite(value.timestampMs) || value.timestampMs>now || now-value.timestampMs>this.maxAgeMs ||
      !Array.isArray(vector) || vector.length!==3 || !vector.every(Number.isFinite) ||
      ![value.yaw,value.pitch].every(v=>Number.isFinite(v) && Math.abs(v)<=180) ||
      Math.abs(Math.hypot(...vector)-1)>.05 || this.last!==null && value.timestampMs<=this.last){
      this.vector=null;return {...unknownGaze(value?.reason || "invalid_gaze"),timestampMs:value?.timestampMs};
    }
    if(this.last!==null && value.timestampMs-this.last>this.maxAgeMs) this.vector=null;
    const blended=this.vector ? vector.map((v,i)=>this.vector[i]+.4*(v-this.vector[i])) : vector;
    const norm=Math.hypot(...blended);
    if(norm<.1){this.vector=null;return unknownGaze("gaze_jump");}
    this.vector=blended.map(v=>v/norm);this.last=value.timestampMs;
    const [x,y]=vector;
    const direction=Math.abs(x)<.2 && Math.abs(y)<.2 ? "FORWARD" : Math.abs(y)>Math.abs(x) ? y>0 ? "DOWN" : "UP" : x>0 ? "CAMERA_RIGHT" : "CAMERA_LEFT";
    return {...value,confidence:null,direction,renderVector:this.vector,context};
  }
}

export const CALIBRATION_STEPS=["FORWARD","LEFT","RIGHT","UP","DOWN","PHONE_REFERENCE"];
export class GazeCalibration {
  constructor(){this.reset();}
  reset(){this.context=null;this.index=0;this.samples=[];this.references={};this.last=null;this.collecting=false;this.feedback="NOT_STARTED";}
  start(context){const previous=this.context;this.reset();this.context=context;if(previous && previous!==context)this.feedback="RECALIBRATION_REQUIRED";}
  collect(){this.samples=[];this.last=null;this.collecting=true;this.feedback="COLLECTING";}
  update(gaze,context,now){
    if(context!==this.context){this.reset();this.context=context;}
    if(this.index>=CALIBRATION_STEPS.length || !this.collecting || !gaze?.valid ||
      ![gaze.yaw,gaze.pitch].every(Number.isFinite) || !Number.isFinite(gaze.timestampMs) || now-gaze.timestampMs>750 || gaze.timestampMs>now) return this.state();
    if(this.last!==null && gaze.timestampMs<=this.last) return this.state();
    // Collection tolerates the configured 1 Hz CPU sampler; each accepted sample itself is fresh.
    if(this.last!==null && gaze.timestampMs-this.last>2000) this.samples=[];
    this.last=gaze.timestampMs;
    this.samples.push({yaw:gaze.yaw,pitch:gaze.pitch,t:gaze.timestampMs});
    if(this.samples.length>24) this.samples.shift();
    if(this.samples.length>=8 && this.samples.at(-1).t-this.samples[0].t>=1800){
      const avg=key=>this.samples.reduce((s,p)=>s+p[key],0)/this.samples.length;
      const yaw=avg("yaw"),pitch=avg("pitch");
      const spread=Math.max(...this.samples.map(p=>Math.hypot(p.yaw-yaw,p.pitch-pitch)));
      if(spread<=6){this.references[CALIBRATION_STEPS[this.index]]={yaw,pitch,spread};this.index++;this.samples=[];this.collecting=false;this.feedback=this.index===6?"COMPLETE":"STEP_COMPLETE";}
      else {this.samples=this.samples.slice(-3);this.feedback="NOISY_KEEP_STILL";}
    }
    return this.state();
  }
  state(){
    const complete=this.index===CALIBRATION_STEPS.length;
    const a=this.references, separated=complete && Math.abs(a.LEFT.yaw-a.RIGHT.yaw)>=10 && Math.abs(a.UP.pitch-a.DOWN.pitch)>=10;
    return {step:CALIBRATION_STEPS[this.index] || "COMPLETE",completed:this.index,total:6,collecting:this.collecting,
      samples:this.samples.length,complete,quality:complete ? separated ? "REFERENCE_ONLY_UNVALIDATED" : "INSUFFICIENT_SEPARATION" : "INCOMPLETE",
      targetValidated:false,feedback:this.feedback,references:Object.fromEntries(Object.entries(this.references).map(([key,value])=>[key,{...value}]))};
  }
}

/** Calibration reference is not a validated ray-to-object mapping. Never grants target evidence. */
export class PhoneGazeFusion {
  update({phone={},gaze={},calibration,context,face,pose,now}){
    if(!context || gaze.context!==JSON.stringify(context) || phone.cameraId!==context.cameraId ||
      phone.streamId!==context.streamId || String(phone.driverId)!==String(context.driverId) ||
      phone.sessionId!==context.sessionId ||
      face?.state!=="FACE_DETECTED" || !Number.isFinite(face.timestampMs) || now-face.timestampMs>750 || face.timestampMs>now)
      return {state:"GAZE_TARGET_UNKNOWN",confirmed:false,reason:"context_or_face_unavailable"};
    if(!phone.available || !gaze.valid || !Number.isFinite(phone.capturedAt) || now-phone.capturedAt>750 ||
      phone.capturedAt>now || !Number.isFinite(gaze.timestampMs) || gaze.timestampMs>now || now-gaze.timestampMs>750 || Math.abs(gaze.timestampMs-phone.capturedAt)>300)
      return {state:"GAZE_TARGET_UNKNOWN",confirmed:false,reason:"sources_unavailable_or_unsynchronized"};
    if(phone.sourceStatus==="NO_PHONE") return {state:"PHONE_NOT_DETECTED",confirmed:false,reason:"no_phone"};
    if(phone.sourceStatus!=="PHONE_DETECTED" || phone.boxes?.length!==1) return {state:"GAZE_TARGET_UNKNOWN",confirmed:false,reason:"ambiguous_targets"};
    return {state:gaze.direction==="FORWARD" ? "GAZE_FORWARD" : gaze.direction==="DOWN" ? "GAZE_DOWN" : "PHONE_VISIBLE",
      target:"UNKNOWN",confirmed:false,poseAvailable:pose?.reason==="ok",
      reason:calibration?.complete ? "calibration_reference_not_independently_validated" : "target_mapping_unvalidated"};
  }
}
