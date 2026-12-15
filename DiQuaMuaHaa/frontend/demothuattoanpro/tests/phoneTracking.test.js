import test from "node:test";
import assert from "node:assert/strict";
import { PhoneTracker, normalizedPhoneBox, isCurrentPhoneResult } from "../src/dms/phoneTracking.js";

const detected = (overrides = {}) => ({ available: true, status: "PHONE_DETECTED",
  boxes: [{ label: "phone", x: 0.5, y: 0.5, w: 0.2, h: 0.3, prob: 0.8, ...overrides }] });

test("late/missing frame IDs or a previous camera epoch cannot update phone state", () => {
  const expected = { frameId: 12, streamId: "new-camera" };
  assert.equal(isCurrentPhoneResult({ frame_id: 12, stream_id: "new-camera" }, expected), true);
  for (const data of [{ frame_id: 11, stream_id: "new-camera" },
    { frame_id: 12, stream_id: "old-camera" }, { stream_id: "new-camera" }]) {
    assert.equal(isCurrentPhoneResult(data, expected), false);
  }
});

test("stationary phones are confirmed, including small and near-camera boxes", () => {
  for (const geometry of [{}, { w: 0.005, h: 0.01 }, { w: 0.98, h: 0.98 }]) {
    const tracker = new PhoneTracker();
    assert.equal(tracker.update(detected(geometry), 0).status, "TRACKING");
    tracker.update(detected(geometry), 125);
    assert.equal(tracker.update(detected(geometry), 250).active, true);
  }
});

test("browser does not contradict a configured backend confidence decision", () => {
  const tracker = new PhoneTracker({ stableFrames: 1 });
  assert.equal(tracker.update(detected({ prob: 0.35 }), 0).active, true);
});

test("missing/failed models never become a negative and reset tracking", () => {
  const tracker = new PhoneTracker({ stableFrames: 1 });
  tracker.update(detected(), 0);
  for (const input of [undefined, {}, { available: false, status: "MODEL_UNAVAILABLE" }]) {
    const result = tracker.update(input, 125);
    assert.equal(result.active, false);
    assert.equal(result.available, false);
    assert.notEqual(result.status, "NO_PHONE");
  }
});

test("an inference outage breaks the confirmation streak", () => {
  const tracker = new PhoneTracker();
  tracker.update(detected(), 0);
  tracker.update(detected(), 125);
  assert.equal(tracker.update(detected(), 3000).active, false);
  tracker.update(detected(), 3125);
  assert.equal(tracker.update(detected(), 3250).active, true);
});

test("negative hysteresis recovers and invalid geometry is unavailable", () => {
  const tracker = new PhoneTracker({ stableFrames: 1, offFrames: 2 });
  tracker.update(detected(), 0);
  const negative = { available: true, status: "NO_PHONE", boxes: [] };
  assert.equal(tracker.update(negative, 125).active, true);
  assert.equal(tracker.update(negative, 250).status, "NO_PHONE");
  assert.equal(normalizedPhoneBox({ x: 2, y: 2, w: 0.1, h: 0.1 }), null);
  assert.equal(tracker.update(detected({ w: -1 }), 375).status, "STREAM_ERROR");
});
