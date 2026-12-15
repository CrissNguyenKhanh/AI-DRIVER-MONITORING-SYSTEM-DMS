import { CheckCircle2, Cpu, Crosshair, Hand, MonitorSmartphone, ShieldAlert } from "lucide-react";
import { Modal } from "../design-system/Primitives.jsx";
import StatusBadge from "../design-system/StatusBadge.jsx";

const ORIENTATION_VI = {
  portrait: "Dọc (Portrait)",
  "landscape-left": "Ngang · Camera cạnh trái",
  "landscape-right": "Ngang · Camera cạnh phải",
  landscape: "Ngang (Landscape)",
};

/**
 * Guided Mobile Demo Preset modal:
 * - Applies Standard AI Profile (balanced CPU/battery for phones + laptop).
 * - Gives 1-tap access to Automotive Display & orientation-aware calibration.
 * - Requires EXPLICIT user confirmation for PARKED_DEMO stationary hand controls
 *   (never auto-grants server hand context or weakens auth/alert authority).
 */
export default function MobileDemoPresetModal({
  open,
  onClose,
  cameraOn,
  sessionActive,
  orientation = "portrait",
  activeProfile = "standard",
  prefs,
  product,
  demoAllowed,
  hand,
  handStatus,
  handContextStatus,
  presetBusy = false,
  presetMessage = "",
  onApplyStandardPreset,
  onOpenAutomotive,
  onCalibrateNow,
  calibrationBusy = false,
  calibrationFeedback = "",
}) {
  const standardReady = activeProfile === "standard" && prefs?.mode === "engineering" && !prefs?.lowPower;

  return (
    <Modal open={open} onClose={onClose} title="Mobile Demo Preset · Chế độ trình diễn di động" maxWidth={520}>
      <div className="sd-mobile-demo-preset" data-testid="mobile-demo-preset-modal">
        <div className="sd-mobile-demo-preset-head">
          <div>
            <strong>Thiết lập nhanh cho iPhone / Android</strong>
            <p className="sd-auto-muted" style={{ marginTop: 2 }}>
              Mặc định dùng <strong>Standard AI Profile</strong> để tránh quá tải máy, giữ nguyên toàn bộ xác thực &amp; ngưỡng an toàn DMS.
            </p>
          </div>
          <StatusBadge
            status={standardReady ? "NORMAL" : "STANDBY"}
            label={activeProfile.toUpperCase()}
            size="sm"
          />
        </div>

        {/* Step 1: Apply balanced Standard AI Profile */}
        <div className="sd-auto-hand-steps">
          <div className="sd-auto-hand-step-row">
            <span>
              <Cpu size={13} aria-hidden="true" style={{ marginRight: 5, verticalAlign: "-2px" }} />
              <strong>Bước 1 · Profile AI cân bằng (Standard)</strong>
            </span>
            <strong style={{ color: standardReady ? "var(--sd-normal)" : "var(--sd-warning)" }}>
              {standardReady ? "Đã sẵn sàng" : "Chưa áp dụng"}
            </strong>
          </div>
          <p className="sd-auto-muted">
            Bật lõi DMS chính thức (Mắt/PERCLOS, Ngáp, Head Pose) + Phone YOLO V1 + Hand Tracking, tắt các model nặng gây nóng máy.
          </p>
          <button
            type="button"
            className="button-primary sd-btn-sm"
            data-testid="mobile-preset-apply-standard"
            disabled={presetBusy}
            onClick={onApplyStandardPreset}
          >
            <Cpu size={14} aria-hidden="true" />
            {presetBusy ? "Đang áp dụng Standard…" : standardReady ? "Đang chạy Standard AI Profile ✓" : "Áp dụng Standard AI Profile"}
          </button>
          {presetMessage && (
            <p className="sd-auto-muted" style={{ color: "var(--sd-accent)" }}>
              <CheckCircle2 size={12} aria-hidden="true" style={{ marginRight: 4, verticalAlign: "-2px" }} />
              {presetMessage}
            </p>
          )}
        </div>

        {/* Step 2: Automotive Display & Orientation-Aware Calibration */}
        <div className="sd-auto-hand-steps">
          <div className="sd-auto-hand-step-row">
            <span>
              <MonitorSmartphone size={13} aria-hidden="true" style={{ marginRight: 5, verticalAlign: "-2px" }} />
              <strong>Bước 2 · Hiển thị Ô tô &amp; Hiệu chuẩn ({ORIENTATION_VI[orientation] || orientation})</strong>
            </span>
          </div>
          <div className="sd-mobile-demo-preset-actions">
            <button
              type="button"
              className="button-secondary sd-btn-sm"
              data-testid="mobile-preset-open-automotive"
              onClick={() => {
                onOpenAutomotive?.();
                onClose?.();
              }}
            >
              <MonitorSmartphone size={14} aria-hidden="true" />
              Mở Màn hình Ô tô
            </button>
            <button
              type="button"
              className="button-secondary sd-btn-sm"
              data-testid="mobile-preset-calibrate-now"
              disabled={!cameraOn || calibrationBusy}
              onClick={onCalibrateNow}
            >
              <Crosshair size={14} aria-hidden="true" />
              {calibrationBusy ? "Đang hiệu chuẩn…" : "Chuẩn 0° Đầu & Mắt"}
            </button>
          </div>
          {calibrationFeedback && (
            <p className="sd-auto-muted" style={{ color: "var(--sd-accent)" }}>{calibrationFeedback}</p>
          )}
        </div>

        {/* Step 3: Explicit Stationary Demo Confirmation (NEVER auto-granted) */}
        <div className="sd-auto-hand-steps">
          <div className="sd-auto-hand-step-row">
            <span>
              <Hand size={13} aria-hidden="true" style={{ marginRight: 5, verticalAlign: "-2px" }} />
              <strong>Bước 3 · Điều khiển bằng tay (Cần xác nhận xe dừng)</strong>
            </span>
            <strong style={{ color: handContextStatus?.state === "authorized" ? "var(--sd-normal)" : "var(--sd-text-secondary)" }}>
              {handContextStatus?.state === "authorized" ? "PARKED_DEMO OK" : "Chưa cấp quyền"}
            </strong>
          </div>

          <label className="sd-mobile-demo-confirm">
            <input
              type="checkbox"
              data-testid="mobile-preset-stationary-checkbox"
              checked={Boolean(product?.stationaryDemo)}
              onChange={(e) => {
                const checked = e.target.checked;
                if (checked && prefs?.mode !== "engineering") {
                  product?.update?.({ mode: "engineering", lowPower: false });
                }
                product?.setStationaryDemo?.(checked);
                if (checked) {
                  hand?.updateSettings?.((s) => ({ ...s, tracking: true }));
                }
              }}
            />
            <span>
              <strong>Tôi xác nhận đang ngồi yên (PARKED_DEMO / mô phỏng)</strong> — không sử dụng điều khiển cử chỉ khi đang lái xe thật.
            </span>
          </label>

          <label className="sd-mobile-demo-confirm" style={{ opacity: demoAllowed ? 1 : 0.55 }}>
            <input
              type="checkbox"
              data-testid="mobile-preset-hand-enable-checkbox"
              disabled={!demoAllowed}
              checked={Boolean(hand?.settings?.enabled)}
              onChange={(e) =>
                hand?.updateSettings?.((s) => ({
                  ...s,
                  enabled: e.target.checked,
                  ...(e.target.checked ? { tracking: true } : {}),
                }))
              }
            />
            <span>
              <strong>Bật Bảng điều khiển ảo (Virtual Hand Screen)</strong> — giơ 1 lòng bàn tay mở rõ 0,6 giây để mở, nắm chặt tay để đóng.
            </span>
          </label>

          <p className="sd-auto-muted">
            <ShieldAlert size={12} aria-hidden="true" style={{ marginRight: 4, verticalAlign: "-2px" }} />
            Trạng thái hiện tại: <strong>{handStatus?.message || (sessionActive ? "Sẵn sàng cấu hình" : "Cần bật camera & xác minh khuôn mặt")}</strong>
          </p>
        </div>
      </div>
    </Modal>
  );
}
