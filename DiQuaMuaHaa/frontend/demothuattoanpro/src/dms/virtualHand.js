export const VIRTUAL_APPS = ["maps", "music", "phonecall"];
export const PANEL_DESTINATIONS = [
  { id: "monitor", label: "Dashboard", kind: "view" },
  { id: "diagnostics", label: "Diagnostics", kind: "view" },
  { id: "calibration", label: "Calibration", kind: "view" },
  { id: "analytics", label: "Reports", kind: "view" },
  { id: "simulation", label: "Simulation", kind: "route", to: "/demo/road-driving" },
  { id: "settings", label: "Demo Display", kind: "view" },
];

export const HAND_GESTURE_MAP = Object.freeze({
  Open_Palm: "OPEN_PANEL",
  Closed_Fist: "CLOSE_PANEL",
  Pointing_Up: "SELECT",
  Thumb_Up: "CONFIRM",
  Thumb_Down: "CANCEL",
  Victory: "SWITCH_VIEW",
});

const clamp = (v) => Math.max(0, Math.min(1, v));

/** UI-only pointer, pinch & swipe controller from existing Hands observation. No camera or inference here. */
export class VirtualHandController {
  constructor() {
    this.reset();
  }

  reset() {
    this.context = null;
    this.lastSeen = null;
    this.lastStamp = null;
    this.hand = null;
    this.hover = null;
    this.hoverSince = null;
    this.pinchSince = null;
    this.latched = false;
    this.cooldownUntil = 0;
    this.swipeHistory = [];
    this.lastSwipeAt = -Infinity;
  }

  _detectSwipe(pointer, timestampMs, cooldownMs = 1000) {
    this.swipeHistory.push({ x: pointer.x, y: pointer.y, t: timestampMs });
    while (this.swipeHistory.length && timestampMs - this.swipeHistory[0].t > 600) {
      this.swipeHistory.shift();
    }
    if (this.swipeHistory.length < 4) return null;
    const first = this.swipeHistory[0];
    const dx = pointer.x - first.x;
    const dy = pointer.y - first.y;
    const duration = timestampMs - first.t;
    if (duration < 150 || timestampMs - this.lastSwipeAt < cooldownMs) return null;
    if (Math.abs(dx) >= 0.24 && Math.abs(dy) < 0.14) {
      this.lastSwipeAt = timestampMs;
      this.swipeHistory = [];
      return dx > 0 ? "SWIPE_RIGHT" : "SWIPE_LEFT";
    }
    return null;
  }

  update({
    observation,
    context,
    now,
    enabled,
    open,
    qualified = true,
    gain = 1,
    dwellMs = 600,
    cooldownMs = 1500,
    lostMs = 1200,
    targets = VIRTUAL_APPS,
  }) {
    const cooldownRemainingMs = Number.isFinite(now) ? Math.max(0, this.cooldownUntil - now) : 0;
    const result = (state, extra = {}) => ({
      state,
      pointer: null,
      hover: null,
      progress: 0,
      action: null,
      swipe: null,
      pinchRatio: null,
      pinchActive: false,
      cooldownRemainingMs,
      ...extra,
    });
    if (!Number.isFinite(now)) {
      this.reset();
      return result("HAND LOST");
    }
    if (!enabled || !open) {
      this.reset();
      return result(enabled ? "HAND DETECTED" : "CONTROL OFF");
    }
    if (this.context !== null && this.context !== context) {
      this.reset();
      return result("HAND LOST", { action: "close_menu" });
    }
    this.context = context;
    if (this.lastSeen === null) this.lastSeen = now;
    const lost = (state) => {
      this.hover = null;
      this.hoverSince = null;
      this.pinchSince = null;
      this.swipeHistory = [];
      return result(state, { action: now - this.lastSeen >= lostMs ? "close_menu" : null });
    };
    const valid =
      observation?.context === context &&
      observation.state === "HAND_DETECTED" &&
      observation.hands?.length === 1 &&
      Number.isFinite(observation.timestampMs) &&
      observation.timestampMs <= now &&
      now - observation.timestampMs <= 750;
    if (!valid) {
      // Keep the latch until an observed release; disappearance is not a release gesture.
      return lost(observation?.hands?.length > 1 ? "TWO HANDS · CONTROL PAUSED" : "HAND LOST");
    }
    const hand = observation.hands[0];
    const p = hand.landmarks;
    if (
      p?.length !== 21 ||
      !p.every((v) => v && [v.x, v.y, v.z].every(Number.isFinite) && v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1)
    ) {
      return lost("HAND LOST");
    }
    const distance = (a, b) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y, p[a].z - p[b].z);
    const width = distance(5, 17);
    if (width < 0.025) return lost("HAND TOO SMALL");
    if (this.hand !== null && this.hand !== hand.handedness) {
      this.hover = null;
      this.hoverSince = null;
      this.pinchSince = null;
      this.swipeHistory = [];
      this.latched = true;
    }
    this.hand = hand.handedness;
    const sensitivity = Number.isFinite(gain) ? Math.max(0.6, Math.min(1.8, gain)) : 1;
    // Selfie coordinates mapped to a separate virtual surface, not a camera pixel overlay.
    const pointer = {
      x: clamp(0.5 + (0.5 - p[8].x) * sensitivity),
      y: clamp(0.5 + (p[8].y - 0.5) * sensitivity),
    };
    const safeTargets = Array.isArray(targets) && targets.length ? targets : VIRTUAL_APPS;
    const hover =
      pointer.y >= 0.18 && pointer.y <= 0.85
        ? safeTargets[Math.min(safeTargets.length - 1, Math.floor(pointer.x * safeTargets.length))]
        : null;
    if (this.lastStamp !== null && observation.timestampMs <= this.lastStamp) {
      return result("HAND CONTROL ACTIVE", { pointer, hover: this.hover });
    }
    if (this.lastStamp !== null && observation.timestampMs - this.lastStamp > 750) {
      this.hover = null;
      this.hoverSince = null;
      this.pinchSince = null;
      this.swipeHistory = [];
    }
    this.lastStamp = observation.timestampMs;
    this.lastSeen = observation.timestampMs;
    if (!qualified) {
      this.hover = null;
      this.hoverSince = null;
      this.pinchSince = null;
      return result("GESTURE UNKNOWN", { pointer });
    }
    if (hover !== this.hover) {
      this.hover = hover;
      this.hoverSince = observation.timestampMs;
      this.pinchSince = null;
    }
    const ratio = distance(4, 8) / width;
    const pinchActive = ratio < 0.36;
    if (ratio > 0.52) {
      this.latched = false;
      this.pinchSince = null;
    }
    const swipe = this._detectSwipe(pointer, observation.timestampMs);
    const progress = hover ? clamp((observation.timestampMs - this.hoverSince) / dwellMs) : 0;
    if (pinchActive && !this.latched && progress >= 1) {
      this.pinchSince ??= observation.timestampMs;
      if (observation.timestampMs - this.pinchSince >= 120 && now >= this.cooldownUntil) {
        this.latched = true;
        this.cooldownUntil = now + cooldownMs;
        return result("ACTION COMPLETED", {
          pointer,
          hover,
          progress,
          action: hover,
          swipe,
          pinchRatio: ratio,
          pinchActive: true,
          cooldownRemainingMs: cooldownMs,
        });
      }
    } else if (!pinchActive) {
      this.pinchSince = null;
    }
    return result(hover ? "SELECTING" : "HAND CONTROL ACTIVE", {
      pointer,
      hover,
      progress,
      swipe,
      pinchRatio: ratio,
      pinchActive,
      cooldownRemainingMs: Math.max(0, this.cooldownUntil - now),
    });
  }
}
