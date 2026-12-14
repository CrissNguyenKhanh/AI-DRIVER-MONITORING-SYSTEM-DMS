// Opt-in ephemeral eye pixels for the candidate CNN. No image is stored here.
const EYES = {
  left: [33, 160, 158, 133, 153, 144],
  right: [362, 385, 387, 263, 373, 380],
};

export function eyeCropBoxes(landmarks, width, height) {
  if (!Array.isArray(landmarks) || !Number.isFinite(width) || !Number.isFinite(height))
    return { left: null, right: null };
  const points = new Map(landmarks.map(point => [point.index, point]));
  return Object.fromEntries(Object.entries(EYES).map(([side, indices]) => {
    const xy = indices.map(index => points.get(index)).map(point =>
      point && [point.x * width, point.y * height]);
    if (xy.some(pair => !pair || !pair.every(Number.isFinite))) return [side, null];
    const xs = xy.map(pair => pair[0]), ys = xy.map(pair => pair[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    const spanX = x1 - x0, spanY = y1 - y0;
    if (spanX < 12 || spanY < 2 || spanX > width * 0.45) return [side, null];
    const mx = spanX * 0.3, my = Math.max(spanY * 0.8, spanX * 0.18);
    const left = Math.max(0, Math.floor(x0 - mx)), top = Math.max(0, Math.floor(y0 - my));
    const right = Math.min(width, Math.ceil(x1 + mx));
    const bottom = Math.min(height, Math.ceil(y1 + my));
    return [side, right - left >= 16 && bottom - top >= 8
      ? { x: left, y: top, width: right - left, height: bottom - top } : null];
  }));
}

export function captureEyeCrops(video, sample, nowMs = performance.now()) {
  if (!sample?.face_detected || !Number.isFinite(sample.timestamp_ms) ||
      nowMs < sample.timestamp_ms || nowMs - sample.timestamp_ms > 150 ||
      !video || video.readyState < 2) return null;
  const boxes = eyeCropBoxes(sample.landmarks, video.videoWidth, video.videoHeight);
  if (!boxes.left || !boxes.right) return null;
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: false });
    if (!context) return null;
    return Object.fromEntries(Object.entries(boxes).map(([side, box]) => {
      canvas.width = box.width;
      canvas.height = box.height;
      context.drawImage(video, box.x, box.y, box.width, box.height,
        0, 0, box.width, box.height);
      return [side, canvas.toDataURL("image/jpeg", 0.88)];
    }));
  } catch {
    return null;
  }
}
