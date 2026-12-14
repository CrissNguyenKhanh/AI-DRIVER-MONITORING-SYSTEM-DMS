export const HAND_ACTIONS = Object.freeze({
  open: "open_menu",
  no_sign: "close_menu",
  map: "maps",
  music: "music",
  phonecall: "phonecall",
});

export const V1_GESTURE_ACTIONS = Object.freeze({
  Open_Palm: "open_menu",
  Closed_Fist: "close_menu",
  Pointing_Up: "select",
  Thumb_Up: "confirm",
  Thumb_Down: "cancel",
  Victory: "switch_view",
});

export function resolveHandAction(label) {
  if (!label || typeof label !== "string") return null;
  return HAND_ACTIONS[label] || V1_GESTURE_ACTIONS[label] || null;
}

export const LEGACY_TO_CANONICAL_GESTURE = Object.freeze({
  open: "Open_Palm",
  no_sign: "None",
  map: "Pointing_Up",
  music: "Victory",
  phonecall: "Thumb_Up",
});

export function normalizeHandGestureLabel(label) {
  if (!label || typeof label !== "string") return "None";
  if (label in V1_GESTURE_ACTIONS) return label;
  return LEGACY_TO_CANONICAL_GESTURE[label] || label;
}

export const HAND_EDGES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];

export function handObservation(results, timestampMs, context) {
  const raw=results?.multiHandLandmarks;
  if(!Array.isArray(raw) || raw.length>2) return {state:"HAND_UNKNOWN",hands:[],timestampMs,context};
  const hands=raw.map((landmarks,i)=>{
    if(landmarks?.length!==21 || !landmarks.every(p=>p && [p.x,p.y,p.z].every(Number.isFinite) && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1)) return null;
    const item=results.multiHandedness?.[i];
    // MediaPipe assumes selfie input. Our pixels are unmirrored, so swap anatomical handedness.
    const label=item?.label==="Left" ? "Right" : item?.label==="Right" ? "Left" : "UNKNOWN";
    return {landmarks,handedness:label,handednessScore:Number.isFinite(item?.score) ? item.score : null};
  });
  return {state:hands.some(h=>!h) ? "HAND_UNKNOWN" : hands.length ? "HAND_DETECTED" : "NO_HANDS",
    hands:hands.filter(Boolean),timestampMs,context};
}

/** Exact collect_hands 63-feature normalization: wrist origin, max absolute coordinate. */
export function handVector(observation) {
  if(observation?.state!=="HAND_DETECTED" || observation.hands?.length!==1) return null;
  const points=observation.hands[0].landmarks, wrist=points[0];
  const vector=points.flatMap(p=>[p.x-wrist.x,p.y-wrist.y,p.z-wrist.z]);
  const scale=Math.max(...vector.map(Math.abs));
  return scale>1e-6 && vector.every(Number.isFinite) ? vector.map(v=>v/scale) : null;
}

export class GestureController {
  constructor(){ this.reset(); }
  reset(){ this.context=null; this.label=null; this.since=null; this.last=null; this.fired=false; this.cooldownUntil=0; }
  update({observation,classification,context,now,enabled,menuOpen,minConfidence=.75,debounceMs=600,cooldownMs=1500}) {
    if(context!==this.context){this.reset();this.context=context;}
    const stamp=classification?.timestampMs;
    const fresh=t=>Number.isFinite(t) && t<=now && now-t<=750;
    const label=classification?.label;
    const resolvedAction = resolveHandAction(label);
    if(!enabled || observation?.hands?.length!==1 || observation.state!=="HAND_DETECTED" ||
      !fresh(observation.timestampMs) || !fresh(stamp) || classification.context!==context ||
      !Number.isFinite(classification.prob) || classification.prob<minConfidence || classification.prob>1 || !resolvedAction){
      this.label=null;this.since=null;this.last=null;this.fired=false;
      return {action:null,reason:!enabled ? "controls_disabled" : "gesture_unqualified",durationMs:0};
    }
    if(this.last!==null && stamp<=this.last) return {action:null,reason:"duplicate_or_old_sample",durationMs:0};
    // Legacy and V1 classifiers can name the same safe demo action differently.
    // A label alias must not restart an otherwise continuous open-palm dwell.
    if(resolvedAction!==this.label || this.last!==null && stamp-this.last>750){this.label=resolvedAction;this.since=stamp;this.fired=false;}
    this.last=stamp;
    const durationMs=stamp-this.since;
    if(this.fired || durationMs<debounceMs || now<this.cooldownUntil) return {action:null,reason:"debounce_or_cooldown",durationMs};
    const action=resolvedAction;
    if(!["open_menu","close_menu"].includes(action) && !menuOpen) return {action:null,reason:"menu_required",durationMs};
    this.fired=true;this.cooldownUntil=now+cooldownMs;
    return {action,reason:"gesture_confirmed",durationMs};
  }
}
