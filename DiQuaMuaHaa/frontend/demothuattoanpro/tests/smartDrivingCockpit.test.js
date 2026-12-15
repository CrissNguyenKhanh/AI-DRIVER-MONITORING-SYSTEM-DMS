import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => fs.readFileSync(path.join(FRONTEND_ROOT, "src", rel), "utf8");

test("Smart Driving route /smart-driving is protected and preserves /test3, /adas-simulation, and /demo/road-driving", () => {
  const app = readSrc("App.jsx");
  assert.match(app, /path="\/smart-driving"[\s\S]*DmsProtectedRoute[\s\S]*SmartDrivingPage/);
  assert.match(app, /path="\/test3"/);
  assert.match(app, /path="\/adas-simulation"/);
  assert.match(app, /path="\/demo\/road-driving"/);

  const nav = readSrc("cockpit/CockpitNavigation.jsx");
  assert.match(nav, /key:\s*"smartDriving",\s*to:\s*"\/smart-driving"/);
  assert.match(nav, /key:\s*"adasSim",\s*to:\s*"\/adas-simulation"/);
  assert.match(nav, /key:\s*"roadSim",\s*to:\s*"\/demo\/road-driving"/);

  const messages = readSrc("cockpit/productMessages.js");
  assert.match(messages, /smartDriving:\s*\['Lái xe thông minh'/);
});

test("SmartDrivingPage reuses single DriverMonitorDMS runtime without duplicate camera/BroadcastChannel hacks", () => {
  const page = readSrc("smartDriving/SmartDrivingPage.jsx");
  assert.match(page, /DriverMonitorDMS\s+renderCockpit=/);
  assert.doesNotMatch(page, /getUserMedia|BroadcastChannel/);

  const cockpit = readSrc("smartDriving/SmartDrivingCockpit.jsx");
  const videoRefs = cockpit.match(/ref=\{runtime\.videoRef\}/g) || [];
  assert.equal(videoRefs.length, 1, "Must mount exactly ONE live DMS video element");
  assert.doesNotMatch(cockpit, /BroadcastChannel|getUserMedia/);
  assert.match(cockpit, /SIMULATION ONLY/);
  assert.match(cockpit, /Vì sao AI cảnh báo\?/);
  assert.match(cockpit, /\/api\/dms\/hand\/context/);
  assert.match(cockpit, /\/api\/adas\/process-frame/);
  assert.match(cockpit, /sd-auto-body-locked/);
});

test("SmartDriving CSS preserves iPhone 15 Pro Max visualViewport, safe-area, and immersive display layout", () => {
  const css = readSrc("smartDriving/smartDriving.css");
  assert.match(css, /var\(--sd-vvh,\s*100dvh\)/);
  assert.match(css, /var\(--sd-vv-top,\s*0px\)/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /data-smart-automotive="true"/);
  assert.match(css, /data-immersive-expand="true"/);
});
