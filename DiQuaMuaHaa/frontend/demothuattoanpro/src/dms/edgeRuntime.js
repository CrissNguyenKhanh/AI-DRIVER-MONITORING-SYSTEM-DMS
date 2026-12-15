const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

function percentile(values, ratio) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)];
}

/**
 * Keeps remote vision inference inside a bounded CPU budget without relaxing the
 * freshness deadline. It only changes the next probe interval; it never turns a
 * late/unknown result into evidence.
 */
export class DeadlineAwareInferenceController {
  constructor({ targetFps = 2, deadlineMs = 750, minimumProbeFps = .5, windowSize = 12 } = {}) {
    this.deadlineMs = clamp(Number(deadlineMs) || 750, 100, 10_000);
    this.minimumProbeFps = clamp(Number(minimumProbeFps) || .5, .1, 5);
    this.windowSize = clamp(Math.trunc(windowSize) || 12, 4, 120);
    this.latencies = [];
    this.outcomes = [];
    this.setTargetFps(targetFps);
  }

  setTargetFps(value) {
    this.targetFps = clamp(Number(value) || 1, .5, 10);
  }

  observeLatency(value) {
    if (!Number.isFinite(value) || value < 0 || value > 60_000) return;
    this.latencies.push(value);
    if (this.latencies.length > this.windowSize) this.latencies.shift();
  }

  observeOutcome(value) {
    if (!['accepted', 'invalid', 'stale', 'error'].includes(value)) return;
    this.outcomes.push(value);
    if (this.outcomes.length > this.windowSize) this.outcomes.shift();
  }

  snapshot(adaptive = true) {
    const p95Ms = percentile(this.latencies, .95);
    const total = this.outcomes.length;
    const staleRatio = total ? this.outcomes.filter(value => value === 'stale').length / total : 0;
    const errorRatio = total ? this.outcomes.filter(value => value === 'error').length / total : 0;
    const targetPeriodMs = 1000 / this.targetFps;
    let state = this.latencies.length < 3 ? 'WARMING' : 'HEALTHY';
    let intervalMs = targetPeriodMs;

    if (adaptive) {
      if (p95Ms !== null) intervalMs = Math.max(targetPeriodMs, p95Ms * 1.25);
      if ((p95Ms !== null && p95Ms >= this.deadlineMs) || staleRatio >= .25 || errorRatio >= .25) {
        state = 'DEGRADED';
        intervalMs = Math.max(intervalMs, 1000 / this.minimumProbeFps);
      } else if ((p95Ms !== null && p95Ms >= this.deadlineMs * .8) || staleRatio >= .1 || errorRatio >= .1) {
        state = 'CONSTRAINED';
      }
    }
    if (!adaptive) {
      state = 'FIXED';
      intervalMs = targetPeriodMs;
    }
    intervalMs = clamp(intervalMs, targetPeriodMs, 1000 / this.minimumProbeFps);
    return Object.freeze({
      mode: adaptive ? 'ADAPTIVE' : 'FIXED', state, targetFps: this.targetFps,
      effectiveFps: 1000 / intervalMs, intervalMs, deadlineMs: this.deadlineMs,
      p95Ms, staleRatio, errorRatio, samples: this.latencies.length,
    });
  }

  intervalMs(adaptive = true) {
    return this.snapshot(adaptive).intervalMs;
  }
}

/** Low-entropy feature detection only: never requests a GPU adapter or hardware details. */
export function edgeRuntimeCapabilities(scope = globalThis) {
  const entryTypes = scope.PerformanceObserver?.supportedEntryTypes;
  return Object.freeze({
    currentInference: 'SERVER_CPU',
    webgpu: Boolean(scope.navigator?.gpu),
    webnn: Boolean(scope.navigator?.ml),
    webcodecs: typeof scope.VideoFrame === 'function',
    offscreenCanvas: typeof scope.OffscreenCanvas === 'function',
    crossOriginIsolated: scope.crossOriginIsolated === true,
    longTaskObserver: Array.isArray(entryTypes) && entryTypes.includes('longtask'),
  });
}
