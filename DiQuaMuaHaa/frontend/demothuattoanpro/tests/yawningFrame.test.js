import assert from "node:assert/strict";
import test from "node:test";
import { captureYawningFrame } from "../src/dms/yawningFrame.js";

test("yawing shadow capture uses the existing fresh video and bounds JPEG dimensions", () => {
  const original = globalThis.document;
  const calls = [];
  globalThis.document = { createElement: () => ({
    width: 0, height: 0,
    getContext() { return { drawImage: (...args) => calls.push(args) }; },
    toDataURL(format, quality) {
      assert.equal(format, "image/jpeg");
      assert.equal(quality, 0.82);
      return "data:image/jpeg;base64,test-only";
    },
  }) };
  try {
    const video = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
    assert.equal(captureYawningFrame(video, { face_detected: true, timestamp_ms: 1000 }, 1100),
      "data:image/jpeg;base64,test-only");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].slice(-2), [640, 360]);
    assert.equal(captureYawningFrame(video, { face_detected: true, timestamp_ms: 1000 }, 1200), null);
    assert.equal(captureYawningFrame(video, { face_detected: false, timestamp_ms: 1200 }, 1200), null);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.document = original;
  }
});
