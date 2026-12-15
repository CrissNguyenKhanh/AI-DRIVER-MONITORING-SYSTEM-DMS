/* Run with playwright-cli run-code --filename. Isolated browser ONLY.
 * API, Socket.IO and MediaPipe are deterministic mocks; native camera is Chromium fake media.
 * Never use production credentials, DB or Telegram. This does not measure AI accuracy.
 */
async (page) => {
  const results = [], errors = [];
  const scenario = { enrolled: true, recognized: true, decision: "pending", attention: "NORMAL", phone: false,
    starts: 0, registers: 0, ends: 0, requests: [], challenges: new Map() };
  const check = (value, name) => { if (!value) throw Error(name); results.push(name); };
  const visible = locator => locator.waitFor({ state: "visible", timeout: 15000 });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("dms_auth_token_v1", "isolated-browser-test-only");
    localStorage.setItem("dms_auth_driver_v1", "demo-driver");
    window.__testFaceVisible = true;
    window.__testCameraFailure = false;
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = options => window.__testCameraFailure
      ? Promise.reject(new DOMException("Test permission denied", "NotAllowedError")) : original(options);
    window.FaceMesh = class {
      setOptions() {} onResults(callback) { this.callback = callback; } async initialize() {} async close() {}
      async send() {
        const landmarks = Array.from({ length: 478 }, () => ({ x: .5, y: .5, z: 0 }));
        landmarks[33] = { x: .4, y: .4, z: 0 }; landmarks[263] = { x: .6, y: .4, z: 0 };
        landmarks[152] = { x: .5, y: .75, z: 0 }; landmarks[10] = { x: .5, y: .25, z: 0 };
        landmarks[234] = { x: .3, y: .5, z: 0 }; landmarks[454] = { x: .7, y: .5, z: 0 };
        this.callback?.({ multiFaceLandmarks: window.__testFaceVisible ? [landmarks] : [] });
      }
    };
    window.Hands = class { setOptions() {} onResults(cb) { this.cb = cb; } async initialize() {} async close() {}
      async send() { this.cb?.({ multiHandLandmarks: [] }); } };
  });
  await page.route("**/cdn.jsdelivr.net/**", route => route.fulfill({ contentType: "text/javascript", body: "/* Graph mocked for UI tests. */" }));
  await page.routeWebSocket("**/socket.io/**", socket => {
    socket.send('0{"sid":"test-socket","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
    socket.onMessage(message => {
      if (typeof message !== "string") return;
      if (message.startsWith("40")) socket.send('40{"sid":"test-socket"}');
      if (message === "2") socket.send("3");
      if (message.startsWith("42")) {
        const [event, data] = JSON.parse(message.slice(2));
        if (event === "phone_frame") socket.send(`42${JSON.stringify(["phone_result", {
          available: true, status: scenario.phone ? "PHONE_DETECTED" : "NO_PHONE", prob: scenario.phone ? .91 : 0,
          boxes: scenario.phone ? [{ label: "phone", prob: .91, x: .5, y: .5, w: .2, h: .3 }] : [],
          frame_id: data.frame_id, stream_id: data.stream_id, inference_ms: 12,
        }])}`);
      }
    });
  });
  const health = { status: "ok", database: { available: true }, models: {
    landmark: { enabled: true, loaded: true, artifact_present: true, compatibility: { status: "VERSION_MISMATCH" } },
    hand: { enabled: true, loaded: true, artifact_present: true }, phone: { enabled: true, loaded: true, artifact_present: true },
  } };
  await page.route("**/health", route => route.fulfill({ json: health }));
  await page.route("**/api/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const body = request.postDataJSON() || {};
    const reply = (data, status = 200) => route.fulfill({ status, json: data });
    if (path === "/api/auth/me") return reply({ role: "driver", driver_id: "demo-driver", expires_at: new Date(Date.now() + 3600000).toISOString() });
    if (path === "/api/auth/logout") { scenario.requests.push("logout"); return reply({ ok: true }); }
    if (!request.headers().authorization) return reply({ error: "Authentication required" }, 401);
    if (path === "/api/identity/driver_profile") return reply({ driver_id: "demo-driver", registered_name: "Demo Driver", has_registered: scenario.enrolled, enrollment_status: scenario.enrolled ? "active" : "not_registered", enrollment_version: scenario.enrolled ? 1 : 0 });
    if (["/api/driving/entry/challenge", "/api/identity/enrollment/challenge", "/api/driving/authorization/challenge"].includes(path)) {
      const id = `demo-challenge-${scenario.challenges.size + 1}`;
      const challenge = { challenge_id: id, verification_token: "test-only-approval", expires_at: new Date(Date.now() + 30000).toISOString(), delivery: path.includes("entry") ? "camera_verification" : "admin_approval_required", status: "pending" };
      scenario.challenges.set(id, challenge); return reply(challenge, 202);
    }
    if (path.endsWith("/cancel")) return reply({ status: "revoked" });
    if (path.startsWith("/api/authorization/challenge/")) return reply({ status: scenario.decision, expires_at: new Date(Date.now() + 30000).toISOString() });
    if (path === "/api/driving/entry/verify") {
      if (!scenario.recognized) return reply({ code: "face_not_recognized" }, 409);
      if (!body.entry_token || body.images?.length !== 3) return reply({ code: "invalid_samples" }, 400);
      return reply({ recognized: true, driver_id: "demo-driver", registered_name: "Demo Driver", verification_grant: "test-only-grant", liveness: "NOT_VERIFIED", biometric_assurance: "UNVALIDATED" });
    }
    if (path === "/api/identity/verify") return reply({ has_registered: scenario.enrolled, is_owner: scenario.recognized });
    if (path === "/api/identity/register") {
      if (!body.enrollment_grant || scenario.decision !== "approved") return reply({ code: "grant_required" }, 403);
      scenario.registers += 1; scenario.enrolled = true; return reply({ status: "ok", enrollment_version: 1 });
    }
    if (path === "/api/driving/session/start") {
      if (!body.verification_grant) return reply({ code: "grant_required" }, 403);
      scenario.starts += 1; return reply({ session_id: scenario.starts, driver_id: "demo-driver", started_at: new Date().toISOString() });
    }
    if (path === "/api/driving/session/end") { scenario.ends += 1; scenario.requests.push("end"); return reply({ ok: true }); }
    if (path === "/api/driving/session/alert") return reply({ ok: true, count: body.target_count || 1 });
    if (path === "/api/dms/attention") return reply({
      attention_state: body.face_detected ? scenario.attention : "UNKNOWN",
      active_signals: scenario.attention === "DROWSY" ? ["PROLONGED_EYE_CLOSURE"] : scenario.attention === "YAWNING" ? ["YAWNING"] : [],
      eye_state: scenario.attention === "DROWSY" ? "CLOSED" : "OPEN", ear: { left: .3, right: .3, average: .3 },
      eye_calibration: { baseline: .3 }, eye_calibration_ready: true,
      eye_closed_duration_seconds: scenario.attention === "DROWSY" ? 3 : 0, partial_eye_closure_duration_seconds: 0,
      perclos: .05, perclos_observed_seconds: 30, thresholds: { prolonged_closure_seconds: 2, partial_closure_seconds: 4 },
      mouth: { state: scenario.attention === "YAWNING" ? "YAWNING" : "CLOSED", duration_seconds: scenario.attention === "YAWNING" ? 2 : 0, mar: .1 },
      head_pose: { yaw: 0, pitch: 0, roll: 0, confidence: 1, reason: "ok" }, direction: "FORWARD", distraction: { state: "FORWARD", duration_seconds: 0 },
    });
    if (path === "/api/landmark/predict_from_frame") return reply({ label: "safe", prob: .8, scores: { safe: .8 } });
    if (path === "/api/hand/predict_from_frame") return reply({ label: "no_sign", prob: 1 });
    return reply({ code: "mock_route_not_defined" }, 503);
  });

  await page.goto("https://127.0.0.1:5175/test3");
  await visible(page.getByRole("heading", { name: "Smart Driver Cockpit" }));
  await visible(page.getByText("Hồ sơ đã có trên máy chủ"));
  check(await page.locator("video").evaluate(video => video.srcObject === null), "welcome does not open camera automatically");
  await page.screenshot({ path: "output/playwright/dms-v6/after-welcome-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Ignition ON", exact: true }).click();
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  check(scenario.starts === 1 && scenario.registers === 0, "returning driver opens one session without re-enrollment");
  await page.screenshot({ path: "output/playwright/dms-v6/after-monitoring-desktop.png", fullPage: true });
  scenario.attention = "DROWSY";
  await visible(page.getByRole("heading", { name: "Có dấu hiệu buồn ngủ" }));
  scenario.attention = "YAWNING";
  await visible(page.getByRole("heading", { name: "Phát hiện ngáp" }));
  scenario.attention = "NORMAL"; scenario.phone = true;
  await visible(page.getByRole("heading", { name: "Phát hiện điện thoại", exact: true }).last());
  check(true, "drowsiness, yawn and phone events reach V6 UI"); scenario.phone = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "output/playwright/dms-v6/after-monitoring-mobile.png", fullPage: true });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "mobile has no horizontal overflow");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Ignition OFF", exact: true }).click();
  await visible(page.getByRole("button", { name: "Ignition ON", exact: true }));
  check(await page.locator("video").evaluate(video => video.srcObject === null), "ignition off releases stream");
  check(scenario.ends >= 1, "ignition off ends owned session");

  scenario.enrolled = false; await page.reload();
  await visible(page.getByRole("button", { name: "Đăng ký tài xế", exact: true }));
  await page.getByRole("button", { name: "Ignition ON", exact: true }).click();
  await page.getByRole("button", { name: "Đăng ký tài xế", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  await page.screenshot({ path: "output/playwright/dms-v6/after-enrollment-pending.png", fullPage: true });
  check(scenario.registers === 0, "first enrollment waits for server approval");
  scenario.decision = "approved";
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  check(scenario.registers === 1, "approved enrollment commits once then auto-verifies");
  await page.reload();
  await visible(page.getByText("Hồ sơ đã có trên máy chủ"));
  check(await page.getByRole("button", { name: "Đăng ký tài xế", exact: true }).count() === 0, "reload reuses server enrollment");

  scenario.recognized = false; scenario.decision = "pending";
  await page.getByRole("button", { name: "Ignition ON", exact: true }).click();
  await visible(page.getByText("Khuôn mặt chưa khớp hồ sơ. Thử lại hoặc yêu cầu phê duyệt."));
  const beforeUnknown = scenario.starts;
  check(await page.getByText("DRIVER NOT VERIFIED", { exact: true }).count() === 1, "unknown face gets no owner status");
  await page.getByRole("button", { name: "Yêu cầu phê duyệt dự phòng" }).click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  scenario.decision = "rejected";
  await visible(page.getByText("Yêu cầu đã rejected."));
  check(scenario.starts === beforeUnknown, "owner rejection cannot start session");
  scenario.decision = "pending";
  await page.getByRole("button", { name: "Yêu cầu phê duyệt dự phòng" }).click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  await page.getByRole("button", { name: "Hủy yêu cầu", exact: true }).click();
  check(scenario.starts === beforeUnknown, "cancel approval cannot start session");

  scenario.decision = "approved";
  await page.getByRole("button", { name: "Yêu cầu phê duyệt dự phòng" }).click();
  await visible(page.getByRole("heading", { name: "Tài xế được phê duyệt" }));
  check(await page.getByText("Phê duyệt dự phòng; mặt chưa khớp hồ sơ", { exact: false }).count() > 0,
    "fallback approval never labels an unmatched face as recognized owner");
  await page.getByRole("button", { name: "Tạm dừng phiên", exact: true }).click();
  await visible(page.getByText("DRIVER NOT VERIFIED", { exact: true }));
  check(await page.getByText("SESSION AUTHORIZED", { exact: true }).count() === 0, "pause removes session authority");

  scenario.recognized = true;
  await page.getByRole("button", { name: "Nhận diện lại", exact: true }).click();
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  await page.locator("video").evaluate(video => video.srcObject.getVideoTracks()[0].dispatchEvent(new Event("ended")));
  await visible(page.getByRole("button", { name: "Retry camera", exact: true }));
  check(await page.getByText("SESSION AUTHORIZED", { exact: true }).count() === 0, "camera disconnect clears session authority");
  await page.evaluate(() => { window.__testCameraFailure = true; });
  await page.getByRole("button", { name: "Retry camera", exact: true }).click();
  await visible(page.getByText(/Quyền camera bị từ chối/));
  check(true, "permission denial gives retryable camera reason");
  await page.evaluate(() => { window.__testCameraFailure = false; });
  await page.getByRole("button", { name: "Retry camera", exact: true }).click();
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  check(true, "camera retry requires fresh recognition before session");
  await page.getByRole("button", { name: "Đăng xuất DMS", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Kết nối tài xế với cockpit" }));
  check(scenario.requests.lastIndexOf("end") < scenario.requests.lastIndexOf("logout"), "logout ends session before token revocation");
  await page.goto("https://127.0.0.1:5176/test3");
  await page.locator("video").waitFor({ state: "attached" });
  check(await page.getByTestId("smart-cockpit").count() === 0, "before screenshot uses preserved V5 source snapshot");
  await page.screenshot({ path: "output/playwright/dms-v6/before-v5-desktop.png", fullPage: true });
  check(errors.length === 0, `no browser page errors (${errors.length})`);
  return { scope: "UI integration with mocked API/Socket.IO/MediaPipe and Chromium fake media", passed: results, pageErrors: errors };
}
