export const ADAS_RESULT_MAX_AGE_S = 1;

export function isCurrentAdasResult(analysis, videoTime) {
  return Boolean(analysis && Number.isFinite(analysis.timestamp_s)
    && Number.isFinite(videoTime) && videoTime >= analysis.timestamp_s
    && videoTime - analysis.timestamp_s <= ADAS_RESULT_MAX_AGE_S);
}

export function depthLabel(depth) {
  if (depth?.status !== "RELATIVE DEPTH" || !Number.isFinite(depth.relative_depth)) return "UNKNOWN";
  return `REL ${depth.relative_depth.toFixed(3)}`;
}

export function objectLabel(item) {
  const id = item.track_id == null ? "UNTRACKED" : `#${item.track_id}`;
  const confidence = Number.isFinite(item.confidence) ? Math.round(item.confidence * 100) : 0;
  return `${id} ${String(item.class || "OBJECT").toUpperCase()} ${confidence}% · ${depthLabel(item.depth)}`;
}
