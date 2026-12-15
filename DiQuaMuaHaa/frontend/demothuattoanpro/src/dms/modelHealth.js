export const MODEL_HEALTH_SCHEMA="dms-model-health-v1";
const REGISTRY=[
  ["FaceMesh","faceMesh","468/478 normalized landmarks","METHOD_UNVALIDATED"],
  ["Hands","hand","21 landmarks per hand","METHOD_UNVALIDATED"],
  ["Landmark MLP",null,"63 landmark features","LEGACY_UNVALIDATED"],
  ["Phone YOLO ONNX","phone","1x3x640x640 image","DETECTION_UNVALIDATED"],
  ["L2CS-Net","gaze","face crop to yaw/pitch","REFERENCE_ONLY_UNVALIDATED"],
  ["ADAS optional",null,"road frame/depth","DISABLED_UNREVIEWED"],
  ["Action Recognition Candidate",null,"driver-action-features-v1","RULE_CANDIDATE_UNVALIDATED"],
  ["Fusion ML Candidate",null,"driver-temporal-features-v2","BLOCKED_NO_INDEPENDENT_DATA"],
];

/** Availability is taken only from fresh runtime evidence; metadata is registry contract. */
export function modelHealthFromFeatures(features,{phoneInferenceMs=null}={}){
  const availability=features?.modelAvailability||{};
  return {schema:MODEL_HEALTH_SCHEMA,observedAtMs:features?.window?.endMs??null,
    models:REGISTRY.map(([name,channel,inputSchema,validationStatus])=>{
      const status=channel?availability[channel]||"UNAVAILABLE":"UNAVAILABLE";
      return {name,inputSchema,version:"UNKNOWN",validationStatus,
        availability:status,degraded:status!=="READY",
        inferenceLatencyMs:name==="Phone YOLO ONNX"&&status==="READY"&&Number.isFinite(phoneInferenceMs)&&
          phoneInferenceMs>=0?phoneInferenceMs:null,
        activeCandidate:false};
    })};
}
