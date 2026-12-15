import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers";
import { drowsinessEvidence } from "../src/dms/alertEvidence.js";
import { createAlertOutbox } from "../src/dms/alertOutbox.js";
import { diagnosticSnapshot } from "../src/dms/diagnostics.js";
import { dmsSocketAuth } from "../src/utils/authApi.js";

const tick = () => new Promise(resolve => setImmediate(resolve));
const storage = () => { const data = new Map(); return { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) }; };

test("PERCLOS observation time does not inflate closure duration or progress", () => {
  const a = drowsinessEvidence({ eye_closed_duration_seconds: 1, perclos_observed_seconds: 30 });
  const b = drowsinessEvidence({ eye_closed_duration_seconds: 1, perclos_observed_seconds: 3 });
  assert.equal(a.durationSeconds, 1); assert.equal(a.progressPercent, b.progressPercent);
  assert.equal(a.observationSeconds, 30);
  const perclos = drowsinessEvidence({ perclos: .5, perclos_observed_seconds: 30, active_signals: ["HIGH_PERCLOS"] });
  assert.equal(perclos.active, true); assert.equal(perclos.durationSeconds, 0); assert.equal(perclos.progressPercent, 0);
});

test("lost alert acknowledgement retries the same total without duplicate counts", async () => {
  let server = 0, calls = 0, retry;
  const persisted = storage();
  const outbox = createAlertOutbox({ storage: persisted,
    schedule: fn => { retry = fn; return 1; }, cancel() {},
    send: async (_sid, _type, total) => {
      server = Math.max(server, total); calls += 1;
      if (calls === 1) throw Error("response lost after commit");
      return { ok: true, data: { count: server } };
    } });
  outbox.enqueue(1, "drowsy"); await tick();
  assert.equal(server, 1); assert.equal(outbox.pendingCount(), 1);
  retry(); await tick(); assert.equal(server, 1); assert.equal(outbox.pendingCount(), 0);
  outbox.enqueue(1, "drowsy"); await tick(); assert.equal(server, 2); outbox.dispose();
});

test("pending alerts survive reload and an auth failure does not discard them", async () => {
  const persisted = storage();
  const first = createAlertOutbox({ storage: persisted, send: async () => ({ ok: false, status: 401 }) });
  first.enqueue(4, "phone"); await tick(); first.dispose();
  const totals = [];
  const second = createAlertOutbox({ storage: persisted, send: async (_sid, _type, total) => {
    totals.push(total); return { ok: true, data: { count: total } };
  } });
  assert.equal(second.pendingCount(), 1); second.retry(); await tick();
  assert.deepEqual(totals, [1]); assert.equal(second.pendingCount(), 0); second.dispose();
});

test("events arriving in-flight are coalesced without losing transitions", async () => {
  let finish;
  const sent = [];
  const outbox = createAlertOutbox({ send: async (_sid, _type, total) => {
    sent.push(total); if (sent.length === 1) await new Promise(r => { finish = r; });
    return { ok: true, data: { count: total } };
  } });
  outbox.enqueue(5, "phone"); outbox.enqueue(5, "phone"); outbox.enqueue(5, "phone");
  finish(); await tick(); assert.deepEqual(sent, [1, 3]); assert.equal(outbox.pendingCount(), 0); outbox.dispose();
});

test("a previous owner's pending session does not block current authorized alerts", async () => {
  const accepted = [];
  const outbox = createAlertOutbox({ send: async (sid, _type, total) => {
    if (sid === 1) return { ok: false, status: 403 };
    accepted.push(total); return { ok: true, data: { count: total } };
  } });
  outbox.enqueue(1, "phone"); outbox.enqueue(2, "phone"); await tick();
  assert.deepEqual(accepted, [1]); assert.equal(outbox.pendingCount(), 1); outbox.dispose();
});

test("an unresponsive alert request times out and retries without losing its count", async () => {
  let expire, retry, lateResponse, firstSignal, calls = 0;
  const acked = [];
  const outbox = createAlertOutbox({
    requestTimer: callback => { expire = callback; return 1; }, clearRequestTimer() {},
    schedule: callback => { retry = callback; return 2; }, cancel() {},
    onAck: (_sid, _type, count) => acked.push(count),
    send: async (_sid, _type, total, signal) => {
      if (++calls === 1) { firstSignal = signal; return new Promise(resolve => { lateResponse = resolve; }); }
      return { ok: true, data: { count: total } };
    },
  });
  outbox.enqueue(8, "yawning"); expire(); await tick();
  assert.equal(firstSignal.aborted, true); assert.equal(outbox.pendingCount(), 1);
  retry(); await tick(); assert.equal(outbox.pendingCount(), 0); assert.deepEqual(acked, [1]);
  lateResponse({ ok: true, data: { count: 1 } }); await tick(); assert.deepEqual(acked, [1]); outbox.dispose();
});

test("diagnostic export allows measured fields and excludes biometric/auth payloads", () => {
  const privateData = { token: "never-export", landmarks: ["private"], embedding: [1], image: "data:image/private" };
  const result = diagnosticSnapshot({ ...privateData, face: { state: "FACE_DETECTED" },
    observation: { ...privateData, latencyMs: 15 }, metrics: { ...privateData, ear: { average: .3 } },
    modelHealth: { ...privateData, models: { phone: { loaded: true, enabled: true, artifact_present: true, ...privateData } } } });
  assert.equal(result.ear, .3); assert.equal(result.mediapipe_latency_ms, 15);
  assert.equal(result.face_tracking_confidence, null);
  assert.equal(result.camera_fps, null);
  assert.equal(result.socket_connected, null);
  const json = JSON.stringify(result);
  for (const text of ["never-export", "landmarks", "embedding", "data:image/"]) assert.equal(json.includes(text), false);
});

test("socket reconnect retrieves the current token without putting it in URLs", () => {
  let token = "first-test-only";
  globalThis.window = { localStorage: { getItem: () => token } };
  const received = [];
  dmsSocketAuth(value => received.push(value)); token = "second-test-only";
  dmsSocketAuth(value => received.push(value)); delete globalThis.window;
  assert.deepEqual(received, [{ token: "first-test-only" }, { token: "second-test-only" }]);
});
