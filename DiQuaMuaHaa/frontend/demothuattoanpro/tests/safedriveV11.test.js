import test from "node:test";
import assert from "node:assert/strict";
import { CALIBRATION_STEPS, evaluateCalibrationQuality } from "../src/cockpit/calibrationWizardState.js";
import { HAND_GESTURE_MAP, PANEL_DESTINATIONS, VirtualHandController } from "../src/dms/virtualHand.js";

test("calibration wizard blocks unsafe drowsy/distracted states and validates quality gates", () => {
  assert.equal(CALIBRATION_STEPS.length, 5);
  const blocked = evaluateCalibrationQuality("neutral_pose", {
    cameraOn: true,
    faceState: { state: "FACE_DETECTED" },
    attention: { attention_state: "DROWSY", direction: "FORWARD", head_pose: { reason: "ok", confidence: 0.9, yaw: 0, pitch: 0 } },
  });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.pass, false);

  const posePass = evaluateCalibrationQuality("neutral_pose", {
    cameraOn: true,
    faceState: { state: "FACE_DETECTED" },
    attention: { attention_state: "NORMAL", direction: "FORWARD", head_pose: { reason: "ok", confidence: 0.9, yaw: 3, pitch: -2 } },
  });
  assert.equal(posePass.pass, true);

  const eyeFail = evaluateCalibrationQuality("natural_eyes", {
    cameraOn: true,
    faceState: { state: "FACE_DETECTED" },
    attention: { attention_state: "NORMAL", eye_state: "OPEN", ear: { average: 0.3 }, eye_calibration_quality: "INVALID_VARIANCE" },
  });
  assert.equal(eyeFail.pass, false);

  const optionalGazeOff = evaluateCalibrationQuality("gaze_reference", {
    cameraOn: true,
    faceState: { state: "FACE_DETECTED" },
    attention: { attention_state: "NORMAL" },
    l2csGaze: { settings: { enabled: false }, valid: false },
  });
  assert.equal(optionalGazeOff.pass, true);
});

test("virtual hand controller exposes swipe detection, gesture map, and cockpit panel destinations", () => {
  assert.equal(HAND_GESTURE_MAP.Open_Palm, "OPEN_PANEL");
  assert.equal(HAND_GESTURE_MAP.Closed_Fist, "CLOSE_PANEL");
  assert.ok(PANEL_DESTINATIONS.some((d) => d.id === "calibration"));
  assert.ok(PANEL_DESTINATIONS.some((d) => d.id === "simulation"));

  const makeObs = (t, indexX) => {
    const pts = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    pts[5] = { x: 0.4, y: 0.6, z: 0 };
    pts[17] = { x: 0.6, y: 0.6, z: 0 };
    pts[8] = { x: indexX, y: 0.5, z: 0 };
    pts[4] = { x: Math.max(0, indexX - 0.15), y: 0.5, z: 0 };
    return { state: "HAND_DETECTED", context: "ctx", timestampMs: t, hands: [{ landmarks: pts, handedness: "Right" }] };
  };

  // Selfie mirror: indexX decreases 0.85 -> 0.25 => pointer.x increases 0.15 -> 0.75 => SWIPE_RIGHT
  const ctrl = new VirtualHandController();
  const swipes = [];
  for (const [t, x] of [[100, 0.85], [200, 0.65], [300, 0.45], [400, 0.25]]) {
    const out = ctrl.update({ observation: makeObs(t, x), context: "ctx", now: t, enabled: true, open: true });
    if (out.swipe) swipes.push(out.swipe);
  }
  assert.deepEqual(swipes, ["SWIPE_RIGHT"]);
});
