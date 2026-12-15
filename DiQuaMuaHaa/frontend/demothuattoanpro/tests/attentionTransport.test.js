import assert from "node:assert/strict";
import test from "node:test";
import { attentionSample } from "../src/dms/attention.js";
import { createAttentionTransport } from "../src/dms/attentionTransport.js";

const face = () => Array.from({ length: 478 }, () => ({ x: 0.4, y: 0.3, z: 0 }));

function fixture(t, overrides = {}) {
  const metrics = [], errors = [], requests = [];
  const transport = createAttentionTransport({
    apiBase: "", getObservation: () => ({ landmarks: face(), timestampMs: 1000 }),
    getVideo: () => ({ videoWidth: 1280, videoHeight: 720 }),
    getHeaders: (headers) => ({ ...headers, Authorization: "Bearer test-only" }),
    onMetrics: (value) => metrics.push(value), onError: (value) => errors.push(value),
    onUnauthorized() {}, now: () => 1000,
    fetchImpl: async (_url, options) => {
      requests.push(options);
      return { ok: true, status: 200, json: async () => ({ attention_state: "YAWNING" }) };
    }, ...overrides,
  });
  t.after(transport.dispose);
  return { transport, metrics, errors, requests };
}

test("cached or future FaceMesh samples cannot acquire fresh evidence timestamps", () => {
  const observation = { landmarks: face(), timestampMs: 900 };
  const sample = attentionSample(observation, 1000, 800);
  assert.equal(sample.timestamp_ms, 900);
  assert.equal(sample.face_detected, true);
  assert.equal(attentionSample(observation, 1100, 900), null);
  for (const now of [800, 2000]) {
    const missing = attentionSample(observation, now, 900);
    assert.equal(missing.face_detected, false);
    assert.deepEqual(missing.landmarks, []);
  }
});

test("attention requests retain camera geometry, auth and the backend result", async (t) => {
  const item = fixture(t);
  await item.transport.start();
  const body = JSON.parse(item.requests[0].body);
  assert.equal(body.frame_width, 1280);
  assert.equal(body.frame_height, 720);
  assert.equal(body.timestamp_ms, 1000);
  assert.equal(body.reset, true);
  assert.equal(item.requests[0].headers.Authorization, "Bearer test-only");
  assert.equal(item.metrics.at(-1).attention_state, "YAWNING");
});

test("opt-in eye crops travel only with a fresh face sample", async (t) => {
  let cropCalls = 0;
  const item = fixture(t, { getEyeCrops: (_video, sample) => {
    cropCalls += 1;
    assert.equal(sample.face_detected, true);
    return { left: "local-left", right: "local-right" };
  } });
  await item.transport.start();
  assert.equal(cropCalls, 1);
  assert.deepEqual(JSON.parse(item.requests[0].body).eye_crops,
    { left: "local-left", right: "local-right" });
  const missing = fixture(t, { getObservation: () => ({ landmarks: [], timestampMs: 1000 }),
    getEyeCrops: () => { throw new Error("no-face must not request crops"); } });
  await missing.transport.start();
  assert.equal(Object.hasOwn(JSON.parse(missing.requests[0].body), "eye_crops"), false);
});

test("opt-in yawning frame is sent only with a fresh face observation", async (t) => {
  let captures = 0;
  const item = fixture(t, { getYawningFrame: (_video, sample) => {
    captures += 1;
    assert.equal(sample.face_detected, true);
    return "synthetic-frame";
  } });
  await item.transport.start();
  assert.equal(captures, 1);
  assert.equal(JSON.parse(item.requests[0].body).yawning_frame, "synthetic-frame");
  const missing = fixture(t, { getObservation: () => ({ landmarks: [], timestampMs: 1000 }),
    getYawningFrame: () => { throw new Error("no face must not capture frame"); } });
  await missing.transport.start();
  assert.equal(Object.hasOwn(JSON.parse(missing.requests[0].body), "yawning_frame"), false);
});

test("an expired response cannot restore a stale NORMAL state", async (t) => {
  let clock = 1000;
  const item = fixture(t, { now: () => clock, fetchImpl: async () => {
    clock = 2000;
    return { ok: true, status: 200, json: async () => ({ attention_state: "NORMAL" }) };
  } });
  await item.transport.start();
  assert.equal(item.metrics.at(-1).attention_state, "UNKNOWN");
  assert.equal(item.metrics.at(-1).reason, "attention_result_stale");
});

test("request timeout expires attention instead of retaining the last alert", async (t) => {
  const item = fixture(t, { timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }),
  });
  await item.transport.start();
  assert.equal(item.metrics.at(-1).attention_state, "UNKNOWN");
  assert.equal(item.metrics.at(-1).reason, "attention_timeout");
});

test("unmount aborts in-flight work and suppresses late UI writes", async (t) => {
  let complete, signal;
  const item = fixture(t, { fetchImpl: (_url, options) => {
    signal = options.signal;
    return new Promise((resolve) => { complete = resolve; });
  } });
  const pending = item.transport.start();
  item.transport.dispose();
  assert.equal(signal.aborted, true);
  complete({ ok: true, status: 200, json: async () => ({ attention_state: "DROWSY" }) });
  await pending;
  assert.deepEqual(item.metrics, []);
  assert.deepEqual(item.errors, []);
});

test("revoked auth stops polling without trusting a response body", async (t) => {
  let invalidations = 0;
  const item = fixture(t, { onUnauthorized: () => { invalidations += 1; },
    fetchImpl: async () => ({ ok: false, status: 401,
      json: () => { throw new Error("body must not be trusted"); } }),
  });
  await item.transport.start();
  assert.equal(invalidations, 1);
  assert.deepEqual(item.metrics, []);
});

test("late result from previous camera context is rejected and next request resets analyzer", async (t) => {
  let bound="camera-A", clock=1000, completeFirst, count=0;
  const item=fixture(t,{intervalMs:5,now:()=>clock,getContext:()=>bound,
    getObservation:()=>({landmarks:face(),timestampMs:clock}),
    fetchImpl:(_url,options)=>{
      item.requests.push(options);
      if(++count===1)return new Promise(resolve=>{completeFirst=resolve;});
      return Promise.resolve({ok:true,status:200,json:async()=>({attention_state:"YAWNING"})});
    }});
  const pending=item.transport.start();
  bound="camera-B";clock=1100;
  completeFirst({ok:true,status:200,json:async()=>({attention_state:"NORMAL"})});
  await pending;
  assert.equal(item.metrics.at(-1).reason,"attention_context_changed");
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(JSON.parse(item.requests[1].body).reset,true);
  assert.equal(item.metrics.at(-1).attention_state,"YAWNING");
  assert.equal(item.metrics.at(-1).transport.context_key,"camera-B");
});
