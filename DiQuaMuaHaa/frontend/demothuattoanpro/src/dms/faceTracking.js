import { ATTENTION_LANDMARK_INDICES } from "./attention.js";

export const FACE_MESH_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619/";
export const HANDS_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/";
export const FACE_STALE_MS = 750;

export function assessFaceResult(results) {
  const faces = results?.multiFaceLandmarks || [];
  if (!faces.length) return { state: "NO_FACE", reason: "no_face", landmarks: [] };
  if (faces.length !== 1) return { state: "FACE_UNRELIABLE", reason: "multiple_faces", landmarks: [] };
  const landmarks = faces[0];
  if (!Array.isArray(landmarks) || ![468, 478].includes(landmarks.length)) {
    return { state: "FACE_PARTIAL", reason: "landmark_count", landmarks: [] };
  }
  const required = ATTENTION_LANDMARK_INDICES.map((index) => landmarks[index]);
  if (!landmarks.every((p) => p && [p.x, p.y, p.z].every(Number.isFinite))) {
    return { state: "FACE_UNRELIABLE", reason: "landmarks_invalid", landmarks: [] };
  }
  if (required.some((p) => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) {
    return { state: "FACE_PARTIAL", reason: "face_out_of_frame", landmarks: [] };
  }
  if (Math.abs(landmarks[263].x - landmarks[33].x) < .035
      || Math.abs(landmarks[152].y - landmarks[1].y) < .04) {
    return { state: "FACE_UNRELIABLE", reason: "face_geometry_insufficient", landmarks: [] };
  }
  // Legacy FaceMesh does not expose per-face tracking probability. Do not invent it.
  return { state: "FACE_DETECTED", reason: null, landmarks, irisAvailable: landmarks.length === 478, trackingConfidence: null };
}

export function facePresence({ cameraActive, cameraReady = true, modelState, observation, now }) {
  if (!cameraActive) return { state: "CAMERA_UNAVAILABLE", reason: "camera_inactive" };
  if (!cameraReady) return { state: "CAMERA_UNAVAILABLE", reason: "video_not_ready" };
  if (modelState !== "ready") return { state: "MODEL_UNAVAILABLE", reason: modelState || "initializing" };
  if (!Number.isFinite(observation?.timestampMs) || now - observation.timestampMs > FACE_STALE_MS
      || now < observation.timestampMs) return { state: "FACE_UNRELIABLE", reason: "landmarks_stale" };
  return { state: observation.state, reason: observation.reason, trackingConfidence: null };
}

/** Each owner initializes once; cancelled owners never publish late callbacks. */
export function createFaceMeshSession({ load, create, onObservation, onState, now = () => performance.now() }) {
  let disposed = false, graph = null, initialization = null, inFlight = null, epoch = 0;
  let initialized = false;
  let pending = null, lastVideoTime = null;
  const ready = () => {
    initialization ||= (async () => {
      onState("initializing");
      try {
        await load();
        if (disposed) return;
        const model = create();
        graph = model;
        model.setOptions({ maxNumFaces: 2, refineLandmarks: true,
          minDetectionConfidence: .5, minTrackingConfidence: .5 });
        model.onResults((results) => {
          if (disposed || !pending || pending.epoch !== epoch || pending.delivered) return;
          pending.delivered = true;
          onObservation({ ...assessFaceResult(results), timestampMs: pending.capturedAt,
            latencyMs: Math.max(0, now() - pending.capturedAt) });
        });
        await model.initialize();
        if (!disposed) { initialized = true; onState("ready"); }
      } catch {
        if (!disposed) onState("initialization_failed");
      }
    })();
    return initialization;
  };
  async function send(video) {
    if (disposed || inFlight || !initialized || !graph || video?.readyState < 2
        || !(video?.videoWidth > 0 && video?.videoHeight > 0)) return false;
    if (Number.isFinite(video.currentTime) && video.currentTime === lastVideoTime) return false;
    lastVideoTime = video.currentTime;
    pending = { capturedAt: now(), epoch, delivered: false };
    inFlight = (async () => {
      try { await graph.send({ image: video }); return true; }
      catch {
        if (!disposed && pending?.epoch === epoch) {
          onObservation({ state: "FACE_UNRELIABLE", reason: "inference_failed", landmarks: [], timestampMs: now() });
        }
        return false;
      } finally { pending = null; }
    })();
    try { return await inFlight; } finally { inFlight = null; }
  }
  function reset() { epoch += 1; lastVideoTime = null; }
  async function dispose() {
    disposed = true;
    reset();
    await initialization;
    await inFlight;
    try { await graph?.close(); } catch { /* Closing an unavailable WASM graph is best effort. */ }
    graph = null;
  }
  return { ready, send, reset, dispose };
}

/** Distinguish decoded camera frames from RAF callbacks; a static object is still valid. */
export function createVideoFrameGate() {
  let last = null;
  return {
    take(video, context = null) {
      if (!video || video.readyState < 2 || !(video.videoWidth > 0 && video.videoHeight > 0)
          || video.paused === true || video.ended === true || !Number.isFinite(video.currentTime)) return false;
      let presentedFrames;
      try { presentedFrames = video.getVideoPlaybackQuality?.().totalVideoFrames; } catch { /* Optional browser diagnostics. */ }
      const hasFrameCount = Number.isSafeInteger(presentedFrames) && presentedFrames > 0;
      const frame = { video, source: video.srcObject || video.currentSrc, width: video.videoWidth,
        height: video.videoHeight, time: hasFrameCount ? presentedFrames : video.currentTime,
        clock: hasFrameCount ? "presented_frames" : "media_time", context };
      if (last && Object.keys(frame).every(key => frame[key] === last[key])) return false;
      last = frame;
      return true;
    },
    reset() { last = null; },
  };
}

/** A stopped/replaced pump never publishes or schedules after an awaited graph. */
export function createVisionFramePump({ getVideo, sendFace, sendHands, onFrame,
  requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame }) {
  let running = false, raf = null, epoch = 0;
  const frames = createVideoFrameGate(), handFrames = createVideoFrameGate();
  const current = generation => running && generation === epoch;
  async function loop(generation) {
    if (!current(generation)) return;
    const video = getVideo();
    if (frames.take(video)) {
      const processed = await sendFace(video);
      if (!current(generation)) return;
      // Face inference may span a camera frame boundary. Hands has its own gate
      // at capture time so the next RAF cannot classify that same image twice.
      if (sendHands && handFrames.take(video)) await sendHands(video);
      if (!current(generation)) return;
      if (processed) onFrame?.();
    }
    if (current(generation)) raf = requestFrame(() => loop(generation));
  }
  return { start() { if (!running) { running = true; frames.reset(); handFrames.reset(); const generation = ++epoch;
      raf = requestFrame(() => loop(generation)); } },
    stop() { running = false; epoch++; if (raf !== null) cancelFrame(raf); } };
}
