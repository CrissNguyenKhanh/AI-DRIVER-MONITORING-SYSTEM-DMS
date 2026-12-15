import { videoTransform } from "./visionGeometry.js";

/** Orthographic image projection of L2CS camera vector; not a 3D target intersection. */
export function projectGaze({gaze,observation,now,...geometry}) {
  if(!gaze?.valid || observation?.state!=="FACE_DETECTED" ||
    ![gaze.timestampMs,observation.timestampMs].every(t=>Number.isFinite(t) && t<=now && now-t<=750)) return null;
  const vector=gaze.renderVector, origin=gaze.origin;
  if(!Array.isArray(vector) || vector.length!==3 || !vector.every(Number.isFinite) ||
    !origin || ![origin.x,origin.y].every(v=>Number.isFinite(v) && v>=0 && v<=1)) return null;
  const transform=videoTransform(geometry); if(!transform) return null;
  const start=transform.point(origin);
  // Fixed image-space length scale. Near forward is a dot, not an invented direction.
  const length=.2*Math.min(geometry.videoWidth,geometry.videoHeight)*transform.scale;
  return {start,end:{x:start.x+(geometry.mirrored===false?1:-1)*vector[0]*length,
    y:start.y+vector[1]*length},forward:Math.hypot(vector[0],vector[1])<.03};
}
