import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  clearCalibrationProfile,
  loadCalibrationProfile,
  saveCalibrationProfile,
} from "../src/cockpit/calibrationWizardState.js";
import { headPresentation } from "../src/dms/headPresentation.js";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("V13 calibration profile is strictly isolated by both driverId and sessionId", () => {
  const storage = makeMemoryStorage();
  assert.equal(
    saveCalibrationProfile("Driver_001", { earBaseline: 0.31, neutralYawDeg: 1.2 }, storage, "sess-A"),
    true,
  );
  // Exact driver + session succeeds
  const loadedA = loadCalibrationProfile("Driver_001", storage, "sess-A");
  assert.equal(loadedA.earBaseline, 0.31);
  assert.equal(loadedA.sessionId, "sess-A");

  // Same driver but DIFFERENT session MUST NOT reuse stale calibration
  assert.equal(loadCalibrationProfile("Driver_001", storage, "sess-B"), null);

  // Different driver with SAME session MUST NOT load another driver's profile
  assert.equal(loadCalibrationProfile("Driver_002", storage, "sess-A"), null);

  // Clearing session A leaves nothing behind
  clearCalibrationProfile("Driver_001", storage, "sess-A");
  assert.equal(loadCalibrationProfile("Driver_001", storage, "sess-A"), null);
});

test("V13 3D Head presentation rejects stale observation and reports NO FACE when missing", () => {
  const missing = headPresentation({
    observation: { state: "NO_FACE", timestampMs: 1000, landmarks: [] },
    metrics: { direction: "FORWARD", eye_state: "OPEN", head_pose: { yaw: 5, pitch: 2, roll: 0, reason: "ok", confidence: 0.9 } },
    gaze: null,
    now: 1100,
  });
  assert.equal(missing.face, false);
  assert.equal(missing.valid, false);
  assert.equal(missing.state, "NO FACE");

  const stale = headPresentation({
    observation: { state: "FACE_DETECTED", timestampMs: 1000, landmarks: [{ x: 0.5, y: 0.5, z: 0 }] },
    metrics: { direction: "FORWARD", eye_state: "OPEN", head_pose: { yaw: 12, pitch: -4, roll: 1, reason: "ok", confidence: 0.9 } },
    gaze: null,
    now: 2500, // 1500ms stale (> 750ms)
  });
  assert.equal(stale.valid, false);
});

test("V14 AI Engineering Test Center exposes live auto-probe, no-raw-storage guard, and reason codes", () => {
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/cockpit/AIEngineeringTestCenter.jsx"),
    "utf8",
  );
  assert.match(src, /aitc-run-all-live/);
  assert.match(src, /aitc-live-auto-toggle/);
  assert.match(src, /RAW WEBCAM STORAGE: OFF/);
  assert.match(src, /Last Inference/);
  assert.match(src, /Reason Codes/);
});

test("V14 VirtualHandScreen explicitly labels Maps, Music, and Phone controls as Demo", () => {
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/cockpit/VirtualHandScreen.jsx"),
    "utf8",
  );
  assert.match(src, /Bản đồ \(Demo\)/);
  assert.match(src, /Nhạc \(Demo\)/);
  assert.match(src, /Điện thoại \(Demo\)/);
  assert.match(src, /PARKED DEMO \/ SIMULATION ONLY/);
});
