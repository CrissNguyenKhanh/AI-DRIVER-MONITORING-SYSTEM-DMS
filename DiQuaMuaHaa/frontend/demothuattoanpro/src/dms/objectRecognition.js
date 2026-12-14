import {driverContextKey} from "./temporalFeatureEngine.js";

export const OBJECT_SCHEMA="driver-object-candidates-v1";
export const OBJECT_CLASSES=["PHONE","CUP_OR_BOTTLE","FOOD","OTHER_OBJECT"];

/** Adapts the existing phone-only detector; no new model is loaded. */
export function observeObjects({context,nowMs,phone}={}){
  const key=driverContextKey(context);
  const sameContext=key&&["driverId","streamId","cameraId","sessionId"]
    .every(field=>String(phone?.[field])===String(context[field]));
  const fresh=sameContext&&phone?.available===true&&
    Number.isFinite(phone.capturedAt)&&phone.capturedAt>=0&&
    phone.capturedAt<=nowMs&&nowMs-phone.capturedAt<=750;
  const ready=fresh&&["PHONE_DETECTED","NO_PHONE"].includes(phone.sourceStatus);
  const boxes=phone?.sourceStatus==="PHONE_DETECTED"?phone.boxes:[];
  const validBoxes=Array.isArray(boxes)&&boxes.every(box=>
    [box.x1,box.y1,box.x2,box.y2].every(Number.isFinite)&&
    box.x1>=0&&box.y1>=0&&box.x2<=1&&box.y2<=1&&box.x2>box.x1&&box.y2>box.y1);
  const phoneStatus=!ready||!validBoxes?"INSUFFICIENT_EVIDENCE":
    boxes.length?"EXPERIMENTAL":"NOT_DETECTED";
  const classes=Object.fromEntries(OBJECT_CLASSES.map(name=>[name,name==="PHONE"?
    {status:phoneStatus,sourceModel:"EXISTING_PHONE_YOLO_ONNX",
      boxes:phoneStatus==="EXPERIMENTAL"?boxes.map(box=>({...box})):[],
      observedAtMs:ready?phone.capturedAt:null,
      validationStatus:"REAL_CLASS_METRICS_UNAVAILABLE"}:
    {status:"MODEL_UNAVAILABLE",sourceModel:null,boxes:[],observedAtMs:null,
      validationStatus:"NO_TRUSTED_MULTICLASS_ARTIFACT"}]));
  return {schema:OBJECT_SCHEMA,contextKey:key,classes,
    moduleStatus:ready&&validBoxes?"EXPERIMENTAL":"INSUFFICIENT_EVIDENCE",
    sourceModel:"PHONE_ONLY_ADAPTER",
    validationStatus:"UNVALIDATED_DIAGNOSTIC",alertAuthorized:false};
}
