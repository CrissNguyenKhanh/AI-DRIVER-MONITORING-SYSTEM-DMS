import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveBehaviorTone, resolveStatusSemantic } from "../src/design-system/semantics.js";

test("Design System tokens define exact Graphite / Midnight Automotive palette without hiding body overflow", () => {
  const tokensCss = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/design-system/tokens.css"),
    "utf8",
  );
  for (const hex of ["#0B1018", "#121A25", "#192431", "#283544", "#55D6BE", "#F1F5F9", "#A0AEC0", "#60A5FA", "#FBBF24", "#F87171", "#64748B"]) {
    assert.ok(tokensCss.includes(hex), `Missing required palette token ${hex}`);
  }
  assert.doesNotMatch(tokensCss, /body\s*\{[^}]*overflow-x\s*:\s*hidden/s);
});

test("Semantic status mapping never paints UNKNOWN as normal green and never paints visibility-only phone as critical red", () => {
  for (const unknownKey of ["UNKNOWN", "UNAVAILABLE", "UNVERIFIED", "NOT_DETECTED", "STANDBY", "DISABLED"]) {
    const sem = resolveStatusSemantic(unknownKey);
    assert.notEqual(sem.tone, "normal", `${unknownKey} must never render as green/normal`);
    assert.notEqual(sem.tone, "critical", `${unknownKey} must never render as critical red`);
  }

  const phoneVisibleOnly = resolveBehaviorTone({ kind: "phone", objectVisible: true, confirmedAlert: false });
  assert.notEqual(phoneVisibleOnly.tone, "critical");
  assert.equal(phoneVisibleOnly.tone, "warning");
  assert.equal(phoneVisibleOnly.stateLabel, "Phát hiện vật thể");

  const phoneConfirmed = resolveBehaviorTone({ kind: "phone", objectVisible: true, confirmedAlert: true });
  assert.equal(phoneConfirmed.tone, "critical");
  assert.equal(phoneConfirmed.stateLabel, "Cảnh báo xác nhận");

  const handVisibleOnly = resolveBehaviorTone({ kind: "hand", objectVisible: true, confirmedAlert: false });
  assert.equal(handVisibleOnly.tone, "info");
});

test("index.html uses Vietnamese lang, SafeDrive AI title, and clean root container", () => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, "../index.html"), "utf8");
  assert.match(html, /lang="vi"/);
  assert.match(html, /SafeDrive AI/);
  assert.doesNotMatch(html, /hien da commit/i);
});
