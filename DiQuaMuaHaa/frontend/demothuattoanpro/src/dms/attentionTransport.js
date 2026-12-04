import { attentionSample, createAttentionStreamId, emptyAttentionMetrics } from "./attention.js";

/** One in-flight observation, bounded requests, and explicit unavailable output. */
export function createAttentionTransport({
  apiBase, getObservation, getVideo, getHeaders, onMetrics, onError, onUnauthorized,
  fetchImpl = globalThis.fetch, now = () => performance.now(),
  intervalMs = 125, timeoutMs = 1500, maxAgeMs = 750,
}) {
  const streamId = createAttentionStreamId();
  let disposed = false;
  let firstSample = true;
  let timer;
  let controller;
  let lastSent = -Infinity;
  let watchdog, lastAccepted = null, started = false;

  const unavailable = (reason, message) => {
    lastAccepted = null;
    onMetrics(emptyAttentionMetrics(reason));
    onError(message);
  };

  async function loop() {
    if (disposed) return;
    const sample = attentionSample(getObservation(), now(), lastSent, maxAgeMs);
    if (sample) {
      const video = getVideo();
      controller = new AbortController();
      const requestedAt = now();
      let timedOut = false;
      const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      try {
        lastSent = sample.timestamp_ms;
        if (!sample.face_detected) unavailable("face_observation_missing", "");
        const response = await fetchImpl(`${apiBase}/api/dms/attention`, {
          method: "POST", signal: controller.signal,
          headers: getHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ ...sample, stream_id: streamId,
            frame_width: video?.videoWidth || 640, frame_height: video?.videoHeight || 480,
            reset: firstSample }),
        });
        if (disposed) return;
        if (response.status === 401 || response.status === 403) {
          dispose();
          onUnauthorized();
          return;
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data?.error || "Attention API failed");
        firstSample = false;
        if (disposed) return;
        if (!sample.face_detected) {
          unavailable("face_observation_missing", "");
        } else if (now() - sample.timestamp_ms > maxAgeMs) {
          unavailable("attention_result_stale", "Attention observation expired");
        } else {
          lastAccepted = sample.timestamp_ms;
          onMetrics({ ...data, transport: { observation_timestamp_ms: sample.timestamp_ms, latency_ms: Math.max(0, now() - requestedAt),
            observation_age_ms: Math.max(0, now() - sample.timestamp_ms) } });
          onError("");
        }
      } catch (error) {
        if (!disposed) unavailable(
          timedOut ? "attention_timeout" : "attention_backend_unavailable",
          timedOut ? "Attention API timeout" : error?.message || "Attention API unavailable",
        );
      } finally {
        clearTimeout(deadline);
        controller = null;
      }
    }
    if (!disposed) timer = setTimeout(loop, intervalMs);
  }

  function dispose() {
    disposed = true;
    clearTimeout(timer);
    clearInterval(watchdog);
    controller?.abort();
  }

  function start() {
    if (started || disposed) return;
    started = true;
    // A stalled graph / duplicate timestamp must expire the LAST result even
    // while no new request is sent or a slow request is still pending.
    watchdog = setInterval(() => {
      if (lastAccepted !== null && (now() < lastAccepted || now() - lastAccepted > maxAgeMs))
        unavailable("attention_observation_stale", "Face/attention observation expired");
    }, Math.min(intervalMs, 250));
    return loop();
  }
  return { start, dispose };
}
