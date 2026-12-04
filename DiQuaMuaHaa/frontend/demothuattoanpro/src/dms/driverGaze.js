/** Relative iris geometry after an explicit forward calibration. No 3D gaze/target/PAD claim. */
function eyeRatio(lm, a, b, top, bottom, iris) {
  const ps=[a,b,top,bottom,iris].map(i=>lm[i]);
  if(ps.some(p=>!p || ![p.x,p.y].every(Number.isFinite))) return null;
  const [l,r,t,d,c]=ps, dx=r.x-l.x, dy=r.y-l.y, span=Math.hypot(dx,dy);
  if(span<.025) return null;
  const ux=dx/span, uy=dy/span, vx=-uy, vy=ux;
  const opening=(d.x-t.x)*vx+(d.y-t.y)*vy;
  if(opening/span<.12) return null; // Closed/occluded eyes cannot supply gaze evidence.
  const x=((c.x-l.x)*ux+(c.y-l.y)*uy)/span, y=((c.x-t.x)*vx+(c.y-t.y)*vy)/opening;
  return x>=-.1 && x<=1.1 && y>=-.2 && y<=1.2 ? {x,y} : null;
}
export function irisGeometry(observation) {
  const lm=observation?.landmarks;
  if(observation?.state!=="FACE_DETECTED" || !Array.isArray(lm) || lm.length<478) return null;
  const left=eyeRatio(lm,33,133,159,145,468), right=eyeRatio(lm,362,263,386,374,473);
  if(!left || !right || Math.abs(left.x-right.x)>.18 || Math.abs(left.y-right.y)>.25) return null;
  return {x:(left.x+right.x)/2,y:(left.y+right.y)/2};
}
export class DriverGazeEstimator {
  constructor(){ this.reset(); }
  reset(){ this.key=null; this.baseline=null; this.collecting=false; this.samples=[]; this.lastStamp=null; this.direction="UNKNOWN"; this.missingSince=null; }
  startCalibration(context){ this.reset(); this.key=context; this.collecting=true; }
  update(observation, context, now) {
    if(this.key!==context){ this.reset(); this.key=context; }
    const stamp=observation?.timestampMs;
    const sample=irisGeometry(observation);
    const validTime=Number.isFinite(stamp) && stamp<=now && now-stamp<=750;
    const result={method:"iris_relative_geometry_v1", valid:false, direction:"UNKNOWN", timestampMs:stamp,
      calibrated:Boolean(this.baseline), calibrating:this.collecting, calibrationSamples:this.samples.length,
      quality:"UNAVAILABLE", reason:!validTime ? "gaze_stale" : !sample ? "iris_unavailable" : "gaze_uncalibrated",
      horizontal:null,vertical:null,target:"UNKNOWN",targetValidated:false};
    if(!sample || !validTime){ this.direction="UNKNOWN"; if(this.collecting) this.samples=[];
      this.missingSince ??= now;
      if(now-this.missingSince>=2000) this.baseline=null;
      return {...result,calibrated:Boolean(this.baseline)}; }
    this.missingSince=null;
    if(this.collecting && stamp!==this.lastStamp){
      this.samples.push({...sample,stamp}); this.samples=this.samples.slice(-24);
      const xs=this.samples.map(p=>p.x), ys=this.samples.map(p=>p.y);
      if(Math.max(...xs)-Math.min(...xs)>.08 || Math.max(...ys)-Math.min(...ys)>.12) this.samples=[{...sample,stamp}];
      if(this.samples.length>=12 && stamp-this.samples[0].stamp>=1500){
        this.baseline={x:this.samples.reduce((s,p)=>s+p.x,0)/this.samples.length,y:this.samples.reduce((s,p)=>s+p.y,0)/this.samples.length};
        this.collecting=false;
      }
    }
    this.lastStamp=stamp;
    if(!this.baseline) return {...result,calibrating:this.collecting,calibrationSamples:this.samples.length};
    const horizontal=sample.x-this.baseline.x, vertical=sample.y-this.baseline.y;
    const threshold=this.direction==="FORWARD" || this.direction==="UNKNOWN" ? .20 : .12;
    this.direction=vertical>threshold ? "LOOKING_DOWN" : Math.abs(horizontal)>threshold || Math.abs(vertical)>threshold ? "AWAY" : "FORWARD";
    return {...result,valid:true,calibrated:true,calibrating:false,direction:this.direction,horizontal,vertical,
      quality:"BINOCULAR_GEOMETRY",reason:"relative_iris_only_no_target_model",calibrationSamples:this.samples.length};
  }
}
