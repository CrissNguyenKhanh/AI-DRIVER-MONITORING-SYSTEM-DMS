import test from "node:test";
import assert from "node:assert/strict";
import { depthLabel, isCurrentAdasResult, objectLabel } from "../src/adas/adasPresentation.js";

test("stale and future source results cannot appear as current risk", () => {
  assert.equal(isCurrentAdasResult({ timestamp_s: 3 }, 3.5), true);
  for (const [result, time] of [[null, 3], [{ timestamp_s: 3 }, 5], [{ timestamp_s: 3 }, 2], [{}, 3]]) {
    assert.equal(isCurrentAdasResult(result, time), false);
  }
});

test("uncalibrated object labels contain IDs and relative depth without metric units", () => {
  const depth = { status: "RELATIVE DEPTH", relative_depth: .25 };
  assert.equal(depthLabel(depth), "REL 0.250");
  assert.equal(depthLabel({ status: "UNKNOWN", distance_m: 10 }), "UNKNOWN");
  assert.match(objectLabel({ track_id: 4, class: "car", confidence: .85, depth }), /#4 CAR 85% · REL 0.250/);
  assert.match(objectLabel({ class: "truck" }), /UNTRACKED/);
});
