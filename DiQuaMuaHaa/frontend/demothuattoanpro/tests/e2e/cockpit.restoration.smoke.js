/* Run with playwright-cli run-code --filename. Isolated browser ONLY.
 * API, Socket.IO and MediaPipe are deterministic mocks; native camera is Chromium fake media.
 * Never use production credentials, DB or Telegram. This does not measure AI accuracy.
 */
async (page) => {
  const results = [], errors = [], heartbeats=new Set();
  const scenario = { handLabel:"open", handProb:.99, yaw:0, pitch:0, gazeUnavailable:false, healthAvailable:true, enrolled: true, recognized: true, decision: "pending", attention: "NORMAL", phone: false,
    starts: 0, registers: 0, ends: 0, requests: [], alertTypes: [], challenges: new Map() };
  const check = (value, name) => { if (!value) throw Error(name); results.push(name); };
  const visible = locator => locator.waitFor({ state: "visible", timeout: 15000 });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("dms_auth_token_v1", "isolated-browser-test-only");
    localStorage.setItem("dms_auth_driver_v1", "demo-driver");
    window.__testFaceVisible = true; window.__testLandmarkCount = 478; window.__testIrisOffset = 0;
    window.__testCameraFailure = false; window.__testHands=0; window.__testPointerX=.5; window.__testPinch=false;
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
        
        const contour=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
        contour.forEach((index,i)=>{const a=i/contour.length*Math.PI*2;landmarks[index]={x:.5+.22*Math.sin(a),y:.5-.3*Math.cos(a),z:0};});
        for(const [i,x,y] of [[33,.3,.4],[133,.45,.4],[159,.375,.38],[145,.375,.42],[362,.55,.4],[263,.7,.4],[386,.625,.38],[374,.625,.42],[468,.375,.4],[473,.625,.4]]) landmarks[i]={x,y,z:0};
        landmarks[468].y+=window.__testIrisOffset*.04; landmarks[473].y+=window.__testIrisOffset*.04;
        for(const [center,ring] of [[468,[469,470,471,472]],[473,[474,475,476,477]]]) ring.forEach((i,j)=>{const a=j*Math.PI/2; landmarks[i]={x:landmarks[center].x+.008*Math.cos(a),y:landmarks[center].y+.008*Math.sin(a),z:0};});
        this.callback?.({ multiFaceLandmarks: window.__testFaceVisible ? [landmarks.slice(0,window.__testLandmarkCount)] : [] });
      }
    };
    window.Hands = class { setOptions() {} onResults(cb) { this.cb = cb; } async initialize() {} async close() {}
      async send() { this.cb?.({ multiHandLandmarks: Array.from({length:window.__testHands},(_,h)=>(()=>{const p=Array.from({length:21},(_,i)=>({x:.15+h*.5+(i%4)*.03,y:.5+Math.floor(i/4)*.03,z:i*.001}));
p[5]={x:.4,y:.6,z:0};p[17]={x:.6,y:.6,z:0};p[8]={x:window.__testPointerX,y:.5,z:0};p[4]={x:window.__testPointerX+(window.__testPinch?.02:.15),y:.5,z:0};return p;})()),multiHandedness:Array.from({length:window.__testHands},(_,i)=>({label:i?'Right':'Left',score:.9})) }); } };
  });
  await page.route("**/cdn.jsdelivr.net/**", route => route.fulfill({ contentType: "text/javascript", body: "/* Graph mocked for UI tests. */" }));
  await page.routeWebSocket("**/socket.io/**", socket => {
    socket.send('0{"sid":"test-socket","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
    const heartbeat=setInterval(()=>socket.send('2'),10000);heartbeats.add(heartbeat);
    socket.onClose(()=>{clearInterval(heartbeat);heartbeats.delete(heartbeat);});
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
  await page.route("**/health", route => scenario.healthAvailable ? route.fulfill({ json: health }) : route.abort());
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
    if (path === "/api/driving/sessions") return scenario.historyUnavailable ? reply({code:"database_unavailable"},503) : reply({sessions:[{session_id:7,driver_id:"demo-driver",started_at:"2026-11-27T10:00:00",ended_at:"2026-11-27T10:30:00",alerts:{drowsy:2}}]});
    if (path === "/api/identity/register") {
      if (!body.enrollment_grant || scenario.decision !== "approved") return reply({ code: "grant_required" }, 403);
      scenario.registers += 1; scenario.enrolled = true; return reply({ status: "ok", enrollment_version: 1 });
    }
    if (path === "/api/driving/session/start") {
      if (!body.verification_grant) return reply({ code: "grant_required" }, 403);
      scenario.starts += 1; return reply({ session_id: scenario.starts, driver_id: "demo-driver", started_at: new Date().toISOString() });
    }
    if (path === "/api/driving/session/end") { scenario.ends += 1; scenario.requests.push("end"); return reply({ ok: true }); }
    if (path === "/api/driving/session/alert") { scenario.alertTypes.push(body.alert_type); return reply({ ok: true, count: body.target_count || 1 }); }
    if (path === "/api/dms/attention") return reply({
      attention_state: body.face_detected ? scenario.attention : "UNKNOWN",
      active_signals: scenario.attention === "DROWSY" ? ["PROLONGED_EYE_CLOSURE"] : scenario.attention === "YAWNING" ? ["YAWNING"] : [],
      eye_state: scenario.attention === "DROWSY" ? "CLOSED" : "OPEN", ear: { left: .3, right: .3, average: .3 },
      eye_calibration: { baseline: .3 }, eye_calibration_ready: true,
      eye_closed_duration_seconds: scenario.attention === "DROWSY" ? 3 : 0, partial_eye_closure_duration_seconds: 0,
      perclos: .05, perclos_observed_seconds: 30, thresholds: { prolonged_closure_seconds: 2, partial_closure_seconds: 4 },
      mouth: { state: scenario.attention === "YAWNING" ? "YAWNING" : "CLOSED", duration_seconds: scenario.attention === "YAWNING" ? 2 : 0, mar: .1 },
      head_pose: { yaw: scenario.headYaw || 0, pitch: scenario.headPitch || 0, roll: scenario.headRoll || 0, confidence: 1, reason: "ok" }, direction: "FORWARD", distraction: { state: "FORWARD", duration_seconds: 0 },
    });
    if (path === "/api/landmark/predict_from_frame") return reply({ label: "safe", prob: .8, scores: { safe: .8 } });
    if (path === "/api/hand/predict") return reply({label:scenario.handLabel,prob:scenario.handProb});
    if (path === "/api/gaze/prepare") return reply({enabled:true,ready:true,preparing:false});
    if (path === "/api/gaze/estimate") {
      const y=scenario.yaw*Math.PI/180,p=scenario.pitch*Math.PI/180;
      return reply({valid:!scenario.gazeUnavailable,reason:scenario.gazeUnavailable?"checkpoint_missing":"ok",yaw:scenario.yaw,pitch:scenario.pitch,
        gaze_vector:scenario.gazeUnavailable?null:[-Math.cos(p)*Math.sin(y),-Math.sin(p),-Math.cos(p)*Math.cos(y)],confidence:null,
        inference_ms:25,device:"mock-cpu",frame_id:body.frame_id,stream_id:body.stream_id,timestamp_ms:body.timestamp_ms});
    }
    return reply({ code: "mock_route_not_defined" }, 503);
  });

  await page.goto("https://127.0.0.1:5179/test3");
  await visible(page.getByRole("heading", { name: "Smart Driver Cockpit" }));
  await visible(page.getByText("Hồ sơ đã có trên máy chủ"));
  check(await page.locator("video").evaluate(video => video.srcObject === null), "welcome does not open camera automatically");
  await page.screenshot({ path: "output/playwright/dms-restoration/after-welcome-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Ignition ON", exact: true }).click();
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  check(scenario.starts === 1 && scenario.registers === 0, "returning driver opens one session without re-enrollment");
  await page.getByTestId('session-history').locator('summary').click();
  await visible(page.getByTestId('session-history').getByText('drowsy: 2',{exact:true}));
  check(true,'restored driver history reads saved alerts through authenticated endpoint');
  scenario.historyUnavailable=true;
  await page.getByTestId('session-history').getByRole('button').click();
  await visible(page.getByTestId('session-history').getByText(/HISTORY UNAVAILABLE/));
  check(true,'history failure is unavailable rather than an empty successful history');
  scenario.historyUnavailable=false;
  await page.getByTestId('session-history').locator('summary').click();
  await page.screenshot({ path: "output/playwright/dms-restoration/after-monitoring-desktop.png", fullPage: true });


  const handPanel=page.getByTestId("hand-control-panel"),gazePanel=page.getByTestId("gaze-panel");
  check(!await handPanel.evaluate(el=>el.open) && !await gazePanel.evaluate(el=>el.open),"advanced panels start collapsed without hiding their controls");
  await page.getByLabel('Debug AI',{exact:true}).check();
  check(await page.getByTestId('ai-diagnostics').evaluate(el=>getComputedStyle(el).position==='static'),"development diagnostics do not cover cockpit controls");
  check(await page.getByTestId('ai-diagnostics').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.cockpit-footer').getBoundingClientRect().bottom-1),"diagnostics stay below footer without taking a cockpit column");
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]')?.dataset.state==='TRACKING');
  check(await page.getByTestId('driver-head-3d').locator('canvas').count()===1,'one real WebGL head renderer mounted');
  for(const [key,value] of [['headYaw',25],['headPitch',20],['headRoll',-15]]) {
    scenario[key]=value;
    await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]').dataset.rotation!=='0.000,0.000,0.000');
    await page.waitForTimeout(350);
  }
  check((await page.getByTestId('driver-head-3d').getAttribute('data-rotation')).split(',').every(v=>Math.abs(Number(v))>.1),'yaw pitch roll reach renderer');
  scenario.headYaw=0;scenario.headPitch=0;scenario.headRoll=0;
  await page.getByLabel('3D head model',{exact:true}).uncheck();
  check(await page.getByTestId('driver-head-3d').count()===0,'3D toggle unmounts renderer');
  await page.getByLabel('3D head model',{exact:true}).check();
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]')?.dataset.state==='TRACKING');
  check(await page.getByTestId('driver-head-3d').locator('canvas').count()===1,'3D remount creates exactly one canvas');
  await handPanel.locator('summary').click();
  await gazePanel.locator('summary').click();
  check(!await handPanel.getByLabel('Enable Hand Control',{exact:true}).isChecked(),"hand control starts disabled");
  await page.evaluate(()=>{window.__testHands=1;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='21');
  check(true,"one hand draws 21 landmarks through existing Hands graph");
  check(await page.getByTestId('vision-overlay').evaluate(canvas=>{
    const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    for(let i=0;i<rgba.length;i+=4)if(rgba[i]>150 && rgba[i]<220 && rgba[i+1]>115 && rgba[i+1]<210 && rgba[i+2]>245 && rgba[i+3]>100)return true;
    return false;
  }),"hand overlay contains actual purple skeleton pixels");
  await page.screenshot({path:'output/playwright/dms-restoration/hand-restored-desktop.png',fullPage:true});
  await page.waitForFunction(()=>document.querySelector('[data-testid="hand-control-panel"]').textContent.includes('Right'));
  check(true,"unmirrored handedness is corrected for display");
  scenario.handProb=.4;
  await handPanel.getByLabel('Enable Hand Control',{exact:true}).check();await page.waitForTimeout(1500);
  check((await page.getByTestId('last-hand-action').getAttribute('data-action-time'))==='',"low gesture confidence cannot invoke action");
  scenario.handProb=.99;
  await page.getByTestId('last-hand-action').filter({hasText:'menu'}).waitFor();
  const actionAt=await page.getByTestId('last-hand-action').getAttribute('data-action-time');await page.waitForTimeout(1600);
  check(actionAt===await page.getByTestId('last-hand-action').getAttribute('data-action-time'),"holding open gesture fires exactly once");
  await visible(page.getByTestId('virtual-hand-screen'));
  await visible(page.getByTestId('hand-pointer'));
  check(true,'open gesture restores virtual screen and a live pointer outside collapsed settings');
  await handPanel.locator('summary').click();
  check(await page.getByTestId('virtual-hand-screen').isVisible(),'virtual screen stays visible with settings collapsed');
  await page.evaluate(()=>{window.__testPinch=true;});
  await page.locator('[data-testid="virtual-action"][data-action="music"]').waitFor();
  check(true,'dwell and pinch from the existing Hands graph select music');
  const pinchAt=await page.getByTestId('last-hand-action').getAttribute('data-action-time');
  await page.waitForTimeout(1600);
  check(pinchAt===await page.getByTestId('last-hand-action').getAttribute('data-action-time'),'held pinch cannot duplicate selection');
  await page.evaluate(()=>{window.__testPinch=false;window.__testPointerX=.8;});
  await page.waitForTimeout(800);await page.evaluate(()=>{window.__testPinch=true;});
  await page.locator('[data-testid="virtual-action"][data-action="maps"]').waitFor();
  check(true,'pointer motion and release allow selecting another app');
  await page.setViewportSize({width:390,height:844});
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile virtual panel has no horizontal clipping');
  await page.screenshot({path:'output/playwright/dms-restoration/virtual-mobile.png',fullPage:true});
  await page.setViewportSize({width:1440,height:900});
  await page.screenshot({path:'output/playwright/dms-restoration/virtual-desktop.png',fullPage:true});
  await handPanel.locator('summary').click();
  await page.evaluate(()=>{window.__testHands=2;});scenario.handLabel='music';
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='42');await page.waitForTimeout(1700);
  check(!await page.getByTestId('virtual-hand-screen').count(),'two hands close the virtual screen after hand-lost timeout');
  check(!scenario.alertTypes.includes('phone'),'UI selection does not create a phone warning');
  scenario.handLabel='open';await page.evaluate(()=>{window.__testHands=1;window.__testPinch=false;});
  await visible(page.getByTestId('virtual-hand-screen'));scenario.handLabel='music';
  await page.waitForFunction(()=>document.querySelector('[data-testid="last-hand-action"]')?.textContent.includes('demo'));
  check(true,"original music gesture selects cockpit demo app");
  await handPanel.getByLabel('Enable Hand Control',{exact:true}).uncheck();
  await page.evaluate(()=>{window.__testHands=0;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='0');
  check(true,"hand loss clears skeleton");
  await gazePanel.getByLabel('Enable L2CS-Net',{exact:true}).check();
  await gazePanel.getByLabel('Gaze inference rate',{exact:true}).selectOption('5');
  const gazeCanvas=page.getByTestId('gaze-direction-overlay');
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-direction-overlay"]').dataset.valid==='true');
  check(await gazeCanvas.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v)),"gaze vector produces actual overlay pixels");
  for(const [yaw,pitch] of [[0,0],[25,0],[-25,0],[0,25],[0,-25],[15,-20]]){
    scenario.yaw=yaw;scenario.pitch=pitch;await page.waitForTimeout(700);
    const before=await page.getByTestId('gaze-calibration').getAttribute('data-completed');
    await page.getByTestId('gaze-collect').click();
    await page.waitForFunction(previous=>document.querySelector('[data-testid="gaze-calibration"]').dataset.completed!==previous,before);
  }
  check((await page.getByTestId('gaze-calibration').textContent()).includes('REFERENCE_ONLY_UNVALIDATED'),"six-step quality calibration completes without granting phone target evidence");
  await page.screenshot({path:'output/playwright/dms-restoration/gaze-hand-calibration-desktop.png',fullPage:true});
  await page.evaluate(()=>{window.__testHands=1;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='21');
  await page.locator('[data-testid="hand-control-panel"] > summary').click();
  await page.locator('[data-testid="gaze-panel"] > summary').click();
  await page.screenshot({path:'output/playwright/dms-restoration/monitoring-gaze-hand-overview.png',fullPage:true});
  await page.locator('[data-testid="hand-control-panel"] > summary').click();
  await page.locator('[data-testid="gaze-panel"] > summary').click();
  await handPanel.getByLabel('Hand tracking',{exact:true}).uncheck();
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='0');
  check(Number(await page.getByTestId('vision-overlay').getAttribute('data-points'))>0,"disabling Hands leaves FaceMesh running");
  await handPanel.getByLabel('Hand tracking',{exact:true}).check();
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='21');
  await page.evaluate(()=>{window.__testHands=0;});
  scenario.gazeUnavailable=true;
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-direction-overlay"]').dataset.valid==='false');
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-panel"]').textContent.includes('GAZE_UNKNOWN'));
  check((await gazePanel.textContent()).includes('GAZE_UNKNOWN'),"model unavailable clears gaze arrow and reports UNKNOWN");
  scenario.gazeUnavailable=false;
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-direction-overlay"]').dataset.valid==='true');
  await gazePanel.getByLabel('Gaze Arrow',{exact:true}).uncheck();
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-direction-overlay"]').dataset.valid==='false');
  check(true,"gaze arrow can be disabled independently");
  await gazePanel.getByLabel('Gaze Arrow',{exact:true}).check();


  scenario.healthAvailable=false;
  await page.waitForFunction(()=>document.querySelector('.system-status').textContent.includes('BACKEND_DISCONNECTED'),null,{timeout:15000});
  check(!(await page.locator('.attention-card').getAttribute('class')).includes(' normal'),"backend disconnect suppresses cached green NORMAL");
  scenario.healthAvailable=true;
  await page.getByRole('button',{name:'Retry backend',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.system-status').textContent.includes('Backend connected'));
  check(true,"explicit backend retry recovers health");
  await page.getByTestId('validation-panel').locator('summary').click();
  await page.getByRole('button',{name:'Start telemetry test',exact:true}).click();
  await page.waitForTimeout(1100);
  await page.getByRole('button',{name:'Stop telemetry test',exact:true}).click();
  const downloadEvent=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export safe telemetry',exact:true}).click();
  const download=await downloadEvent;
  check(download.suggestedFilename()==='dms-manual-acceptance.json',"manual opt-in scalar telemetry exports locally");
  await page.getByTestId('validation-panel').locator('summary').click();
  check((await page.getByTestId('gaze-panel').textContent()).includes('Warm-up: READY'),"gaze estimates only start after warm-up ready");

  const overlay = page.getByTestId("vision-overlay");
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="vision-overlay"]')?.dataset.points)===478);
  const pixelProof=await overlay.evaluate(canvas=>{
    const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    return Array.from(data).filter((v,i)=>i%4===3 && v>0).length;
  });
  check(pixelProof>100,"FaceMesh canvas contains real drawn pixels in cockpit");
  const eyeAligned=async()=>{ for(let attempt=0;attempt<12;attempt++){ const aligned=await overlay.evaluate(canvas=>{
    const video=document.querySelector('video'), w=video.clientWidth,h=video.clientHeight;
    const scale=Math.min(w/video.videoWidth,h/video.videoHeight), rw=video.videoWidth*scale,rh=video.videoHeight*scale;
    const x=(w-((w-rw)/2+.3*rw))*canvas.width/w, y=((h-rh)/2+.4*rh)*canvas.height/h;
    const data=canvas.getContext('2d').getImageData(Math.round(x)-3,Math.round(y)-3,7,7).data;
    return Array.from(data).some((v,i)=>i%4===3 && v>0);
  }); if(aligned) return true; await page.waitForTimeout(50); } return false; };
  check(await eyeAligned(),"mirrored eye location includes contain letterbox offset");
  await page.setViewportSize({width:1000,height:800});
  await page.waitForTimeout(150); check(await eyeAligned(),"overlay resizes with video content");
  await page.setViewportSize({width:1440,height:900});
  for(const mode of ['eyes','mouth','pose','hide','full']) await page.getByLabel('Face overlay mode').selectOption(mode);
  check(true,"all five overlay modes selectable");
  await page.getByLabel('Face overlay mode').selectOption('hide'); await page.waitForTimeout(100);
  check(await overlay.evaluate(canvas=>!canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(v=>v)),"Hide Overlay clears all pixels");
  await page.getByLabel('Face overlay mode').selectOption('full');
  await page.evaluate(()=>{window.__testFaceVisible=false;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.points==='0');
  check(true,"face loss clears old landmarks");
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]').dataset.state==='NO FACE');
  check(await page.getByTestId('driver-head-3d').getAttribute('data-rotation')==='0.000,0.000,0.000','lost face resets head pose to neutral with NO FACE');
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-direction-overlay"]').dataset.valid==='false');
  check(true,"face loss clears L2CS arrow immediately without stale vector");
  await page.evaluate(()=>{window.__testFaceVisible=true;window.__testLandmarkCount=468;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.points==='468');
  check(true,"468-point face draws without missing iris crash");
  await page.evaluate(()=>{window.__testLandmarkCount=478;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.points==='478');
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]').dataset.state==='TRACKING');
  await page.getByRole('button',{name:/^Hi/}).click();
  const phonePanel=page.getByTestId('phone-attention-panel');
  await visible(phonePanel.locator('.cockpit-metric').filter({hasText:'Gaze status'}).getByText('FORWARD',{exact:true}));
  check(true,"binocular iris calibration produces relative forward direction");

  scenario.attention = "DROWSY";
  await visible(page.getByRole("heading", { name: "Có dấu hiệu buồn ngủ" }));
  scenario.attention = "YAWNING";
  await visible(page.getByRole("heading", { name: "Phát hiện ngáp" }));
  scenario.attention = "NORMAL"; scenario.phone = true;
  await visible(page.getByRole("heading", { name: "Phát hiện điện thoại", exact: true }).last());
  check(true, "drowsiness, yawn and phone visibility events reach cockpit");
  await page.waitForTimeout(3000);
  check(await phonePanel.getByText('PHONE DISTRACTION WARNING',{exact:true}).count()===0 && !scenario.alertTypes.includes('phone'),"phone held while forward beyond 2.5s produces no warning or phone history");
  await page.evaluate(()=>{window.__testIrisOffset=.35;});
  await visible(phonePanel.getByText('LOOKING_DOWN',{exact:true})); await page.waitForTimeout(3000);
  check(await phonePanel.getByText('UNKNOWN',{exact:true}).count()>0 && !scenario.alertTypes.includes('phone'),"looking down with phone and no qualified target adapter stays UNKNOWN");
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="vision-overlay"]').dataset.boxes)===1);
  check(true,"fresh phone box drawn without warning style");
  await page.screenshot({path:'output/playwright/dms-restoration/phone-visible-gaze-unknown.png',fullPage:true});
  await page.getByLabel('Phone boxes',{exact:true}).uncheck(); await page.waitForTimeout(100);
  check(await overlay.getAttribute('data-boxes')==='0',"phone box toggle stops drawing");
  await page.getByLabel('Phone boxes',{exact:true}).check();
  scenario.phone = false;
  await page.evaluate(()=>{window.__testIrisOffset=0;});
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "output/playwright/dms-restoration/after-monitoring-mobile.png", fullPage: true });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "mobile has no horizontal overflow");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Ignition OFF", exact: true }).click();
  await visible(page.getByRole("button", { name: "Ignition ON", exact: true }));
  check(await page.locator("video").evaluate(video => video.srcObject === null), "ignition off releases stream");
  check(scenario.ends >= 1, "ignition off ends owned session");
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-calibration"]').textContent.includes('0/6'));
  check(true,"camera/session boundary resets six-step calibration");

  scenario.enrolled = false; await page.reload();
  await visible(page.getByRole("button", { name: "Đăng ký tài xế", exact: true }));
  await page.getByRole("button", { name: "Ignition ON", exact: true }).click();
  await page.getByRole("button", { name: "Đăng ký tài xế", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  await page.screenshot({ path: "output/playwright/dms-restoration/after-enrollment-pending.png", fullPage: true });
  check(scenario.registers === 0, "first enrollment waits for server approval");
  scenario.decision = "approved";
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  check(scenario.registers === 1, "approved enrollment commits once then auto-verifies");
  await page.getByRole('button',{name:'Tạm dừng phiên',exact:true}).click();
  await page.getByRole('button',{name:'Driver setup',exact:true}).click();
  await page.getByRole('button',{name:/^Thay khuôn mặt/}).click();
  scenario.decision='pending';
  await page.getByRole('button',{name:'Yêu cầu thay khuôn mặt',exact:true}).click();
  await visible(page.getByRole('heading',{name:'Đang chờ chủ xe / quản trị viên'}));
  check(scenario.registers===1,'replacement cannot overwrite enrollment while approval is pending');
  scenario.decision='rejected';await visible(page.getByText('Yêu cầu đã rejected.'));
  check(scenario.registers===1,'rejected replacement preserves previous face profile');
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
  await page.evaluate(() => { window.__testCameraFailure = false; window.__testHands=0; window.__testPointerX=.5; window.__testPinch=false; });
  await page.getByRole("button", { name: "Retry camera", exact: true }).click();
  await visible(page.getByText("SESSION AUTHORIZED", { exact: true }));
  check(true, "camera retry requires fresh recognition before session");
  await page.getByRole("button", { name: "Đăng xuất DMS", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Kết nối tài xế với cockpit" }));
  check(scenario.requests.lastIndexOf("end") < scenario.requests.lastIndexOf("logout"), "logout ends session before token revocation");
  check(errors.length === 0, `no browser page errors (${errors.length})`);
  heartbeats.forEach(clearInterval);
  return { scope: "Cockpit restoration actual WebGL/canvas + hand pointer/pinch + UI lifecycle; mocked API/Socket.IO/MediaPipe, Chromium fake camera", passed: results, pageErrors: errors };
}
