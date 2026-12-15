import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Cpu, Gauge, Layers, RefreshCw, ShieldAlert, Sliders, Zap } from "lucide-react";
import StatusBadge from "../design-system/StatusBadge.jsx";
import { AlertBanner } from "../design-system/Primitives.jsx";

const MODEL_META = Object.freeze([
  { id: "head_pose_pnp_v1", label: "Head Pose SolvePnP", role: "Chính thức (Lõi DMS)", toggleable: false, isPhone: false },
  { id: "eye_state_v1", label: "Eye State CNN", role: "Shadow · Chưa cấp quyền cảnh báo", toggleable: true, isPhone: false },
  { id: "yawning_v1", label: "Yawning CNN + BlazeFace", role: "Shadow · Chưa cấp quyền cảnh báo", toggleable: true, isPhone: false },
  { id: "gaze_v1_onnx", label: "Gaze L2CS-Net ONNX", role: "Shadow · Hướng nhìn 90-bin", toggleable: true, isPhone: false },
  { id: "hand_gesture_v1", label: "Hand Gesture V1 (.task)", role: "Demo đứng yên / Simulation", toggleable: true, isPhone: false },
  { id: "phone_yolo_v1_onnx", label: "Phone YOLO V1 ONNX", role: "Chỉ hiển thị vật thể (Mặc định)", toggleable: false, isPhone: true, detectorKey: "v1_onnx" },
  { id: "phone_v2_stage1", label: "Phone V2 Stage 1 ONNX", role: "Shadow · Chưa qua holdout", toggleable: false, isPhone: true, detectorKey: "v2_stage1" },
  { id: "phone_v2_stage2", label: "Phone V2 Stage 2 ONNX", role: "Shadow · Chưa qua holdout", toggleable: false, isPhone: true, detectorKey: "v2_stage2" },
]);

const PROFILE_ICONS = {
  eco: Zap,
  standard: Gauge,
  advanced_demo: Layers,
  custom: Sliders,
};

function fmtMs(val) {
  return Number.isFinite(val) ? `${val.toFixed(1)} ms` : "—";
}

export default function AIRuntimeProfilePanel({ runtimeProfile, compact = false }) {
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  const [customDraft, setCustomDraft] = useState(null);

  const snap = runtimeProfile?.snapshot || null;
  const activeId = snap?.active_profile || "standard";
  const applyProfile = runtimeProfile?.applyProfile;
  const refreshProfile = runtimeProfile?.refresh;

  // Keep custom draft synchronized with server state when switching into custom or refreshing.
  useEffect(() => {
    if (!snap) return;
    setCustomDraft({
      models: {
        eye_state_v1: Boolean(snap.models?.eye_state_v1),
        yawning_v1: Boolean(snap.models?.yawning_v1),
        gaze_v1_onnx: Boolean(snap.models?.gaze_v1_onnx),
        hand_gesture_v1: Boolean(snap.models?.hand_gesture_v1),
      },
      phone_detector: snap.phone_detector || "v1_onnx",
    });
  }, [snap?.updated_at_ms, snap?.active_profile]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-poll live inference counters while this panel is visible so the user sees real runs incrementing.
  useEffect(() => {
    if (!refreshProfile) return undefined;
    void refreshProfile();
    const timer = setInterval(() => {
      void refreshProfile();
    }, 2500);
    return () => clearInterval(timer);
  }, [refreshProfile]);

  const handleSelectProfile = useCallback(
    async (profileId) => {
      if (!applyProfile || saving) return;
      setSaving(true);
      setLocalError("");
      try {
        const res = await applyProfile(
          profileId,
          profileId === "custom" && customDraft
            ? { models: customDraft.models, phone_detector: customDraft.phone_detector }
            : undefined,
        );
        if (!res?.ok) {
          setLocalError(res?.error || "Không thể chuyển cấu hình AI Runtime.");
        }
      } finally {
        setSaving(false);
      }
    },
    [applyProfile, customDraft, saving],
  );

  const handleApplyCustom = useCallback(
    async (nextDraft) => {
      if (!applyProfile || saving) return;
      setCustomDraft(nextDraft);
      setSaving(true);
      setLocalError("");
      try {
        const res = await applyProfile("custom", {
          models: nextDraft.models,
          phone_detector: nextDraft.phone_detector,
        });
        if (!res?.ok) {
          setLocalError(res?.error || "Cấu hình tùy chỉnh vượt giới hạn an toàn.");
        }
      } finally {
        setSaving(false);
      }
    },
    [applyProfile, saving],
  );

  if (!runtimeProfile) return null;

  const profiles = snap?.profiles || [
    { id: "eco", label: "Eco Mode", label_vi: "Tiết kiệm (Eco)", weight: 0 },
    { id: "standard", label: "Standard Mode", label_vi: "Tiêu chuẩn (Standard)", weight: 2 },
    { id: "advanced_demo", label: "Advanced AI Demo", label_vi: "Trình diễn AI (Shadow)", weight: 8 },
    { id: "custom", label: "Custom Engineering Mode", label_vi: "Tùy chỉnh kỹ thuật", weight: 2 },
  ];
  const guard = snap?.concurrency_guard || { active_weight: 0, max_weight: 8, within_budget: true };
  const evidence = snap?.model_evidence || {};
  const errorText = localError || runtimeProfile.error;
  const stage2Info = snap?.phone_v2_status?.stage2;
  const stage2Blocked = Boolean(
    stage2Info && (stage2Info?.provenance?.stage1_duplicate_detected || !stage2Info?.artifact_present),
  );

  return (
    <section
      className="cockpit-card"
      data-testid="ai-runtime-profile-panel"
      aria-label="Cấu hình vận hành AI (AI Runtime Profiles)"
      style={{ display: "grid", gap: 12 }}
    >
      <header className="sd-section-head" style={{ flexWrap: "wrap", gap: 8 }}>
        <span className="sd-section-title">
          <Cpu size={16} aria-hidden="true" />
          Chế độ vận hành AI (AI Runtime Profiles)
        </span>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
          <StatusBadge
            status={guard.active_weight >= guard.max_weight ? "WARNING" : "ACTIVE"}
            label={`Tải CPU: ${guard.active_weight}/${guard.max_weight}`}
            size="sm"
          />
          <button
            type="button"
            className="hud-mini-btn"
            onClick={() => void refreshProfile?.()}
            disabled={saving}
            title="Cập nhật bộ đếm inference thực tế"
          >
            <RefreshCw size={12} aria-hidden="true" /> Cập nhật
          </button>
        </div>
      </header>

      <div
        role="radiogroup"
        aria-label="Chọn cấu hình AI Runtime"
        style={{
          display: "grid",
          gridTemplateColumns: compact ? "repeat(auto-fit, minmax(150px, 1fr))" : "repeat(auto-fit, minmax(200px, 1fr))",
          gap: 8,
        }}
      >
        {profiles.map((p) => {
          const Icon = PROFILE_ICONS[p.id] || Cpu;
          const selected = activeId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`runtime-profile-btn-${p.id}`}
              disabled={saving}
              onClick={() => void handleSelectProfile(p.id)}
              style={{
                textAlign: "left",
                padding: compact ? "9px 11px" : "12px 14px",
                borderRadius: 10,
                border: selected ? "1px solid var(--sd-accent, #55d6be)" : "1px solid var(--sd-border, #283544)",
                background: selected ? "rgba(85, 214, 190, 0.12)" : "rgba(18, 26, 37, 0.72)",
                color: "var(--sd-text-primary, #f1f5f9)",
                cursor: saving ? "wait" : "pointer",
                display: "grid",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: "0.84rem" }}>
                  <Icon size={14} aria-hidden="true" />
                  {p.label}
                </span>
                <span style={{ fontSize: "0.7rem", color: selected ? "#55d6be" : "#94a3b8" }}>
                  {selected ? "ĐANG CHẠY" : `Tải ${p.weight ?? "—"}`}
                </span>
              </div>
              {!compact && p.description_vi && (
                <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--sd-text-secondary, #a0aec0)", lineHeight: 1.4 }}>
                  {p.description_vi}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {errorText && (
        <AlertBanner
          tone="warning"
          title="Bộ bảo vệ vận hành AI"
          description={errorText}
        />
      )}

      {activeId === "custom" && customDraft && (
        <div
          data-testid="runtime-profile-custom-controls"
          style={{
            padding: 12,
            borderRadius: 10,
            border: "1px solid var(--sd-border, #283544)",
            background: "rgba(11, 16, 24, 0.65)",
            display: "grid",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
            {[
              ["eye_state_v1", "Eye State CNN (Shadow)"],
              ["yawning_v1", "Yawning CNN + BlazeFace (Shadow)"],
              ["gaze_v1_onnx", "Gaze L2CS-Net ONNX (Shadow)"],
              ["hand_gesture_v1", "Hand Gesture V1 (.task)"],
            ].map(([key, label]) => (
              <label key={key} className="sd-toggle" style={{ fontSize: "0.8rem" }}>
                <input
                  type="checkbox"
                  data-testid={`custom-toggle-${key}`}
                  disabled={saving}
                  checked={Boolean(customDraft.models[key])}
                  onChange={(e) =>
                    void handleApplyCustom({
                      ...customDraft,
                      models: { ...customDraft.models, [key]: e.target.checked },
                    })
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: "0.8rem" }}>
            <strong style={{ color: "var(--sd-text-secondary, #a0aec0)" }}>Model phát hiện điện thoại (1 detector tại một thời điểm):</strong>
            <select
              aria-label="Chọn Phone Detector"
              data-testid="custom-phone-detector"
              disabled={saving}
              value={customDraft.phone_detector}
              onChange={(e) =>
                void handleApplyCustom({
                  ...customDraft,
                  phone_detector: e.target.value,
                })
              }
              style={{
                background: "#121a25",
                color: "#f1f5f9",
                border: "1px solid #283544",
                borderRadius: 6,
                padding: "4px 8px",
                fontSize: "0.8rem",
              }}
            >
              <option value="off">Tắt phát hiện điện thoại (Eco)</option>
              <option value="v1_onnx">Phone YOLO V1 ONNX (Mặc định · Visibility-only)</option>
              <option value="v2_stage1">Phone V2 Stage 1 ONNX (960×960 · Shadow)</option>
              <option value="v2_stage2" disabled={stage2Blocked}>
                Phone V2 Stage 2 ONNX (960×960 · Shadow{stage2Blocked ? " — Bị chặn Provenance" : ""})
              </option>
            </select>
          </div>
        </div>
      )}

      {/* Real per-model runtime evidence table (collapsible in compact mode to keep main cockpit clean) */}
      {(() => {
        const rows = MODEL_META.filter(
          (m) => !compact || m.id === "head_pose_pnp_v1" || evidence[m.id]?.enabled || (m.id === "phone_v2_stage2" && activeId === "custom"),
        );
        const totalRuns = rows.reduce((sum, item) => sum + Number(evidence[item.id]?.inference_count || 0), 0);
        const tableNode = (
          <div style={{ overflowX: "auto" }}>
            <table
              data-testid="runtime-profile-evidence-table"
              style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}
            >
              <thead>
                <tr style={{ borderBottom: "1px solid var(--sd-border, #283544)", color: "var(--sd-text-secondary, #a0aec0)", textAlign: "left" }}>
                  <th style={{ padding: "6px 8px" }}>Model AI</th>
                  <th style={{ padding: "6px 8px" }}>Trạng thái</th>
                  <th style={{ padding: "6px 8px" }}>Lượt chạy thực tế</th>
                  <th style={{ padding: "6px 8px" }}>Độ trễ TB</th>
                  <th style={{ padding: "6px 8px" }}>Quyền cảnh báo</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const ev = evidence[item.id] || {};
                  const isOn = Boolean(ev.enabled);
                  const runs = Number(ev.inference_count || 0);
                  const since = Number(ev.runs_since_switch || 0);
                  return (
                    <tr key={item.id} data-testid={`model-evidence-${item.id}`} style={{ borderBottom: "1px solid rgba(40, 53, 68, 0.45)" }}>
                      <td style={{ padding: "6px 8px" }}>
                        <strong style={{ color: "var(--sd-text-primary, #f1f5f9)" }}>{item.label}</strong>
                        <div style={{ fontSize: "0.7rem", color: "var(--sd-text-secondary, #94a3b8)" }}>{item.role}</div>
                      </td>
                      <td style={{ padding: "6px 8px" }}>
                        <StatusBadge
                          status={
                            !isOn
                              ? "DISABLED"
                              : ev.load_status === "ERROR" || ev.load_status === "DEGRADED"
                                ? "WARNING"
                                : ev.authoritative_for_alerts
                                  ? "NORMAL"
                                  : "SHADOW"
                          }
                          label={isOn ? (ev.load_status || "ACTIVE") : "OFF"}
                          size="sm"
                        />
                      </td>
                      <td className="sd-tabular" style={{ padding: "6px 8px" }}>
                        <b>{runs}</b>
                        {since > 0 && <span style={{ color: "#55d6be", marginLeft: 5 }}>(+{since})</span>}
                        {ev.error_count > 0 && (
                          <span style={{ color: "#fbbf24", marginLeft: 6 }} title={ev.last_error || ""}>
                            <AlertTriangle size={11} style={{ verticalAlign: "middle" }} /> {ev.error_count} lỗi
                          </span>
                        )}
                      </td>
                      <td className="sd-tabular" style={{ padding: "6px 8px" }}>{fmtMs(ev.avg_latency_ms)}</td>
                      <td style={{ padding: "6px 8px", color: ev.authoritative_for_alerts ? "#55d6be" : "#94a3b8" }}>
                        {ev.authoritative_for_alerts ? (
                          "Chính thức"
                        ) : (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <ShieldAlert size={12} aria-hidden="true" /> Shadow / Không cảnh báo
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
        if (!compact) return tableNode;
        return (
          <details data-testid="runtime-profile-evidence-details" className="sd-profile-evidence-details">
            <summary style={{ cursor: "pointer", fontSize: "0.78rem", color: "var(--sd-text-secondary, #a0aec0)", userSelect: "none" }}>
              Chi tiết bộ đếm inference ({rows.length} model đang bật · {totalRuns} lượt chạy thực tế)
            </summary>
            <div style={{ marginTop: 8 }}>{tableNode}</div>
          </details>
        );
      })()}
    </section>
  );
}
