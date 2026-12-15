import test from "node:test";
import { setImmediate } from "node:timers";
import assert from "node:assert/strict";
import { cockpitLifecycle, attentionPresentation } from "../src/cockpit/cockpitState.js";
import { validateDmsSession, saveDmsAuthSession, getDmsAuthToken, getStoredDmsDriver } from "../src/utils/authApi.js";
import { requestIdentityJson } from "../src/utils/identityEnrollmentApi.js";
import { createAlertOutbox } from "../src/dms/alertOutbox.js";
import { endDrivingSession, syncDrivingAlertCount } from "../src/utils/drivingSessionApi.js";
import { createSessionAlertTracker } from "../src/dms/sessionAlerts.js";
import { normalizeSession, sessionsCsv } from "../src/cockpit/sessionReport.js";

test("monitoring needs actual session id; pause, error and end never retain monitoring status", () => {
  assert.equal(cockpitLifecycle("active", {}, null), "AUTHORIZED");
  assert.equal(cockpitLifecycle("active", {}, 1), "MONITORING");
  assert.equal(cockpitLifecycle("locked", {}, 1), "SESSION_PAUSED");
  assert.equal(cockpitLifecycle("error", {}, 1), "ERROR");
  assert.equal(cockpitLifecycle("idle", { step: "SESSION_ENDED" }, null), "SESSION_ENDED");
  assert.equal(cockpitLifecycle("auth", { step: "VERIFYING" }, null), "VERIFYING");
});

test("unknown observation never becomes a normal driver indication", () => {
  assert.equal(attentionPresentation({ attention_state: "UNKNOWN" }, { status: "MODEL_UNAVAILABLE" }, true).level, "unknown");
  assert.equal(attentionPresentation({ attention_state: "NORMAL" }, {}, false).level, "unknown");
  assert.equal(attentionPresentation({ attention_state: "DROWSY" }, {}, true).level, "warning");
  assert.equal(attentionPresentation({ attention_state: "HIGH_RISK" }, {}, true).level, "critical");
});

test("late session validation cannot restore a previous driver's token", async () => {
  const savedFetch = globalThis.fetch, values = new Map();
  globalThis.window = { localStorage: { getItem: key => values.get(key), setItem: (key,v) => values.set(key,v), removeItem: key => values.delete(key) } };
  let complete;
  globalThis.fetch = () => new Promise(resolve => { complete = resolve; });
  try {
    saveDmsAuthSession("test-old-token", "driver-a");
    const pending = validateDmsSession("");
    saveDmsAuthSession("test-new-token", "driver-b");
    complete({ ok: true, status: 200, json: async () => ({ role: "driver", driver_id: "driver-a" }) });
    await pending;
    assert.equal(getDmsAuthToken(), "test-new-token"); assert.equal(getStoredDmsDriver(), "driver-b");
  } finally { globalThis.fetch = savedFetch; delete globalThis.window; }
});

test("identity timeout includes a response body that stalls after HTTP headers", async () => {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => ({ ok: true, status: 200,
    json: () => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true })) });
  try { await assert.rejects(requestIdentityJson("https://test.invalid", {}, { timeoutMs: 8 }), error => error.code === "request_timeout"); }
  finally { globalThis.fetch = savedFetch; }
});

test("session end sends pending and in-flight totals without mixing another session", async () => {
  const savedFetch = globalThis.fetch;
  let finishSend, captured;
  const outbox = createAlertOutbox({ send: () => new Promise(resolve => { finishSend = resolve; }) });
  try {
    outbox.enqueue(12, "drowsy"); outbox.enqueue(12, "drowsy");
    outbox.enqueue(12, "phone"); outbox.enqueue(13, "phone");
    globalThis.fetch = async (_url, init) => {
      captured = init;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    await endDrivingSession("https://test.invalid", 12, outbox.sessionTotals(12));
    assert.equal(captured.keepalive, true);
    assert.deepEqual(JSON.parse(captured.body), { session_id: 12,
      final_counts: { phone: 1, smoking: 0, drowsy: 2, yawning: 0, distraction: 0, high_risk: 0 } });
    assert.equal(outbox.pendingCount(), 3);
  } finally {
    outbox.dispose(); finishSend?.({ ok: true }); globalThis.fetch = savedFetch;
  }
});

test("session alert tracking preserves independent onsets and UNKNOWN does not split HIGH_RISK", () => {
  const observe = createSessionAlertTracker();
  assert.deepEqual(observe(null, "HIGH_RISK", { drowsy: true }), []);
  assert.deepEqual(observe(17, "HIGH_RISK", { drowsy: true }), []);
  assert.deepEqual(observe(17, "NORMAL", { drowsy: false }), []);
  assert.deepEqual(observe(17, "HIGH_RISK", { drowsy: true }), ["drowsy", "high_risk"]);
  assert.deepEqual(observe(17, "UNKNOWN", { drowsy: true }), []);
  assert.deepEqual(observe(17, "HIGH_RISK", { drowsy: true }), []);
  assert.deepEqual(observe(17, "DROWSY", { drowsy: true }), []);
  assert.deepEqual(observe(17, "HIGH_RISK", { drowsy: true }), ["high_risk"]);
  assert.deepEqual(observe(null, "HIGH_RISK", { drowsy: true }), []);
  assert.deepEqual(observe(18, "HIGH_RISK", { drowsy: true }), []);
});

test("transient UNKNOWN observation does not split an active distraction or drowsy episode into duplicates (BUG-018)", () => {
  const observe = createSessionAlertTracker();
  assert.deepEqual(observe(24, "NORMAL", { distraction: false, drowsy: false }), []);
  assert.deepEqual(observe(24, "DISTRACTED", { distraction: true, drowsy: false }), ["distraction"]);
  // Transient UNKNOWN frame where UI clears distractionActive to false must not re-arm rising edge
  assert.deepEqual(observe(24, "UNKNOWN", { distraction: false, drowsy: false }), []);
  assert.deepEqual(observe(24, "DISTRACTED", { distraction: true, drowsy: false }), []);
  // Genuine NORMAL recovery clears the episode, so a later distraction counts as a new onset
  assert.deepEqual(observe(24, "NORMAL", { distraction: false, drowsy: false }), []);
  assert.deepEqual(observe(24, "DISTRACTED", { distraction: true, drowsy: false }), ["distraction"]);
});

test("HIGH_RISK retries the same target after response loss and flows into close totals and CSV", async () => {
  const originalFetch = globalThis.fetch;
  let retry;
  let persisted = 0;
  const targets = [];
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const ack = [];
  const outbox = createAlertOutbox({
    send: (sid, type, total, signal) => syncDrivingAlertCount("https://dms.test", sid, type, total, signal),
    schedule: callback => { retry = callback; return 1; },
    cancel: () => {},
    onAck: (_, type, total) => ack.push([type, total]),
  });
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.session_id, 17);
    if (url.endsWith("/alert")) {
      assert.equal(body.alert_type, "high_risk");
      targets.push(body.target_count);
      persisted = Math.max(persisted, body.target_count);
      if (targets.length === 1) throw new TypeError("Response lost after commit");
    } else {
      assert.ok(url.endsWith("/end"));
      assert.equal(body.final_counts.high_risk, 2);
      persisted = Math.max(persisted, body.final_counts.high_risk);
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, count: persisted }) };
  };
  try {
    const observe = createSessionAlertTracker();
    const feed = state => {
      for (const type of observe(17, state, {})) assert.equal(outbox.enqueue(17, type), true);
    };
    feed("NORMAL");
    feed("HIGH_RISK");
    await flush();
    assert.equal(outbox.pendingCount(), 1);
    feed("UNKNOWN");
    feed("HIGH_RISK");
    assert.deepEqual(targets, [1]);
    retry();
    await flush();
    assert.deepEqual(targets, [1, 1]);
    assert.deepEqual(ack, [["high_risk", 1]]);
    assert.equal(outbox.pendingCount(), 0);
    feed("NORMAL");
    feed("HIGH_RISK");
    await flush();
    assert.deepEqual(targets, [1, 1, 2]);
    await endDrivingSession("https://dms.test", 17, outbox.sessionTotals(17));
    const report = normalizeSession({ session_id: 17, alerts: { high_risk: persisted } });
    const [header, row] = sessionsCsv([report]).split("\r\n");
    assert.equal(row.split(",")[header.split(",").indexOf('"high_risk"')], '"2"');
  } finally {
    outbox.dispose();
    globalThis.fetch = originalFetch;
  }
});
