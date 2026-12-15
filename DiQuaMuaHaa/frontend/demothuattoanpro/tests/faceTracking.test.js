import test from "node:test";
import assert from "node:assert/strict";
import { assessFaceResult, createFaceMeshSession, createVisionFramePump, createVideoFrameGate, facePresence } from "../src/dms/faceTracking.js";
import { attentionSample } from "../src/dms/attention.js";

function face() {
  const points = Array.from({ length: 478 }, () => ({ x: .5, y: .5, z: 0 }));
  points[33] = { x: .3, y: .4, z: 0 }; points[263] = { x: .7, y: .4, z: 0 };
  points[1] = { x: .5, y: .5, z: 0 }; points[152] = { x: .5, y: .8, z: 0 };
  return points;
}
const video = () => ({ readyState: 2, videoWidth: 640, videoHeight: 480, currentTime: 1 });

test("face presence distinguishes missing, partial, multiple and unreliable evidence", () => {
  assert.equal(assessFaceResult({}).state, "NO_FACE");
  assert.equal(assessFaceResult({ multiFaceLandmarks: [face()] }).state, "FACE_DETECTED");
  assert.equal(assessFaceResult({ multiFaceLandmarks: [face(), face()] }).state, "FACE_UNRELIABLE");
  const withoutIris = assessFaceResult({ multiFaceLandmarks: [face().slice(0, 468)] });
  assert.equal(withoutIris.state, "FACE_DETECTED"); assert.equal(withoutIris.irisAvailable, false);
  assert.equal(assessFaceResult({ multiFaceLandmarks: [face().slice(0, 467)] }).state, "FACE_PARTIAL");
  const invalid = face(); invalid[468].x = NaN;
  assert.equal(assessFaceResult({ multiFaceLandmarks: [invalid] }).reason, "landmarks_invalid");
  const observation = { ...assessFaceResult({ multiFaceLandmarks: [face()] }), timestampMs: 10 };
  assert.equal(facePresence({ cameraActive: true, modelState: "ready", observation, now: 800 }).reason, "landmarks_stale");
  assert.equal(facePresence({ cameraActive: true, cameraReady: false }).state, "CAMERA_UNAVAILABLE");
  assert.equal(facePresence({ cameraActive: true, modelState: "initialization_failed" }).state, "MODEL_UNAVAILABLE");
  assert.equal(attentionSample({ ...observation, state: "FACE_PARTIAL" }, 20, 0).face_detected, false);
});

test("cancelled StrictMode initialization never creates or publishes a graph", async () => {
  let loaded, created = 0;
  const session = createFaceMeshSession({ load: () => new Promise(r => { loaded = r; }),
    create() { created += 1; }, onState() {}, onObservation() {} });
  const init = session.ready(), closed = session.dispose(); loaded(); await init; await closed;
  assert.equal(created, 0);
});

test("one in-flight frame, capture timestamps, duplicate callbacks and reconnect epochs", async () => {
  let callback, sent, finish, clock = 10, closes = 0;
  const observations = [], states = [];
  const session = createFaceMeshSession({ load: async () => {}, now: () => clock,
    create: () => ({ setOptions() {}, onResults(fn) { callback = fn; }, initialize: async () => {},
      send() { sent = true; return new Promise(r => { finish = r; }); }, close() { closes += 1; } }),
    onObservation: o => observations.push(o), onState: s => states.push(s) });
  await session.ready(); const v = video(); const first = session.send(v);
  assert.equal(sent, true); assert.equal(await session.send(v), false);
  clock = 20; callback({ multiFaceLandmarks: [face()] }); callback({ multiFaceLandmarks: [face()] });
  assert.equal(observations.length, 1); assert.equal(observations[0].timestampMs, 10);
  assert.equal(observations[0].latencyMs, 10); finish(); await first;
  assert.equal(await session.send(v), false);
  v.currentTime = 2; const oldFrame = session.send(v); session.reset(); callback({ multiFaceLandmarks: [] });
  finish(); await oldFrame; assert.equal(observations.length, 1);
  await session.dispose(); assert.equal(closes, 1); assert.equal(await session.send(v), false);
  assert.equal(states.at(-1), "ready");
});

test("FaceMesh accepts a newly presented frame when media time has not advanced", async () => {
  let callback, sends = 0, frameCount = 10, clock = 100;
  const observations = [];
  const session = createFaceMeshSession({ load: async () => {}, now: () => clock,
    create: () => ({ setOptions() {}, onResults(fn) { callback = fn; }, initialize: async () => {},
      async send() { sends += 1; callback({ multiFaceLandmarks: [face()] }); }, close() {} }),
    onObservation: result => observations.push(result), onState() {} });
  await session.ready();
  const v = video();
  v.getVideoPlaybackQuality = () => ({ totalVideoFrames: frameCount });
  assert.equal(await session.send(v), true);
  assert.equal(await session.send(v), false);
  frameCount += 1; clock += 33;
  assert.equal(await session.send(v), true);
  assert.equal(sends, 2);
  assert.deepEqual(observations.map(result => result.timestampMs), [100, 133]);
  await session.dispose();
});

test("initialization failure and missing video dimensions never submit a frame", async () => {
  const states = []; let sends = 0;
  const session = createFaceMeshSession({ load: async () => {}, create: () => ({ setOptions() {},
    onResults() {}, initialize: async () => { throw Error("asset failed"); }, send() { sends += 1; }, close() {} }),
    onObservation() {}, onState: s => states.push(s) });
  await session.ready(); assert.equal(states.at(-1), "initialization_failed");
  assert.equal(await session.send({ ...video(), videoWidth: 0 }), false);
  assert.equal(await session.send(video()), false); assert.equal(sends, 0); await session.dispose();
});

test("stop during face inference neither sends Hands nor schedules another RAF", async () => {
  let queued, finish, hands = 0, frames = 0;
  const pump = createVisionFramePump({ getVideo: video,
    sendFace: () => new Promise(r => { finish = r; }), sendHands: () => { hands += 1; },
    requestFrame(fn) { queued = fn; frames += 1; return frames; }, cancelFrame() {} });
  pump.start(); const pending = queued(); pump.stop(); finish(true); await pending;
  assert.equal(hands, 0); assert.equal(frames, 1);
});

test("video frame gate rejects frozen/paused video but accepts stationary objects in new frames", () => {
  const gate = createVideoFrameGate(), v = video();
  assert.equal(gate.take(v), true);
  assert.equal(gate.take(v), false);
  v.currentTime += 1 / 30;
  assert.equal(gate.take(v), true);
  v.paused = true; v.currentTime += 1 / 30;
  assert.equal(gate.take(v), false);
  v.paused = false;
  assert.equal(gate.take(v), true);
  v.currentTime = NaN;
  assert.equal(gate.take(v), false);
  v.currentTime = 2; v.ended = true;
  assert.equal(gate.take(v), false);
});

test("frame identity resets for stream, resolution, context and explicit restart", () => {
  const gate = createVideoFrameGate(), v = video();
  assert.equal(gate.take(v, 'a'), true);
  assert.equal(gate.take(v, 'b'), true);
  assert.equal(gate.take(v, 'b'), false);
  v.srcObject = {};
  assert.equal(gate.take(v, 'b'), true);
  v.videoWidth = 1280;
  assert.equal(gate.take(v, 'b'), true);
  gate.reset();
  assert.equal(gate.take(v, 'b'), true);
});

test("frame counter prevents duplicate presented frames even while the media clock advances", () => {
  const gate = createVideoFrameGate(), v = video(); let count = 10;
  v.getVideoPlaybackQuality = () => ({ totalVideoFrames: count });
  assert.equal(gate.take(v), true);
  v.currentTime += .01;
  assert.equal(gate.take(v), false);
  count++;
  assert.equal(gate.take(v), true);
  v.srcObject = {}; // A new source may restart its counter.
  count = 1;
  assert.equal(gate.take(v), true);
});

test("unavailable or uninitialized playback-quality counters fall back to media time", () => {
  for (const getQuality of [() => ({ totalVideoFrames: 0 }), () => { throw Error('unsupported'); }, () => ({ totalVideoFrames: NaN })]) {
    const gate = createVideoFrameGate(), v = video(); v.getVideoPlaybackQuality = getQuality;
    assert.equal(gate.take(v), true);
    assert.equal(gate.take(v), false);
    v.currentTime += 1 / 30;
    assert.equal(gate.take(v), true);
  }
});

test("Hands stays independent of face results while duplicate video frames are skipped", async () => {
  const v = video(); let queued, faces = 0, hands = 0;
  const pump = createVisionFramePump({ getVideo: () => v,
    sendFace: async () => { faces++; return false; }, sendHands: async () => { hands++; },
    requestFrame(fn) { queued = fn; return 1; }, cancelFrame() {} });
  pump.start(); await queued(); await queued();
  assert.equal(faces, 1); assert.equal(hands, 1);
  v.currentTime += 1 / 30; await queued();
  assert.equal(faces, 2); assert.equal(hands, 2);
  pump.stop();
});

test("Hands capture gate handles a frame boundary crossed while awaiting face inference", async () => {
  const v = video(); let count = 10, queued, faces = 0, hands = 0;
  v.getVideoPlaybackQuality = () => ({ totalVideoFrames: count });
  const pump = createVisionFramePump({ getVideo: () => v,
    sendFace: async () => { if (++faces === 1) count++; return true; }, sendHands: async () => { hands++; },
    requestFrame(fn) { queued = fn; return 1; }, cancelFrame() {} });
  pump.start(); await queued(); await queued();
  assert.equal(faces, 2); assert.equal(hands, 1);
  count++; await queued();
  assert.equal(faces, 3); assert.equal(hands, 2);
  pump.stop();
});

test("restarting a pump cannot revive a suspended callback from its previous generation", async () => {
  let queued, finish, hands = 0, frames = 0;
  const pump = createVisionFramePump({ getVideo: video,
    sendFace: () => new Promise(resolve => { finish = resolve; }), sendHands: () => { hands++; },
    requestFrame(fn) { queued = fn; return ++frames; }, cancelFrame() {} });
  pump.start(); const old = queued(); pump.stop(); pump.start();
  finish(true); await old;
  assert.equal(hands, 0); assert.equal(frames, 2);
  pump.stop();
});
