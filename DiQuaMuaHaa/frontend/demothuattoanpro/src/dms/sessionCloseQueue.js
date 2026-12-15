import { SESSION_ALERT_TYPES } from "./sessionAlerts.js";

const PREFIX = "dms_session_close_v1:";
export const EMPTY_CLOSE_STATUS = Object.freeze({
  pending: 0, sending: false, needsSignIn: false, rejected: 0, memoryOnly: 0, revision: 0,
});

function snapshot(sessionId, elapsedMs, finalCounts) {
  if (!Number.isSafeInteger(sessionId) || sessionId <= 0 ||
      !Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return null;
  const counts = {};
  for (const type of SESSION_ALERT_TYPES) {
    const count = finalCounts?.[type];
    if (Number.isSafeInteger(count) && count > 0 && count <= 1_000_000) counts[type] = count;
  }
  return { sessionId, elapsedMs, finalCounts: counts };
}

/** Durable close intents contain no credentials. The server authorizes every attempt. */
export function createSessionCloseQueue({
  apiBase, driverId, storage, send, canSend, onChange = () => {}, onLateEnqueue = () => {},
  schedule = setTimeout, cancel = clearTimeout, random = Math.random,
}) {
  const prefix = `${PREFIX}${encodeURIComponent(apiBase)}:${encodeURIComponent(driverId)}:`;
  const pending = new Map();
  const rejected = new Set();
  const acknowledged = new Set();
  let disposed = false, waitingForAuth = false, timer = null, sending = null;
  let revision = 0, retryDelay = 1500;

  function publish() {
    if (disposed) return;
    onChange({
      pending: pending.size,
      sending: sending !== null,
      needsSignIn: pending.size > 0 && (waitingForAuth || !canSend()),
      rejected: rejected.size,
      memoryOnly: [...pending.values()].filter(entry => !entry.saved).length,
      revision,
    });
  }

  function restore() {
    if (!storage) return;
    const stored = new Map();
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(prefix) || acknowledged.has(key)) continue;
        try {
          const value = JSON.parse(storage.getItem(key));
          const intent = snapshot(value?.sessionId, value?.elapsedMs, value?.finalCounts);
          if (intent && key === prefix + intent.sessionId) stored.set(key, intent);
        } catch {
          // Ignore a corrupt record without affecting other pending sessions.
        }
      }
    } catch {
      return;
    }
    for (const [key, entry] of pending) {
      if (entry.saved && !stored.has(key)) {
        pending.delete(key);
        rejected.delete(key);
      }
    }
    for (const [key, intent] of stored) {
      if (!pending.has(key)) pending.set(key, { intent, saved: true });
    }
  }

  function clearTimer() {
    if (timer !== null) cancel(timer);
    timer = null;
  }

  function backOff() {
    if (disposed) return;
    const delay = Math.min(30_000, retryDelay + retryDelay * random() * 0.2);
    retryDelay = Math.min(30_000, retryDelay * 2);
    timer = schedule(() => {
      timer = null;
      void retry();
    }, delay);
  }

  function next() {
    return [...pending.entries()].find(([key]) => !rejected.has(key));
  }

  async function drain() {
    while (!disposed && canSend()) {
      const entry = next();
      if (!entry) return;
      const [key, { intent }] = entry;
      let result;
      try {
        result = await send(intent);
      } catch {
        backOff();
        return;
      }
      if (result?.ok && result.data?.ok === true &&
          (result.data.session_id == null || result.data.session_id === intent.sessionId)) {
        try {
          storage?.removeItem(key);
        } catch {
          // Another tab or a later load may repeat this already confirmed close.
          acknowledged.add(key);
        }
        pending.delete(key);
        rejected.delete(key);
        revision++;
        retryDelay = 1500;
      } else if (result?.status === 401) {
        waitingForAuth = true;
        return;
      } else if (result?.status >= 400 && result.status < 500 && ![408, 425, 429].includes(result.status)) {
        if (pending.has(key)) rejected.add(key);
      } else {
        backOff();
        return;
      }
    }
  }

  function retry({ force = false } = {}) {
    if (disposed) return Promise.resolve();
    clearTimer();
    restore();
    if (force) {
      waitingForAuth = false;
      rejected.clear();
      retryDelay = 1500;
    }
    if (!sending && !waitingForAuth && canSend() && next()) {
      sending = drain().finally(() => {
        sending = null;
        publish();
      });
    }
    publish();
    return sending || Promise.resolve();
  }

  function enqueue(sessionId, elapsedMs, finalCounts) {
    const intent = snapshot(sessionId, elapsedMs, finalCounts);
    if (!intent || !driverId) return Promise.resolve();
    restore();
    const key = prefix + sessionId;
    if (!pending.has(key)) {
      let saved = false;
      try {
        if (storage) {
          storage.setItem(key, JSON.stringify(intent));
          saved = true;
        }
      } catch {
        // In this case the pending close remains recoverable while this tab is open.
      }
      pending.set(key, { intent, saved });
      if (disposed && saved) onLateEnqueue();
    }
    return retry();
  }

  return {
    enqueue,
    retry,
    matchesStorageKey: key => key === null || key.startsWith(prefix),
    dispose() {
      disposed = true;
      clearTimer();
      // A started keepalive request may still confirm and remove its saved record.
    },
  };
}
