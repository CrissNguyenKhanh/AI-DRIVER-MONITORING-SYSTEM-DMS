/** Portrait: positive pitch looks down; camera-right yaw appears left in the selfie view. */
export function headPresentation({observation,metrics,gaze,now}) {
  const fresh=t=>Number.isFinite(t) && t<=now && now-t<=750;
  const face=observation?.state==="FACE_DETECTED" && fresh(observation.timestampMs);
  const pose=metrics?.head_pose;
  const valid=face && pose?.reason==="ok" && pose.confidence>=.5 &&
    metrics.direction!=="UNKNOWN" && [pose.yaw,pose.pitch,pose.roll].every(Number.isFinite);
  const radians=Math.PI/180;
  const vector=gaze?.renderVector;
  const gazeValid=face && gaze?.valid && fresh(gaze.timestampMs) &&
    Array.isArray(vector) && vector.length===3 && vector.every(Number.isFinite);
  return {face,valid,state:!face?"NO FACE":valid?"TRACKING":"POSE UNKNOWN",
    rotation:valid ? [pose.pitch*radians,-pose.yaw*radians,pose.roll*radians] : [0,0,0],
    eyes:face ? metrics?.eye_state || "UNKNOWN" : "UNKNOWN",
    // Camera vector transformed into mirrored portrait coordinates, then into local head space by renderer.
    gaze:gazeValid ? [-vector[0],-vector[1],-vector[2]] : null};
}
