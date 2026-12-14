import test from "node:test";
import assert from "node:assert/strict";
import { drawVision } from "../src/dms/visionGeometry.js";
import { GestureController, HAND_ACTIONS, V1_GESTURE_ACTIONS, normalizeHandGestureLabel } from "../src/dms/handControl.js";
import {
  clearCalibrationProfile,
  loadCalibrationProfile,
  saveCalibrationProfile,
} from "../src/cockpit/calibrationWizardState.js";
import { sanitizePreferences, DEFAULT_PREFERENCES } from "../src/cockpit/productPreferences.js";

function makeCanvas() {
  const calls = [];
  return {
    calls,
    ...Object.fromEntries(
      ["clearRect", "beginPath", "closePath", "moveTo", "lineTo", "stroke", "arc", "fill", "strokeRect"].map(
        (name) => [name, (...args) => calls.push([name, ...args])],
      ),
    ),
  };
}

function makeFacePoints() {
  return Array.from({ length: 478 }, (_, i) => ({
    x: 0.3 + (i % 20) / 50,
    y: 0.25 + Math.floor(i / 20) / 50,
    z: 0,
  }));
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("V12 overlays draw face bounding box, toggle hand boxes, and render virtual pointer reticle", () => {
  const ctx = makeCanvas();
  const handPts = Array.from({ length: 21 }, (_, i) => ({ x: 0.2 + i * 0.01, y: 0.3 + (i % 4) * 0.04, z: 0 }));
  const stats = drawVision(ctx, {
    width: 800,
    height: 450,
    videoWidth: 640,
    videoHeight: 480,
    now: 200,
    mode: "full",
    showFaceBox: true,
    showHands: true,
    showHandBoxes: true,
    observation: { state: "FACE_DETECTED", timestampMs: 200, landmarks: makeFacePoints() },
    hands: { state: "HAND_DETECTED", timestampMs: 200, hands: [{ landmarks: handPts }] },
    virtualPointer: { active: true, pointer: { x: 0.5, y: 0.5 }, progress: 0.75, pinchActive: true },
  });
  assert.equal(stats.faceBox, true);
  assert.equal(stats.handBoxes, 1);
  assert.ok(ctx.calls.some((c) => c[0] === "strokeRect"));
  assert.ok(ctx.calls.some((c) => c[0] === "arc" && c[1] === 400 && c[2] === 225));

  const noBoxes = drawVision(makeCanvas(), {
    width: 800,
    height: 450,
    videoWidth: 640,
    videoHeight: 480,
    now: 200,
    mode: "full",
    showFaceBox: false,
    showHands: true,
    showHandBoxes: false,
    observation: { state: "FACE_DETECTED", timestampMs: 200, landmarks: makeFacePoints() },
    hands: { state: "HAND_DETECTED", timestampMs: 200, hands: [{ landmarks: handPts }] },
  });
  assert.equal(noBoxes.faceBox, false);
  assert.equal(noBoxes.handBoxes, 0);
});

test("V12 unified hand gesture contract maps legacy and MediaPipe GestureRecognizer labels", () => {
  assert.equal(V1_GESTURE_ACTIONS.Open_Palm, "open_menu");
  assert.equal(V1_GESTURE_ACTIONS.Closed_Fist, "close_menu");
  assert.equal(HAND_ACTIONS.open, "open_menu");
  assert.equal(normalizeHandGestureLabel("open"), "Open_Palm");
  assert.equal(normalizeHandGestureLabel("no_sign"), "None");
  assert.equal(normalizeHandGestureLabel("Open_Palm"), "Open_Palm");

  const controller = new GestureController();
  const obs = {
    state: "HAND_DETECTED",
    timestampMs: 1000,
    hands: [{ handedness: "Right", landmarks: Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })) }],
  };
  const step1 = controller.update({
    observation: obs,
    classification: { label: "Open_Palm", prob: 0.92, timestampMs: 1000, context: "ctx1" },
    context: "ctx1",
    now: 1000,
    enabled: true,
    menuOpen: false,
  });
  assert.equal(step1.action, null);
  const step2 = controller.update({
    observation: { ...obs, timestampMs: 1700 },
    classification: { label: "Open_Palm", prob: 0.92, timestampMs: 1700, context: "ctx1" },
    context: "ctx1",
    now: 1700,
    enabled: true,
    menuOpen: false,
  });
  assert.equal(step2.action, "open_menu");
  assert.equal(step2.reason, "gesture_confirmed");
});

test("V12 calibration profile persists scalar values only and strips unsafe/biometric fields", () => {
  const storage = makeMemoryStorage();
  const saved = saveCalibrationProfile(
    "Driver_001",
    {
      earBaseline: 0.312345,
      marBaseline: 0.14567,
      neutralYawDeg: -1.256,
      neutralPitchDeg: 2.114,
      neutralRollDeg: 0.512,
      gazeCalibrated: true,
      rawFaceImage: "data:image/jpeg;base64,SHOULD_NOT_STORE",
      biometricEmbedding: [1, 2, 3],
    },
    storage,
  );
  assert.equal(saved, true);
  const loaded = loadCalibrationProfile("Driver_001", storage);
  assert.equal(loaded.earBaseline, 0.3123);
  assert.equal(loaded.neutralYawDeg, -1.26);
  assert.equal(loaded.gazeCalibrated, true);
  assert.equal("rawFaceImage" in loaded, false);
  assert.equal("biometricEmbedding" in loaded, false);
  assert.equal(loadCalibrationProfile("Driver_002", storage), null);
  clearCalibrationProfile("Driver_001", storage);
  assert.equal(loadCalibrationProfile("Driver_001", storage), null);
});

test("V12 preferences sanitize new overlay toggles safely", () => {
  assert.equal(DEFAULT_PREFERENCES.showFaceBox, true);
  assert.equal(DEFAULT_PREFERENCES.showHandBoxes, true);
  assert.equal(DEFAULT_PREFERENCES.showVirtualPointer, true);
  const sanitized = sanitizePreferences({ showFaceBox: false, showHandBoxes: "bad", showVirtualPointer: false });
  assert.equal(sanitized.showFaceBox, false);
  assert.equal(sanitized.showHandBoxes, true);
  assert.equal(sanitized.showVirtualPointer, false);
});
