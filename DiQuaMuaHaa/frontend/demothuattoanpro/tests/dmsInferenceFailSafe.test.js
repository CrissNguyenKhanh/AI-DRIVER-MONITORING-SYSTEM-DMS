import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ATTENTION_LANDMARK_INDICES, compactAttentionLandmarks } from "../src/dms/attention.js";

const dashboardSource = await readFile(
  new URL("../src/testdata/thucmuctest.jsx", import.meta.url),
  "utf8",
);

test("live DMS exposes a model-unavailable presentation state", () => {
  assert.match(dashboardSource, /unavailable:\s*\{\s*vi:\s*"MODEL UNAVAILABLE"/);
  assert.match(dashboardSource, /label:\s*"unavailable"/);
  assert.match(dashboardSource, /setHistory\(\[\]\)/);
});

test("smoking stays fail-closed without visual cigarette evidence", () => {
  assert.match(dashboardSource, /const SMOKING_ENABLED = false;/);
  assert.match(
    dashboardSource,
    /Smoking: unavailable \(cần model ảnh nhìn thấy thuốc\/khói\)/,
  );
  assert.match(
    dashboardSource,
    /status === "active" && SMOKING_ENABLED && smokingActive/,
  );
});

test("live DMS does not silently relabel unavailable inference as safe", () => {
  assert.doesNotMatch(
    dashboardSource,
    /(?:catch|!res\.ok)[\s\S]{0,300}label:\s*"safe"/,
  );
});

test("attention transport includes mouth evidence and renders yaw diagnostics", () => {
  for (const landmark of [13, 14, 61, 82, 87, 291, 312, 317]) {
    assert.ok(ATTENTION_LANDMARK_INDICES.includes(landmark));
  }
  const face = Array.from({ length: 478 }, () => ({ x: 0.4, y: 0.3, z: 0 }));
  assert.equal(compactAttentionLandmarks(face).length, ATTENTION_LANDMARK_INDICES.length);
  assert.match(dashboardSource, /attention\.mouth\?\.state === "YAWNING"/);
  assert.match(dashboardSource, /YAWNING DETECTED/);
  assert.match(dashboardSource, /label: "MAR \/ Yawn"/);
  assert.match(dashboardSource, /partial_eye_closure_duration_seconds/);
});

test("phone stream distinguishes failures from a negative and expires stale work", () => {
  assert.match(dashboardSource, /PHONE_RESPONSE_TIMEOUT_MS = 1800/);
  assert.match(dashboardSource, /status: "STREAM_ERROR"/);
  assert.match(dashboardSource, /status: "MODEL_UNAVAILABLE"|"MODEL_UNAVAILABLE"/);
  assert.match(dashboardSource, /Phone : \{wsConnected \? phoneTelemetry\.status/);
  assert.match(dashboardSource, /c\.width = 640/);
  assert.match(dashboardSource, /toDataURL\("image\/jpeg", 0\.78\)/);
  assert.doesNotMatch(dashboardSource, /motionOk/);
});
