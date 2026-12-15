import { useCallback, useEffect, useRef, useState } from "react";
import { getDmsAuthToken, getStoredDmsDriver } from "../utils/authApi.js";
import { endDrivingSession } from "../utils/drivingSessionApi.js";
import { createSessionCloseQueue, EMPTY_CLOSE_STATUS } from "./sessionCloseQueue.js";

const CLOSE_SAVED = "dms-session-close-saved";

export function useSessionCloseQueue(apiBase, driverId, closeBeforeDispose) {
  const queueRef = useRef(null);
  const [view, setView] = useState({ driverId: "", status: EMPTY_CLOSE_STATUS });

  useEffect(() => {
    if (!driverId) return;
    let storage;
    try {
      storage = window.localStorage;
    } catch {
      // The queue still works in this tab if browser storage is disabled.
    }
    const queue = createSessionCloseQueue({
      apiBase, driverId, storage,
      canSend: () => getStoredDmsDriver() === driverId && Boolean(getDmsAuthToken()),
      send: ({ sessionId, elapsedMs, finalCounts }) =>
        endDrivingSession(apiBase, sessionId, finalCounts, { elapsedMs, timeoutMs: 5000 }),
      onChange: status => setView({ driverId, status }),
      onLateEnqueue: () => window.dispatchEvent(new Event(CLOSE_SAVED)),
    });
    queueRef.current = queue;
    const resume = () => { void queue.retry(); };
    const storageUpdated = event => {
      if (queue.matchesStorageKey(event.key)) resume();
    };
    window.addEventListener("online", resume);
    window.addEventListener("storage", storageUpdated);
    window.addEventListener(CLOSE_SAVED, resume);
    resume();
    return () => {
      window.removeEventListener("online", resume);
      window.removeEventListener("storage", storageUpdated);
      window.removeEventListener(CLOSE_SAVED, resume);
      closeBeforeDispose();
      queue.dispose();
      queueRef.current = null;
    };
  }, [apiBase, driverId, closeBeforeDispose]);

  const retry = useCallback(() => { void queueRef.current?.retry({ force: true }); }, []);
  return { queueRef, status: view.driverId === driverId ? view.status : EMPTY_CLOSE_STATUS, retry };
}
