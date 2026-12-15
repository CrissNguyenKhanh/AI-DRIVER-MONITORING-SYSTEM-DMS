/* Playwright CLI run-code. Real pinned MediaPipe graphs; ONLY Chromium fake media.
 * Auth/API/Socket.IO are mocked: no database, biometric enrolment or Telegram.
 * A blank fake camera tests loading/execution/fail-closed behavior, not accuracy.
 */
async (page) => {
  const cdp=await page.context().newCDPSession(page);
  const {arguments:args}=await cdp.send('Browser.getBrowserCommandLine');
  if(!args.includes('--use-fake-device-for-media-stream') || !args.includes('--use-fake-ui-for-media-stream'))
    throw Error('This probe requires isolated Chromium fake media; physical cameras are forbidden.');
  await cdp.detach();
  const pageErrors=[],resources=[],failedRequests=[],checks=[];
  let sessionStarts=0,identityWrites=0;
  const check=(condition,label)=>{if(!condition)throw Error(label);checks.push(label);};
  page.on('pageerror',e=>pageErrors.push(e.message));
  page.on('response',r=>{if(r.url().includes('cdn.jsdelivr.net/npm/@mediapipe/'))resources.push({url:r.url(),status:r.status()});});
  page.on('requestfailed',r=>{if(r.url().includes('@mediapipe/'))failedRequests.push({url:r.url(),error:r.failure()?.errorText});});
  await page.addInitScript(()=>{
    localStorage.setItem('dms_auth_token_v1','isolated-graph-probe-only');
    localStorage.setItem('dms_auth_driver_v1','graph-probe-driver');
    window.__cameraProbeCalls=0;
    const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=(...args)=>{window.__cameraProbeCalls++;return original(...args);};
  });
  await page.routeWebSocket('**/socket.io/**',socket=>{
    socket.send('0{"sid":"graph-probe","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
    socket.onMessage(message=>{if(typeof message==='string' && message.startsWith('40'))socket.send('40{"sid":"graph-probe"}');if(message==='2')socket.send('3');});
  });
  await page.route('**/health',r=>r.fulfill({json:{service:'dms',status:'ok',database:{available:true},models:{phone:{enabled:false,loaded:false}}}}));
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    const reply=(json,status=200)=>route.fulfill({json,status});
    if(path==='/api/auth/me')return reply({role:'driver',driver_id:'graph-probe-driver',expires_at:new Date(Date.now()+3600000).toISOString()});
    if(path==='/api/identity/driver_profile')return reply({driver_id:'graph-probe-driver',has_registered:true,registered_name:'Graph probe',enrollment_status:'active',enrollment_version:1});
    if(path==='/api/dms/attention')return reply({attention_state:'UNKNOWN',eye_state:'UNKNOWN',active_signals:[],mouth:{state:'UNKNOWN'},direction:'UNKNOWN',head_pose:{reason:'no_face'}});
    if(path==='/api/identity/register')identityWrites++;
    if(path==='/api/driving/session/start')sessionStarts++;
    return reply({code:'graph_probe_forbids_other_routes'},503);
  });
  await page.goto('https://127.0.0.1:5179/test3');
  await page.getByRole('heading',{name:'Smart Driver Cockpit'}).waitFor();
  const result={scope:'real pinned CDN MediaPipe FaceMesh/Hands + WASM/WebGL on Chromium fake pattern; mocked auth/API/Socket.IO, no detection accuracy',status:'FAIL'};
  try{
    check(await page.locator('video').evaluate(v=>v.srcObject===null),'camera stays off before user action');
    await page.getByRole('button',{name:'Ignition ON',exact:true}).click();
    await page.waitForFunction(()=>{
      const panel=document.querySelector('[data-testid="hand-control-panel"]');
      const text=document.body.textContent;
      return panel?.textContent.includes('Hands: ready') && text.includes('NO_FACE') && /[1-9]\d*(\.\d+)? results\/s/.test(text);
    },null,{timeout:60000});
    check(await page.evaluate(()=>typeof window.FaceMesh==='function' && typeof window.Hands==='function'),'real FaceMesh and Hands constructors available');
    check(resources.some(r=>r.url.endsWith('.wasm') && r.status===200),'real WASM assets loaded with HTTP200');
    check(await page.evaluate(()=>window.__cameraProbeCalls===1),'one browser camera stream');
    const hand=page.getByTestId('hand-control-panel');
    await hand.locator('summary').click();
    await page.waitForFunction(()=>/Hands: ready.*[1-9]\d*(\.\d+)? results\/s/.test(document.querySelector('[data-testid="hand-control-panel"]').textContent),null,{timeout:15000});
    check(true,'real Hands callbacks produce measured throughput on fake pattern');
    check(await page.getByTestId('vision-overlay').getAttribute('data-points')==='0','no invented face landmarks on blank fake pattern');
    check(sessionStarts===0 && identityWrites===0,'no session or enrollment from no-face graph output');
    check(!await hand.getByLabel('Enable Hand Control',{exact:true}).isChecked(),'hand control remains disabled');
    await page.waitForTimeout(5000);
    result.hand_summary=await hand.locator('p').filter({hasText:'Hands:'}).textContent();
    result.camera=await page.locator('video').evaluate(v=>({width:v.videoWidth,height:v.videoHeight}));
    await page.screenshot({path:'output/playwright/dms-v6.3-mediapipe/real-graphs-fake-pattern.png',fullPage:true});
    await page.getByRole('button',{name:'Ignition OFF',exact:true}).click();
    check(await page.locator('video').evaluate(v=>v.srcObject===null),'OFF releases the fake stream');
    check(pageErrors.length===0,'no browser page errors');
    result.status='PASS';
  }catch(error){result.reason=String(error.message).slice(0,600);
    await page.screenshot({path:'output/playwright/dms-v6.3-mediapipe/graph-probe-failure.png',fullPage:true});
  }
  const report={...result,checks,pageErrors,resources,failedRequests,sessionStarts,identityWrites};
  if(report.status!=='PASS')throw Error(`REAL_GRAPH_PROBE_FAILED: ${JSON.stringify(report)}`);
  return report;
}
