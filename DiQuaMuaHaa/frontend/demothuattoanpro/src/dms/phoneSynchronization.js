const binding=value=>JSON.stringify([value?.cameraId,value?.streamId,String(value?.driverId),value?.sessionId]);
/** Bounded capture-time observations, no image/landmark buffer. Failed latest source invalidates history. */
export class PhoneObservationHistory {
  constructor(){this.reset();}
  reset(){this.context=null;this.rows=[];}
  push(phone){
    const key=binding(phone);
    if(key!==this.context){this.reset();this.context=key;}
    if(!phone?.available || !Number.isFinite(phone.capturedAt) || !Number.isSafeInteger(phone.frameId)){
      this.rows=[];return;
    }
    if(this.rows.length && phone.capturedAt<=this.rows.at(-1).capturedAt)return;
    this.rows.push({...phone,boxes:phone.boxes?.map(box=>({...box})) || []});
    this.rows=this.rows.filter(row=>phone.capturedAt-row.capturedAt<=750).slice(-8);
  }
  select(gaze,context,now,latest){
    // A stream error or context boundary must not revive an earlier successful detection.
    if(!latest?.available || binding(latest)!==binding(context) || !Number.isFinite(latest.capturedAt) ||
      latest.capturedAt>now || now-latest.capturedAt>750 || !gaze?.valid ||
      gaze.context!==JSON.stringify(context) || !Number.isFinite(gaze.timestampMs) ||
      gaze.timestampMs>now || now-gaze.timestampMs>750)return null;
    return this.rows.filter(row=>binding(row)===binding(context) && row.capturedAt<=now &&
      now-row.capturedAt<=750 && Math.abs(row.capturedAt-gaze.timestampMs)<=300)
      .sort((a,b)=>Math.abs(a.capturedAt-gaze.timestampMs)-Math.abs(b.capturedAt-gaze.timestampMs))[0] || null;
  }
}

/** Diagnostic geometry only. A synchronized 2D box and eye origin do not establish fixation. */
export function pairedTargetGeometry(phone,gaze,context,now){
  if(!context?.sessionId || !Number.isFinite(now) || phone?.available!==true ||
    phone.sourceStatus!=="PHONE_DETECTED" || !Number.isSafeInteger(phone.frameId) || phone.frameId<=0 ||
    gaze?.valid!==true || gaze.context!==JSON.stringify(context) ||
    !["cameraId","streamId","sessionId"].every(key=>phone[key]===context[key]) ||
    String(phone.driverId)!==String(context.driverId) ||
    ![phone.capturedAt,gaze.timestampMs].every(t=>Number.isFinite(t) && t<=now && now-t<=750) ||
    Math.abs(phone.capturedAt-gaze.timestampMs)>300 || phone.boxes?.length!==1)return null;
  const box=phone.boxes[0],origin=gaze.origin;
  if(!box || !origin || ![box.x1,box.y1,box.x2,box.y2,origin.x,origin.y]
    .every(value=>Number.isFinite(value) && value>=0 && value<=1) ||
    box.x2<=box.x1 || box.y2<=box.y1)return null;
  return {phoneFrameId:phone.frameId,phoneBox:{x1:box.x1,y1:box.y1,x2:box.x2,y2:box.y2},
    gazeOrigin:{x:origin.x,y:origin.y}};
}

/** Personal reference zones are diagnostic only: overlapping/remote references abstain. */
export function referenceGazeZone(gaze,calibration,context,now){
  const unknown=reason=>({zone:'UNKNOWN',validated:false,reason});
  if(!gaze?.valid || gaze.context!==JSON.stringify(context) || !Number.isFinite(gaze.timestampMs) ||
    gaze.timestampMs>now || now-gaze.timestampMs>750 || ![gaze.yaw,gaze.pitch].every(Number.isFinite))return unknown('gaze_unavailable');
  if(calibration?.quality!=='REFERENCE_ONLY_UNVALIDATED')return unknown('calibration_unavailable');
  const references=Object.entries(calibration.references || {}).filter(([name])=>name!=='PHONE_REFERENCE');
  if(references.length!==5 || references.some(([,v])=>![v.yaw,v.pitch,v.spread].every(Number.isFinite)))return unknown('references_unavailable');
  const distances=references.map(([name,v])=>({name,distance:Math.hypot(gaze.yaw-v.yaw,gaze.pitch-v.pitch),radius:Math.max(3,v.spread*2)})).sort((a,b)=>a.distance-b.distance);
  if(distances[0].distance>distances[0].radius || distances[1].distance-distances[0].distance<6)return unknown('outside_or_overlapping_reference');
  return {zone:`REFERENCE_${distances[0].name}`,validated:false,reason:'diagnostic_reference_only'};
}
