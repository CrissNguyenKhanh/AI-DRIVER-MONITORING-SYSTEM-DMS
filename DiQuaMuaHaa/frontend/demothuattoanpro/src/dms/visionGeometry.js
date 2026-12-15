import { HAND_EDGES } from "./handControl.js";
// Camera coordinates are unmirrored; the video element alone is CSS-mirrored.
export function videoTransform({ width, height, videoWidth, videoHeight, fit = "contain", mirrored = true }) {
  if (![width, height, videoWidth, videoHeight].every(v => Number.isFinite(v) && v > 0)) return null;
  const scale = (fit === "cover" ? Math.max : Math.min)(width / videoWidth, height / videoHeight);
  const renderedWidth = videoWidth * scale, renderedHeight = videoHeight * scale;
  return { width, height, scale, offsetX: (width - renderedWidth) / 2, offsetY: (height - renderedHeight) / 2,
    point(p) {
      if (!p || ![p.x, p.y].every(Number.isFinite)) return null;
      const x = (width - renderedWidth) / 2 + p.x * renderedWidth;
      return { x: mirrored ? width - x : x, y: (height - renderedHeight) / 2 + p.y * renderedHeight };
    } };
}

export const FACE_CONTOUR = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
export const LEFT_EYE = [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246];
export const RIGHT_EYE = [362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398];
export const MOUTH = [61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146];
export const INNER_MOUTH = [78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95];

/** Draw only current observations, independent of React's render cadence. */
export function drawVision(ctx, { width, height, videoWidth, videoHeight, fit, mirrored = true,
  observation, metrics = {}, phone = {}, gaze = {}, hands = {}, now, mode = "full", boxes = true, showGaze = true, showHands = true,
  showFaceBox = false, showHandBoxes = true, showEyes = true, showMouth = true, showPoseAxes = true, virtualPointer = null }) {
  ctx.clearRect(0, 0, width, height);
  phone ||= {}; gaze ||= {};
  const transform = videoTransform({ width, height, videoWidth, videoHeight, fit, mirrored });
  if (!transform) return { points: 0, boxes: 0, handPoints: 0, faceBox: false, handBoxes: 0 };
  const fresh = stamp => Number.isFinite(stamp) && stamp <= now && now - stamp <= 750;
  const lm = observation?.state === "FACE_DETECTED" && fresh(observation.timestampMs) ? observation.landmarks : [];
  let points = 0, boxCount = 0;
  let handPoints = 0, handBoxes = 0, faceBoxDrawn = false;
  if(showHands && hands?.state==="HAND_DETECTED" && fresh(hands.timestampMs)) for(const hand of hands.hands || []) {
    const ps=hand.landmarks.map(p=>transform.point(p));
    ctx.strokeStyle="#a48bff"; ctx.lineWidth=1.6; ctx.beginPath();
    for(const [a,b] of HAND_EDGES){if(ps[a] && ps[b]){ctx.moveTo(ps[a].x,ps[a].y);ctx.lineTo(ps[b].x,ps[b].y);}}
    ctx.stroke();ctx.fillStyle="#d2c2ff";ctx.beginPath();
    for(const p of ps){if(p){ctx.moveTo(p.x+2,p.y);ctx.arc(p.x,p.y,2,0,Math.PI*2);handPoints++;}}ctx.fill();
    if(showHandBoxes){
      const xs=ps.filter(Boolean).map(p=>p.x),ys=ps.filter(Boolean).map(p=>p.y);
      if(xs.length){ctx.strokeStyle="#9078f5";ctx.lineWidth=1.2;ctx.strokeRect(Math.min(...xs),Math.min(...ys),Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));handBoxes++;}
    }
  }
  const at = index => transform.point(lm?.[index]);
  function line(indices, color, closed = true) {
    ctx.beginPath(); let started = false;
    for (const i of indices) { const p = at(i); if (!p) continue;
      if (!started) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); started = true; }
    if (closed) ctx.closePath(); ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.stroke();
  }
  if (lm?.length >= 468 && mode !== "hide") {
    if (showFaceBox) {
      const fpts = FACE_CONTOUR.map(at).filter(Boolean);
      if (fpts.length >= 4) {
        const xs = fpts.map(p => p.x), ys = fpts.map(p => p.y);
        const minX = Math.min(...xs) - 6, minY = Math.min(...ys) - 6;
        const maxX = Math.max(...xs) + 6, maxY = Math.max(...ys) + 6;
        ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.4;
        ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
        faceBoxDrawn = true;
      }
    }
    if (mode === "full") {
      line(FACE_CONTOUR, "#42c7d9");
      ctx.fillStyle = "rgba(82,226,230,.8)"; ctx.beginPath();
      for (let i = 0; i < lm.length; i++) { const p = at(i); if (!p) continue;
        ctx.moveTo(p.x + 1, p.y); ctx.arc(p.x, p.y, 1, 0, Math.PI * 2); points++; }
      ctx.fill(); line([168,6,197,195,5,4,1,19,94], "#e5dba5", false);
    }
    if ((mode === "eyes") || (mode === "full" && showEyes)) {
      line(LEFT_EYE, "#58e4ce"); line(RIGHT_EYE, "#58e4ce");
      for (const indices of [[469,470,471,472],[474,475,476,477]]) line(indices, "#f1db86");
      for (const i of [468,473]) { const p = at(i); if (p) { ctx.beginPath(); ctx.arc(p.x,p.y,2,0,Math.PI*2); ctx.fillStyle="#f1db86"; ctx.fill(); } }
    }
    if ((mode === "mouth") || (mode === "full" && showMouth)) { line(MOUTH, "#8fbcff"); line(INNER_MOUTH, "#8fbcff"); }
    const pose = metrics.head_pose;
    if (((mode === "pose") || (mode === "full" && showPoseAxes)) && metrics.direction !== "UNKNOWN" && pose?.reason === "ok" &&
        pose.confidence >= .5 && [pose.pitch,pose.yaw,pose.roll].every(Number.isFinite)) {
      const origin = at(1), r = Math.PI/180, y=pose.yaw*r, p=pose.pitch*r, z=pose.roll*r;
      // Project Rz * Ry * Rx unit axes into image coordinates. Visualization, not a gaze ray.
      const axes = [[Math.cos(z)*Math.cos(y),Math.sin(z)*Math.cos(y)],
        [Math.cos(z)*Math.sin(y)*Math.sin(p)-Math.sin(z)*Math.cos(p),Math.sin(z)*Math.sin(y)*Math.sin(p)+Math.cos(z)*Math.cos(p)],
        [Math.cos(z)*Math.sin(y)*Math.cos(p)+Math.sin(z)*Math.sin(p),Math.sin(z)*Math.sin(y)*Math.cos(p)-Math.cos(z)*Math.sin(p)]];
      if (origin) axes.forEach(([x,y],i) => { ctx.beginPath(); ctx.moveTo(origin.x,origin.y);
        ctx.lineTo(origin.x+(mirrored?-x:x)*45,origin.y+y*45); ctx.strokeStyle=["#ff8290","#63e3bd","#7faeff"][i]; ctx.stroke(); });
    }
    if (showGaze && gaze.valid && fresh(gaze.timestampMs) && Number.isFinite(gaze.horizontal) && Number.isFinite(gaze.vertical)) {
      const origin=at(168); if(origin){ ctx.beginPath(); ctx.moveTo(origin.x,origin.y);
        ctx.lineTo(origin.x+(mirrored?-1:1)*gaze.horizontal*70,origin.y+gaze.vertical*70);
        ctx.strokeStyle="#e8d6a2"; ctx.stroke(); }
    }
  }
  // Raw current detections, never hysteresis-held boxes, and never styled as a warning.
  if (boxes && phone.available && fresh(phone.capturedAt)) for (const box of phone.boxes || []) {
    const a=transform.point({x:box.x1,y:box.y1}), b=transform.point({x:box.x2,y:box.y2});
    if(!a||!b) continue;
    ctx.strokeStyle="#6fbfdf"; ctx.lineWidth=1.5; ctx.strokeRect(Math.min(a.x,b.x),a.y,Math.abs(b.x-a.x),b.y-a.y); boxCount++;
  }
  // Optional virtual hand pointer & gesture activation progress ring (demo/sim only).
  if (virtualPointer?.active && virtualPointer.pointer && Number.isFinite(virtualPointer.pointer.x) && Number.isFinite(virtualPointer.pointer.y)) {
    const px = virtualPointer.pointer.x * width, py = virtualPointer.pointer.y * height;
    const progress = Math.max(0, Math.min(1, Number(virtualPointer.progress) || 0));
    ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.lineWidth = 2.2; ctx.stroke();
    if (progress > 0) {
      ctx.beginPath(); ctx.arc(px, py, 14, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.strokeStyle = virtualPointer.pinchActive ? "#22d3ee" : "#82e4d2"; ctx.lineWidth = 2.6; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(px, py, virtualPointer.pinchActive ? 5.5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = virtualPointer.pinchActive ? "#22d3ee" : "#e2f8f4"; ctx.fill();
  }
  return { points, boxes: boxCount, handPoints, faceBox: faceBoxDrawn, handBoxes };
}
