export function backendExpiry(value) {
  if (typeof value !== "string" || !value) return NaN;
  return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? value : `${value.replace(" ", "T")}Z`);
}

export function abortableWait(ms, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort);
      reject(new DOMException("Cancelled", "AbortError")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

/** One transaction owns all async work. Tokens/frames live only in this closure. */
export function createDriverFlow({ api, capture, onChange, onAuthorized, onUnauthorized,
  onIdentityLost = () => {}, now = Date.now, wait = abortableWait }) {
  let state = { step: "INITIALIZING", enrollment: "NOT_ENROLLED", profile: null, error: "", challenge: null };
  let active = null, disposed = false, transientIdentityFails = 0;
  const emit = values => { if (!disposed) { state = { ...state, ...values,
    ...(values.error === "" ? { errorCode: null } : {}) }; onChange(state); } };
  const requireOk = result => {
    if (result.status === 401 || result.status === 403 && result.data?.code === "auth_session_required") onUnauthorized();
    if (!result.ok) { const error = new Error(result.data?.error || result.data?.code || "Máy chủ chưa sẵn sàng.");
      error.code = result.data?.code; throw error; }
    return result.data;
  };
  const alive = task => !disposed && active === task && !task.abort.signal.aborted;
  async function run(work, failureStep = "ERROR") {
    if (disposed || active) return false;
    const task = { abort: new AbortController(), challenge: null };
    active = task;
    try { await work(task, task.abort.signal); return alive(task); }
    catch (error) {
      if (alive(task)) emit({ step: failureStep, error: error.message, errorCode: error.code || null,
        enrollment: state.enrollment === "ENROLLED" ? "ENROLLED" : "ENROLLMENT_FAILED" });
      return false;
    } finally {
      if (active === task) active = null;
      // Approved entry is consumed immediately by the runtime; other grants are revoked on failure/cancel.
      if (task.challenge && !task.handedOff) void api.cancel(task.challenge.challenge_id).catch(() => {});
    }
  }
  async function profile(signal) {
    const data = requireOk(await api.profile(signal));
    return data;
  }
  async function approval(task, result, signal) {
    const challenge = requireOk(result);
    task.challenge = challenge;
    if (!alive(task)) { void api.cancel(challenge.challenge_id).catch(() => {}); return null; }
    const expiry = backendExpiry(challenge.expires_at);
    if (!Number.isFinite(expiry) || !challenge.challenge_id || !challenge.verification_token) throw Error("Challenge máy chủ không hợp lệ.");
    while (alive(task)) {
      const remaining = Math.max(0, Math.ceil((expiry - now()) / 1000));
      emit({ step: "PENDING_APPROVAL", enrollment: state.enrollment === "ENROLLED" ? "ENROLLED" : "PENDING_APPROVAL",
        challenge: { id: challenge.challenge_id, delivery: challenge.delivery, expiresAt: expiry, remaining }, error: "" });
      if (!remaining) throw Error("Phê duyệt đã hết hạn. Hãy thử lại để tạo yêu cầu mới.");
      const data = requireOk(await api.status(challenge.challenge_id, signal));
      if (!alive(task)) return null;
      if (data.status === "approved") return challenge;
      if (["rejected", "expired", "revoked"].includes(data.status)) throw Error(`Yêu cầu đã ${data.status}.`);
      await wait(1000, signal);
    }
    return null;
  }
  function load() { return run(async (task, signal) => {
    emit({ step: "INITIALIZING", error: "" });
    const data = await profile(signal);
    if (alive(task)) emit({ profile: data, enrollment: data.has_registered ? "ENROLLED" : "NOT_ENROLLED",
      step: "CAMERA_READY", challenge: null });
  }); }
  function verify() { return run(async (task, signal) => {
    if (!state.profile?.has_registered || state.profile.enrollment_status !== "active") throw Error("Cần hồ sơ active trước khi nhận diện.");
    emit({ step: "VERIFYING", error: "", challenge: null });
    task.challenge = requireOk(await api.entryChallenge(signal));
    if (!alive(task)) return;
    const images = await capture(signal);
    if (!alive(task)) return;
    const data = requireOk(await api.entryVerify(task.challenge, images, signal));
    if (!alive(task)) return;
    if (data.recognized !== true || !data.verification_grant) throw Error("DRIVER NOT VERIFIED");
    transientIdentityFails = 0;
    emit({ step: "AUTHORIZED", authorizationSource: "face_match", challenge: null, error: "" });
    task.handedOff = true;
    onAuthorized(data);
  }, "UNVERIFIED"); }
  function enroll(operation = "initial_enroll") { return run(async (task, signal) => {
    if ((operation === "initial_enroll" && state.profile?.has_registered) ||
        (operation === "replace" && !state.profile?.has_registered)) throw Error("Operation không khớp trạng thái hồ sơ. Hãy tải lại hồ sơ.");
    const beforeVersion = state.profile?.enrollment_version || 0;
    emit({ step: "ENROLLMENT_PREPARING", enrollment: "ENROLLMENT_PREPARING", error: "" });
    const challenge = await approval(task, await api.enrollmentChallenge(operation, signal), signal);
    if (!challenge || !alive(task)) return;
    emit({ step: "CAPTURING", enrollment: "CAPTURING", challenge: null });
    const images = await capture(signal);
    if (!alive(task)) return;
    emit({ step: "VALIDATING", enrollment: "VALIDATING" });
    try { requireOk(await api.register(operation, challenge.verification_token, images, signal)); }
    catch (error) {
      if (!alive(task)) return;
      // A lost commit acknowledgement is reconciled against the server profile, never local flags.
      const recovered = await profile(signal);
      if (!recovered.has_registered || (operation === "replace" && recovered.enrollment_version <= beforeVersion)) throw error;
    }
    if (!alive(task)) return;
    const data = await profile(signal);
    if (!alive(task)) return;
    if (!data.has_registered || data.enrollment_status !== "active") throw Error("Máy chủ chưa xác nhận profile active.");
    emit({ step: "DRIVER_READY", enrollment: "ENROLLED", profile: data, error: "", challenge: null });
  }, "ENROLLMENT_FAILED"); }
  function fallback() { return run(async (task, signal) => {
    const challenge = await approval(task, await api.fallback(signal), signal);
    if (!challenge || !alive(task)) return;
    await capture(signal);
    if (!alive(task)) return;
    emit({ step: "AUTHORIZED", authorizationSource: "owner_approval", error: "", challenge: null });
    task.handedOff = true;
    onAuthorized({ verification_grant: challenge.verification_token, source: "owner_approval", recognized: false });
  }, "UNVERIFIED"); }
  function checkIdentity() {
    if (disposed || active) return Promise.resolve(false);
    const task = { abort: new AbortController(), challenge: null };
    active = task;
    return (async () => {
      try {
        const images = await capture(task.abort.signal);
        if (!alive(task)) return false;
        const result = await api.checkIdentity(images, task.abort.signal);
        if (!alive(task)) return false;
        if (result.status === 401 || (result.status === 403 && result.data?.code === "auth_session_required")) {
          onUnauthorized();
          emit({ step: "UNVERIFIED", error: result.data?.error || "Phiên xác thực đã hết hạn." });
          onIdentityLost();
          return false;
        }
        // Transient capture/quality 422 (e.g. brief head turn or hand occlusion) tolerates
        // one retry before locking; explicit impostor mismatch (is_owner === false) still locks immediately.
        if (!result.ok && result.status === 422 && transientIdentityFails < 1) {
          transientIdentityFails += 1;
          return true;
        }
        const data = requireOk(result);
        if (alive(task) && !data.is_owner) {
          transientIdentityFails = 0;
          emit({ step: "UNVERIFIED", error: "Khuôn mặt không khớp. Phiên đã tạm dừng." });
          onIdentityLost();
          return false;
        }
        transientIdentityFails = 0;
        return alive(task);
      } catch (error) {
        if (!alive(task)) return false;
        if (error?.name === "AbortError") return false;
        if (transientIdentityFails < 1 && !error?.code) {
          transientIdentityFails += 1;
          return true;
        }
        transientIdentityFails = 0;
        emit({ step: "UNVERIFIED", error: error.message, errorCode: error.code || null });
        onIdentityLost();
        return false;
      } finally {
        if (active === task) active = null;
      }
    })();
  }
  async function cancel() {
    const task = active; active = null; task?.abort.abort();
    emit({ step: "CAMERA_READY", authorizationSource: null, enrollment: state.profile?.has_registered ? "ENROLLED" : "NOT_ENROLLED", error: "", challenge: null });
    if (task?.challenge) await api.cancel(task.challenge.challenge_id).catch(() => {});
  }
  return { load, verify, enroll, fallback, checkIdentity, cancel,
    end() { void cancel(); emit({ step: "SESSION_ENDED" }); },
    getState: () => state, isBusy: () => Boolean(active),
    dispose() { disposed = true; return cancel(); } };
}
