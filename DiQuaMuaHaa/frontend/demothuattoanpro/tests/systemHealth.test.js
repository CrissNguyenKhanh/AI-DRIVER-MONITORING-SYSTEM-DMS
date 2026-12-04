import test from "node:test";
import assert from "node:assert/strict";
import { systemHealthState,attentionPresentation } from "../src/cockpit/cockpitState.js";
test("backend/DB failure never presents old NORMAL as green",()=>{
  assert.equal(systemHealthState(null),"INITIALIZING");assert.equal(systemHealthState(null,true),"BACKEND_DISCONNECTED");
  assert.equal(systemHealthState({database:{available:false}}),"DATABASE_UNAVAILABLE");
  assert.equal(systemHealthState({database:{available:true}}),"READY");
  assert.equal(attentionPresentation({attention_state:"NORMAL"},{},true,{},false).level,"unknown");
});
