import test from "node:test";
import assert from "node:assert/strict";
import { eyeCropBoxes, captureEyeCrops } from "../src/dms/eyeCrops.js";

function landmarks() {
  const data = new Map();
  for (const [indices, base] of [
    [[33, 160, 158, 133, 153, 144], 0.3],
    [[362, 385, 387, 263, 373, 380], 0.6],
  ]) {
    indices.forEach((index, i) => data.set(index, { index,
      x: base + [0, 0.02, 0.06, 0.1, 0.06, 0.02][i],
      y: 0.4 + [0, -0.02, -0.02, 0, 0.02, 0.02][i] }));
  }
  return [...data.values()];
}

test("bilateral eye boxes are bounded and absent for incomplete FaceMesh", () => {
  const boxes = eyeCropBoxes(landmarks(), 640, 480);
  assert.ok(boxes.left.width >= 16 && boxes.right.height >= 8);
  assert.equal(eyeCropBoxes(landmarks().slice(1), 640, 480).left, null);
  assert.deepEqual(eyeCropBoxes([], 640, 480), { left: null, right: null });
});

test("stale or missing camera observation never captures pixels", () => {
  const video = { readyState: 4, videoWidth: 640, videoHeight: 480 };
  assert.equal(captureEyeCrops(video, { face_detected: true,
    timestamp_ms: 10, landmarks: landmarks() }, 200), null);
  assert.equal(captureEyeCrops(video, { face_detected: false,
    timestamp_ms: 100, landmarks: landmarks() }, 100), null);
});
