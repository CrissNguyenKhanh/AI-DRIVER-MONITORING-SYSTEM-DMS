import { DMS_STATES } from "./attention.js";

const MONITORING_ALERT_TYPES = ["drowsy", "yawning", "distraction", "phone", "smoking", "high_risk"];
export const SESSION_ALERT_TYPES = Object.freeze([
  ...MONITORING_ALERT_TYPES, "identity_lock", "landmark_risk", "other",
]);

export function monitoringAlertTotals(countFor = () => 0) {
  return Object.fromEntries(MONITORING_ALERT_TYPES.map(type => [type, countFor(type)]));
}

/** Track rising edges within one server-authorized driving session. */
export function createSessionAlertTracker() {
  const active = new Set();
  let sessionId = null;

  return (nextSessionId, attentionState, alerts) => {
    const newSession = nextSessionId !== sessionId;
    if (newSession) {
      sessionId = nextSessionId;
      active.clear();
    }
    if (sessionId === null) return [];

    // Missing observations cannot resolve an already observed HIGH_RISK episode.
    const highRisk = Object.hasOwn(DMS_STATES, attentionState) && attentionState !== DMS_STATES.UNKNOWN
      ? attentionState === DMS_STATES.HIGH_RISK
      : null;
    const observations = { ...alerts, high_risk: highRisk };
    const onsets = [];
    for (const type of MONITORING_ALERT_TYPES) {
      const observed = observations[type];
      if (observed === true) {
        if (!newSession && !active.has(type)) onsets.push(type);
        active.add(type);
      } else if (observed === false) {
        active.delete(type);
      }
    }
    return onsets;
  };
}
