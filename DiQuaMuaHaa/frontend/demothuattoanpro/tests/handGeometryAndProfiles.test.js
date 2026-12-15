import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyHandGeometry,
  GestureController,
  selectEffectiveHandClassification,
} from "../src/dms/handControl.js";

function makeHandLandmarks(pose) {
  // Wrist at bottom-center (0.5, 0.85), knuckles along y=0.65
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.65, z: 0 }));
  lm[0] = { x: 0.5, y: 0.85, z: 0 };
  // Thumb 1..4
  lm[1] = { x: 0.44, y: 0.78, z: 0 };
  lm[2] = { x: 0.40, y: 0.72, z: 0 };
  lm[3] = { x: 0.37, y: 0.67, z: 0 };
  lm[4] = pose === "pinch" ? { x: 0.43, y: 0.37, z: 0 } : pose === "fist" ? { x: 0.46, y: 0.66, z: 0 } : { x: 0.33, y: 0.62, z: 0 };

  const fingerDefs = [
    { mcp: 5, pip: 6, dip: 7, tip: 8, x: 0.44 },
    { mcp: 9, pip: 10, dip: 11, tip: 12, x: 0.50 },
    { mcp: 13, pip: 14, dip: 15, tip: 16, x: 0.56 },
    { mcp: 17, pip: 18, dip: 19, tip: 20, x: 0.62 },
  ];

  fingerDefs.forEach(({ mcp, pip, dip, tip, x }, idx) => {
    lm[mcp] = { x, y: 0.65, z: 0 };
    const isExtended =
      pose === "open" ||
      (pose === "point" && idx === 0) ||
      (pose === "pinch" && idx === 0);
    if (isExtended) {
      lm[pip] = { x, y: 0.52, z: 0 };
      lm[dip] = { x, y: 0.44, z: 0 };
      lm[tip] = { x, y: 0.36, z: 0 };
    } else {
      // Curled tightly into palm
      lm[pip] = { x, y: 0.58, z: 0 };
      lm[dip] = { x, y: 0.66, z: 0 };
      lm[tip] = { x, y: 0.71, z: 0 };
    }
  });
  return lm;
}

function makeObs(pose, t = 1000, context = "cam-1") {
  return {
    state: "HAND_DETECTED",
    context,
    timestampMs: t,
    hands: [{ handedness: "Right", handednessScore: 0.95, landmarks: makeHandLandmarks(pose) }],
  };
}

test("classifyHandGeometry reliably detects Open_Palm, Pointing_Up, Closed_Fist, and never misclassifies pinch as fist", () => {
  assert.equal(classifyHandGeometry(makeObs("open")).label, "Open_Palm");
  assert.equal(classifyHandGeometry(makeObs("point")).label, "Pointing_Up");
  assert.equal(classifyHandGeometry(makeObs("fist")).label, "Closed_Fist");
  assert.equal(classifyHandGeometry(makeObs("pinch")).label, "Pointing_Up");
});

test("VirtualHandScreen lifecycle: Open_Palm opens, pointing + legacy no_sign stays OPEN, Closed_Fist closes", () => {
  const ctrl = new GestureController();
  let menuOpen = false;

  // 1. Hold Open_Palm -> opens virtual screen even if legacy sklearn returns no_sign
  for (const t of [1000, 1250, 1500, 1700]) {
    const obs = makeObs("open", t);
    const cls = selectEffectiveHandClassification({
      observation: obs,
      apiClassification: { label: "no_sign", prob: 0.9, timestampMs: t, context: "cam-1" },
      menuOpen,
      now: t,
    });
    const res = ctrl.update({ observation: obs, classification: cls, context: "cam-1", now: t, enabled: true, menuOpen });
    if (res.action === "open_menu") menuOpen = true;
  }
  assert.equal(menuOpen, true);

  // 2. While menu is open, user points & pinches while legacy sklearn emits `no_sign` -> MUST NOT close panel!
  for (const t of [3500, 3800, 4100, 4400, 4700]) {
    const obs = makeObs(t % 600 === 0 ? "pinch" : "point", t);
    const cls = selectEffectiveHandClassification({
      observation: obs,
      apiClassification: { label: "no_sign", prob: 0.95, timestampMs: t, context: "cam-1" },
      menuOpen,
      now: t,
    });
    const res = ctrl.update({ observation: obs, classification: cls, context: "cam-1", now: t, enabled: true, menuOpen });
    assert.notEqual(res.action, "close_menu");
  }
  assert.equal(menuOpen, true);

  // 3. Explicit Closed_Fist held >= 600ms closes panel cleanly
  let closed = false;
  for (const t of [5500, 5750, 6000, 6200]) {
    const obs = makeObs("fist", t);
    const cls = selectEffectiveHandClassification({
      observation: obs,
      apiClassification: { label: "no_sign", prob: 0.9, timestampMs: t, context: "cam-1" },
      menuOpen,
      now: t,
    });
    const res = ctrl.update({ observation: obs, classification: cls, context: "cam-1", now: t, enabled: true, menuOpen });
    if (res.action === "close_menu") {
      closed = true;
      menuOpen = false;
    }
  }
  assert.equal(closed, true);
  assert.equal(menuOpen, false);
});
