import test from "node:test";
import assert from "node:assert/strict";
import { PhoneTargetAssociationAdapter,phoneTargetAdapter } from "../src/dms/targetAssociation.js";
import { PhoneAttentionAnalyzer } from "../src/dms/phoneAttention.js";
const context={cameraId:"cam",streamId:"stream",driverId:"driver",sessionId:1};
const input={context,phone:{...context,frameId:7,boxes:[{}]},gaze:{valid:true,context:JSON.stringify(context),timestampMs:1000},face:{state:"FACE_DETECTED"}};
test("runtime adapter and unreviewed/synthetic promotions cannot qualify any phone",()=>{
  assert.equal(phoneTargetAdapter.validated,false);assert.equal(phoneTargetAdapter.associate(input).confirmed,false);
  for(const promotion of [null,{reviewed:true},{reviewed:true,independentEvaluation:true,synthetic:true}]){
    const adapter=new PhoneTargetAssociationAdapter({promotion,predictor:()=>({target:"PHONE",probability:.99})});
    assert.equal(adapter.associate(input).confirmed,false);
  }
});
test("adapter fixture passes through genuine predictor probability only after developer promotion",()=>{
  // Entire promotion and prediction are fictional unit fixtures, never runtime evidence.
  const promotion={reviewed:true,independentEvaluation:true,synthetic:false,evaluationId:"UNIT_FIXTURE_ONLY",cameraProtocolVersion:"dms-phone-target-v1"};
  const adapter=new PhoneTargetAssociationAdapter({promotion,predictor:()=>({target:"PHONE",probability:.91})});
  assert.equal(adapter.associate(input).confidence,.91);
  assert.equal(adapter.associate({...input,context:{...context,sessionId:2}}).confirmed,false);
  for(const probability of [null,NaN,.7,1.1])assert.equal(new PhoneTargetAssociationAdapter({promotion,predictor:()=>({target:"PHONE",probability})}).associate(input).confirmed,false);
});
test("session change invalidates previously qualified phone evidence",()=>{
  const analyzer=new PhoneAttentionAnalyzer();
  const result=analyzer.update({now:1100,context:{...context,sessionId:2},phone:{...input.phone,available:true,sourceStatus:"PHONE_DETECTED",capturedAt:1000},gaze:input.gaze,face:input.face});
  assert.equal(result.warning,false);assert.equal(result.reason,"phone_unavailable_or_stale");
});
