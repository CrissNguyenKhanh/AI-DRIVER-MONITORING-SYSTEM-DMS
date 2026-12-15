import test from "node:test";
import assert from "node:assert/strict";
import { createSessionCloseQueue } from "../src/dms/sessionCloseQueue.js";

function createStorage() {
  const records = new Map();
  return {
    get length() { return records.size; },
    key: index => [...records.keys()][index] ?? null,
    getItem: key => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: key => records.delete(key),
  };
}

function harness(storage, overrides = {}) {
  let status;
  const timers = new Map();
  const queue = createSessionCloseQueue({
    apiBase: "/api", driverId: "driver-a", storage, canSend: () => true,
    onChange: latest => { status = latest; },
    schedule: (callback, delay) => { const key = Symbol(); timers.set(key, { callback, delay }); return key; },
    cancel: key => timers.delete(key),
    random: () => 0,
    ...overrides,
  });
  return { queue, timers, state: () => status };
}

test("close snapshot is persisted before network I/O and survives a lost response and reload", async () => {
  const storage = createStorage();
  const expected = { sessionId: 17, elapsedMs: 3400, finalCounts: { high_risk: 2 } };
  const attempts = [];
  const first = harness(storage, { send: intent => {
    assert.equal(storage.length, 1);
    assert.deepEqual(JSON.parse(storage.getItem(storage.key(0))), expected);
    attempts.push(intent);
    throw new TypeError("Disconnected after commit");
  } });
  const counts = { high_risk: 2, unknown_field: "not saved" };
  await first.queue.enqueue(17, 3400, counts);
  counts.high_risk = 99;
  assert.equal(first.state().pending, 1);
  assert.equal(first.state().memoryOnly, 0);
  assert.equal(first.state().revision, 0);
  first.queue.dispose();

  const recovered = harness(storage, { send: async intent => {
    attempts.push(intent);
    return { ok: true, data: { ok: true, session_id: 17, already_ended: true } };
  } });
  await recovered.queue.retry();
  assert.deepEqual(attempts, [expected, expected]);
  assert.equal(storage.length, 0);
  assert.equal(recovered.state().revision, 1);
  assert.equal(recovered.state().pending, 0);
});

test("pending closes are scoped to the matching driver and API and can wait for fresh authorization", async () => {
  const storage = createStorage();
  let authorized = false;
  const sent = [];
  const send = async intent => { sent.push(intent.sessionId); return { ok: true, data: { ok: true } }; };
  const owner = harness(storage, { canSend: () => authorized, send });
  await owner.queue.enqueue(17, 1000, {});
  assert.equal(owner.state().needsSignIn, true);
  await harness(storage, { driverId: "driver-b", send }).queue.retry();
  await harness(storage, { apiBase: "https://other.test", send }).queue.retry();
  assert.deepEqual(sent, []);
  authorized = true;
  await owner.queue.retry();
  assert.deepEqual(sent, [17]);
});

test("each session occupies its own record and a rejected close cannot block other sessions", async () => {
  const storage = createStorage();
  const sent = [];
  const a = harness(storage, { canSend: () => false, send: () => assert.fail("Signed out") });
  const b = harness(storage, { canSend: () => false, send: () => assert.fail("Signed out") });
  await a.queue.enqueue(21, 1000, { drowsy: 1 });
  await b.queue.enqueue(22, 2000, { phone: 2 });
  assert.equal(storage.length, 2);
  const replay = harness(storage, { send: async ({ sessionId }) => {
    sent.push(sessionId);
    if (sessionId === 21) return { ok: false, status: 403 };
    return { ok: true, data: { ok: true, session_id: 22 } };
  } });
  await replay.queue.retry();
  assert.deepEqual(sent, [21, 22]);
  assert.equal(storage.length, 1);
  assert.equal(replay.state().pending, 1);
  assert.equal(replay.state().rejected, 1);
  assert.equal(replay.timers.size, 0);
});

test("a missing or mismatched acknowledgement is retried using bounded backoff", async () => {
  const storage = createStorage();
  const received = [];
  const harnessed = harness(storage, { send: async intent => {
    received.push(intent);
    if (received.length === 1) return { ok: true, data: {} };
    if (received.length === 2) return { ok: true, data: { ok: true, session_id: 999 } };
    return { ok: false, status: 503 };
  } });
  await harnessed.queue.enqueue(27, 1120, {});
  assert.equal(harnessed.state().pending, 1);
  assert.equal([...harnessed.timers.values()][0].delay, 1500);
  await harnessed.queue.retry();
  assert.equal([...harnessed.timers.values()][0].delay, 3000);
  assert.equal(storage.length, 1);
  await harnessed.queue.retry();
  assert.equal([...harnessed.timers.values()][0].delay, 6000);
  assert.deepEqual(received, [received[0], received[0], received[0]]);
  harnessed.queue.dispose();
  assert.equal(harnessed.timers.size, 0);
});

test("401 preserves the intent and a late open can be queued even after the old page is disposed", async () => {
  const storage = createStorage();
  const writes = [];
  const old = harness(storage, {
    send: async intent => { writes.push(intent); return { ok: false, status: 401 }; },
  });
  await old.queue.enqueue(31, 3200, {});
  assert.equal(old.state().needsSignIn, true);
  assert.equal(old.timers.size, 0);
  await old.queue.retry();
  assert.equal(writes.length, 1);
  old.queue.dispose();
  await old.queue.enqueue(32, 0, {});
  assert.equal(storage.length, 2);
  assert.equal(writes.length, 1);
});

test("storage failure is marked as tab-only while the request remains queued", async () => {
  const storage = createStorage();
  storage.setItem = () => { throw new DOMException("Storage disabled", "QuotaExceededError"); };
  const { queue, state, timers } = harness(storage, { send: async () => ({ ok: false, status: 503 }) });
  await queue.enqueue(41, 1200, {});
  assert.equal(state().memoryOnly, 1);
  assert.equal(state().pending, 1);
  assert.equal(timers.size, 1);
  queue.dispose();
});
