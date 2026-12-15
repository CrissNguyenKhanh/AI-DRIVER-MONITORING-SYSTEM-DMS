/* playwright-cli run-code --filename, against the production preview on 5178.
 * All API calls are mocked. No real camera, account, DB or Telegram writes.
 */
async (page) => {
  const passed = [], errors = [], scripts = [], apiCalls = [];
  let delayAuth = false, releaseAuth, failChunk = false, chunkFailures = 0;
  const check = (value, name) => { if (!value) throw Error(name); passed.push(name); };
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (request.resourceType() === "script") scripts.push(new URL(request.url()).pathname); });
  await page.addInitScript(() => {
    window.__routeCameraCalls = 0;
    navigator.mediaDevices.getUserMedia = () => {
      window.__routeCameraCalls++;
      return Promise.reject(new DOMException("No camera in route test", "NotAllowedError"));
    };
  });
  await page.route("**/cdn.jsdelivr.net/**", route => route.fulfill({ contentType: "text/javascript", body: "/* Unused graph in route checks */" }));
  await page.route("**/health", route => route.fulfill({ json: { status: "ok", service: "dms", database: { available: true }, models: {} } }));
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    apiCalls.push(path);
    if (path === "/api/auth/me") {
      if (delayAuth) await new Promise(resolve => { releaseAuth = resolve; });
      return route.fulfill({ json: { role: "driver", driver_id: "route-fixture", expires_at: new Date(Date.now()+3600000).toISOString() } });
    }
    if (path === "/api/identity/driver_profile") return route.fulfill({ json: { driver_id: "route-fixture", has_registered: true, enrollment_status: "active", registered_name: "Fixture" } });
    return route.fulfill({ status: 503, json: { code: "route_test_unavailable" } });
  });
  await page.route("**/assets/SmartDriverCockpit-*.js", route => {
    if (failChunk) { chunkFailures++; return route.abort("failed"); }
    return route.continue();
  });
  const base = "https://127.0.0.1:5178";
  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "Đăng nhập hệ thống" }).waitFor();
  await page.evaluate(() => ["dms_auth_token_v1", "dms_auth_driver_v1", "token", "user"].forEach(key => localStorage.removeItem(key)));
  check(!scripts.some(path => /SmartDriverCockpit|ADASSimulation|RoadDrivingDemo|PatientStatistics|khanhku|vippoint/.test(path)), "login does not fetch cockpit, simulations or medical dashboard chunks");
  check(await page.evaluate(() => window.__routeCameraCalls) === 0, "login never opens camera");
  scripts.length = 0;
  await page.goto(`${base}/test3`);
  await page.getByRole("heading", { name: "Kết nối tài xế với cockpit" }).waitFor();
  check(!scripts.some(path => /SmartDriverCockpit/.test(path)), "missing DMS token does not fetch cockpit chunk");
  check(await page.evaluate(() => window.__routeCameraCalls) === 0, "unauthorized route never opens camera");
  await page.goto(`${base}/missing-route-check`);
  await page.getByRole("heading", { name: "Không tìm thấy trang" }).waitFor();
  check(await page.getByTestId("route-not-found").isVisible(), "unknown route has a recovery page instead of a blank screen");
  check(await page.getByTestId("route-not-found").evaluate(el => el.getBoundingClientRect().height >= innerHeight), "recovery page background fills the viewport");
  await page.getByRole("link", { name: "Về cockpit DMS", exact: true }).click();
  await page.getByRole("heading", { name: "Kết nối tài xế với cockpit" }).waitFor();
  check(await page.evaluate(() => window.__routeCameraCalls) === 0, "404 recovery preserves the DMS access guard and keeps camera off");
  await page.goto(`${base}/admin`);
  await page.waitForURL("**/login");
  check(!scripts.some(path => /PatientStatistics/.test(path)), "medical admin guard rejects before loading its page");
  await page.evaluate(() => { localStorage.setItem("dms_auth_token_v1", "route-test-only"); localStorage.setItem("dms_auth_driver_v1", "route-fixture"); });
  scripts.length = 0; delayAuth = true;
  await page.goto(`${base}/test3`, { waitUntil: "domcontentloaded" });
  await page.getByText("Đang kiểm tra phiên DMS với máy chủ…").waitFor();
  check(!scripts.some(path => /SmartDriverCockpit/.test(path)), "pending server verification does not fetch cockpit chunk");
  delayAuth = false; releaseAuth();
  await page.getByRole("heading", { name: "Smart Driver Cockpit" }).waitFor();
  check(scripts.some(path => /SmartDriverCockpit/.test(path)), "authenticated route loads its cockpit chunk");
  check(!scripts.some(path => /ADASSimulation|RoadDrivingDemo|PatientStatistics|khanhku|vippoint/.test(path)), "cockpit avoids unrelated page chunks");
  check(await page.evaluate(() => window.__routeCameraCalls) === 0, "lazy cockpit welcome preserves explicit ignition");
  check(errors.length === 0, "normal production route transitions have no page errors");
  failChunk = true;
  await page.reload();
  await page.getByTestId("route-load-error").waitFor();
  const failureCount = chunkFailures;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  check(failureCount > 0 && failureCount <= 2 && chunkFailures === failureCount, `failed module preload/import stays bounded without an automatic retry loop (${failureCount})`);
  check(await page.evaluate(() => window.__routeCameraCalls) === 0, "chunk failure never opens camera");
  check(await page.getByRole("button", { name: "Tải lại trang", exact: true }).isVisible(), "chunk failure offers explicit reload recovery");
  failChunk = false;
  const authChecks = apiCalls.filter(path => path === "/api/auth/me").length;
  await page.getByRole("button", { name: "Tải lại trang", exact: true }).click();
  await page.getByRole("heading", { name: "Smart Driver Cockpit" }).waitFor();
  check(apiCalls.filter(path => path === "/api/auth/me").length > authChecks, "manual reload revalidates the server session");
  check(await page.evaluate(() => window.__routeCameraCalls) === 0, "recovery returns to welcome without auto camera");
  check(!apiCalls.some(path => /session\/(start|end|alert)|identity\/register|submission/.test(path)), "route checks never create sessions, events or enrollment");
  return { scope: "production route chunks, API mocks, no real camera/identity accuracy", passed, chunkFailures, expectedImportFailureErrors: errors };
}
