import { useCallback, useEffect, useState } from "react";
import { Cpu, RefreshCw, ShieldCheck, ShieldAlert } from "lucide-react";
import { dmsAuthHeaders } from "../utils/authApi.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";

const STATUS_TONE = {
  READY: "is-ok",
  SHADOW: "is-shadow",
  DISABLED: "is-muted",
  MISSING: "is-warn",
  DEGRADED: "is-warn",
  ERROR: "is-err",
  UNVERIFIED: "is-muted",
  LOADING: "is-shadow",
};

/** Engineering-Mode Central AI Model Registry & Async Pipeline Telemetry Panel. */
export default function ModelRegistryPanel({ apiBase }) {
  const [registry, setRegistry] = useState(null);
  const [pipeline, setPipeline] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [regRes, pipeRes] = await Promise.all([
        requestIdentityJson(`${apiBase}/api/dms/models/registry`, { headers: dmsAuthHeaders() }, { timeoutMs: 5000 }),
        requestIdentityJson(`${apiBase}/api/dms/pipeline/metrics`, { headers: dmsAuthHeaders() }, { timeoutMs: 5000 }),
      ]);
      if (regRes.ok) setRegistry(regRes.data);
      else setError("Model registry endpoint unavailable (requires active auth session).");
      if (pipeRes.ok) setPipeline(pipeRes.data);
    } catch {
      setError("Không thể truy vấn Model Registry lúc này.");
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const models = Object.values(registry?.models || {});
  const channels = Object.values(pipeline?.channels || {});

  return (
    <section className="cockpit-card model-registry-panel" data-testid="model-registry-panel" aria-label="Central AI Model Registry">
      <header className="registry-header">
        <div>
          <span className="hud-eyebrow">ENGINEERING · CENTRAL AI MODEL REGISTRY &amp; ASYNC PIPELINE</span>
          <h3>Quản lý Model, Promotion Gates &amp; Hàng đợi Inference</h3>
        </div>
        <button type="button" className="button-secondary" onClick={refresh} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" /> {loading ? "Đang tải…" : "Làm mới"}
        </button>
      </header>

      {error && <p className="cockpit-error" role="status">{error}</p>}

      {registry?.summary && (
        <div className="registry-summary-strip">
          <span>Tổng: <b>{registry.summary.total}</b></span>
          <span>Ready: <b>{registry.summary.ready}</b></span>
          <span>Shadow: <b>{registry.summary.shadow}</b></span>
          <span>Disabled: <b>{registry.summary.disabled}</b></span>
          <span>Missing: <b>{registry.summary.missing}</b></span>
          <span>Unverified: <b>{registry.summary.unverified}</b></span>
          <span>Phone Active: <b>{registry.phone_selection?.selected || "UNKNOWN"}</b></span>
          <span>Stage 2 Hard Negatives: <b>{registry.phone_stage2?.hard_negative_images_present ?? 0}</b></span>
        </div>
      )}

      {models.length > 0 && (
        <div className="registry-table-wrap">
          <table className="registry-table">
            <thead>
              <tr>
                <th>Model ID</th>
                <th>Version</th>
                <th>State</th>
                <th>Promotion Gate</th>
                <th>Provider</th>
                <th>Latency (mean/p95)</th>
                <th>Errors</th>
                <th>Alert Auth</th>
                <th>Fallback</th>
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.model_id}>
                  <td>
                    <code>{m.model_id}</code>
                    <small className="registry-sub">{m.model_type}</small>
                  </td>
                  <td>{m.version}</td>
                  <td>
                    <span className={`registry-badge ${STATUS_TONE[m.load_status] || "is-muted"}`}>
                      {m.load_status}
                    </span>
                  </td>
                  <td><code>{m.promotion_gate}</code></td>
                  <td>{m.runtime_provider}</td>
                  <td>
                    {Number.isFinite(m.mean_latency_ms)
                      ? `${m.mean_latency_ms.toFixed(1)} / ${Number.isFinite(m.p95_latency_ms) ? m.p95_latency_ms.toFixed(1) : "—"} ms`
                      : "—"}
                  </td>
                  <td>{m.error_count}</td>
                  <td>
                    {m.alert_activation_allowed ? (
                      <span className="registry-auth-ok"><ShieldCheck size={14} aria-hidden="true" /> YES</span>
                    ) : (
                      <span className="registry-auth-no" title={m.alert_activation_reason}>
                        <ShieldAlert size={14} aria-hidden="true" /> SHADOW/OFF
                      </span>
                    )}
                  </td>
                  <td><small>{m.fallback_strategy}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {channels.length > 0 && (
        <div className="pipeline-metrics-box">
          <h4><Cpu size={14} aria-hidden="true" /> Async Pipeline Workers (Bounded Latest-Frame)</h4>
          <div className="pipeline-channel-grid">
            {channels.map((ch) => (
              <div key={ch.channel} className="pipeline-channel-card">
                <strong>{ch.channel}</strong>
                <span>Queue: {ch.queue_depth}/{ch.max_queue_depth} · {ch.effective_hz} Hz</span>
                <span>Done: {ch.completed}/{ch.submitted} · Drop BP/Stale/Sess: {ch.dropped_backpressure}/{ch.dropped_stale}/{ch.dropped_session_mismatch}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
