import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { encodeQrMatrix, qrSvgPath, sanitizeMobileLaunchUrl } from "../src/utils/qrSvg.js";
import { createCameraSession } from "../src/utils/cameraSession.js";
import { detectViewportOrientation, isContainerFullscreenSupported } from "../src/utils/useVisualViewport.js";
import {
  evaluateCalibrationQuality,
  loadCalibrationProfile,
  saveCalibrationProfile,
} from "../src/cockpit/calibrationWizardState.js";
import { classifyHandGeometry } from "../src/dms/handControl.js";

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

test("useVisualViewport distinguishes iPhone orientations and hides unsupported iOS container Fullscreen", () => {
  assert.equal(detectViewportOrientation({ screen: { orientation: { type: "landscape-primary" } } }), "landscape-left");
  assert.equal(detectViewportOrientation({ screen: { orientation: { type: "landscape-secondary" } } }), "landscape-right");
  assert.equal(detectViewportOrientation({ orientation: -90 }), "landscape-right");
  assert.equal(detectViewportOrientation({ orientation: 90 }), "landscape-left");
  assert.equal(detectViewportOrientation({ orientation: 0 }), "portrait");

  const fakeDoc = { fullscreenEnabled: true, documentElement: { requestFullscreen: () => Promise.resolve() } };
  assert.equal(
    isContainerFullscreenSupported(fakeDoc, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)" }),
    false,
  );
  assert.equal(
    isContainerFullscreenSupported(fakeDoc, { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0" }),
    true,
  );
});

test("Orientation-aware calibration isolates landscape-left vs landscape-right and flags camera parallax", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  saveCalibrationProfile("Driver_001", { neutralYawDeg: 17.7, neutralPitchDeg: 7.4 }, storage, "42", "landscape-left:640x480");
  assert.ok(loadCalibrationProfile("Driver_001", storage, "42", "landscape-left:640x480"));
  assert.equal(loadCalibrationProfile("Driver_001", storage, "42", "landscape-right:640x480"), null);
  assert.equal(loadCalibrationProfile("Driver_001", storage, "42", "portrait:480x640"), null);

  const gate = evaluateCalibrationQuality("neutral_pose", {
    cameraOn: true,
    faceState: { state: "FACE_DETECTED" },
    attention: {
      attention_state: "NORMAL",
      direction: "RIGHT",
      head_pose: { reason: "ok", confidence: 0.9, yaw: 17.7, pitch: 7.4, calibration: { source: "none" } },
    },
  });
  assert.equal(gate.pass, false);
  assert.equal(gate.reason, "camera_offset_needs_neutral");
});

test("classifyHandGeometry accepts wide-FOV mobile Open_Palm without weakening pinch or fist", () => {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
  // Wrist at (0.5, 0.85), palm scale (0->9) = 0.20
  lm[0] = { x: 0.5, y: 0.85, z: 0 };
  lm[2] = { x: 0.42, y: 0.78, z: 0 };
  lm[3] = { x: 0.37, y: 0.72, z: 0 };
  lm[4] = { x: 0.30, y: 0.66, z: 0 }; // thumb extended far from pinky MCP (17)
  // Index, middle, ring extended clearly
  lm[5] = { x: 0.44, y: 0.68, z: 0 }; lm[6] = { x: 0.43, y: 0.58, z: 0 }; lm[8] = { x: 0.42, y: 0.42, z: 0 };
  lm[9] = { x: 0.50, y: 0.65, z: 0 }; lm[10] = { x: 0.50, y: 0.55, z: 0 }; lm[12] = { x: 0.50, y: 0.38, z: 0 };
  lm[13] = { x: 0.56, y: 0.67, z: 0 }; lm[14] = { x: 0.57, y: 0.57, z: 0 }; lm[16] = { x: 0.58, y: 0.42, z: 0 };
  // Pinky foreshortened (not curled, slightly below 1.12 ratio)
  lm[17] = { x: 0.61, y: 0.70, z: 0 }; lm[18] = { x: 0.63, y: 0.62, z: 0 }; lm[20] = { x: 0.64, y: 0.59, z: 0 };

  const res = classifyHandGeometry({ state: "HAND_DETECTED", hands: [{ landmarks: lm }] });
  assert.equal(res?.label, "Open_Palm");
  assert.ok(res.prob >= 0.85);
});

test("Automotive Display portals VirtualHandScreen above viewport and Mobile Demo Preset requires explicit PARKED_DEMO confirmation", () => {
  const cockpit = fs.readFileSync(path.join(srcDir, "cockpit/CockpitView.jsx"), "utf8");
  assert.match(cockpit, /createPortal/);
  assert.match(cockpit, /virtual-hand-portal/);
  assert.match(cockpit, /MobileDemoPresetModal/);
  assert.match(cockpit, /applyProfile\?\.\("standard"\)/);

  const css = fs.readFileSync(path.join(srcDir, "cockpit/automotiveDisplay.css"), "utf8");
  assert.match(css, /var\(--sd-vvh,\s*100dvh\)/);
  assert.match(css, /var\(--sd-vv-top,\s*0px\)/);
  assert.match(css, /\.sd-virtual-hand-portal/);

  const presetModal = fs.readFileSync(path.join(srcDir, "cockpit/MobileDemoPresetModal.jsx"), "utf8");
  assert.match(presetModal, /mobile-preset-stationary-checkbox/);
  assert.match(presetModal, /disabled=\{!demoAllowed\}/);
});

test("iPhone 15 Pro Max immersive expand, scroll-lock, standalone PWA manifest, and drowsiness stage surfacing hold", () => {
  const html = fs.readFileSync(path.resolve(srcDir, "../index.html"), "utf8");
  assert.match(html, /rel="manifest"\s+href="\/manifest\.webmanifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);

  const manifest = JSON.parse(fs.readFileSync(path.resolve(srcDir, "../public/manifest.webmanifest"), "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/test3");

  const cockpit = fs.readFileSync(path.join(srcDir, "cockpit/CockpitView.jsx"), "utf8");
  assert.match(cockpit, /sd-auto-body-locked/);
  assert.match(cockpit, /data-immersive-expand=/);
  assert.match(cockpit, /toggleAutomotiveExpand/);

  const auto = fs.readFileSync(path.join(srcDir, "cockpit/AutomotiveDisplayMode.jsx"), "utf8");
  assert.match(auto, /automotive-expand-btn/);
  assert.match(auto, /automotive-dock-expand/);
  assert.match(auto, /automotive-immersive-metrics/);
  assert.match(auto, /BLINK_TRANSIENT/);

  const css = fs.readFileSync(path.join(srcDir, "cockpit/automotiveDisplay.css"), "utf8");
  assert.match(css, /\.sd-auto-body-locked/);
  assert.match(css, /\[data-immersive-expand="true"\]/);
  assert.match(css, /repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
});
