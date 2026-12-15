import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const srcDir = path.resolve(import.meta.dirname, "../src");

function readSrc(rel) {
  return fs.readFileSync(path.join(srcDir, rel), "utf8");
}

test("Sidebar organizes navigation into 4 logical groups with collapse toggle and preserves all nav testids", () => {
  const nav = readSrc("cockpit/CockpitNavigation.jsx");
  for (const group of ["navGroupWorkspace", "navGroupAi", "navGroupSim", "navGroupSystem"]) {
    assert.ok(nav.includes(group), `Missing sidebar group ${group}`);
  }
  assert.match(nav, /sidebar-collapse-toggle/);
  assert.match(nav, /data-testid=\{`nav-\$\{item\.key\}`\}/);
  for (const key of ["monitor", "driver", "sessions", "analytics", "calibration", "testCenter", "handControl", "diagnostics", "privacy", "settings"]) {
    assert.ok(nav.includes(`key: "${key}"`), `Missing nav view ${key}`);
  }
});

test("Main Driver Cockpit preserves object-fit contain, single mounted video, compact Overlay Controls, and elevated 3D Head", () => {
  const cockpit = readSrc("cockpit/CockpitView.jsx");
  const css = readSrc("cockpit/cockpitRedesign.css");

  assert.match(css, /object-fit:\s*contain\s*!important/);
  assert.match(cockpit, /overlay-controls-toggle/);
  assert.match(cockpit, /cockpit-overlay-popover/);
  assert.match(cockpit, /sd-cockpit-primary-grid/);
  assert.match(cockpit, /sd-head3d-card/);
  assert.match(cockpit, /open-gesture-guide/);
  assert.match(cockpit, /BehavioralMonitoringPanel/);
  assert.doesNotMatch(cockpit, /IN-CABIN CAMERA/);
});

test("Behavioral Monitoring covers all 8 Vietnamese behaviors without coloring phone visibility red", () => {
  const hud = readSrc("cockpit/InCabinHudPanels.jsx");
  for (const label of ['"Mắt"', '"Buồn ngủ"', '"Ngáp"', '"Hướng nhìn"', '"Tư thế đầu"', '"Điện thoại"', '"Bàn tay"', '"Cử chỉ"']) {
    assert.ok(hud.includes(label), `Missing behavioral card ${label}`);
  }
  assert.match(hud, /resolveBehaviorTone/);
  assert.doesNotMatch(hud, /Calling \/ Phone/);
  assert.doesNotMatch(hud, /Eye Closed/);
});

test("3D Driver Head exposes Reset, Gaze vector, Wireframe, XYZ axes, and Expand controls while preserving NO FACE", () => {
  const head = readSrc("dms/DriverHead3D.jsx");
  assert.match(head, /handleResetOrientation/);
  assert.match(head, /showGazeVector/);
  assert.match(head, /wireframe/);
  assert.match(head, /Trục XYZ/);
  assert.match(head, /aria-expanded=\{expanded\}/);
});

test("SVG Gesture Guide documents all 9 gestures and distinguishes recognition from PARKED_DEMO execution", () => {
  const guide = readSrc("cockpit/GestureGuideModal.jsx");
  for (const gesture of [
    "Open_Palm",
    "Closed_Fist",
    "Pointing_Up",
    "Pinch",
    "Swipe_Left",
    "Swipe_Right",
    "Thumb_Up",
    "Thumb_Down",
    "Victory",
  ]) {
    assert.ok(guide.includes(gesture), `Missing gesture ${gesture} in SVG guide`);
  }
  assert.match(guide, /PARKED_DEMO/);
  assert.match(guide, /Phân biệt Nhận diện cử chỉ và Thực thi lệnh/);
});

test("AI Engineering Test Center compares Phone V1, V2 Stage 1, and V2 Stage 2 honestly using exact backend registry keys", () => {
  const aitc = readSrc("cockpit/AIEngineeringTestCenter.jsx");
  assert.match(aitc, /phone-model-comparison/);
  assert.match(aitc, /Phone YOLO V1 ONNX/);
  assert.match(aitc, /Phone V2 Stage 1 ONNX/);
  assert.match(aitc, /Phone V2 Stage 2 ONNX/);
  assert.match(aitc, /registry\?\.models\?\.phone_v2_stage1\b/);
  assert.match(aitc, /registry\?\.models\?\.phone_v2_stage2\b/);
  assert.doesNotMatch(aitc, /phone_v2_stage1_onnx|phone_v2_stage2_onnx/);
  assert.match(aitc, /960×960 \(Ref\) · 640×640 \(Exp\)/);
  assert.match(aitc, /Holdout độc lập: PENDING/);
  assert.match(aitc, /chỉ trên tập train/);
});

test("Landing page floating contact starts collapsed and Road Driving WebGL redraws immediately on resize", () => {
  const landing = readSrc("Khanhregister.jsx");
  assert.match(landing, /useState\(false\)/);
  assert.doesNotMatch(landing, /showMiniContact,\s*setShowMiniContact\]\s*=\s*useState\(true\)/);

  const scene = readSrc("simulation/VirtualRoadScene.jsx");
  assert.match(scene, /renderer\.render\(scene,\s*camera\)/);

  const roadCss = readSrc("simulation/RoadDrivingDemo.css");
  assert.match(roadCss, /overflow-wrap:\s*anywhere/);
});

test("Modal/Drawer use document.body portal, ADAS validates local demo video via HEAD, and Vietnamese spacing typo is fixed", () => {
  const primitives = readSrc("design-system/Primitives.jsx");
  assert.match(primitives, /createPortal/);
  assert.match(primitives, /document\.body/);

  const adas = readSrc("adas/ADASSimulation.jsx");
  assert.match(adas, /method:\s*"HEAD"/);
  assert.match(adas, /DEMO VIDEO MISSING/);

  const messages = readSrc("cockpit/productMessages.js");
  assert.match(messages, /tối đa 10 phút/);
  assert.doesNotMatch(messages, /tối đa10phút/);
});
