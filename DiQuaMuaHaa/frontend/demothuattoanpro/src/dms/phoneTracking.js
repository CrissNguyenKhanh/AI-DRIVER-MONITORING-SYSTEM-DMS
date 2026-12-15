export function normalizedPhoneBox(detection) {
  if (!detection) return null;
  const { x, y, w, h } = detection;
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const box = { x1: Math.max(0, x - w / 2), y1: Math.max(0, y - h / 2),
    x2: Math.min(1, x + w / 2), y2: Math.min(1, y + h / 2) };
  return box.x2 > box.x1 && box.y2 > box.y1 ? box : null;
}

export function isCurrentPhoneResult(data, { frameId, streamId }) {
  return Number.isSafeInteger(data?.frame_id) && data.frame_id > 0
    && data.frame_id === frameId && data.stream_id === streamId;
}

function blend(previous, current) {
  if (!previous) return current;
  return Object.fromEntries(Object.keys(current).map((key) =>
    [key, previous[key] + (current[key] - previous[key]) * 0.45]));
}

/** Backend owns confidence policy; the browser owns only temporal presentation. */
export class PhoneTracker {
  constructor({ stableFrames = 3, offFrames = 6, staleMs = 1500 } = {}) {
    Object.assign(this, { stableFrames, offFrames, staleMs });
    this.reset();
  }

  reset() {
    this.active = false;
    this.onStreak = this.offStreak = 0;
    this.box = null;
    this.lastStrong = this.lastResult = null;
  }

  update(data, now) {
    const states = ["NO_PHONE", "LOW_CONFIDENCE", "PHONE_DETECTED"];
    if (data?.available !== true || !states.includes(data?.status)) {
      this.reset();
      return { active: false, available: false, prob: 0, bbox: null,
        status: data?.available === false ? data.status || "MODEL_UNAVAILABLE" : "STREAM_ERROR" };
    }
    if (this.lastResult !== null && (now - this.lastResult > this.staleMs || now < this.lastResult)) {
      this.reset();
    }
    this.lastResult = now;
    const candidates = (Array.isArray(data.boxes) ? data.boxes : [])
      .filter((box) => box?.label === "phone" && Number.isFinite(box.prob) &&
        box.prob >= 0 && box.prob <= 1 && normalizedPhoneBox(box))
      .sort((a, b) => b.prob - a.prob);
    const best = candidates[0];
    const box = normalizedPhoneBox(best);
    if (data.status === "PHONE_DETECTED" && !box) {
      this.reset();
      return { active: false, available: false, prob: 0, bbox: null, status: "STREAM_ERROR" };
    }
    const strong = data.status === "PHONE_DETECTED" && box !== null;
    if (strong) {
      this.box = blend(this.box, box);
      this.lastStrong = now;
      this.onStreak += 1;
      this.offStreak = 0;
    } else {
      this.onStreak = 0;
      this.offStreak += 1;
    }
    if (this.onStreak >= this.stableFrames) this.active = true;
    if (this.offStreak >= this.offFrames ||
        (this.lastStrong !== null && now - this.lastStrong > this.staleMs)) {
      this.active = false;
      this.box = null;
    }
    return { active: this.active, available: true, prob: best?.prob || 0,
      bbox: this.active ? this.box : box,
      status: this.active ? "PHONE_DETECTED" : strong ? "TRACKING" : data.status };
  }
}
