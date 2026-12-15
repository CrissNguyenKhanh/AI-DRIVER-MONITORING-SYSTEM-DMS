import { dmsAuthHeaders } from "../utils/authApi.js";
import { requestIdentityJson, getDriverIdentityProfile, createIdentityEnrollmentChallenge,
  getAuthorizationChallenge, submitIdentityEnrollment } from "../utils/identityEnrollmentApi.js";

export function createCockpitApi(base, driverId) {
  const post = (path, body, signal) => requestIdentityJson(`${base}${path}`, {
    method: "POST", headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
    ...(path.endsWith("/cancel") ? { keepalive: true } : {}),
    body: JSON.stringify(body),
  }, { signal });
  return {
    profile: signal => getDriverIdentityProfile(base, driverId, { signal }),
    entryChallenge: signal => post("/api/driving/entry/challenge", { driver_id: driverId }, signal),
    entryVerify: (challenge, images, signal) => post("/api/driving/entry/verify", {
      driver_id: driverId, images, challenge_id: challenge.challenge_id, entry_token: challenge.verification_token,
    }, signal),
    checkIdentity: (images, signal) => post("/api/identity/verify", { driver_id: driverId, images }, signal),
    enrollmentChallenge: (operation, signal) => createIdentityEnrollmentChallenge(base, { driverId, operation }, { signal }),
    status: (id, signal) => getAuthorizationChallenge(base, id, { signal }),
    register: (operation, grant, images, signal) => submitIdentityEnrollment(base, {
      driverId, operation, enrollmentGrant: grant, images,
    }, { signal }),
    fallback: signal => post("/api/driving/authorization/challenge", { driver_id: driverId, purpose: "start_driving_session" }, signal),
    cancel: id => post(`/api/authorization/challenge/${encodeURIComponent(id)}/cancel`, {}),
    bind: signal => post("/api/identity/telegram/bind-code", {}, signal),
  };
}
