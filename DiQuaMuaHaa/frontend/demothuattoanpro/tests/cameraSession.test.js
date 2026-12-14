import test from "node:test";
import assert from "node:assert/strict";
import { acquireDmsCameraLease, cameraErrorMessage, createCameraSession } from "../src/utils/cameraSession.js";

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

test("StrictMode remount cannot attach the first mount's late stream", async () => {
  let finishFirst, oldStops = 0;
  const video = { srcObject:null, play:async()=>{} };
  const old = createCameraSession({getUserMedia:()=>new Promise(resolve=>{finishFirst=resolve;}),
    getVideo:()=>video,checkSupport:()=>"",onStatus(){},onError(){}});
  const pending=old.start(); old.dispose();
  const freshStream={getTracks:()=>[]};
  const fresh=createCameraSession({getUserMedia:async()=>freshStream,
    getVideo:()=>video,checkSupport:()=>"",onStatus(){},onError(){}});
  await fresh.start();
  finishFirst({getTracks:()=>[{stop:()=>{oldStops+=1;}}]});
  await pending;
  assert.equal(oldStops,1);
  assert.equal(video.srcObject,freshStream);
  fresh.dispose();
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

test("stop then start queues a fresh request and releases the stale stream", async () => {
  const requests = [];
  const stopped = [];
  const video = { srcObject: null, play: async () => {} };
  const statuses = [];
  const session = createCameraSession({
    getUserMedia: () => new Promise(resolve => requests.push(resolve)),
    getVideo: () => video,
    checkSupport: () => "",
    onStatus: value => statuses.push(value),
    onError: () => {},
  });
  const old = { getTracks: () => [{ stop: () => stopped.push("old") }] };
  const fresh = { getTracks: () => [{ stop: () => stopped.push("fresh") }] };
  const first = session.start();
  session.stop();
  const second = session.start();
  assert.notEqual(first, second);
  assert.equal(requests.length, 1);
  requests[0](old);
  await first;
  await Promise.resolve();
  assert.equal(requests.length, 2);
  assert.equal(video.srcObject, null);
  assert.deepEqual(stopped, ["old"]);
  requests[1](fresh);
  await second;
  assert.equal(video.srcObject, fresh);
  assert.equal(statuses.at(-1), "active");
  session.dispose();
  assert.deepEqual(stopped, ["old", "fresh"]);
});

test("a cancelled permission prompt cannot keep a queued retry loading forever", async () => {
  let expire, calls = 0;
  const firstPermission = new Promise(() => {});
  const stream = { getTracks: () => [] };
  const video = { srcObject:null, play:async()=>{} };
  const session = createCameraSession({ getUserMedia: () => (++calls === 1 ? firstPermission : Promise.resolve(stream)),
    getVideo:()=>video,checkSupport:()=>"",onStatus(){},onError(){},
    setTimer: callback => { expire=callback; }, clearTimer() {} });
  const first=session.start(); session.stop();
  const retry=session.start();
  assert.equal(calls,1);
  expire();
  await first; await retry;
  assert.equal(calls,2);
  assert.equal(video.srcObject,stream);
  session.dispose();
});

test("permission rejection is ignored after disposal", async () => {
  for (const dispose of [false, true]) {
    const item = fixture();
    const first = item.session.start();
    if (dispose) item.session.dispose();
    item.rejectPermission(new Error("denied"));
    await first;
    assert.equal(item.errors.some(message => /không thể mở camera/i.test(message)), !dispose);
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

test("permission timeout settles and retry releases a late stream", async () => {
  let expire, calls = 0, stops = 0;
  const requests = [];
  const statuses = [], video = { srcObject: null };
  const session = createCameraSession({ getUserMedia: () => { calls += 1; return new Promise(r => { requests.push(r); }); },
    getVideo: () => video, checkSupport: () => "", onStatus: s => statuses.push(s), onError() {},
    setTimer: callback => { expire = callback; }, clearTimer() {} });
  const pending = session.start(); expire(); await pending;
  assert.equal(statuses.at(-1), "error");
  const retry = session.start();
  assert.equal(calls, 2);
  requests[0]({ getTracks: () => [{ stop() { stops += 1; } }] });
  await Promise.resolve();
  assert.equal(stops, 1); assert.equal(video.srcObject, null);
  const fresh = { getTracks: () => [] };
  requests[1](fresh); await retry;
  assert.equal(video.srcObject, fresh);
  session.dispose();
});

test("video play rejection releases the stream and allows retry", async () => {
  let calls = 0, stops = 0;
  const video = { srcObject: null, play: () => Promise.reject({ name: "AbortError" }) };
  const errors = [], statuses = [];
  const session = createCameraSession({ getUserMedia: async () => {
    calls += 1; return { getTracks: () => [{ stop: () => { stops += 1; } }] };
  }, getVideo: () => video, checkSupport: () => "", onError: error => errors.push(error), onStatus: value => statuses.push(value) });
  await session.start();
  assert.equal(video.srcObject, null);
  assert.equal(stops, 1);
  assert.equal(statuses.at(-1), "error");
  assert.match(errors.at(-1), /AbortError/);
  video.play = async () => {};
  await session.start();
  assert.equal(calls, 2);
  assert.equal(statuses.at(-1), "active");
  session.dispose();
});

test("replacement video receives the owned stream and old element is cleared", async () => {
  let video = { srcObject: null, play: async () => {} };
  const original = video;
  const acquired = { getTracks: () => [] };
  const session = createCameraSession({ getUserMedia: async () => acquired,
    getVideo: () => video, checkSupport: () => "", onStatus() {}, onError() {} });
  await session.start();
  video = { srcObject: null, play: async () => {} };
  session.syncVideo();
  assert.equal(original.srcObject, null);
  assert.equal(video.srcObject, acquired);
  session.dispose();
  assert.equal(video.srcObject, null);
});

test("two DMS tabs hold one camera lease and the loser can retry after release", async () => {
  const errors = [];
  let calls = 0, held = false;
  const locks = { request(_name, options, callback) {
    assert.equal(options.ifAvailable, true);
    if (held) return Promise.resolve(callback(null));
    held = true;
    return Promise.resolve(callback({})).finally(() => { held = false; });
  } };
  const acquireLease = () => acquireDmsCameraLease(locks);
  const first = createCameraSession({ getUserMedia: async () => { calls += 1; return { getTracks: () => [] }; },
    getVideo: () => ({ srcObject: null }), checkSupport: () => "", onStatus() {}, onError() {}, acquireLease });
  const second = createCameraSession({ getUserMedia: async () => { calls += 1; return { getTracks: () => [] }; },
    getVideo: () => ({ srcObject: null }), checkSupport: () => "", onStatus() {}, onError: error => errors.push(error), acquireLease });
  await first.start(); await second.start();
  assert.equal(calls, 1);
  assert.match(errors.at(-1), /ứng dụng khác/);
  first.dispose();
  await new Promise(resolve => setTimeout(resolve, 0));
  await second.start();
  assert.equal(calls, 2);
  second.dispose();
});

test("a stop while video.play is pending cannot reactivate the camera", async () => {
  let ready, playing;
  const playStarted = new Promise(resolve => { playing = resolve; });
  const statuses = [], video = { srcObject: null, play: () => new Promise(r => { ready = r; }) };
  const session = createCameraSession({ getUserMedia: async () => ({ getTracks: () => [] }),
    getVideo: () => video, checkSupport: () => "", onStatus: s => statuses.push(s), onError() {} });
  video.play = () => { playing(); return new Promise(r => { ready = r; }); };
  const pending = session.start(); await playStarted; session.stop(); ready(); await pending;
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
