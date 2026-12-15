import { useState } from "react";
import { Activity, Camera, Cpu, Database, Download, Shield, SlidersHorizontal } from "lucide-react";
import { useProduct } from "./ProductContext.js";
import { useLocale } from "./useLocale.js";
import { diagnosticSnapshot } from "../dms/diagnostics.js";
import { edgeRuntimeCapabilities } from "../dms/edgeRuntime.js";
import ModelRegistryPanel from "./ModelRegistryPanel.jsx";
import StatusBadge from "../design-system/StatusBadge.jsx";
import { AlertBanner } from "../design-system/Primitives.jsx";

function modelState(model) {
  if (!model || typeof model !== "object") return "UNKNOWN";
  if (model.enabled === false) return "DISABLED";
  if (model.loaded === true) return "LOADED";
  if (model.artifact_present === false) return "ARTIFACT_ABSENT";
  return "NOT_LOADED";
}

export function ProductSettings({ runtime }) {
  const { prefs, update, storageAvailable } = useProduct();
  const { t } = useLocale();
  const groups = [
    ["display", ["hidePreview", "hidePreview"], ["reducedMotion", "reducedMotion"]],
    ["performance", ["lowPower", "lowPower"]],
    ["audio", ["muted", "mute"], ["voice", "voice"]],
  ];
  return (
    <section className="cockpit-card v7-settings" data-testid="product-settings" aria-label={t("settings")}>
      <header className="v7-page-head">
        <div className="sd-section-head">
          <span className="sd-section-title">
            <SlidersHorizontal size={16} aria-hidden="true" />
            {t("settings")}
          </span>
          <StatusBadge status={storageAvailable ? "NORMAL" : "WARNING"} label={storageAvailable ? "Lưu cục bộ bật" : "Chỉ phiên hiện tại"} size="sm" />
        </div>
        <p style={{ marginTop: 8 }}>{t("settingsIntro")}</p>
      </header>

      <div className="v7-setting-grid">
        {groups.map(([id, ...items]) => (
          <article key={id} className="v7-setting-group">
            <h3>{t(`${id}Group`)}</h3>
            {items.map(([key, label]) => (
              <label key={key} className="v7-switch">
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) => update({ [key]: e.target.checked })}
                />
                <span>{t(label)}</span>
              </label>
            ))}
            {id === "performance" && <p>{t("lowPowerNote")}</p>}
            {id === "audio" && <p>{t("voiceNote")}</p>}
          </article>
        ))}

        <article className="v7-setting-group">
          <h3>{t("adjustGroup")}</h3>
          <label className="v7-field">
            {t("textSize")}
            <select
              aria-label={t("textSize")}
              value={prefs.textScale}
              onChange={(e) => update({ textScale: Number(e.target.value) })}
            >
              {[1, 1.15, 1.3].map((n) => (
                <option key={n} value={n}>
                  {Math.round(n * 100)}%
                </option>
              ))}
            </select>
          </label>
          <label className="v7-field">
            {t("volume")}
            <span className="v7-range">
              <input
                aria-label={t("volume")}
                type="range"
                min="0"
                max="1"
                step=".05"
                value={prefs.volume}
                onChange={(e) => update({ volume: Number(e.target.value) })}
              />
              <strong className="sd-tabular">{Math.round(prefs.volume * 100)}%</strong>
            </span>
          </label>
          <button type="button" className="button-secondary" onClick={runtime.audio?.test}>
            {t("audioTest")}
          </button>
          <p className="v7-meter">
            {runtime.audio?.state || "UNAVAILABLE"} · {runtime.audio?.voiceState || "VOICE_OFF"}
          </p>
          {!storageAvailable && <p role="status">{t("storageUnavailable")}</p>}
        </article>
      </div>
      <p className="v7-footnote">{t("offlineNote")}</p>
    </section>
  );
}

export function PrivacyWorkspace({ profile }) {
  const { prefs, update } = useProduct();
  const { t } = useLocale();
  const [kind, setKind] = useState("export");
  const [prepared, setPrepared] = useState(false);

  return (
    <section className="cockpit-card v7-privacy" data-testid="privacy-workspace" aria-label={t("privacy")}>
      <header className="v7-page-head">
        <div className="sd-section-head">
          <span className="sd-section-title">
            <Shield size={16} aria-hidden="true" />
            {t("privacy")}
          </span>
          <StatusBadge
            status={profile?.has_registered ? "NORMAL" : "STANDBY"}
            label={`${t("profileStatus")}: ${t(profile?.has_registered ? "enrolled" : "notEnrolled")}`}
            size="sm"
          />
        </div>
        <p style={{ marginTop: 8 }}>{t("privacyIntro")}</p>
      </header>

      <label className="v7-switch">
        <input
          type="checkbox"
          checked={prefs.hidePreview}
          onChange={(e) => update({ hidePreview: e.target.checked })}
        />
        <span>{t("hidePreview")}</span>
      </label>

      <div className="v7-policy-grid">
        {[
          ["faceData", "facePolicy"],
          ["identityData", "identityPolicy"],
          ["historyData", "historyPolicy"],
          ["researchData", "researchPolicy"],
        ].map(([name, policy]) => (
          <article key={name}>
            <h3>{t(name)}</h3>
            <p>{t(policy)}</p>
          </article>
        ))}
      </div>

      <div style={{ display: "grid", gap: 10, maxWidth: 520, marginTop: 12 }}>
        <label className="v7-field">
          {t("requestKind")}
          <select
            aria-label={t("requestKind")}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPrepared(false);
            }}
          >
            <option value="export">{t("requestExport")}</option>
            <option value="delete">{t("requestDelete")}</option>
          </select>
        </label>
        <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--sd-text-secondary)" }}>{t("requestNote")}</p>
        <div>
          <button type="button" className="button-secondary" onClick={() => setPrepared(true)}>
            {t("requestAction")}
          </button>
        </div>
        {prepared && (
          <AlertBanner
            tone="info"
            title={t(kind === "export" ? "requestExport" : "requestDelete")}
            description={t("requestPrepared")}
          >
            <span className="sd-sr-only" data-testid="privacy-request-prepared">
              {t(kind === "export" ? "requestExport" : "requestDelete")}: {t("requestPrepared")}
            </span>
          </AlertBanner>
        )}
      </div>
    </section>
  );
}

export function ProductDiagnostics({ runtime, health }) {
  const { t } = useLocale();
  const edge = edgeRuntimeCapabilities();
  const dbReady = health?.database?.available === true;
  const cameraActive = ["auth", "locked", "active"].includes(runtime.status);

  function download() {
    const safe = diagnosticSnapshot({
      face: runtime.faceState,
      observation: runtime.observationRef.current,
      processedFps: runtime.faceMeshFps,
      metrics: runtime.attention,
      phone: runtime.vision.phoneRef.current,
      gaze: runtime.gaze,
      phoneAttention: runtime.phoneAttention,
      socketConnected: runtime.wsConnected,
      modelHealth: health,
      nowMs: performance.now(),
    });
    const g = runtime.l2csGaze || {};
    const close = runtime.sessionClose;
    const json = {
      ...safe,
      session_close: {
        pending: close.pending,
        sending: close.sending,
        needs_sign_in: close.needsSignIn,
        rejected: close.rejected,
        memory_only: close.memoryOnly,
      },
      l2cs: {
        requested: Number.isFinite(g.performance?.requested) ? g.performance.requested : null,
        accepted: Number.isFinite(g.performance?.accepted) ? g.performance.accepted : null,
        stale: Number.isFinite(g.performance?.stale) ? g.performance.stale : null,
        inference_ms: Number.isFinite(g.inference_ms) ? g.inference_ms : null,
      },
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "dms-diagnostics.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="cockpit-card" data-testid="product-diagnostics" aria-label={t("diagnostics")} style={{ display: "grid", gap: 14 }}>
      <header className="v7-page-head">
        <div className="sd-section-head">
          <span className="sd-section-title">
            <Activity size={16} aria-hidden="true" />
            Chẩn đoán hệ thống &amp; Trạng thái thời gian thực
          </span>
          <button type="button" className="button-secondary sd-btn-sm" onClick={download}>
            <Download size={14} aria-hidden="true" /> Export sanitized telemetry
          </button>
        </div>
        <p style={{ marginTop: 8 }}>{t("diagnosticsIntro")}</p>
      </header>

      {/* High-level System Health Summary Strip (zero secrets/tokens exposed) */}
      <div className="sd-grid-4" style={{ gap: 10 }}>
        <div className="sd-metric">
          <span className="sd-metric-label"><Database size={13} aria-hidden="true" /> Backend &amp; MySQL</span>
          <StatusBadge
            status={dbReady ? "NORMAL" : health ? "WARNING" : "UNKNOWN"}
            label={dbReady ? "Sẵn sàng" : health ? "DB không khả dụng" : "Đang kiểm tra"}
            size="sm"
          />
        </div>
        <div className="sd-metric">
          <span className="sd-metric-label"><Camera size={13} aria-hidden="true" /> Camera &amp; Phiên</span>
          <StatusBadge
            status={cameraActive ? "ACTIVE" : "STANDBY"}
            label={cameraActive ? (runtime.sessionId ? `Đang chạy · #${runtime.sessionId}` : "Camera bật (chưa có phiên)") : "Camera tắt"}
            size="sm"
          />
        </div>
        <div className="sd-metric">
          <span className="sd-metric-label"><Cpu size={13} aria-hidden="true" /> Socket Realtime</span>
          <StatusBadge
            status={runtime.wsConnected ? "CONNECTED" : "UNKNOWN"}
            label={runtime.wsConnected ? "Đã kết nối" : "Chưa kết nối"}
            size="sm"
          />
        </div>
        <div className="sd-metric">
          <span className="sd-metric-label"><Shield size={13} aria-hidden="true" /> Hàng đợi đóng phiên</span>
          <StatusBadge
            status={runtime.sessionClose.pending > 0 ? "WARNING" : "NORMAL"}
            label={runtime.sessionClose.pending > 0 ? `${runtime.sessionClose.pending} chờ đồng bộ` : "Đã đồng bộ"}
            size="sm"
          />
        </div>
      </div>

      <dl className="v7-diagnostic-grid">
        {[
          ["FaceMesh Hz", runtime.faceMeshFps],
          ["Hands Hz", runtime.hand?.fps],
          ["L2CS accepted Hz", runtime.l2csGaze?.fps],
          ["L2CS request Hz", runtime.l2csGaze?.requestFps],
          ["L2CS inference ms", runtime.l2csGaze?.inference_ms],
          ["HTTP p95 ms", runtime.l2csGaze?.performance?.p95Ms],
          ["Stale drops", runtime.l2csGaze?.performance?.stale],
          ["Sync gap ms", runtime.l2csGaze?.synchronization?.gapMs],
          [t("closePendingMetric"), runtime.sessionClose.pending],
        ].map(([key, value]) => {
          const known = Number.isFinite(value);
          return (
            <div key={key}>
              <dt>{key}</dt>
              <dd className={`sd-tabular ${known ? "" : "is-unknown"}`}>{known ? value.toFixed(1) : "UNKNOWN"}</dd>
            </div>
          );
        })}
      </dl>

      <dl className="v7-model-strip">
        {[
          ["database", health?.database?.available === true ? "AVAILABLE" : health?.database?.available === false ? "UNAVAILABLE" : "UNKNOWN"],
          ["phone", modelState(health?.models?.phone)],
          ["hand", modelState(health?.models?.hand)],
          ["landmark", modelState(health?.models?.landmark)],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd className={value === "LOADED" || value === "AVAILABLE" ? "" : "is-unknown"}>{value}</dd>
          </div>
        ))}
      </dl>

      <p data-testid="edge-runtime-capabilities" style={{ margin: 0, fontSize: "0.78rem", color: "var(--sd-text-secondary)" }}>
        Edge readiness · current {edge.currentInference} · WebGPU {edge.webgpu ? "AVAILABLE" : "UNAVAILABLE"} · WebNN{" "}
        {edge.webnn ? "AVAILABLE" : "UNAVAILABLE"} · WebCodecs {edge.webcodecs ? "AVAILABLE" : "UNAVAILABLE"} · isolated{" "}
        {edge.crossOriginIsolated ? "YES" : "NO"}
      </p>
      <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--sd-text-muted)" }}>{t("offlineNote")}</p>
      <ModelRegistryPanel apiBase={runtime.apiBase} />
    </section>
  );
}
