import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { encodeQrMatrix, qrSvgPath, sanitizeMobileLaunchUrl } from "../src/utils/qrSvg.js";
import { createCameraSession } from "../src/utils/cameraSession.js";

const srcDir = path.resolve(import.meta.dirname, "../src");
const repoRoot = path.resolve(import.meta.dirname, "../../../..");

test("sanitizeMobileLaunchUrl strips query strings, hashes, and credentials so QR never leaks tokens", () => {
  assert.equal(
    sanitizeMobileLaunchUrl("https://10.100.86.245:5173/test3?token=secret#hash"),
    "https://10.100.86.245:5173/test3",
  );
  assert.equal(sanitizeMobileLaunchUrl("https://user:pass@10.100.86.245:5173/test3"), null);
  assert.equal(sanitizeMobileLaunchUrl("javascript:alert(1)"), null);
});

test("QR encoder generates valid ISO Version 1-4 matrix with 3 finder patterns and SVG path", () => {
  const { size, version, matrix } = encodeQrMatrix("https://10.100.86.245:5173/test3");
  assert.ok(version >= 2 && version <= 4);
  assert.equal(matrix.length, size);
  assert.equal(matrix[0].length, size);
  // Top-left, top-right, bottom-left 7x7 finder outer corners must be dark
  assert.equal(matrix[0][0], true);
  assert.equal(matrix[0][size - 1], true);
  assert.equal(matrix[size - 1][0], true);
  // Dark module at (size - 8, 8)
  assert.equal(matrix[size - 8][8], true);
  const svgPath = qrSvgPath(matrix);
  assert.match(svgPath, /^M\d+,\d+h1v1h-1z/);
});

test("cameraSession falls back cleanly on mobile OverconstrainedError without duplicating streams", async () => {
  const calls = [];
  const track = { stopCalls: 0, stop() { this.stopCalls += 1; }, addEventListener() {}, removeEventListener() {} };
  const fakeStream = { getVideoTracks: () => [track], getTracks: () => [track] };
  const fakeVideo = { srcObject: null, playsInline: false, muted: false, play: () => Promise.resolve() };
  let status = "idle";
  let error = "";

  const session = createCameraSession({
    getUserMedia: (c) => {
      calls.push(c);
      if (calls.length === 1) return Promise.reject({ name: "OverconstrainedError" });
      return Promise.resolve(fakeStream);
    },
    getVideo: () => fakeVideo,
    checkSupport: () => "",
    onStatus: (s) => { status = s; },
    onError: (e) => { error = e; },
    constraints: { video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: { ideal: "user" } }, audio: false },
  });

  await session.start();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { video: { facingMode: "user" }, audio: false });
  assert.equal(status, "active");
  assert.equal(error, "");
  assert.equal(fakeVideo.playsInline, true);
  assert.equal(fakeVideo.muted, true);
  session.dispose();
  assert.equal(track.stopCalls, 1);
});

test("Mobile responsive navigation, Automotive Display Mode, safe-area viewport, and LAN script invariants hold", () => {
  const html = fs.readFileSync(path.resolve(srcDir, "../index.html"), "utf8");
  assert.match(html, /viewport-fit=cover/);

  const nav = fs.readFileSync(path.join(srcDir, "cockpit/CockpitNavigation.jsx"), "utf8");
  assert.match(nav, /mobile-bottom-nav/);
  assert.match(nav, /mobile-nav-drawer/);
  assert.match(nav, /Drawer/);

  const cockpit = fs.readFileSync(path.join(srcDir, "cockpit/CockpitView.jsx"), "utf8");
  assert.match(cockpit, /data-automotive-mode=\{automotiveMode\}/);
  assert.match(cockpit, /automotive-display-toggle/);
  assert.match(cockpit, /mobile-connect-toggle/);
  assert.match(cockpit, /MobileConnectModal/);
  // Single mounted video element preserved across Normal and Automotive Display modes
  const videoMatches = cockpit.match(/<video\b/g) || [];
  assert.equal(videoMatches.length, 1);

  const auto = fs.readFileSync(path.join(srcDir, "cockpit/AutomotiveDisplayMode.jsx"), "utf8");
  assert.match(auto, /automotive-display-topbar/);
  assert.match(auto, /automotive-infotainment-cluster/);
  assert.match(auto, /automotive-bottom-dock/);
  assert.match(auto, /automotive-exit-btn/);
  assert.match(auto, /resolveBehaviorTone/);

  const startPs1 = fs.readFileSync(path.join(repoRoot, "scripts/Start-DmsDevelopment.ps1"), "utf8");
  assert.match(startPs1, /\[switch\]\$EnableLan/);
  assert.match(startPs1, /DMS_BIND_HOST = '127\.0\.0\.1'/);
  assert.doesNotMatch(startPs1, /CORS_ALLOWED_ORIGINS\s*=\s*['"]\*['"]/);
});
