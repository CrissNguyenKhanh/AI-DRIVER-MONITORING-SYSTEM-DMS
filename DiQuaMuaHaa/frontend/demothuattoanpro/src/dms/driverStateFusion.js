import { DRIVER_FEATURE_SCHEMA } from "./temporalFeatureEngine.js";

export const DRIVER_STATES = Object.freeze({
  ATTENTIVE: "ATTENTIVE", FATIGUE_EVIDENCE: "FATIGUE_EVIDENCE",
  DISTRACTION_EVIDENCE: "DISTRACTION_EVIDENCE", MULTIPLE_SIGNALS: "MULTIPLE_SIGNALS",
  UNKNOWN: "UNKNOWN",
});
const FATIGUE = new Set(["PROLONGED_EYE_CLOSURE", "SUSTAINED_PARTIAL_CLOSURE", "HIGH_PERCLOS", "YAWNING"]);

/** Explainable baseline, separate from inference and existing alert gates. */
export class DriverStateFusion {
  constructor({minimumObservedMs = 2000, minimumCoverage = 0.6} = {}) {
    this.minimumObservedMs = minimumObservedMs; this.minimumCoverage = minimumCoverage;
    this.reset();
  }
  reset() { this.key = null; this.previous = DRIVER_STATES.UNKNOWN; this.recoveringFromRisk = false; }
  update(features,{action=null,gazeZone=null}={}) {
    const contextKey = features?.context ? JSON.stringify(features.context) : null;
    if (contextKey !== this.key) { this.reset(); this.key = contextKey; }
    const valid = features?.schema === DRIVER_FEATURE_SCHEMA && contextKey !== null;
    const signals = valid ? features.signals || [] : [];
    const fatigue = signals.filter(code => FATIGUE.has(code) &&
      (code === "YAWNING" ? features.freshness?.mouth?.status : features.freshness?.eye?.status) === "FRESH");
    const distraction = signals.filter(code => code === "DISTRACTED" && features.freshness?.head?.status === "FRESH");
    const evidence = (source, code) => ({source, code, validation: "BASELINE_UNVALIDATED",
      timestampMs: features.freshness[source].timestampMs, ageMs: features.freshness[source].ageMs,
      observedDurationSeconds: code === "YAWNING" ? features.values?.yawnDurationSeconds :
        code === "DISTRACTED" ? features.values?.headDistractionDurationSeconds :
        code === "PROLONGED_EYE_CLOSURE" ? features.values?.eyeClosedDurationSeconds :
        code === "SUSTAINED_PARTIAL_CLOSURE" ? features.values?.partialEyeClosureDurationSeconds : null});
    const evidenceSources = [
      ...fatigue.map(code => evidence(code === "YAWNING" ? "mouth" : "eye", code)),
      ...distraction.map(code => evidence("head", code)),
    ];
    let state = DRIVER_STATES.UNKNOWN;
    const reasonCodes = [];
    if (fatigue.length && distraction.length) state = DRIVER_STATES.MULTIPLE_SIGNALS;
    else if (fatigue.length) state = DRIVER_STATES.FATIGUE_EVIDENCE;
    else if (distraction.length) state = DRIVER_STATES.DISTRACTION_EVIDENCE;
    else if (!valid) reasonCodes.push("SESSION_OR_STREAM_UNAVAILABLE");
    else {
      const eye = features.coverage?.eye, head = features.coverage?.head;
      const adequatelyObserved = [eye, head].every(channel => channel &&
        channel.observedMs >= this.minimumObservedMs && channel.fraction >= this.minimumCoverage);
      const currentNormal = features.freshness?.eye?.status === "FRESH" &&
        features.freshness?.head?.status === "FRESH" &&
        features.values?.eyeState === "OPEN" && features.values?.headDirection === "FORWARD";
      if (adequatelyObserved && currentNormal) state = DRIVER_STATES.ATTENTIVE;
      else reasonCodes.push(!adequatelyObserved ? "INSUFFICIENT_OBSERVATION_COVERAGE" : "CURRENT_EYE_OR_HEAD_UNKNOWN");
    }
    if (features?.values?.phoneVisible === true) reasonCodes.push("PHONE_VISIBLE_ONLY");
    if (features?.values?.phoneTargetCandidate === "POSSIBLE_PHONE_TARGET") reasonCodes.push("PHONE_TARGET_EXPERIMENTAL");
    if (features?.values?.gazeDirection === "DOWN") reasonCodes.push("GAZE_DOWN_NOT_PHONE_FIXATION");
    if ([DRIVER_STATES.FATIGUE_EVIDENCE, DRIVER_STATES.DISTRACTION_EVIDENCE,
      DRIVER_STATES.MULTIPLE_SIGNALS].includes(state)) this.recoveringFromRisk = true;
    const recoveryState = this.recoveringFromRisk && state === DRIVER_STATES.ATTENTIVE ? "RECOVERED" :
      this.recoveringFromRisk && state === DRIVER_STATES.UNKNOWN ? "AWAITING_CLEAR_EVIDENCE" : "NONE";
    if (state === DRIVER_STATES.ATTENTIVE) this.recoveringFromRisk = false;
    this.previous = state;
    const primaryReason=evidenceSources[0]?.code||reasonCodes[0]||"OBSERVED_ATTENTIVE_BASELINE";
    const contextualAction=action?.contextKey===contextKey&&action?.observedAtMs===features?.window?.endMs?
      action:null;
    const contextualGaze=gazeZone?.contextKey===contextKey&&
      gazeZone?.observedAtMs!==null&&gazeZone?.observedAtMs<=features?.window?.endMs&&
      features.window.endMs-gazeZone.observedAtMs<=750?gazeZone:null;
    return {schema: "driver-state-fusion-v2", state, contextKey,
      timestampMs:valid?features.window?.endMs??null:null,
      primaryReason, evidenceSources, supportingObservations:evidenceSources,reasonCodes,
      measurementWindow: features?.window ?? null, evidenceFreshness: features?.freshness ?? null,
      observationCoverage: features?.coverage ?? null, modelAvailability: features?.modelAvailability ?? null,
      recoveryState, validationStatus: "BASELINE_SYNTHETIC_ONLY", alertAuthorized: false,
      sourceModel:"EXPLAINABLE_RULE_BASELINE",inferenceStatus:valid?"RULES_EVALUATED":"UNAVAILABLE",
      dataQuality:state===DRIVER_STATES.UNKNOWN?"INSUFFICIENT_OR_STALE":"OBSERVED_UNVALIDATED",
      alertLifecycle:"NOT_AUTHORIZED",actionCandidate:contextualAction,gazeZone:contextualGaze,
      temporalWindows:features?.temporalWindows??null,features: features?.values ?? null};
  }
}
