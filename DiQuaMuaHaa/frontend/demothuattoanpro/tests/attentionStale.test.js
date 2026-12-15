import test from "node:test";
import assert from "node:assert/strict";
import { createAttentionTransport } from "../src/dms/attentionTransport.js";

test("stalled FaceMesh expires previously valid attention even with no new samples",async()=>{
  let now=1000;const metrics=[];
  const landmarks=Array.from({length:478},()=>({x:.5,y:.5,z:0}));
  const transport=createAttentionTransport({apiBase:"",getObservation:()=>({state:"FACE_DETECTED",landmarks,timestampMs:1000}),
    getVideo:()=>({videoWidth:640,videoHeight:480}),getHeaders:()=>({}),onMetrics:value=>metrics.push(value),
    onError:()=>{},onUnauthorized:()=>{},now:()=>now,intervalMs:20,maxAgeMs:50,
    fetchImpl:async()=>({ok:true,status:200,json:async()=>({attention_state:"DROWSY",active_signals:["PROLONGED_EYE_CLOSURE"]})})});
  await transport.start();assert.equal(metrics.at(-1).attention_state,"DROWSY");
  now=1100;await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(metrics.at(-1).attention_state,"UNKNOWN");
  assert.deepEqual(metrics.at(-1).active_signals,[]);
  assert.equal(metrics.filter(value=>value.attention_state==="DROWSY").length,1);
  transport.dispose();
});
