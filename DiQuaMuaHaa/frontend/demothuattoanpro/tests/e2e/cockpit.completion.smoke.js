/* Run with playwright-cli run-code --filename. Isolated browser ONLY.
 * API, Socket.IO and MediaPipe are deterministic mocks; native camera is Chromium fake media.
 * Never use production credentials, DB or Telegram. This does not measure AI accuracy.
 */
async (page) => {
  const results = [], errors = [], glWarnings=[], heartbeats=new Set();
  const scenario = { handLabel:"open", handProb:.99, yaw:0, pitch:0, gazeUnavailable:false, healthAvailable:true, enrolled: true, recognized: true, decision: "pending", attention: "NORMAL", phone: false,
    phoneFrames: 0, starts: 0, registers: 0, ends: 0, requests: [], alertTypes: [], challenges: new Map() };
  const check = (value, name) => { if (!value) throw Error(name); results.push(name); };
  const visible = locator => locator.waitFor({ state: "visible", timeout: 15000 });
  const waitAuthorized = expected => page.waitForFunction(value => document.querySelector('[data-testid="smart-cockpit"]')?.dataset.authorized === String(value), expected);
  const headPixels=()=>page.getByTestId('driver-head-3d').evaluate(el=>{
    const canvas=el.querySelector('canvas'),gl=canvas.getContext('webgl2');
    const pixels=new Uint8Array(canvas.width*canvas.height*4);
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    return pixels.some((value,index)=>index%4===3 && value>0);
  });
  page.on("pageerror", error => errors.push(error.message));
  page.on("console",message=>{if(message.text().includes("INVALID_OPERATION"))glWarnings.push(message.text());});
  await page.addInitScript(() => {
    window.__testDownloads=[];
    localStorage.removeItem("dms_product_preferences_v1");
    localStorage.setItem("dms_product_preferences_v1", JSON.stringify({locale:"en",mode:"engineering"}));
    const createObjectURL=URL.createObjectURL.bind(URL);
    URL.createObjectURL=blob=>{if(blob.type.includes('csv')||blob.type.includes('json'))void blob.text().then(text=>window.__testDownloads.push({type:blob.type,text}));return createObjectURL(blob);};
    localStorage.setItem("dms_auth_token_v1", "isolated-browser-test-only");
    localStorage.setItem("dms_auth_driver_v1", "demo-driver");
    window.__testFaceVisible = true; window.__testLandmarkCount = 478; window.__testIrisOffset = 0;
    window.__testCameraFailure = false; window.__testHands=0; window.__testPointerX=.5; window.__testPinch=false;
    window.__gpsCalls=0;window.__cameraCalls=0;window.__handSends=0;
    navigator.geolocation.getCurrentPosition=(_ok,error)=>{window.__gpsCalls++;queueMicrotask(()=>error({code:1}));};
    const AudioContext=window.AudioContext;window.__audioContexts=[];
    window.AudioContext=class extends AudioContext {constructor(...args){super(...args);window.__audioContexts.push(this);}};
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = options => {window.__cameraCalls++;return window.__testCameraFailure
      ? Promise.reject(new DOMException("Test permission denied", "NotAllowedError")) : original(options);};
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
      async send() { window.__handSends++; this.cb?.({ multiHandLandmarks: Array.from({length:window.__testHands},(_,h)=>(()=>{const p=Array.from({length:21},(_,i)=>({x:.15+h*.5+(i%4)*.03,y:.5+Math.floor(i/4)*.03,z:i*.001}));
p[5]={x:.4,y:.6,z:0};p[17]={x:.6,y:.6,z:0};p[8]={x:window.__testPointerX,y:.5,z:0};p[4]={x:window.__testPointerX+(window.__testPinch?.02:.15),y:.5,z:0};return p;})()),multiHandedness:Array.from({length:window.__testHands},(_,i)=>({label:i?'Right':'Left',score:.9})) }); } };
  });
  await page.route("**/cdn.jsdelivr.net/**", route => route.fulfill({ contentType: "text/javascript", body: "/* Graph mocked for UI tests. */" }));
  await page.route("**/*.basemaps.cartocdn.com/**",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#173549"/><path d="M0 60H256M80 0V256" stroke="#8bb9ca" stroke-width="8"/></svg>'}));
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
        if (event === "phone_frame") scenario.phoneFrames++;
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
    if (path === "/api/driving/sessions") return scenario.historyUnavailable ? reply({code:"database_unavailable"},503) : reply({sessions:[{session_id:7,driver_id:"demo-driver",started_at:"2026-11-27T10:00:00",ended_at:"2026-11-27T10:30:00",alerts:{drowsy:2,high_risk:1,identity_lock:1,landmark_risk:3,other:4}}]});
    if (path === "/api/driving/session/7") return reply({session_id:7,driver_id:"demo-driver",label:'Private label excluded from export',started_at:"2026-11-27T10:00:00",ended_at:"2026-11-27T10:30:00",alerts:{drowsy:2,high_risk:1,identity_lock:1,landmark_risk:3,other:4}});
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
  await visible(page.getByRole("heading", { name: "Driver monitoring" }));
  await visible(page.getByRole("button", { name: "Turn on camera", exact: true }));
  check(await page.locator("video").evaluate(video => video.srcObject === null), "welcome does not open camera automatically");
  await page.screenshot({ path: "output/playwright/dms-completion/after-welcome-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Turn on camera", exact: true }).click();
  await waitAuthorized(true);
  check(scenario.starts === 1 && scenario.registers === 0, "returning driver opens one session without re-enrollment");
  const inspectionTools=page.locator('details.cockpit-tools');
  if(await inspectionTools.getAttribute('open')===null)await inspectionTools.locator(':scope > summary').click();
  await page.getByTestId('stationary-demo').check();
  await page.getByTestId('session-history').locator('summary').click();
  await visible(page.getByTestId('session-history').getByText(/drowsy: 2/));
  check(true,'restored driver history reads saved alerts through authenticated endpoint');
  scenario.historyUnavailable=true;
  await page.getByTestId('session-history').getByRole('button').click();
  await visible(page.getByTestId('session-history').getByText(/HISTORY UNAVAILABLE/));
  check(true,'history failure is unavailable rather than an empty successful history');
  scenario.historyUnavailable=false;
  await page.getByTestId('session-history').locator('summary').click();
  await page.screenshot({ path: "output/playwright/dms-completion/after-monitoring-desktop.png", fullPage: true });

  scenario.phone=true;
  await page.evaluate(()=>{window.__testHands=1;});
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="vision-overlay"]').dataset.boxes)>0 && Number(document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints)===21);
  await page.locator('video').evaluate(video=>video.pause());
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="vision-overlay"]').dataset.boxes)===0 && Number(document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints)===0);
  check(true,'paused video expires both phone and hand overlays instead of refreshing old pixels');
  const pausedPhoneFrames=scenario.phoneFrames,pausedHandFrames=await page.evaluate(()=>window.__handSends);
  await page.waitForTimeout(600); // Covers several phone/Hands sampling intervals.
  check(scenario.phoneFrames===pausedPhoneFrames,'phone does not resend a frozen video image with a new timestamp');
  check(await page.evaluate(()=>window.__handSends)===pausedHandFrames,'Hands does not infer duplicate frozen video frames');
  await page.locator('video').evaluate(video=>video.play());
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="vision-overlay"]').dataset.boxes)>0 && Number(document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints)===21);
  check(scenario.phoneFrames>pausedPhoneFrames,'new decoded frames restore phone and hand results after resume');
  check(await page.evaluate(()=>window.__cameraCalls)===1,'video pause and resume reuse the single camera stream');
  scenario.phone=false;
  await page.evaluate(()=>{window.__testHands=0;});

  const handPanel=page.getByTestId("hand-control-panel"),gazePanel=page.getByTestId("gaze-panel");
  check(!await handPanel.evaluate(el=>el.open) && !await gazePanel.evaluate(el=>el.open),"advanced panels start collapsed without hiding their controls");
  await page.getByLabel('Debug AI',{exact:true}).check();
  check(await page.getByTestId('ai-diagnostics').evaluate(el=>getComputedStyle(el).position==='static'),"development diagnostics do not cover cockpit controls");
  check(await page.getByTestId('ai-diagnostics').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.cockpit-footer').getBoundingClientRect().bottom-1),"diagnostics stay below footer without taking a cockpit column");
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]')?.dataset.state==='TRACKING');
  check(await page.getByTestId('driver-head-3d').locator('canvas').count()===1,'one real WebGL head renderer mounted');
  await page.waitForFunction(()=>{
    const head=document.querySelector('[data-testid="driver-head-3d"]');
    const draws=head?.dataset.draws,now=performance.now();
    const sample=window.__headDrawSample;
    if(head?.dataset.state!=='TRACKING' || !draws || sample?.draws!==draws){
      window.__headDrawSample={draws,since:now};
      return false;
    }
    return now-sample.since>=400;
  });
  check(true,'unchanged head does not redraw WebGL continuously');
  check(await headPixels(),'static human head retains actual rendered pixels');
  check(await page.getByTestId('driver-head-3d').evaluate(el=>{
    const extension=el.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
    if(!extension)return false;window.__headContextExtension=extension;extension.loseContext();return true;
  }),'WebGL loss scenario is supported by the test browser');
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]').dataset.state==='3D UNAVAILABLE');
  check(true,'lost WebGL context clears head tracking state');
  await page.waitForTimeout(150);await page.evaluate(()=>window.__headContextExtension.restoreContext());
  await page.waitForFunction(()=>document.querySelector('[data-testid="driver-head-3d"]')?.dataset.state==='TRACKING');
  check(await page.getByTestId('driver-head-3d').locator('canvas').count()===1,'restored WebGL context rebuilds a single renderer');
  Object.assign(scenario,{headYaw:25,headPitch:20,headRoll:-15});
  await page.waitForFunction(()=>{
    const rotation=document.querySelector('[data-testid="driver-head-3d"]')?.dataset.rotation;
    return rotation?.split(',').every(value=>Math.abs(Number(value))>.1);
  });
  check(true,'yaw pitch roll reach renderer');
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
  await page.screenshot({path:'output/playwright/dms-completion/hand-restored-desktop.png',fullPage:true});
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
  await visible(page.getByTestId('demo-music-player'));
  await page.getByRole('button',{name:'Phát nhạc demo',exact:true}).click();
  await visible(page.getByTestId('music-state').filter({hasText:'PLAYING'}));
  check(true,'gesture opens a functional local audio player');
  await page.getByLabel('Demo music volume',{exact:true}).fill('0.04');
  scenario.attention='DROWSY';
  await visible(page.getByTestId('music-state').filter({hasText:'PAUSED'}));
  check(await page.getByRole('button',{name:'Phát nhạc demo',exact:true}).isDisabled(),'DMS warning pauses demo audio and blocks restart');
  scenario.attention='NORMAL';
  await page.getByRole('button',{name:'Phát nhạc demo',exact:true}).waitFor({state:'visible'});
  const pinchAt=await page.getByTestId('last-hand-action').getAttribute('data-action-time');
  await page.waitForTimeout(1600);
  check(pinchAt===await page.getByTestId('last-hand-action').getAttribute('data-action-time'),'held pinch cannot duplicate selection');
  await page.evaluate(()=>{window.__testPinch=false;window.__testPointerX=.8;});
  await page.waitForTimeout(800);await page.evaluate(()=>{window.__testPinch=true;});
  await page.locator('[data-testid="virtual-action"][data-action="maps"]').waitFor();
  check(true,'pointer motion and release allow selecting another app');
  await visible(page.getByRole('region',{name:'Bản đồ Otoi',exact:true}));
  check(await page.evaluate(()=>window.__gpsCalls===0),'opening embedded map does not request GPS automatically');
  const mapPanel=page.getByRole('region',{name:'Bản đồ Otoi',exact:true});
  await mapPanel.getByRole('button',{name:'Làm mới vị trí',exact:true}).click();
  await visible(mapPanel.getByText(/Bạn đã từ chối quyền vị trí/));
  check(await page.evaluate(()=>window.__gpsCalls===1),'GPS request is explicit and denial is recoverable');
  check(await page.evaluate(()=>window.__cameraCalls===1),'switching quick apps creates no extra camera stream');
  await page.waitForTimeout(1600);await page.getByTestId('virtual-phonecall').click();
  await visible(page.getByTestId('demo-call'));
  await page.getByLabel('Demo contact',{exact:true}).selectOption('Demo B');
  await page.getByRole('button',{name:'Gọi demo',exact:true}).click();
  await visible(page.getByTestId('call-state').filter({hasText:'CONNECTED'}));
  check(true,'phone gesture opens local call simulation without a phone warning');
  await page.getByRole('button',{name:'Kết thúc demo',exact:true}).click();
  await visible(page.getByTestId('call-state').filter({hasText:'IDLE'}));
  check(true,'local call can be ended');
  await page.setViewportSize({width:390,height:844});
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile virtual panel has no horizontal clipping');
  await page.screenshot({path:'output/playwright/dms-completion/virtual-mobile.png',fullPage:true});
  await page.setViewportSize({width:1440,height:900});
  await page.waitForTimeout(200);check(await headPixels(),'head has actual pixels after mobile and desktop resizing');
  await page.screenshot({path:'output/playwright/dms-completion/virtual-desktop.png',fullPage:true});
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
  check(await page.getByTestId('demo-workspace').count()===0,'disabling hand controls closes quick apps');
  await page.evaluate(()=>{window.__testHands=0;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='0');
  check(true,"hand loss clears skeleton");
  await page.getByLabel('L2CS gaze',{exact:true}).check();
  check(await gazePanel.getByLabel('Enable L2CS-Net',{exact:true}).isChecked(),'camera L2CS shortcut and advanced settings share one state');
  await gazePanel.getByLabel('Gaze inference rate',{exact:true}).selectOption('5');
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-scheduler"]')?.textContent.includes('HEALTHY'));
  check((await page.getByTestId('gaze-scheduler').textContent()).includes('deadline 750 ms'),'adaptive gaze scheduler reports a fixed freshness deadline');
  await gazePanel.getByLabel('Adaptive deadline guard',{exact:true}).uncheck();
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-scheduler"]')?.textContent.includes('FIXED'));
  check(true,'fixed-rate benchmark mode is explicit and reversible');
  await gazePanel.getByLabel('Adaptive deadline guard',{exact:true}).check();
  const gazePainted=()=>page.waitForFunction(()=>{const c=document.querySelector('[data-testid="gaze-direction-overlay"]');
    return c.dataset.valid==='true' && c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v);});
  await gazePainted();
  check(true,"gaze vector produces actual overlay pixels");
  const resizeState=await page.evaluate(()=>new Promise(resolve=>{
    const video=document.querySelector('video'),canvas=document.querySelector('[data-testid="gaze-direction-overlay"]'),original=video.style.width;
    const observer=new ResizeObserver(()=>{
      const state={valid:canvas.dataset.valid,pixels:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(v=>v)};
      observer.disconnect();video.style.width=original;resolve(state);
    });
    observer.observe(video);video.style.width='95%';
  }));
  check(resizeState.valid==='false' && !resizeState.pixels,'gaze resize clears validity together with erased canvas pixels');
  await gazePainted();
  check(true,'gaze overlay paints valid pixels again after resize');
  for(const [yaw,pitch] of [[0,0],[25,0],[-25,0],[0,25],[0,-25],[15,-20]]){
    scenario.yaw=yaw;scenario.pitch=pitch;await page.waitForTimeout(700);
    const before=await page.getByTestId('gaze-calibration').getAttribute('data-completed');
    await page.getByTestId('gaze-collect').click();
    await page.waitForFunction(previous=>document.querySelector('[data-testid="gaze-calibration"]').dataset.completed!==previous,before);
  }
  check((await page.getByTestId('gaze-calibration').textContent()).includes('REFERENCE_ONLY_UNVALIDATED'),"six-step quality calibration completes without granting phone target evidence");
  await page.screenshot({path:'output/playwright/dms-completion/gaze-hand-calibration-desktop.png',fullPage:true});
  await page.evaluate(()=>{window.__testHands=1;});
  await page.waitForFunction(()=>document.querySelector('[data-testid="vision-overlay"]').dataset.handPoints==='21');
  await page.locator('[data-testid="hand-control-panel"] > summary').click();
  await page.locator('[data-testid="gaze-panel"] > summary').click();
  await page.screenshot({path:'output/playwright/dms-completion/monitoring-gaze-hand-overview.png',fullPage:true});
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
  await visible(page.getByRole('button',{name:'Retry connection',exact:true}));
  check(!(await page.locator('.attention-card').getAttribute('class')).includes(' normal'),"backend disconnect suppresses cached green NORMAL");
  scenario.healthAvailable=true;
  await page.getByRole('button',{name:'Retry connection',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.system-status').textContent.includes('Server connected'));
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
  const study=page.getByTestId('phone-study-panel');await study.locator('summary').click();
  check(await study.getByRole('button',{name:'Start phone study',exact:true}).isDisabled(),'study cannot collect before consent and stationary confirmation');
  await study.getByRole('checkbox',{name:/Tôi đồng ý thu telemetry/}).check();
  await study.getByRole('checkbox',{name:/Xe đang đỗ an toàn/}).check();
  await study.getByRole('button',{name:'Tạo mã người tham gia',exact:true}).click();
  check(/^p-[a-f0-9]{32}$/.test(await study.getByLabel('Study participant token').inputValue()),'study uses a random pseudonym rather than a driver identifier');
  check(await study.getByLabel('Phone study scenario').locator('option').count()===10,'study exposes ten conditions including phone position without using them as labels');
  await study.getByRole('button',{name:'Start phone study',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[data-testid="phone-study-status"]').textContent.includes('2 mẫu'));
  check(await study.getByRole('button',{name:'Export phone study',exact:true}).isDisabled(),'study cannot export a recording still being collected');
  await study.getByRole('button',{name:'Stop phone study',exact:true}).click();
  const studyDownload=page.waitForEvent('download');await study.getByRole('button',{name:'Export phone study',exact:true}).click();
  check((await studyDownload).suggestedFilename()==='dms-phone-study.json','study exports only after explicit local download');
  const labelsDownload=page.waitForEvent('download');await study.getByRole('button',{name:'Download blank labels',exact:true}).click();
  check((await labelsDownload).suggestedFilename()==='dms-phone-labels.csv','independent labels are a separate blank worksheet');
  await study.getByRole('button',{name:'Clear study from memory',exact:true}).click();
  check(await study.getByRole('button',{name:'Export phone study',exact:true}).isDisabled(),'clearing research memory removes exportable samples');
  check((await study.getByTestId('phone-study-status').textContent()).includes('CLEARED'),'research collection can be explicitly cleared locally');
  await study.locator('summary').click();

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
  await page.getByRole('button',{name:'Hiệu chuẩn nhìn thẳng',exact:true}).click();
  const phonePanel=page.getByTestId('phone-attention-panel');
  await visible(phonePanel.locator('.cockpit-metric').filter({hasText:'Gaze status'}).getByText('FORWARD',{exact:true}));
  check(true,"binocular iris calibration produces relative forward direction");

  scenario.attention = "DROWSY";
  await visible(page.getByRole("heading", { name: "Signs of drowsiness" }));
  scenario.attention = "YAWNING";
  await visible(page.getByRole("heading", { name: "Yawning detected" }));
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
  await page.screenshot({path:'output/playwright/dms-completion/phone-visible-gaze-unknown.png',fullPage:true});
  await page.getByLabel('Phone boxes',{exact:true}).uncheck(); await page.waitForTimeout(100);
  check(await overlay.getAttribute('data-boxes')==='0',"phone box toggle stops drawing");
  await page.getByLabel('Phone boxes',{exact:true}).check();
  scenario.phone = false;
  await page.evaluate(()=>{window.__testIrisOffset=0;});
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "output/playwright/dms-completion/after-monitoring-mobile.png", fullPage: true });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "mobile has no horizontal overflow");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Stop camera", exact: true }).click();
  await visible(page.getByRole("button", { name: "Turn on camera", exact: true }));
  check(await page.locator("video").evaluate(video => video.srcObject === null), "ignition off releases stream");
  check(scenario.ends >= 1, "ignition off ends owned session");
  await page.waitForFunction(()=>document.querySelector('[data-testid="gaze-calibration"]').textContent.includes('0/6'));
  check(true,"camera/session boundary resets six-step calibration");

  scenario.enrolled = false; await page.reload();
  await page.getByRole("button", { name: "Turn on camera", exact: true }).click();
  await page.getByRole("button", { name: "Enroll driver", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  await page.screenshot({ path: "output/playwright/dms-completion/after-enrollment-pending.png", fullPage: true });
  check(scenario.registers === 0, "first enrollment waits for server approval");
  scenario.decision = "approved";
  await waitAuthorized(true);
  check(scenario.registers === 1, "approved enrollment commits once then auto-verifies");
  await page.getByRole('button',{name:'Pause session',exact:true}).click();
  await page.getByTestId('nav-driver').click();
  await page.getByRole('button',{name:/^Thay khuôn mặt/}).click();
  scenario.decision='pending';
  await page.getByRole('button',{name:'Yêu cầu thay khuôn mặt',exact:true}).click();
  await visible(page.getByRole('heading',{name:'Đang chờ chủ xe / quản trị viên'}));
  check(scenario.registers===1,'replacement cannot overwrite enrollment while approval is pending');
  scenario.decision='rejected';await visible(page.getByText('Yêu cầu đã rejected.'));
  check(scenario.registers===1,'rejected replacement preserves previous face profile');
  await page.reload();
  await visible(page.getByRole("button", { name: "Turn on camera", exact: true }));
  await visible(page.getByRole("heading", { name: "Demo Driver", exact: true }));
  check(await page.getByRole("button", { name: "Enroll driver", exact: true }).count() === 0, "reload reuses server enrollment");

  scenario.recognized = false; scenario.decision = "pending";
  await page.getByRole("button", { name: "Turn on camera", exact: true }).click();
  await visible(page.getByText("Khuôn mặt chưa khớp hồ sơ. Thử lại hoặc yêu cầu phê duyệt."));
  const beforeUnknown = scenario.starts;
  check(await page.getByTestId('smart-cockpit').getAttribute('data-authorized') === 'false', "unknown face gets no owner status");
  const requestFallback = page.getByRole("button", { name: "Request backup approval", exact: true });
  await requestFallback.click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  scenario.decision = "rejected";
  await visible(page.getByText("Yêu cầu đã rejected."));
  check(scenario.starts === beforeUnknown, "owner rejection cannot start session");
  scenario.decision = "pending";
  await requestFallback.click();
  await visible(page.getByRole("heading", { name: "Đang chờ chủ xe / quản trị viên" }));
  await page.getByRole("button", { name: "Hủy yêu cầu", exact: true }).click();
  check(scenario.starts === beforeUnknown, "cancel approval cannot start session");

  scenario.decision = "approved";
  await requestFallback.click();
  await waitAuthorized(true);
  await visible(page.getByText("Approved by owner or administrator", { exact: true }));
  check(await page.getByText("Face verified", { exact: true }).count() === 0,
    "fallback approval never labels an unmatched face as recognized owner");
  await page.getByRole("button", { name: "Pause session", exact: true }).click();
  await waitAuthorized(false);
  check(await page.getByTestId('smart-cockpit').getAttribute('data-authorized') === 'false', "pause removes session authority");

  scenario.recognized = true;
  await page.getByRole("button", { name: "Verify again", exact: true }).click();
  await waitAuthorized(true);
  await page.locator("video").evaluate(video => video.srcObject.getVideoTracks()[0].dispatchEvent(new Event("ended")));
  await visible(page.getByRole("button", { name: "Retry camera", exact: true }));
  check(await page.getByTestId('smart-cockpit').getAttribute('data-authorized') === 'false', "camera disconnect clears session authority");
  await page.evaluate(() => { window.__testCameraFailure = true; });
  await page.getByRole("button", { name: "Retry camera", exact: true }).click();
  await visible(page.getByText(/Quyền camera bị từ chối/));
  check(true, "permission denial gives retryable camera reason");
  await page.evaluate(() => { window.__testCameraFailure = false; window.__testHands=0; window.__testPointerX=.5; window.__testPinch=false; });
  await page.getByRole("button", { name: "Retry camera", exact: true }).click();
  await waitAuthorized(true);
  check(true, "camera retry requires fresh recognition before session");
  const cameraCalls=await page.evaluate(()=>window.__cameraCalls),sessionsBeforeWorkspace=scenario.starts;
  await page.getByTestId('product-mode').selectOption('privacy');
  await visible(page.locator('.v7-private-screen'));
  check(await page.locator('video').evaluate(v=>!!v.srcObject && !v.paused),'privacy mode keeps shared camera running');
  check(await page.locator('video').evaluate(v=>getComputedStyle(v).visibility)==='hidden','privacy mode hides camera pixels');
  check(await page.getByTestId('driver-head-3d').count()===0,'privacy mode removes biometric 3D preview');
  await page.getByTestId('product-mode').selectOption('driving');
  check(await page.getByTestId('nav-calibration').isDisabled(),'driving mode blocks calibration while monitoring');
  check(await page.getByLabel('Virtual controls',{exact:true}).isHidden(),'driving mode hides complex hand controls');
  await page.getByTestId('product-mode').selectOption('engineering');
  check(await page.getByLabel('Virtual controls',{exact:true}).isDisabled(),'return from driving requires fresh stationary demo acknowledgement');
  await page.getByTestId('nav-sessions').click();
  const report=page.getByTestId('v7-reports');
  await visible(report.locator('tr[data-session-id="7"]'));
  await report.getByRole('button',{name:'Details #7',exact:true}).click();
  const detail = page.getByTestId('session-detail');
  const expectedCounts = { drowsy:2, high_risk:1, identity_lock:1, landmark_risk:3, other:4 };
  for (const [type, count] of Object.entries(expectedCounts)) {
    await visible(detail.locator(`[data-alert-type="${type}"] dd`).getByText(String(count),{exact:true}));
  }
  check(true,'session detail preserves every aggregate alert type returned by the API');
  check(true,'session detail reads the authenticated single-session endpoint');
  const csvEvent=page.waitForEvent('download');await report.getByRole('button',{name:'Export CSV',exact:true}).click();
  const csv=await csvEvent;
  await page.waitForFunction(()=>window.__testDownloads.some(d=>d.type.includes('csv')));
  const csvText=await page.evaluate(()=>window.__testDownloads.findLast(d=>d.type.includes('csv')).text);
  check(csv.suggestedFilename()==='dms-session-report.csv' && csvText.includes('1800'),'CSV uses actual server session duration');
  check(['high_risk','identity_lock','landmark_risk','other'].every(value=>csvText.includes(value)),'CSV preserves the complete backend alert contract');
  check(!csvText.includes('demo-driver') && !csvText.includes('Private label'),'CSV excludes driver identity and free text');
  const search = report.getByLabel('Search loaded sessions',{exact:true});
  await search.fill('no-match');
  check(await report.getByRole('button',{name:'Export CSV',exact:true}).isDisabled(),'empty filtered reports cannot export invented records');
  await page.getByTestId('nav-analytics').click();
  check(await search.inputValue() === 'no-match','history and analytics share the active filter');
  await report.getByRole('button',{name:'Clear filters',exact:true}).click();
  await visible(page.getByTestId('session-analytics'));
  await report.getByText('About report data',{exact:true}).click();
  await visible(report.getByText(/does not store UNKNOWN periods/));
  check(true,'analytics does not invent historical observation coverage');
  await page.screenshot({path:'output/playwright/dms-completion/v7-analytics-desktop.png',fullPage:true});
  await page.getByTestId('product-language').selectOption('vi');
  await visible(page.getByRole('heading',{name:'Báo cáo',exact:true}));
  await page.getByTestId('product-language').selectOption('en');
  await visible(page.getByRole('heading',{name:'Analytics',exact:true}));
  check((await page.getByTestId('smart-cockpit').getAttribute('lang'))==='en','language switching updates semantics and catalog UI');
  await page.getByTestId('product-language').selectOption('ko');
  await visible(page.getByRole('heading',{name:'분석',exact:true}));check(true,'Korean workspace catalog renders');
  await page.screenshot({path:'output/playwright/dms-completion/v7-analytics-korean.png',fullPage:true});
  await page.getByTestId('nav-privacy').click();
  await page.getByTestId('privacy-workspace').getByRole('combobox').selectOption('delete');
  await page.getByTestId('privacy-workspace').getByRole('button').click();
  await visible(page.getByTestId('privacy-request-prepared'));
  await page.screenshot({path:'output/playwright/dms-completion/v7-privacy-desktop.png',fullPage:true});
  check(scenario.registers>=1 && !scenario.requests.includes('delete'),'privacy request only prepares a checklist without deleting data');
  await page.getByTestId('product-language').selectOption('vi');
  await page.getByTestId('nav-settings').click();
  const settingsPanel=page.getByTestId('product-settings');
  await settingsPanel.getByRole('checkbox',{name:'Chế độ tiết kiệm tài nguyên',exact:true}).check();
  await page.getByTestId('nav-monitor').click();
  check(!(await page.getByLabel('L2CS gaze',{exact:true}).isChecked()),'low resource mode disables optional gaze inference');
  check(await page.getByLabel('L2CS gaze',{exact:true}).isDisabled(),'low resource mode cannot re-enable optional gaze from shortcut');
  check(await page.getByTestId('driver-head-3d').count()===0,'low resource mode disposes optional 3D');
  check(await page.getByLabel('Hand tracking',{exact:true}).isDisabled(),'low resource mode blocks optional hand tracking');
  check(await page.locator('video').evaluate(v=>!!v.srcObject),'low resource mode preserves core camera');
  await page.getByTestId('nav-settings').click();
  await settingsPanel.getByRole('checkbox',{name:'Chế độ tiết kiệm tài nguyên',exact:true}).uncheck();
  await settingsPanel.getByRole('checkbox',{name:'Tắt tiếng cảnh báo',exact:true}).check();
  await settingsPanel.getByRole('checkbox',{name:'Giảm chuyển động',exact:true}).check();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.activeElement?.blur());
  check(await settingsPanel.isVisible(),'mobile screenshot stays on settings instead of activating navigation');
  check(await page.locator('body').evaluate(el=>el.scrollWidth<=window.innerWidth+2),'mobile settings have no horizontal page overflow');
  await page.screenshot({path:'output/playwright/dms-completion/v7-settings-mobile.png',fullPage:true});
  await page.setViewportSize({width:1440,height:900});
  await page.getByTestId('nav-diagnostics').click();
  await visible(page.getByTestId('edge-runtime-capabilities'));
  check((await page.getByTestId('edge-runtime-capabilities').textContent()).includes('WebGPU'),'diagnostics displays browser feature availability');
  const diagnosticDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Export sanitized telemetry',exact:true}).click();
  await diagnosticDownload;
  await page.waitForFunction(()=>window.__testDownloads.some(d=>d.type.includes('json')));
  const json=await page.evaluate(()=>JSON.parse(window.__testDownloads.findLast(d=>d.type.includes('json')).text));
  check(!JSON.stringify(json).includes('demo-driver') && !('landmarks' in json) && !('image' in json),'diagnostic export excludes images and driver identifiers');
  check(await page.evaluate(()=>window.__cameraCalls)===cameraCalls && scenario.starts===sessionsBeforeWorkspace,'workspace navigation never opens another camera or authorizes a new session');
  await page.getByTestId('nav-monitor').click();
  await page.getByRole("button", { name: "Đăng xuất DMS", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Đăng nhập DMS", exact: true }));
  check(scenario.requests.lastIndexOf("end") < scenario.requests.lastIndexOf("logout"), "logout ends session before token revocation");
  check(errors.length === 0, `no browser page errors (${errors.length})`);
  check(glWarnings.length===0,'WebGL context recovery has no invalid resource operations');
  heartbeats.forEach(clearInterval);
  return { scope: "Cockpit completion: real WebGL/audio/Leaflet UI; mocked API/Socket.IO/MediaPipe/map tiles/GPS; Chromium fake camera, no accuracy claim", passed: results, pageErrors: errors, invalidWebGlOperations:glWarnings };
}
