/**
 * Strict automotive semantic status rules for SafeDrive AI Design System.
 *
 * Guardrails:
 * 1. UNKNOWN / UNAVAILABLE / DISABLED / MISSING NEVER map to "normal" (green).
 * 2. Object visibility alone (e.g. phone visible or hand detected) NEVER maps to "critical" (red).
 * 3. Red ("critical") is reserved strictly for confirmed high-risk safety alerts.
 */

export const STATUS_SEMANTICS = Object.freeze({
  NORMAL:       { tone: "normal",   labelVi: "Tỉnh táo",            labelEn: "Attentive" },
  ATTENTIVE:    { tone: "normal",   labelVi: "Tỉnh táo",            labelEn: "Attentive" },
  VERIFIED:     { tone: "normal",   labelVi: "Đã xác minh",         labelEn: "Verified" },
  READY:        { tone: "normal",   labelVi: "Sẵn sàng",            labelEn: "Ready" },
  ACTIVE:       { tone: "accent",   labelVi: "Đang hoạt động",      labelEn: "Active" },
  MONITORING:   { tone: "accent",   labelVi: "Đang giám sát",       labelEn: "Monitoring" },
  CONNECTED:    { tone: "normal",   labelVi: "Đã kết nối",          labelEn: "Connected" },

  DETECTED:     { tone: "info",     labelVi: "Phát hiện vật thể",   labelEn: "Object detected" },
  VISIBLE:      { tone: "info",     labelVi: "Phát hiện vật thể",   labelEn: "Visible" },
  ANALYZING:    { tone: "info",     labelVi: "Đang phân tích",      labelEn: "Analyzing" },
  VERIFYING:    { tone: "info",     labelVi: "Đang xác minh",       labelEn: "Verifying" },
  SHADOW:       { tone: "shadow",   labelVi: "Shadow diagnostic",   labelEn: "Shadow diagnostic" },
  LOADING:      { tone: "info",     labelVi: "Đang khởi tạo",       labelEn: "Loading" },

  CAUTION:      { tone: "warning",  labelVi: "Lưu ý",               labelEn: "Caution" },
  WARNING:      { tone: "warning",  labelVi: "Cảnh báo",            labelEn: "Warning" },
  ALERT:        { tone: "warning",  labelVi: "Cảnh báo",            labelEn: "Alert" },
  DISTRACTED:   { tone: "warning",  labelVi: "Mất tập trung",       labelEn: "Distracted" },
  YAWNING:      { tone: "warning",  labelVi: "Phát hiện ngáp",      labelEn: "Yawning" },
  DROWSY:       { tone: "warning",  labelVi: "Có dấu hiệu buồn ngủ",labelEn: "Drowsy" },
  DEGRADED:     { tone: "warning",  labelVi: "Giảm chất lượng",     labelEn: "Degraded" },

  HIGH_RISK:    { tone: "critical", labelVi: "Cảnh báo kết hợp",    labelEn: "Combined warning" },
  "HIGH RISK":  { tone: "critical", labelVi: "Cảnh báo kết hợp",    labelEn: "Combined warning" },
  CRITICAL:     { tone: "critical", labelVi: "Khẩn cấp",            labelEn: "Critical" },
  CONFIRMED_ALERT: { tone: "critical", labelVi: "Cảnh báo xác nhận", labelEn: "Confirmed alert" },
  ERROR:        { tone: "critical", labelVi: "Lỗi hệ thống",        labelEn: "Error" },

  NOT_DETECTED: { tone: "unknown",  labelVi: "Không phát hiện",     labelEn: "Not detected" },
  STANDBY:      { tone: "unknown",  labelVi: "Chờ kích hoạt",       labelEn: "Standby" },
  DISABLED:     { tone: "disabled", labelVi: "Model bị tắt",        labelEn: "Model disabled" },
  MISSING:      { tone: "warning",  labelVi: "Thiếu artifact",      labelEn: "Missing" },
  UNVERIFIED:   { tone: "unknown",  labelVi: "Chưa kiểm chứng",     labelEn: "Unverified" },
  UNAVAILABLE:  { tone: "unknown",  labelVi: "Không khả dụng",      labelEn: "Unavailable" },
  UNKNOWN:      { tone: "unknown",  labelVi: "Chưa đủ dữ liệu",     labelEn: "Insufficient data" },
});

export function resolveStatusSemantic(status) {
  const key = String(status || "UNKNOWN").toUpperCase().trim();
  return STATUS_SEMANTICS[key] || { tone: "unknown", labelVi: key, labelEn: key };
}

/**
 * Computes semantic tone and Vietnamese state label for each of the 8 Behavioral Monitoring cards.
 * Object visibility (e.g. phone visible or hand present) NEVER triggers critical/red without a confirmed alert.
 */
export function resolveBehaviorTone({
  kind,
  confirmedAlert = false,
  warning = false,
  objectVisible = false,
  analyzing = false,
  activeOk = false,
  disabled = false,
  shadowOnly = false,
  unavailable = false,
}) {
  if (disabled) return { tone: "disabled", stateLabel: "Model bị tắt" };
  if (confirmedAlert) return { tone: "critical", stateLabel: "Cảnh báo xác nhận" };
  if (warning) return { tone: "warning", stateLabel: "Có dấu hiệu cảnh báo" };
  if (shadowOnly) return { tone: "shadow", stateLabel: "Shadow diagnostic" };
  if (objectVisible) {
    return {
      tone: kind === "phone" ? "warning" : "info",
      stateLabel: "Phát hiện vật thể",
    };
  }
  if (analyzing) return { tone: "info", stateLabel: "Đang phân tích" };
  if (unavailable) return { tone: "unknown", stateLabel: "Chưa đủ dữ liệu" };
  if (activeOk) return { tone: "normal", stateLabel: "Đang hoạt động" };
  return { tone: "unknown", stateLabel: "Không phát hiện" };
}
