export const VIRTUAL_APPS = ["maps", "music", "phonecall"];
const clamp = v => Math.max(0, Math.min(1, v));

/** UI-only pointer from the existing Hands observation. No camera or inference here. */
export class VirtualHandController {
  constructor() { this.reset(); }
  reset() {
    this.context = null; this.lastSeen = null; this.lastStamp = null; this.hand = null;
    this.hover = null; this.hoverSince = null; this.pinchSince = null; this.latched = false;
    this.cooldownUntil = 0;
  }
  update({ observation, context, now, enabled, open, qualified=true, gain = 1, dwellMs = 600, cooldownMs = 1500, lostMs = 1200 }) {
    const result = (state, extra = {}) => ({state, pointer:null, hover:null, progress:0, action:null, ...extra});
    if(!Number.isFinite(now)){this.reset();return result("HAND LOST");}
    if (!enabled || !open) { this.reset(); return result(enabled ? "HAND DETECTED" : "CONTROL OFF"); }
    if (this.context !== null && this.context !== context) { this.reset(); return result("HAND LOST", {action:"close_menu"}); }
    this.context = context;
    if (this.lastSeen === null) this.lastSeen = now;
    const lost=state=>{
      this.hover=null;this.hoverSince=null;this.pinchSince=null;
      return result(state,{action:now-this.lastSeen>=lostMs ? "close_menu" : null});
    };
    const valid = observation?.context === context && observation.state === "HAND_DETECTED" &&
      observation.hands?.length === 1 && Number.isFinite(observation.timestampMs) &&
      observation.timestampMs <= now && now - observation.timestampMs <= 750;
    if (!valid) {
      // Keep the latch until an observed release; disappearance is not a release gesture.
      return lost(observation?.hands?.length > 1 ? "TWO HANDS · CONTROL PAUSED" : "HAND LOST");
    }
    const hand = observation.hands[0], p = hand.landmarks;
    if (p?.length !== 21 || !p.every(v=>v && [v.x,v.y,v.z].every(Number.isFinite) && v.x>=0 && v.x<=1 && v.y>=0 && v.y<=1)) return lost("HAND LOST");
    const distance = (a,b) => Math.hypot(p[a].x-p[b].x,p[a].y-p[b].y,p[a].z-p[b].z);
    const width = distance(5,17);
    if (width < .025) return lost("HAND TOO SMALL");
    if (this.hand !== null && this.hand !== hand.handedness) {
      this.hover=null; this.hoverSince=null; this.pinchSince=null; this.latched=true;
    }
    this.hand = hand.handedness;
    const sensitivity = Number.isFinite(gain) ? Math.max(.6,Math.min(1.8,gain)) : 1;
    // Selfie coordinates mapped to a separate virtual surface, not a camera pixel overlay.
    const pointer = {x:clamp(.5+(.5-p[8].x)*sensitivity), y:clamp(.5+(p[8].y-.5)*sensitivity)};
    const hover = pointer.y>=.18 && pointer.y<=.85 ? VIRTUAL_APPS[Math.min(2,Math.floor(pointer.x*3))] : null;
    if (this.lastStamp !== null && observation.timestampMs <= this.lastStamp)
      return result("HAND CONTROL ACTIVE",{pointer,hover:this.hover});
    if (this.lastStamp !== null && observation.timestampMs-this.lastStamp>750) {
      this.hover=null; this.hoverSince=null; this.pinchSince=null;
    }
    this.lastStamp=observation.timestampMs; this.lastSeen=observation.timestampMs;
    if(!qualified){this.hover=null;this.hoverSince=null;this.pinchSince=null;return result("GESTURE UNKNOWN",{pointer});}
    if (hover !== this.hover) { this.hover=hover; this.hoverSince=observation.timestampMs; this.pinchSince=null; }
    const ratio=distance(4,8)/width;
    if (ratio>.5) { this.latched=false; this.pinchSince=null; }
    const progress=hover ? clamp((observation.timestampMs-this.hoverSince)/dwellMs) : 0;
    if (ratio<.3 && !this.latched && progress>=1) {
      this.pinchSince ??= observation.timestampMs;
      if (observation.timestampMs-this.pinchSince>=120 && now>=this.cooldownUntil) {
        this.latched=true; this.cooldownUntil=now+cooldownMs;
        return result("ACTION COMPLETED",{pointer,hover,progress,action:hover});
      }
    } else if (ratio>=.3) this.pinchSince=null;
    return result(hover ? "SELECTING" : "HAND CONTROL ACTIVE",{pointer,hover,progress});
  }
}
