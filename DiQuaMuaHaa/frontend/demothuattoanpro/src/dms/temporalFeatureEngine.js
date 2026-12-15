// Scalar, in-memory observations only. The engine never retains frames or landmarks.
export const DRIVER_FEATURE_SCHEMA = "driver-temporal-features-v2";
const CHANNELS = ["eye", "mouth", "head", "phone", "gaze", "hand"];
const finite = value => typeof value === "number" && Number.isFinite(value);
const fresh = (stamp, now, maxAge) => finite(stamp) && stamp >= 0 && stamp <= now && now - stamp <= maxAge;
const numeric = value => finite(value) ? value : null;

export function driverContextKey(context) {
  if (!["driverId", "streamId", "cameraId", "sessionId"].every(key => context?.[key])) return null;
  return JSON.stringify([context.driverId, context.streamId, context.cameraId, context.sessionId]);
}

function coverage(rows, start, end, maxGapMs) {
  let observed = 0;
  for (let i = 1; i < rows.length; i++) {
    const left = rows[i - 1].t, right = rows[i].t;
    if (right - left <= maxGapMs) observed += Math.max(0, Math.min(right,end) - Math.max(left, start));
  }
  const span = Math.min(end - start, rows.length > 0 ? end - rows[0].t : 0);
  return {observedMs: Math.round(observed), fraction: span > 0 ? Math.min(1, observed / span) : 0};
}

function mean(rows, field) {
  const values = rows.map(row => row[field]).filter(finite);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export class TemporalFeatureEngine {
  constructor({windowMs = 5000, historyMs = 30000, maxAgeMs = 750, maxGapMs = 750} = {}) {
    this.windowMs = windowMs; this.historyMs = Math.max(historyMs,windowMs);
    this.maxAgeMs = maxAgeMs; this.maxGapMs = maxGapMs;
    this.reset();
  }
  reset() {
    this.key = null; this.lastNow = null;
    this.rows = Object.fromEntries(CHANNELS.map(channel => [channel, []]));
  }
  _add(channel, stamp, now, value) {
    if (!fresh(stamp, now, this.maxAgeMs)) return;
    const rows = this.rows[channel];
    if (rows.length && stamp <= rows.at(-1).t) return;
    rows.push({t: stamp, ...value});
  }
  update({context, nowMs, attention, phone, gaze, gazeCalibration, hand, candidate, faceModelState}) {
    if (!finite(nowMs) || nowMs < 0) throw new Error("invalid_feature_time");
    const key = driverContextKey(context);
    if (key !== this.key || this.lastNow !== null && nowMs < this.lastNow) {
      this.reset(); this.key = key;
    }
    this.lastNow = nowMs;
    const bound = key !== null;
    const attentionStamp = attention?.transport?.observation_timestamp_ms;
    const attentionFresh = bound && faceModelState === "ready" &&
      attention?.transport?.context_key === JSON.stringify(context) &&
      fresh(attentionStamp, nowMs, this.maxAgeMs);
    if (attentionFresh) {
      if (attention.eye_state !== "UNKNOWN" && numeric(attention.ear?.average) !== null)
        this._add("eye", attentionStamp, nowMs, {ear: attention.ear.average, state: attention.eye_state});
      if (numeric(attention.mouth?.mar) !== null)
        this._add("mouth", attentionStamp, nowMs, {mar: attention.mouth.mar, state: attention.mouth.state});
      if (attention.head_pose?.reason === "ok" && numeric(attention.head_pose.yaw) !== null &&
          numeric(attention.head_pose.pitch) !== null)
        this._add("head", attentionStamp, nowMs, {yaw: attention.head_pose.yaw, pitch: attention.head_pose.pitch,
          roll: numeric(attention.head_pose.roll), direction: attention.direction});
    }
    const samePhone = bound && ["driverId", "streamId", "cameraId", "sessionId"]
      .every(field => String(phone?.[field]) === String(context[field]));
    const phoneLive = samePhone && phone?.available === true &&
      ["PHONE_DETECTED", "NO_PHONE"].includes(phone.sourceStatus) && fresh(phone.capturedAt, nowMs, this.maxAgeMs);
    if (phoneLive)
      this._add("phone", phone.capturedAt, nowMs, {visible: phone.sourceStatus === "PHONE_DETECTED",
        confidence: numeric(phone.prob)});
    const gazeLive = bound && gazeCalibration?.complete === true &&
      gazeCalibration?.quality === "REFERENCE_ONLY_UNVALIDATED" &&
      gaze?.valid === true && gaze.context === JSON.stringify(context) &&
      ["FORWARD", "DOWN", "CAMERA_LEFT", "CAMERA_RIGHT", "UP"].includes(gaze.direction) &&
      fresh(gaze.timestampMs, nowMs, this.maxAgeMs);
    if (gazeLive)
      this._add("gaze", gaze.timestampMs, nowMs, {yaw: numeric(gaze.yaw), pitch: numeric(gaze.pitch),
        direction: gaze.direction});
    const handLive = bound && hand?.context === JSON.stringify(context) && hand?.state !== "HAND_UNKNOWN" &&
      fresh(hand.timestampMs, nowMs, this.maxAgeMs);
    if (handLive)
      this._add("hand", hand.timestampMs, nowMs, {active: (hand.hands?.length || 0) > 0});
    const start = nowMs - this.windowMs;
    for (const channel of CHANNELS) this.rows[channel] = this.rows[channel].filter(row => row.t >= nowMs-this.historyMs);
    const live = {eye: attentionFresh && attention.eye_state !== "UNKNOWN",
      mouth: attentionFresh && attention.mouth?.state !== "UNKNOWN",
      head: attentionFresh && attention.head_pose?.reason === "ok",
      phone: phoneLive, gaze: gazeLive, hand: handLive};
    // A missing endpoint breaks continuity, even if the next valid frame
    // arrives within maxGapMs. Otherwise coverage would span an occlusion.
    for (const channel of CHANNELS) if (!live[channel]) this.rows[channel] = [];
    const latest = channel => {
      if (!live[channel]) return null;
      const row = this.rows[channel].at(-1);
      return row && fresh(row.t, nowMs, this.maxAgeMs) ? row : null;
    };
    const latestAttention = attentionFresh ? attention : null;
    const rowsIn = (channel,periodMs) => this.rows[channel].filter(row=>row.t>=nowMs-periodMs);
    const channelCoverage = Object.fromEntries(CHANNELS.map(channel =>
      [channel, coverage(rowsIn(channel,this.windowMs), start, nowMs, this.maxGapMs)]));
    const temporalWindows = Object.fromEntries([["short",2000],["medium",10000],["long",30000]].map(([name,ms])=>
      [name,{startMs:nowMs-ms,endMs:nowMs,durationMs:ms,
        coverage:Object.fromEntries(CHANNELS.map(channel=>
          [channel,coverage(rowsIn(channel,ms),nowMs-ms,nowMs,this.maxGapMs)])),
        earMean:mean(rowsIn("eye",ms),"ear"),marMean:mean(rowsIn("mouth",ms),"mar"),
        headYawMean:mean(rowsIn("head",ms),"yaw"),
        phoneVisibleSamples:rowsIn("phone",ms).filter(row=>row.visible).length,
        gazeTransitions:rowsIn("gaze",ms).reduce((count,row,index,rows)=>
          count+(index>0&&row.direction!==rows[index-1].direction?1:0),0)}]));
    const signals = latestAttention?.active_signals?.filter(code =>
      ["PROLONGED_EYE_CLOSURE", "SUSTAINED_PARTIAL_CLOSURE", "HIGH_PERCLOS", "YAWNING", "DISTRACTED"].includes(code)) || [];
    const phoneRow = latest("phone"), gazeRow = latest("gaze");
    return {
      schema: DRIVER_FEATURE_SCHEMA, context: bound ? {...context} : null,
      window: {startMs: start, endMs: nowMs, durationMs: this.windowMs},
      temporalWindows,
      coverage: channelCoverage,
      freshness: Object.fromEntries(CHANNELS.map(channel => [channel, latest(channel) ? {
        timestampMs: latest(channel).t, ageMs: nowMs - latest(channel).t, status: "FRESH"} :
        {timestampMs: null, ageMs: null, status: "UNKNOWN"}])),
      values: {
        ear: latest("eye")?.ear ?? null, earMean: mean(rowsIn("eye",this.windowMs), "ear"),
        eyeState: latest("eye")?.state ?? "UNKNOWN",
        eyeCalibrationQuality: latestAttention?.eye_calibration_quality || "UNKNOWN",
        perclos: latest("eye") && numeric(latestAttention?.perclos),
        perclosCoverage: latest("eye") && numeric(latestAttention?.perclos_coverage),
        blinkCountLastMinute: latest("eye") && numeric(latestAttention?.blink?.count_last_minute),
        blinkLastDurationSeconds: latest("eye") && numeric(latestAttention?.blink?.last_duration_seconds),
        eyeClosedDurationSeconds: latest("eye") && numeric(latestAttention?.eye_closed_duration_seconds),
        partialEyeClosureDurationSeconds: latest("eye") && numeric(latestAttention?.partial_eye_closure_duration_seconds),
        mar: latest("mouth")?.mar ?? null, marMean: mean(rowsIn("mouth",this.windowMs), "mar"),
        mouthState: latest("mouth")?.state ?? "UNKNOWN",
        yawnDurationSeconds: latest("mouth") && numeric(latestAttention?.mouth?.duration_seconds),
        headYaw: latest("head")?.yaw ?? null, headPitch: latest("head")?.pitch ?? null,
        headRoll: latest("head")?.roll ?? null, headDirection: latest("head")?.direction ?? "UNKNOWN",
        headDistractionDurationSeconds: latest("head") && numeric(latestAttention?.distraction?.duration_seconds),
        gazeYaw: gazeRow?.yaw ?? null, gazePitch: gazeRow?.pitch ?? null,
        gazeDirection: gazeRow?.direction ?? "UNKNOWN", gazeValid: Boolean(gazeRow),
        phoneVisible: phoneRow?.visible ?? null, phoneConfidence: phoneRow?.confidence ?? null,
        handActive: latest("hand")?.active ?? null,
        phoneTargetCandidate: phoneLive && gazeLive && candidate?.validated === false &&
          candidate.contextKey === JSON.stringify(context) && fresh(candidate.observedAtMs, nowMs, this.maxAgeMs)
          ? candidate.state : "UNKNOWN",
      },
      signals, modelAvailability: {
        faceMesh: bound && faceModelState === "ready" ? "READY" : "UNAVAILABLE",
        attention: latestAttention ? "READY" : "UNAVAILABLE",
        phone: phoneRow ? "READY" : "UNAVAILABLE",
        gaze: gazeRow ? "EXPERIMENTAL_REFERENCE" : "UNAVAILABLE",
        hand: latest("hand") ? "READY" : "UNAVAILABLE",
        phoneTarget: "EXPERIMENTAL_NOT_VALIDATED", temporalMl: "BLOCKED_NO_INDEPENDENT_DATA",
      },
    };
  }
}
