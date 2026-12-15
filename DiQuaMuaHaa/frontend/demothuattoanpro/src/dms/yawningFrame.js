// Opt-in frame from the existing camera. BlazeFace must locate the ROI server-side.
export function captureYawningFrame(video, sample, nowMs = performance.now()) {
  if (!sample?.face_detected || !Number.isFinite(sample.timestamp_ms) ||
      nowMs < sample.timestamp_ms || nowMs - sample.timestamp_ms > 150 ||
      !video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  try {
    const scale = Math.min(1, 640 / video.videoWidth, 480 / video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    return null;
  }
}
