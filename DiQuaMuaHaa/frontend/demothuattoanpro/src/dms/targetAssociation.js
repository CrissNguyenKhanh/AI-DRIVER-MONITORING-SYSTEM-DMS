/** Seam for a separately evaluated predictor. No geometric heuristic can qualify a target. */
export class PhoneTargetAssociationAdapter {
  constructor({predictor=null,promotion=null}={}) {
    this.predictor=predictor;
    // This is a developer-controlled release record, never loaded from UI/API/storage.
    this.validated=Boolean(promotion?.reviewed===true && promotion?.independentEvaluation===true &&
      promotion?.synthetic!==true && typeof promotion?.evaluationId==="string" && promotion.evaluationId.length>0 &&
      promotion?.cameraProtocolVersion==="dms-phone-target-v1" && typeof predictor==="function");
    this.evaluationId=this.validated ? promotion.evaluationId : null;
  }
  associate({phone,gaze,face,context,pose,calibration}) {
    const unknown=reason=>({confirmed:false,reason});
    if(!this.validated)return unknown("target_adapter_unavailable");
    if(!context?.sessionId || !phone || !gaze?.valid || face?.state!=="FACE_DETECTED" || phone.boxes?.length!==1)
      return unknown("target_context_unavailable");
    const same=source=>["cameraId","streamId","driverId","sessionId"].every(k=>source[k]===context[k]);
    if(!same(phone) || gaze.context!==JSON.stringify(context))return unknown("target_context_mismatch");
    let output;
    try{output=this.predictor({phone,gaze,face,context,pose,calibration});}catch{return unknown("target_predictor_failed");}
    if(output?.target!=="PHONE" || !Number.isFinite(output.probability) || output.probability<.8 || output.probability>1)
      return unknown("target_prediction_unqualified");
    return {confirmed:true,confidence:output.probability,targetId:output.targetId || "phone-0",
      phoneFrameId:phone.frameId,gazeTimestampMs:gaze.timestampMs,...context};
  }
}
// No evaluated target predictor/release record exists. Safe runtime default remains unavailable.
export const phoneTargetAdapter=new PhoneTargetAssociationAdapter();
