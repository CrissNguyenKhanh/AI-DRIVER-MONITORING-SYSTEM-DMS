import { SESSION_ALERT_TYPES, monitoringAlertTotals } from "./sessionAlerts.js";

const KEY = "dms_alert_counts_outbox_v1";

/** One writer per driving session. Monotonic totals make response-loss retries idempotent. */
export function createAlertOutbox({ send, storage, onAck = () => {}, onError = () => {},
  schedule = setTimeout, cancel = clearTimeout, retryMs = 2000,
  requestTimeoutMs = 10000, requestTimer = setTimeout, clearRequestTimer = clearTimeout }) {
  const totals = new Map(), pending = new Map();
  let disposed = false, busy = false, timer = null, controller = null, deadline = null;
  const keyFor = (sessionId, type) => `${sessionId}:${type}`;
  const valid = r => r && Number.isSafeInteger(r.sessionId) && r.sessionId > 0 && SESSION_ALERT_TYPES.includes(r.type)
    && Number.isSafeInteger(r.total) && r.total > 0 && r.total <= 1000000;
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || "[]");
    if (Array.isArray(saved)) for (const r of saved.slice(-64).filter(valid)) {
      const record = { sessionId: r.sessionId, type: r.type, total: r.total };
      totals.set(keyFor(r.sessionId, r.type), r.total); pending.set(keyFor(r.sessionId, r.type), record);
    }
  } catch { /* An unavailable local store does not discard the in-memory queue. */ }
  const persist = () => {
    try { storage?.setItem(KEY, JSON.stringify([...pending.values()])); }
    catch { onError("Không lưu được outbox cục bộ; hãy giữ trang mở đến khi đồng bộ xong."); }
  };
  function retry() {
    if (disposed || busy) return;
    if (timer !== null) { cancel(timer); timer = null; }
    void drain();
  }
  async function drain() {
    if (disposed || busy) return;
    busy = true;
    const blocked = new Set();
    try {
      while (!disposed && pending.size) {
        const entry = [...pending.entries()].find(([key]) => !blocked.has(key));
        if (!entry) { onError("Còn cảnh báo cần đúng quyền sở hữu phiên để đồng bộ."); return; }
        const [key, record] = entry;
        const snapshot = { ...record };
        controller = new AbortController();
        let response;
        try {
          response = await Promise.race([
            send(snapshot.sessionId, snapshot.type, snapshot.total, controller.signal),
            new Promise((_, reject) => {
              deadline = requestTimer(() => {
                controller?.abort();
                reject(new Error("alert_sync_timeout"));
              }, requestTimeoutMs);
            }),
          ]);
        } finally {
          if (deadline !== null) clearRequestTimer(deadline);
          deadline = null;
        }
        if (disposed) return;
        if (!response.ok) {
          onError("Cảnh báo chưa đồng bộ; dữ liệu vẫn ở outbox.");
          if ([403, 404, 409].includes(response.status)) { blocked.add(key); continue; }
          if (![401, 403].includes(response.status)) timer = schedule(retry, retryMs);
          return;
        }
        if (pending.get(key)?.total === snapshot.total) pending.delete(key);
        persist(); onAck(snapshot.sessionId, snapshot.type, response.data?.count ?? snapshot.total);
        onError("");
      }
    } catch {
      if (!disposed) { onError("Mất kết nối khi lưu cảnh báo; sẽ thử lại cùng tổng đếm."); timer = schedule(retry, retryMs); }
    } finally { busy = false; controller = null; }
  }
  function enqueue(sessionId, type) {
    if (disposed) return false;
    const key = keyFor(sessionId, type);
    const total = (totals.get(key) || 0) + 1;
    if (!valid({ sessionId, type, total }) || (pending.size >= 64 && !pending.has(key))) {
      onError("Outbox đã đầy hoặc cảnh báo không hợp lệ; cần kiểm tra đồng bộ."); return false;
    }
    totals.set(key, total); pending.set(key, { sessionId, type, total });
    if (totals.size > 256) for (const old of totals.keys()) {
      if (!pending.has(old) && old !== key) { totals.delete(old); break; }
    }
    persist(); retry(); return true;
  }
  function sessionTotals(sessionId) {
    const countFor = type => totals.get(keyFor(sessionId, type)) || 0;
    const counts = monitoringAlertTotals(countFor);
    for (const type of SESSION_ALERT_TYPES) {
      const count = countFor(type);
      if (count > 0) counts[type] = count;
    }
    return counts;
  }
  return { enqueue, retry, pendingCount: () => pending.size, sessionTotals,
    dispose() { disposed = true; if (timer !== null) cancel(timer);
      if (deadline !== null) clearRequestTimer(deadline); controller?.abort(); } };
}
