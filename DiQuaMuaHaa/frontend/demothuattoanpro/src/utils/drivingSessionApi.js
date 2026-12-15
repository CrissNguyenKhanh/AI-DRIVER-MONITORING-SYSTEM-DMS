/**
 * Phiên lái / nhật ký cảnh báo — backend DMS (Flask :8000).
 */
import { dmsAuthHeaders } from "./authApi.js";
import { requestIdentityJson } from "./identityEnrollmentApi.js";

export async function createDrivingAuthorizationChallenge(
  apiBase,
  { driverId = null } = {},
  { signal } = {},
) {
  const r = await fetch(`${apiBase}/api/driving/authorization/challenge`, {
    method: "POST",
    headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      purpose: "start_driving_session",
      ...(driverId ? { driver_id: String(driverId) } : {}),
    }),
    signal,
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

export async function getDrivingAuthorizationChallenge(
  apiBase,
  challengeId,
  { signal } = {},
) {
  const r = await fetch(
    `${apiBase}/api/driving/authorization/challenge/${encodeURIComponent(String(challengeId))}`,
    { headers: dmsAuthHeaders(), signal },
  );
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

export async function startDrivingSession(
  apiBase,
  { driverId = null, label = null, verificationGrant = null } = {},
) {
  if (!verificationGrant) {
    return {
      ok: false,
      data: {
        code: "verification_grant_required",
        error: "Server-approved verification grant required",
      },
    };
  }
  return requestIdentityJson(`${apiBase}/api/driving/session/start`, {
    method: "POST",
    headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      ...(driverId ? { driver_id: String(driverId) } : {}),
      ...(label ? { label: String(label) } : {}),
      verification_grant: String(verificationGrant),
    }),
  });
}

export async function endDrivingSession(
  apiBase, sessionId, finalCounts = {}, { elapsedMs, timeoutMs } = {},
) {
  return requestIdentityJson(`${apiBase}/api/driving/session/end`, {
    method: "POST",
    keepalive: true,
    headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      session_id: sessionId,
      final_counts: finalCounts,
      ...(elapsedMs !== undefined ? { elapsed_ms: elapsedMs } : {}),
    }),
  }, { timeoutMs });
}

export async function recordDrivingAlert(apiBase, sessionId, alertType, delta = 1) {
  const r = await fetch(`${apiBase}/api/driving/session/alert`, {
    method: "POST",
    headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ session_id: sessionId, alert_type: alertType, delta }),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

export async function syncDrivingAlertCount(apiBase, sessionId, alertType, targetCount, signal) {
  const response = await fetch(`${apiBase}/api/driving/session/alert`, {
    method: "POST", headers: dmsAuthHeaders({ "Content-Type": "application/json" }), signal,
    body: JSON.stringify({ session_id: sessionId, alert_type: alertType, target_count: targetCount }),
  });
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
}

export async function listDrivingSessions(apiBase, { limit = 30, driverId = null } = {}) {
  const q = new URLSearchParams();
  q.set("limit", String(limit));
  if (driverId) q.set("driver_id", String(driverId));
  const r = await fetch(`${apiBase}/api/driving/sessions?${q.toString()}`, {
    headers: dmsAuthHeaders(),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}
