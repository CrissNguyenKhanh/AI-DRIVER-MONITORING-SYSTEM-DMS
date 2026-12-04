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
