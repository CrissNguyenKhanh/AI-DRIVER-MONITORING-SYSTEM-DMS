import test from "node:test";
import assert from "node:assert/strict";
import { cameraErrorMessage, createCameraSession } from "../src/utils/cameraSession.js";

function fixture() {
  let resolvePermission;
  let rejectPermission;
  let calls = 0;
  let stops = 0;
  const permission = new Promise((resolve, reject) => {
    resolvePermission = resolve;
    rejectPermission = reject;
  });
  const stream = {
    getTracks: () => [{ stop: () => { stops += 1; } }],
  };
  const video = { srcObject: null };
  const statuses = [];
  const errors = [];
  const session = createCameraSession({
    getUserMedia: () => {
      calls += 1;
      return permission;
    },
    getVideo: () => video,
    checkSupport: () => "",
    onStatus: (value) => statuses.push(value),
    onError: (value) => errors.push(value),
  });
  return {
    session,
    video,
    stream,
    statuses,
    errors,
    resolvePermission,
    rejectPermission,
    calls: () => calls,
    stops: () => stops,
  };
}

test("duplicate starts share one pending request and active stream", async () => {
  const item = fixture();
  const first = item.session.start();
  assert.equal(item.session.start(), first);
  item.resolvePermission(item.stream);
  await first;
  await item.session.start();
  assert.equal(item.calls(), 1);
  assert.equal(item.video.srcObject, item.stream);
  item.session.stop();
  assert.equal(item.stops(), 1);
  assert.equal(item.video.srcObject, null);
});

test("late permission after unmount releases tracks without state updates", async () => {
  const item = fixture();
  const first = item.session.start();
  item.session.dispose();
  const before = [...item.statuses];
  item.resolvePermission(item.stream);
  await first;
  assert.equal(item.stops(), 1);
  assert.equal(item.video.srcObject, null);
  assert.deepEqual(item.statuses, before);
});

test("stop during permission prompt releases the eventual stream", async () => {
  const item = fixture();
  const first = item.session.start();
  item.session.stop();
  item.resolvePermission(item.stream);
  await first;
  assert.equal(item.stops(), 1);
  assert.equal(item.statuses.at(-1), "idle");
});

test("stop and restart while pending never duplicates camera access", async () => {
  const item = fixture();
  const first = item.session.start();
  item.session.stop();
  item.session.start();
  item.resolvePermission(item.stream);
  await first;
  assert.equal(item.calls(), 1);
  assert.equal(item.video.srcObject, item.stream);
  item.session.dispose();
  assert.equal(item.stops(), 1);
});

test("permission rejection is ignored after disposal", async () => {
  for (const dispose of [false, true]) {
    const item = fixture();
    const first = item.session.start();
    if (dispose) item.session.dispose();
    item.rejectPermission(new Error("denied"));
    await first;
    assert.equal(item.errors.includes("denied"), !dispose);
    assert.notEqual(item.statuses.at(-1), "active");
  }
});

test("custom constraints and ready status are forwarded", async () => {
  let received;
  const statuses = [];
  const stream = { getTracks: () => [] };
  const session = createCameraSession({
    getUserMedia: async (constraints) => {
      received = constraints;
      return stream;
    },
    getVideo: () => ({ srcObject: null }),
    checkSupport: () => "",
    onStatus: (value) => statuses.push(value),
    onError: () => {},
    constraints: { video: { width: 640 }, audio: false },
    activeStatus: "auth",
  });
  await session.start();
  assert.deepEqual(received, { video: { width: 640 }, audio: false });
  assert.equal(statuses.at(-1), "auth");
  session.dispose();
});

test("permission and device failures have actionable messages", () => {
  assert.match(cameraErrorMessage({ name: "NotAllowedError" }), /từ chối/i);
  assert.match(cameraErrorMessage({ name: "NotFoundError" }), /không tìm thấy camera/i);
  assert.match(cameraErrorMessage({ name: "NotReadableError" }), /ứng dụng khác/i);
});

test("unexpected camera disconnect clears video and reports retryable error", async () => {
  let ended;
  let stops = 0;
  const track = {
    addEventListener: (name, callback) => {
      if (name === "ended") ended = callback;
    },
    stop: () => { stops += 1; },
  };
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  };
  const video = { srcObject: null };
  const statuses = [];
  const errors = [];
  const session = createCameraSession({
    getUserMedia: async () => stream,
    getVideo: () => video,
    checkSupport: () => "",
    onStatus: (value) => statuses.push(value),
    onError: (value) => errors.push(value),
  });
  await session.start();
  assert.equal(video.srcObject, stream);
  ended();
  assert.equal(video.srcObject, null);
  assert.equal(statuses.at(-1), "error");
  assert.match(errors.at(-1), /bị ngắt/i);
  session.dispose();
  assert.equal(stops, 1);
});

test("camera loss releases every track and an old ended callback cannot end a replacement", async () => {
  let oldEnded, calls = 0, stops = 0;
  const old = { getTracks: () => [{ stop() { stops += 1; } }, { stop() { stops += 1; } }],
    getVideoTracks: () => [{ addEventListener(_name, callback) { oldEnded = callback; } }] };
  const replacement = { getTracks: () => [], getVideoTracks: () => [] };
  const video = { srcObject: null, play: async () => {} };
  const session = createCameraSession({ getUserMedia: async () => (++calls === 1 ? old : replacement),
    getVideo: () => video, checkSupport: () => "", onStatus() {}, onError() {} });
  await session.start(); oldEnded();
  assert.equal(stops, 2);
  await session.start(); oldEnded();
  assert.equal(video.srcObject, replacement);
  session.dispose();
});

test("camera permission deadline rejects late acquisition without opening a second request", async () => {
  let expire, resolve, calls = 0, stops = 0;
  const statuses = [], video = { srcObject: null };
  const session = createCameraSession({ getUserMedia: () => { calls += 1; return new Promise(r => { resolve = r; }); },
    getVideo: () => video, checkSupport: () => "", onStatus: s => statuses.push(s), onError() {},
    setTimer: callback => { expire = callback; }, clearTimer() {} });
  const pending = session.start(); expire();
  assert.equal(statuses.at(-1), "error");
  session.start();
  resolve({ getTracks: () => [{ stop() { stops += 1; } }] });
  await pending;
  assert.equal(calls, 1); assert.equal(stops, 1); assert.equal(video.srcObject, null);
  session.dispose();
});

test("a stop while video.play is pending cannot reactivate the camera", async () => {
  let ready;
  const statuses = [], video = { srcObject: null, play: () => new Promise(r => { ready = r; }) };
  const session = createCameraSession({ getUserMedia: async () => ({ getTracks: () => [] }),
    getVideo: () => video, checkSupport: () => "", onStatus: s => statuses.push(s), onError() {} });
  const pending = session.start(); await Promise.resolve(); session.stop(); ready(); await pending;
  assert.equal(statuses.at(-1), "idle"); assert.equal(video.srcObject, null);
});

test("playback timeout releases tracks and permits a new camera request", async () => {
  let expire, calls = 0, stops = 0;
  const statuses = [], video = { srcObject: null, play: () => new Promise(() => {}) };
  const session = createCameraSession({
    getUserMedia: async () => { calls += 1; return { getTracks: () => [{ stop() { stops += 1; } }] }; },
    getVideo: () => video, checkSupport: () => "", onStatus: s => statuses.push(s), onError() {},
    setTimer: callback => { expire = callback; return 1; }, clearTimer() {},
  });
  const first = session.start(); await Promise.resolve(); expire(); await first;
  assert.equal(stops, 1); assert.equal(video.srcObject, null); assert.equal(statuses.at(-1), "error");
  video.play = async () => {};
  await session.start(); assert.equal(calls, 2); assert.equal(statuses.at(-1), "active"); session.dispose();
});

test("a synchronous camera adapter failure can be retried", async () => {
  let calls = 0;
  const statuses = [], video = { srcObject: null, play: async () => {} };
  const session = createCameraSession({ getUserMedia: () => {
    if (++calls === 1) throw new Error("adapter failure");
    return Promise.resolve({ getTracks: () => [] });
  }, getVideo: () => video, checkSupport: () => "", onStatus: s => statuses.push(s), onError() {} });
  await session.start(); assert.equal(statuses.at(-1), "error");
  await session.start(); assert.equal(calls, 2); assert.equal(statuses.at(-1), "active"); session.dispose();
});
