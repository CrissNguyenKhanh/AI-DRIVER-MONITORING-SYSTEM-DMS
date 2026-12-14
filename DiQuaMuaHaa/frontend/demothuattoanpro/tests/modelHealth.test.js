import test from "node:test";
import assert from "node:assert/strict";
import {modelHealthFromFeatures} from "../src/dms/modelHealth.js";

test("model health keeps unavailable candidate separate from active inference",()=>{
  const result=modelHealthFromFeatures({window:{endMs:42},
    modelAvailability:{faceMesh:"READY",phone:"READY",gaze:"EXPERIMENTAL_REFERENCE"}},
  {phoneInferenceMs:12});
  assert.equal(result.models.length,8);
  assert.equal(result.models.find(row=>row.name==="Phone YOLO ONNX").inferenceLatencyMs,12);
  assert.equal(result.models.find(row=>row.name==="Fusion ML Candidate").availability,"UNAVAILABLE");
  assert.equal(result.models.find(row=>row.name==="L2CS-Net").degraded,true);
  assert.ok(result.models.every(row=>row.version==="UNKNOWN"&&!row.activeCandidate));
  const stale=modelHealthFromFeatures({window:{endMs:100},modelAvailability:{phone:"UNAVAILABLE"}},
    {phoneInferenceMs:12});
  assert.equal(stale.models.find(row=>row.name==="Phone YOLO ONNX").inferenceLatencyMs,null);
});
