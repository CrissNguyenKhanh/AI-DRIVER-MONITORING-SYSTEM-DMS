const angle = (value) => (Number.isFinite(value) ? `${value.toFixed(1)}°` : "—");

const GAZE_CAL_STEP_VI = Object.freeze({
  FORWARD: { label: "Nhìn thẳng (Camera)", guide: "Giữ đầu thẳng và nhìn vào ống kính webcam ~2 giây.", pos: { left: "50%", top: "50%" } },
  LEFT: { label: "Nhìn trái", guide: "Giữ đầu thẳng, liếc mắt sang mép trái màn hình ~2 giây.", pos: { left: "14%", top: "50%" } },
  RIGHT: { label: "Nhìn phải", guide: "Giữ đầu thẳng, liếc mắt sang mép phải màn hình ~2 giây.", pos: { left: "86%", top: "50%" } },
  UP: { label: "Nhìn lên", guide: "Giữ đầu thẳng, liếc mắt lên mép trên ~2 giây.", pos: { left: "50%", top: "18%" } },
  DOWN: { label: "Nhìn xuống", guide: "Giữ đầu thẳng, nhìn xuống bảng đồng hồ phía dưới ~2 giây.", pos: { left: "50%", top: "82%" } },
  PHONE_REFERENCE: { label: "Vị trí điện thoại", guide: "Nhìn về vị trí thường đặt điện thoại ~2 giây (tham chiếu 2D).", pos: { left: "78%", top: "78%" } },
});

const GAZE_CAL_FEEDBACK_VI = Object.freeze({
  NOISY_KEEP_STILL: "Dao động cao — giữ đầu và mắt thật yên rồi thử lại.",
  WAIT_FOR_VALID_GAZE: "Chờ L2CS-Net nhận hướng nhìn hợp lệ (mặt rõ, đủ sáng).",
  KEEP_LOOKING: "Đang thu mẫu hợp lệ — giữ nguyên ánh mắt tại chấm đích.",
  COLLECTED: "Đã ghi nhận hướng này — chuyển sang hướng tiếp theo.",
  CALIBRATED_REFERENCE_ONLY: "Hoàn tất 6 hướng tham chiếu (tương đối camera, chưa chứng minh 3D).",
});

export default function GazePanel({ gaze, cameraOn, blocked = false }) {
  if (!gaze) return null;
  const update = (key, value) => gaze.updateSettings((s) => ({ ...s, [key]: value }));
  const calibration = gaze.calibration;

  return (
    <details className="cockpit-card vision-panel" data-testid="gaze-panel">
      <summary>
        <span>GAZE TRACKING · L2CS-Net</span>
        <span className={`vision-panel-pill ${gaze.settings.enabled ? (gaze.valid ? "is-ok" : "is-warn") : ""}`}>
          {gaze.settings.enabled ? (gaze.valid ? gaze.direction : "UNKNOWN") : "OFF"}
        </span>
      </summary>

      <div className="vision-panel-body">
        <p className={gaze.valid ? "gaze-valid" : "gaze-unknown"}>
          {gaze.valid ? gaze.direction : "GAZE_UNKNOWN"} · {gaze.reason}
        </p>

        <div className="vision-panel-controls">
          <label className="vision-check">
            <input
              type="checkbox"
              disabled={blocked}
              checked={gaze.settings.enabled}
              onChange={(e) => update("enabled", e.target.checked)}
            />
            <span>Enable L2CS-Net</span>
          </label>

          <label className="vision-select">
            <span>Gaze rate (tối đa)</span>
            <select
              aria-label="Gaze inference rate"
              value={gaze.settings.fps}
              onChange={(e) => update("fps", Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} fps
                </option>
              ))}
            </select>
          </label>

          <label className="vision-check">
            <input
              type="checkbox"
              checked={gaze.settings.adaptive !== false}
              onChange={(e) => update("adaptive", e.target.checked)}
            />
            <span>Adaptive deadline guard</span>
          </label>
        </div>

        <p className="vision-panel-note">
          Khi bật, crop mặt được gửi tới backend để xử lý L2CS; không tự lưu ảnh. CPU có thể chậm; độ chính xác cá nhân chưa được đo.
        </p>

        <fieldset className="vision-fieldset">
          <legend>GAZE VISUALIZATION</legend>
          <div className="vision-check-grid">
            {[
              ["arrow", "Gaze Arrow"],
              ["angles", "Show Yaw/Pitch"],
              ["vector", "Show Gaze Vector"],
              ["calibration", "Show Calibration State"],
            ].map(([key, label]) => (
              <label key={key} className="vision-check">
                <input
                  type="checkbox"
                  checked={gaze.settings[key]}
                  onChange={(e) => update(key, e.target.checked)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <small>Face / Eye / Head Pose: dùng bộ chọn Overlay dưới camera.</small>
        </fieldset>

        <div className="vision-telemetry-grid">
          {gaze.settings.angles && (
            <p>
              Yaw {angle(gaze.yaw)} · Pitch {angle(gaze.pitch)}
            </p>
          )}
          {gaze.settings.vector && (
            <p>Camera vector: {gaze.gaze_vector?.map((n) => n.toFixed(3)).join(", ") || "UNKNOWN"}</p>
          )}
          <p>
            Model: {gaze.valid ? `loaded / ${gaze.device || "unknown device"}` : "chưa có kết quả hợp lệ"} · Confidence: không được model cung cấp
          </p>
          <p>
            Inference {Number.isFinite(gaze.inference_ms) ? gaze.inference_ms.toFixed(0) : "—"} ms · Accepted {gaze.fps.toFixed(1)} fps (3s)
          </p>
          <p>
            Warm-up: {gaze.performance?.warmup || "UNLOADED"} · Stale bỏ: {gaze.performance?.stale || 0}/{gaze.performance?.requested || 0}
          </p>
          <p>
            HTTP median/p95: {Number.isFinite(gaze.performance?.medianMs) ? gaze.performance.medianMs.toFixed(0) : "—"}/
            {Number.isFinite(gaze.performance?.p95Ms) ? gaze.performance.p95Ms.toFixed(0) : "—"} ms
          </p>
          <p data-testid="gaze-scheduler">
            Scheduler: {gaze.performance?.scheduler?.state || "WARMING"} · hiệu dụng{" "}
            {Number.isFinite(gaze.performance?.scheduler?.effectiveFps)
              ? gaze.performance.scheduler.effectiveFps.toFixed(1)
              : "—"}{" "}
            fps · deadline {gaze.performance?.scheduler?.deadlineMs || 750} ms
          </p>
        </div>

        {gaze.performance?.warmup === "UNAVAILABLE" && (
          <div className="vision-panel-actions">
            <button className="button-secondary" type="button" onClick={gaze.retry}>
              Retry gaze model
            </button>
          </div>
        )}

        {gaze.settings.calibration && (
          <div
            className="vision-calibration-box"
            data-testid="gaze-calibration"
            data-completed={calibration.completed}
            data-collecting={String(calibration.collecting)}
          >
            {(() => {
              const info = GAZE_CAL_STEP_VI[calibration.step];
              return (
                <>
                  <p>
                    Hiệu chuẩn hướng nhìn {calibration.completed}/{calibration.total}: <b>{info ? `${info.label} (${calibration.step})` : calibration.step}</b>
                  </p>
                  {info && !calibration.complete && (
                    <div
                      style={{
                        position: "relative",
                        height: 68,
                        margin: "6px 0",
                        borderRadius: 8,
                        border: "1px dashed rgba(85, 214, 190, 0.35)",
                        background: "rgba(11, 16, 24, 0.72)",
                      }}
                    >
                      <span
                        style={{
                          position: "absolute",
                          left: info.pos.left,
                          top: info.pos.top,
                          transform: "translate(-50%, -50%)",
                          width: 16,
                          height: 16,
                          borderRadius: "50%",
                          background: calibration.collecting ? "#34d399" : "#55d6be",
                          boxShadow: "0 0 12px rgba(85, 214, 190, 0.7)",
                        }}
                      />
                    </div>
                  )}
                  <p>
                    {calibration.quality} · {GAZE_CAL_FEEDBACK_VI[calibration.feedback] || calibration.feedback} · {calibration.samples} mẫu
                  </p>
                  {info && !calibration.complete && (
                    <p className="vision-panel-note" style={{ marginTop: 2 }}>{info.guide}</p>
                  )}
                </>
              );
            })()}
            <div className="vision-panel-actions">
              <button
                data-testid="gaze-collect"
                className="button-secondary"
                type="button"
                disabled={!cameraOn || !gaze.valid || calibration.complete || calibration.collecting}
                onClick={gaze.collect}
              >
                Thu mẫu gaze
              </button>
              <button className="button-secondary" type="button" onClick={gaze.reset}>
                Reset gaze calibration
              </button>
            </div>
            <p className="vision-panel-note">
              Thứ tự 6 hướng: Thẳng → Trái → Phải → Lên → Xuống → Vị trí điện thoại (mỗi bước giữ yên ≥1,8s, giữ đầu thẳng). Hiệu chuẩn lại khi đổi ghế, góc camera hoặc tài xế.
            </p>
          </div>
        )}

        <div className="vision-telemetry-grid">
          <p>Fusion: {gaze.fusion.state} · target UNKNOWN</p>
          <p>
            Thực tế (3s): gửi {(gaze.requestFps || 0).toFixed(1)} lượt/s · nhận hợp lệ {gaze.fps.toFixed(1)} lượt/s. Lỗi{" "}
            {gaze.performance?.errors || 0}, kết quả không hợp lệ {gaze.performance?.invalid || 0}.
          </p>
          <p>
            Độ lệch thời điểm gaze / phone:{" "}
            {Number.isFinite(gaze.synchronization?.gapMs) ? gaze.synchronization.gapMs.toFixed(0) : "—"} ms · vùng tham chiếu{" "}
            {gaze.zone?.zone || "UNKNOWN"}.
          </p>
        </div>

        <small className="vision-panel-note">
          Vùng tham chiếu chỉ để kiểm tra hiệu chuẩn, chưa xác minh mục tiêu nhìn. Cảnh báo mất tập trung chung được xử lý riêng bởi DMS.
        </small>
      </div>
    </details>
  );
}
