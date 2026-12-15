import test from "node:test";
import assert from "node:assert/strict";
import { createDriverFlow, backendExpiry } from "../src/cockpit/driverFlow.js";
import { captureFreshFrames } from "../src/cockpit/capture.js";

function fixture(enrolled = true) {
  const events = [], authorized = [], calls = [];
  let now = 1000;
  let profile = { has_registered: enrolled, enrollment_status: enrolled ? "active" : "not_registered", enrollment_version: enrolled ? 1 : 0 };
  const ok = data => ({ ok: true, status: 200, data });
  const challenge = { challenge_id: "challenge-test-only", verification_token: "test-only-secret", expires_at: new Date(31000).toISOString(), delivery: "admin_approval_required" };
  const api = {
    profile: async () => ok(profile),
    entryChallenge: async () => { calls.push("entry"); return ok(challenge); },
    entryVerify: async () => { calls.push("verify"); return ok({ recognized: true, verification_grant: "test-only-grant" }); },
    enrollmentChallenge: async operation => { calls.push(operation); return ok(challenge); },
    status: async () => ok({ status: "approved" }),
    register: async () => { calls.push("register"); profile = { has_registered: true, enrollment_status: "active", enrollment_version: 1 }; return ok({}); },
    fallback: async () => { calls.push("fallback"); return ok(challenge); },
    cancel: async () => { calls.push("cancel"); return ok({}); },
    checkIdentity: async () => ok({ is_owner: true }),
  };
  const flow = createDriverFlow({ api, now: () => now, wait: async () => { now += 1000; },
    capture: async () => ["frame-a", "frame-b", "frame-c"],
    onChange: state => events.push(state), onAuthorized: value => authorized.push(value), onUnauthorized() {} });
  return { api, flow, events, authorized, calls, advance: value => { now += value; } };
}

test("first setup waits for real admin approval and registers only once", async () => {
  const f = fixture(false); await f.flow.load();
  assert.equal(f.flow.getState().enrollment, "NOT_ENROLLED");
  await f.flow.enroll();
  assert.equal(f.flow.getState().enrollment, "ENROLLED"); assert.equal(f.authorized.length, 0);
  assert.ok(f.events.some(e => e.step === "PENDING_APPROVAL" && e.challenge.remaining === 30));
  await f.flow.enroll(); assert.equal(f.calls.filter(c => c === "register").length, 1);
  assert.equal(JSON.stringify(f.events).includes("test-only-secret"), false);
});

test("returning driver goes from server profile to entry grant without enroll or Telegram", async () => {
  const f = fixture(); await f.flow.load(); await f.flow.verify();
  assert.deepEqual(f.calls, ["entry", "verify"]); assert.equal(f.authorized.length, 1);
  assert.equal(f.flow.getState().step, "AUTHORIZED");
});

test("unknown driver cannot self-authorize or silently request owner approval", async () => {
  const f = fixture(); f.api.entryVerify = async () => ({ ok: false, status: 409, data: { code: "face_not_recognized" } });
  await f.flow.load(); await f.flow.verify(); assert.equal(f.authorized.length, 0);
  assert.equal(f.calls.includes("fallback"), false); assert.equal(f.flow.getState().step, "UNVERIFIED");
});

test("double click and cancel reject late callbacks and allow a clean retry", async () => {
  const f = fixture(false); await f.flow.load(); let resolve;
  f.api.status = () => new Promise(r => { resolve = r; });
  const pending = f.flow.enroll(); await Promise.resolve(); await Promise.resolve();
  assert.equal(await f.flow.enroll(), false);
  await f.flow.cancel(); resolve({ ok: true, data: { status: "approved" } }); await pending;
  assert.equal(f.calls.includes("register"), false); assert.equal(f.flow.isBusy(), false);
  f.api.status = async () => ({ ok: true, data: { status: "approved" } });
  await f.flow.enroll(); assert.equal(f.flow.getState().step, "DRIVER_READY");
});

test("reject and expiry never enroll and retry uses a new transaction", async () => {
  for (const status of ["rejected", "expired", "revoked"]) {
    const f = fixture(false); await f.flow.load();
    f.api.status = async () => ({ ok: true, data: { status } });
    await f.flow.enroll(); assert.equal(f.flow.getState().step, "ENROLLMENT_FAILED");
    assert.equal(f.calls.includes("register"), false);
  }
  const f = fixture(false); await f.flow.load(); f.advance(40000); await f.flow.enroll();
  assert.equal(f.calls.includes("register"), false);
});

test("explicit protected fallback authorizes a session without claiming face recognition", async () => {
  const f = fixture(); await f.flow.load(); await f.flow.fallback();
  assert.equal(f.authorized[0].recognized, false); assert.equal(f.authorized[0].source, "owner_approval");
});

test("lost enrollment acknowledgement reconciles an active server profile after refresh", async () => {
  const f = fixture(false); await f.flow.load();
  const register = f.api.register;
  f.api.register = async (...args) => { await register(...args); throw Error("response lost"); };
  await f.flow.enroll(); assert.equal(f.flow.getState().enrollment, "ENROLLED");
  const reloaded = fixture(); await reloaded.flow.load(); assert.equal(reloaded.flow.getState().enrollment, "ENROLLED");
});

test("capture requires new frames and rejects a replacement camera stream", async () => {
  let stamp = 0, video = { srcObject: {}, readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0 };
  const frames = await captureFreshFrames({ getVideo: () => video,
    getObservation: () => ({ state: "FACE_DETECTED", timestampMs: stamp }), now: () => stamp,
    wait: async () => { stamp += 150; video.currentTime += 1; }, encode: () => `frame-${stamp}` });
  assert.equal(frames.length, 3);
  await assert.rejects(captureFreshFrames({ getVideo: () => video, getObservation: () => null, now: () => stamp,
    wait: async () => { video = { ...video, srcObject: {} }; } }), { name: "AbortError" });
});

test("capture times out without usable face evidence and expiry parses backend UTC", async () => {
  let stamp = 0;
  const video = { srcObject: {}, readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0 };
  await assert.rejects(captureFreshFrames({ getVideo: () => video, getObservation: () => null, now: () => stamp,
    wait: async () => { stamp += 150; } }), /mẫu mặt mới/);
  assert.equal(backendExpiry("2026-11-26 01:00:00"), Date.parse("2026-11-26T01:00:00Z"));
  assert.equal(backendExpiry("2026-11-26T01:00:00Z"), Date.parse("2026-11-26T01:00:00Z"));
});

test("capture rejects future/invalid evidence instead of accepting clock-mismatched samples", async () => {
  for (const offset of [10000, NaN, Infinity]) {
    let stamp = 0, encoded = 0;
    const video = { srcObject: {}, readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0 };
    await assert.rejects(captureFreshFrames({ getVideo: () => video,
      getObservation: () => ({ state: "FACE_DETECTED", timestampMs: stamp + offset }), now: () => stamp,
      wait: async () => { stamp += 150; video.currentTime++; }, encode: () => { encoded++; return `frame-${stamp}`; } }), /mẫu mặt mới/);
    assert.equal(encoded, 0);
  }
});

test("paused, ended and invalid-time video cannot supply identity samples", async () => {
  for (const state of [{ paused: true }, { ended: true }, { currentTime: NaN }]) {
    const video = { srcObject: {}, readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0, ...state };
    await assert.rejects(captureFreshFrames({ getVideo: () => video }), /Camera chưa sẵn sàng/);
  }
});

test("periodic checkIdentity tolerates one transient 422 quality miss, fails closed on 2nd or immediate impostor (BUG-017)", async () => {
  let lost = 0;
  const f = fixture(true);
  const flow = createDriverFlow({
    api: f.api,
    capture: async () => ["frame-a", "frame-b", "frame-c"],
    onChange() {},
    onAuthorized() {},
    onUnauthorized() {},
    onIdentityLost: () => { lost += 1; },
  });
  await flow.load();
  await flow.verify();

  // First transient 422 (e.g. momentary head turn / hand occlusion) does not drop the session
  f.api.checkIdentity = async () => ({ ok: false, status: 422, data: { error: "face quality low" } });
  assert.equal(await flow.checkIdentity(), true);
  assert.equal(lost, 0);

  // Second consecutive 422 fails closed and pauses the session
  assert.equal(await flow.checkIdentity(), false);
  assert.equal(lost, 1);

  // Explicit impostor mismatch (is_owner: false) locks IMMEDIATELY on the very first check with owner_mismatch code
  await flow.verify();
  f.api.checkIdentity = async () => ({ ok: true, status: 200, data: { is_owner: false } });
  assert.equal(await flow.checkIdentity(), false);
  assert.equal(lost, 2);
  assert.equal(flow.getState().errorCode, "owner_mismatch");

  // Server 500 or network error fails closed IMMEDIATELY (no transient tolerance for non-422 errors, BUG-019)
  await flow.verify();
  f.api.checkIdentity = async () => { throw new Error("network down"); };
  assert.equal(await flow.checkIdentity(), false);
  assert.equal(lost, 3);
});

test("replacing the video element invalidates capture even when its stream is reused", async () => {
  let stamp = 0, video = { srcObject: {}, readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0 };
  await assert.rejects(captureFreshFrames({ getVideo: () => video, getObservation: () => null, now: () => stamp,
    wait: async () => { stamp += 150; video = { ...video }; } }), { name: "AbortError" });
});
