import React from "react";

const STATE_CONFIG = {
  NORMAL: { label: "Bình thường", variant: "normal" },
  ALERT: { label: "Cảnh báo", variant: "warning" },
  WARNING: { label: "Chú ý", variant: "warning" },
  DISTRACTED: { label: "Mất tập trung", variant: "warning" },
  DROWSY: { label: "Buồn ngủ", variant: "critical" },
  HIGH_RISK: { label: "Nguy cơ cao", variant: "critical" },
  "HIGH RISK": { label: "Nguy cơ cao", variant: "critical" },
  CRITICAL: { label: "Nguy hiểm", variant: "critical" },
  UNAVAILABLE: { label: "Không khả dụng", variant: "unknown" },
  UNKNOWN: { label: "Chưa xác định", variant: "unknown" },
  ACTIVE: { label: "Đang hoạt động", variant: "cyan" },
  STANDBY: { label: "Chờ kích hoạt", variant: "unknown" },
};

/**
 * Semantic automotive status badge with Vietnamese labels.
 */
export function StatusBadge({
  status = "UNKNOWN",
  label,
  size = "md",
  dot = true,
  className = "",
}) {
  const key = String(status || "UNKNOWN").toUpperCase().trim();
  const cfg = STATE_CONFIG[key] || { label: label || key, variant: "unknown" };
  const displayLabel = label || cfg.label;
  const sizeClass = size === "sm" ? "sd-badge-sm" : size === "lg" ? "sd-badge-lg" : "";

  return (
    <span className={`sd-badge sd-badge-${cfg.variant} ${sizeClass} ${className}`.trim()}>
      {dot && <span className={`sd-status-dot sd-status-dot-${cfg.variant === "cyan" ? "active" : cfg.variant}`} />}
      {displayLabel}
    </span>
  );
}

export default StatusBadge;
