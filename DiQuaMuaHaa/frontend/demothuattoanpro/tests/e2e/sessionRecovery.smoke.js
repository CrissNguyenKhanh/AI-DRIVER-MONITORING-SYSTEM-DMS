/* Run with playwright-cli run-code --filename against the isolated Vite QA server on 5179. */
async (page) => {
  const appeared = locator => locator.waitFor({ state: "visible", timeout: 20000 });
  const assert = (pass, message) => { if (!pass) throw new Error(message); };
  const apiUrl = "https://127.0.0.1:5179/test3";
  const startedAt = "2026-11-28T00:00:00Z";
  const attempts = [];
  const errors = [];
  let outage = true, loseAcknowledgement = true, endedAt = null;
  let attention = "NORMAL", highRisk = 0;

  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("dms_product_preferences_v1", '{"locale":"vi","mode":"engineering"}');
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(30);
      const track = stream.getVideoTracks()[0];
      let frame = 0;
      const draw = () => {
        if (track.readyState === "ended") return;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 640, 480);
        ctx.fillStyle = "#000";
        ctx.fillRect(frame++ % 500, 30, 120, 420);
        requestAnimationFrame(draw);
      };
      draw();
      return stream;
    };
    window.FaceMesh = class {
      setOptions() {}
      onResults(callback) { this.callback = callback; }
      async initialize() {}
      async close() {}
      async send() {
        const points = Array.from({ length: 478 }, () => ({ x: .5, y: .5, z: 0 }));
        for (const [index, x, y] of [
          [10,.5,.25], [152,.5,.75], [234,.3,.5], [454,.7,.5],
          [33,.3,.4], [133,.45,.4], [159,.375,.38], [145,.375,.42],
          [362,.55,.4], [263,.7,.4], [386,.625,.38], [374,.625,.42],
          [468,.375,.4], [473,.625,.4],
        ]) points[index] = { x, y, z: 0 };
        this.callback({ multiFaceLandmarks: [points] });
      }
    };
    window.Hands = class {
      setOptions() {}
      onResults(callback) { this.callback = callback; }
      async initialize() {}
      async close() {}
      async send() { this.callback({ multiHandLandmarks: [] }); }
    };
  });
  await page.route("**/cdn.jsdelivr.net/**", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.route("**/health", route => route.fulfill({ json: { database: { available: true }, models: {} } }));
  await page.routeWebSocket("**/socket.io/**", socket => {
    socket.send('0{"sid":"recovery-test","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
    socket.onMessage(message => {
      if (typeof message === "string" && message.startsWith("40")) socket.send('40{"sid":"recovery-test"}');
    });
  });
  await page.route("**/api/**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON() || {};
    const reply = (json, status = 200) => route.fulfill({ json, status });
    if (path === "/api/auth/enroll") {
      if (body.driver_id !== "recovery-driver" || body.enrollment_code !== "qa-enrollment-code") {
        return reply({ code: "invalid_enrollment_code" }, 401);
      }
      return reply({ access_token: "session-recovery-test", driver_id: "recovery-driver" });
    }
    if (path === "/api/auth/me") return reply({ role: "driver", driver_id: "recovery-driver" });
    if (path === "/api/identity/driver_profile") return reply({ has_registered: true, enrollment_status: "active" });
    if (path === "/api/driving/entry/challenge") return reply({
      challenge_id: "recovery-challenge", verification_token: "test-entry",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });
    if (path === "/api/driving/entry/verify") return reply({
      recognized: true, driver_id: "recovery-driver", verification_grant: "test-grant",
    });
    if (path === "/api/driving/session/start") return reply({ session_id: 17, started_at: startedAt, driver_id: "recovery-driver" });
    if (path === "/api/dms/attention") return reply({
      attention_state: body.face_detected ? attention : "UNKNOWN",
      direction: "FORWARD", eye_state: "OPEN",
    });
    if (path === "/api/driving/session/alert") {
      if (body.alert_type === "high_risk") highRisk = Math.max(highRisk, body.target_count);
      return reply({ ok: true, count: body.target_count });
    }
    if (path === "/api/driving/session/end") {
      attempts.push(body);
      if (outage) return reply({ ok: false }, 503);
      if (endedAt) return reply({ ok: true, session_id: 17, ended_at: endedAt, already_ended: true });
      endedAt = new Date(Date.parse(startedAt) + Math.floor(body.elapsed_ms / 1000) * 1000).toISOString();
      highRisk = Math.max(highRisk, body.final_counts.high_risk ?? 0);
      if (loseAcknowledgement) { loseAcknowledgement = false; return route.abort(); }
      return reply({ ok: true, session_id: 17, ended_at: endedAt });
    }
    const row = { session_id: 17, started_at: startedAt, ended_at: endedAt, alerts: { high_risk: highRisk } };
    if (path === "/api/driving/sessions") return reply({ sessions: [row] });
    if (path === "/api/driving/session/17") return reply(row);
    return reply({});
  });

  const pending = page.getByText("1 phiên chờ đồng bộ kết thúc", { exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(apiUrl, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Mã tài xế (Driver ID)", { exact: true }).fill("recovery-driver");
  await page.getByLabel("Mã dùng một lần (Enrollment Code)", { exact: true }).fill("qa-enrollment-code");
  await page.getByRole("button", { name: "Đăng nhập DMS", exact: true }).click();
  const start = page.getByRole("button", { name: "Bật camera", exact: true });
  await appeared(start);
  assert(await start.count() === 1, "There must be one camera action on mobile.");
  await start.click();
  await appeared(page.getByRole("button", { name: "Tạm dừng phiên", exact: true }));
  attention = "HIGH_RISK";
  await appeared(page.locator(".camera-warning.critical"));
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), "Mobile warning must fit the viewport.");
  await appeared(page.getByText("Cảnh báo kết hợp đã lưu: 1", { exact: true }));
  await page.getByRole("button", { name: "Dừng camera", exact: true }).click();
  await appeared(pending);
  assert(await page.locator("video").evaluate(video => video.srcObject === null), "Camera must stop immediately.");
  assert(!endedAt, "A failed response cannot confirm closure.");
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith("/api/driving/session/end") && response.status() === 503),
    page.getByRole("button", { name: "Đồng bộ lại", exact: true }).click(),
  ]);
  await appeared(pending);

  await page.reload({ waitUntil: "domcontentloaded" });
  await appeared(pending);
  await page.getByTestId("nav-sessions").click();
  await appeared(page.getByRole("cell", { name: "Chưa kết thúc", exact: true }));
  const search = page.getByRole("textbox", { name: "Tìm phiên trong kết quả đã tải" });
  await search.fill("#17");
  await page.getByRole("button", { name: "Chi tiết #17", exact: true }).click();
  const detail = page.getByTestId("session-detail");
  await appeared(detail.getByText("Chưa kết thúc", { exact: true }));
  outage = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await appeared(page.getByText("Máy chủ đã xác nhận kết thúc phiên.", { exact: true }));
  await appeared(page.getByRole("cell", { name: "Đã kết thúc", exact: true }));
  await appeared(detail.getByText("Đã kết thúc", { exact: true }));
  assert(await search.inputValue() === "#17", "History refresh must preserve search.");
  const first = attempts[0];
  assert(first.session_id === 17 && first.elapsed_ms > 0 && first.final_counts.high_risk === 1, "Close must seal elapsed time and counts.");
  assert(attempts.length >= 4 && attempts.every(body => JSON.stringify(body) === JSON.stringify(first)), "Every replay must carry the same close snapshot.");
  assert(!errors.length, errors.join("\n"));
  return { confirmed: true, requests: attempts.length, durationSeconds: Math.floor(first.elapsed_ms / 1000), highRisk };
};
