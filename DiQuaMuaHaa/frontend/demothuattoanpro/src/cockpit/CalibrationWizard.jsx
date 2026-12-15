import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Crosshair, RefreshCw, ShieldCheck, SkipForward, XCircle } from "lucide-react";
import StatusBadge from "../design-system/StatusBadge.jsx";
import { AlertBanner, ProgressIndicator } from "../design-system/Primitives.jsx";
import {
  CALIBRATION_STEPS,
  clearCalibrationProfile,
  evaluateCalibrationQuality,
  loadCalibrationProfile,
  saveCalibrationProfile,
} from "./calibrationWizardState.js";

/** Guided, quality-gated Adaptive Driver Calibration Wizard (driver+session isolated scalar profile only). */
export default function CalibrationWizard({ runtime, cameraOn }) {
  const sessionScope = runtime.sessionId || null;
  const [savedProfile, setSavedProfile] = useState(() => loadCalibrationProfile(runtime.driverId, undefined, sessionScope));
  const [status, setStatus] = useState(() => (loadCalibrationProfile(runtime.driverId, undefined, sessionScope) ? "COMPLETED" : "IDLE")); // IDLE | RUNNING | TIMEOUT | BLOCKED | CANCELLED | COMPLETED
  const [stepIndex, setStepIndex] = useState(0);
  const [samples, setSamples] = useState(0);
  const [feedback, setFeedback] = useState(() =>
    loadCalibrationProfile(runtime.driverId, undefined, sessionScope)
      ? "Đã nạp hồ sơ hiệu chuẩn scalar cách ly theo tài xế & phiên hiện tại. Bạn có thể hiệu chuẩn lại bất cứ lúc nào."
      : "Sẵn sàng hiệu chuẩn chuẩn cá nhân cho phiên hiện tại.",
  );
  const [elapsedMs, setElapsedMs] = useState(0);
  const stepStartedRef = useRef(0);
  const latestRef = useRef({ runtime, cameraOn, sessionScope });

  useEffect(() => {
    const existing = loadCalibrationProfile(runtime.driverId, undefined, sessionScope);
    setSavedProfile(existing);
    setStatus((prev) => {
      if (existing && prev === "IDLE") return "COMPLETED";
      if (!existing && prev === "COMPLETED") return "IDLE";
      return prev;
    });
  }, [runtime.driverId, sessionScope]);

  useEffect(() => {
    latestRef.current = { runtime, cameraOn, sessionScope };
  });

  const currentStep = CALIBRATION_STEPS[stepIndex] || CALIBRATION_STEPS[0];

  useEffect(() => {
    if (status !== "RUNNING") return undefined;
    stepStartedRef.current = performance.now();
    const timer = setInterval(() => {
      const { runtime: rt, cameraOn: cam } = latestRef.current;
      const now = performance.now();
      const elapsed = now - stepStartedRef.current;
      setElapsedMs(elapsed);

      if (elapsed >= currentStep.timeoutMs) {
        setStatus("TIMEOUT");
        setFeedback("Hết thời gian bước hiệu chuẩn. Bạn có thể Thử lại hoặc Hủy.");
        return;
      }

      const gate = evaluateCalibrationQuality(currentStep.id, {
        cameraOn: cam,
        faceState: rt.faceState,
        attention: rt.attention,
        l2csGaze: rt.l2csGaze,
      });
      setFeedback(gate.message);
      if (gate.blocked) {
        setStatus("BLOCKED");
        return;
      }
      if (gate.pass) {
        setSamples((prev) => {
          const next = prev + 1;
          if (next >= currentStep.requiredSamples) {
            if (stepIndex + 1 >= CALIBRATION_STEPS.length) {
              rt.calibratePersonalBaseline?.();
              rt.calibrateGaze?.();
              const profile = {
                calibratedAt: Date.now(),
                earBaseline: rt.attention?.ear?.average ?? null,
                marBaseline: rt.attention?.mouth?.mar ?? null,
                neutralYawDeg: rt.attention?.head_pose?.yaw ?? null,
                neutralPitchDeg: rt.attention?.head_pose?.pitch ?? null,
                neutralRollDeg: rt.attention?.head_pose?.roll ?? null,
                gazeCalibrated: Boolean(rt.l2csGaze?.settings?.enabled && rt.l2csGaze?.valid),
              };
              saveCalibrationProfile(rt.driverId, profile, undefined, latestRef.current.sessionScope);
              setSavedProfile(loadCalibrationProfile(rt.driverId, undefined, latestRef.current.sessionScope));
              setStatus("COMPLETED");
              setFeedback("Hiệu chuẩn hoàn tất. Hồ sơ scalar lưu an toàn trong phiên hiện tại.");
            } else {
              setStepIndex((i) => i + 1);
              stepStartedRef.current = performance.now();
              setElapsedMs(0);
              return 0;
            }
          }
          return next;
        });
      }
    }, 300);
    return () => clearInterval(timer);
  }, [status, stepIndex, currentStep]);

  function startOrRecalibrate() {
    setStepIndex(0);
    setSamples(0);
    setElapsedMs(0);
    setStatus("RUNNING");
    setFeedback(CALIBRATION_STEPS[0].instruction);
  }

  function retryStep() {
    setSamples(0);
    setElapsedMs(0);
    stepStartedRef.current = performance.now();
    setStatus("RUNNING");
    setFeedback(currentStep.instruction);
  }

  function skipOptional() {
    if (!currentStep.optional) return;
    if (stepIndex + 1 >= CALIBRATION_STEPS.length) {
      runtime.calibratePersonalBaseline?.();
      const profile = {
        calibratedAt: Date.now(),
        earBaseline: runtime.attention?.ear?.average ?? null,
        marBaseline: runtime.attention?.mouth?.mar ?? null,
        neutralYawDeg: runtime.attention?.head_pose?.yaw ?? null,
        neutralPitchDeg: runtime.attention?.head_pose?.pitch ?? null,
        neutralRollDeg: runtime.attention?.head_pose?.roll ?? null,
        gazeCalibrated: false,
      };
      saveCalibrationProfile(runtime.driverId, profile, undefined, sessionScope);
      setSavedProfile(loadCalibrationProfile(runtime.driverId, undefined, sessionScope));
      setStatus("COMPLETED");
      setFeedback("Đã hoàn tất các bước bắt buộc của hiệu chuẩn.");
    } else {
      setStepIndex((i) => i + 1);
      setSamples(0);
      setElapsedMs(0);
      stepStartedRef.current = performance.now();
    }
  }

  function resetSavedProfile() {
    clearCalibrationProfile(runtime.driverId, undefined, sessionScope);
    setSavedProfile(null);
    setStatus("IDLE");
    setStepIndex(0);
    setSamples(0);
    setFeedback("Đã xóa hồ sơ hiệu chuẩn phiên; quay về ngưỡng mặc định an toàn.");
  }

  function cancelWizard() {
    setStatus("CANCELLED");
    setSamples(0);
    setFeedback("Đã hủy hiệu chuẩn. Hệ thống giữ ngưỡng mặc định an toàn.");
  }

  const totalPct =
    status === "COMPLETED"
      ? 100
      : Math.round(((stepIndex + samples / Math.max(1, currentStep.requiredSamples)) / CALIBRATION_STEPS.length) * 100);
  const remainingSec = Math.max(0, Math.ceil((currentStep.timeoutMs - elapsedMs) / 1000));

  const statusLabelMap = {
    IDLE: "Sẵn sàng hiệu chuẩn",
    RUNNING: "Đang thu mẫu",
    COMPLETED: "Đã hoàn tất",
    BLOCKED: "Tạm chặn chất lượng",
    TIMEOUT: "Hết thời gian bước",
    CANCELLED: "Đã hủy",
  };

  return (
    <section className="cockpit-card calibration-wizard" data-testid="calibration-wizard" aria-label="Hiệu chuẩn tài xế">
      <header className="cal-wiz-header">
        <div>
          <span className="sd-page-header-kicker">HIỆU CHUẨN THÍCH ỨNG CÁ NHÂN · DRIVER + SESSION ISOLATED</span>
          <h2>Hiệu chuẩn tài xế đa bước</h2>
        </div>
        <StatusBadge
          status={
            status === "COMPLETED"
              ? "NORMAL"
              : status === "RUNNING"
                ? "ACTIVE"
                : status === "BLOCKED" || status === "TIMEOUT"
                  ? "WARNING"
                  : "STANDBY"
          }
          label={`${statusLabelMap[status] || status} · ${totalPct}%`}
        />
      </header>

      <ProgressIndicator
        label={`Tiến độ hiệu chuẩn (${Math.min(stepIndex + 1, CALIBRATION_STEPS.length)}/${CALIBRATION_STEPS.length} bước)`}
        value={totalPct}
        tone={status === "COMPLETED" ? "normal" : status === "BLOCKED" || status === "TIMEOUT" ? "warning" : "accent"}
      />

      <ol className="cal-wiz-steps">
        {CALIBRATION_STEPS.map((step, idx) => {
          const done = status === "COMPLETED" || idx < stepIndex;
          const active = status === "RUNNING" && idx === stepIndex;
          return (
            <li key={step.id} className={`${done ? "is-done" : ""} ${active ? "is-active" : ""}`}>
              <span>{done ? <CheckCircle2 size={14} aria-hidden="true" /> : idx + 1}</span>
              <div>
                <strong>{step.title}</strong>
                {step.optional && <small>Tùy chọn</small>}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="cal-wiz-body" role="status">
        {status === "BLOCKED" || status === "TIMEOUT" ? (
          <AlertBanner
            tone="warning"
            title={status === "BLOCKED" ? "Hiệu chuẩn tạm dừng để bảo đảm an toàn" : "Bước hiệu chuẩn đã quá thời gian"}
            description={feedback}
          />
        ) : (
          <p style={{ margin: 0, color: "var(--sd-text-primary)", fontSize: "0.88rem" }}>
            {status === "RUNNING" ? (
              <><strong>{currentStep.title}:</strong> {feedback}</>
            ) : (
              feedback
            )}
          </p>
        )}
        {!cameraOn && status !== "COMPLETED" && (
          <p className="cal-wiz-alert" style={{ marginTop: 8, fontSize: "0.8rem" }}>
            <AlertTriangle size={15} aria-hidden="true" /> Camera chưa bật — hãy bật camera và giữ khuôn mặt rõ, đủ sáng, mắt mở tự nhiên trước khi bắt đầu.
          </p>
        )}
        {status === "RUNNING" && (
          <div className="cal-wiz-meta sd-tabular">
            <span>Mẫu đạt chất lượng: <b>{samples}/{currentStep.requiredSamples}</b></span>
            <span>Thời gian còn lại: <b>{remainingSec}s</b></span>
            <span>Chuẩn EAR: <b>{runtime.attention?.eye_calibration_quality || "ĐANG THU MẪU"}</b></span>
          </div>
        )}
      </div>

      {/* Clear Vietnamese prerequisites checklist so driver immediately sees blocking conditions */}
      <div className="sd-grid-3" style={{ gap: 8 }}>
        <div className="sd-metric" style={{ padding: "8px 10px" }}>
          <span className="sd-metric-label">Khuôn mặt &amp; Ánh sáng</span>
          <span style={{ fontSize: "0.8rem", fontWeight: 600, color: cameraOn && runtime.faceState?.state === "FACE_DETECTED" ? "var(--sd-normal)" : "var(--sd-warning)" }}>
            {!cameraOn ? "Camera chưa bật" : runtime.faceState?.state === "FACE_DETECTED" ? "Khuôn mặt rõ trong khung" : "Khuôn mặt chưa rõ / thiếu sáng"}
          </span>
        </div>
        <div className="sd-metric" style={{ padding: "8px 10px" }}>
          <span className="sd-metric-label">Hướng đầu &amp; Mắt</span>
          <span style={{ fontSize: "0.8rem", fontWeight: 600, color: runtime.attention?.direction === "FORWARD" && runtime.attention?.eye_state === "OPEN" ? "var(--sd-normal)" : "var(--sd-text-secondary)" }}>
            {runtime.attention?.direction === "FORWARD" ? "Hướng đầu ổn định" : "Hướng đầu chưa ổn định"} · {runtime.attention?.eye_state === "OPEN" ? "Mắt mở rõ" : "Mắt chưa được nhận diện"}
          </span>
        </div>
        <div className="sd-metric" style={{ padding: "8px 10px" }}>
          <span className="sd-metric-label">Phạm vi phiên</span>
          <span style={{ fontSize: "0.8rem", fontWeight: 600, color: sessionScope ? "var(--sd-accent)" : "var(--sd-text-secondary)" }}>
            <ShieldCheck size={13} aria-hidden="true" style={{ display: "inline", marginRight: 4, verticalAlign: "-2px" }} />
            {sessionScope ? `Phiên #${sessionScope}` : "Phiên dự bị (chưa xác minh)"}
          </span>
        </div>
      </div>

      <div className="cal-wiz-actions">
        {status !== "RUNNING" && (
          <button type="button" className="button-primary" onClick={startOrRecalibrate} disabled={!cameraOn}>
            <Crosshair size={16} aria-hidden="true" />
            {status === "COMPLETED" ? "Hiệu chuẩn lại" : "Bắt đầu hiệu chuẩn"}
          </button>
        )}
        {(status === "TIMEOUT" || status === "BLOCKED") && (
          <button type="button" className="button-secondary" onClick={retryStep}>
            <RefreshCw size={15} aria-hidden="true" /> Thử lại bước này
          </button>
        )}
        {status === "RUNNING" && currentStep.optional && (
          <button type="button" className="button-secondary" onClick={skipOptional}>
            <SkipForward size={15} aria-hidden="true" /> Bỏ qua bước tùy chọn
          </button>
        )}
        {status === "RUNNING" && (
          <button type="button" className="button-secondary" onClick={cancelWizard}>
            <XCircle size={15} aria-hidden="true" /> Hủy
          </button>
        )}
        {savedProfile && status !== "RUNNING" && (
          <button type="button" className="button-secondary" onClick={resetSavedProfile}>
            <XCircle size={15} aria-hidden="true" /> Xóa hồ sơ phiên
          </button>
        )}
      </div>

      {savedProfile && (
        <div className="cal-wiz-meta" data-testid="calibration-saved-summary">
          <span>EAR chuẩn: <b>{savedProfile.earBaseline ?? "—"}</b></span>
          <span>MAR chuẩn: <b>{savedProfile.marBaseline ?? "—"}</b></span>
          <span>Yaw/Pitch chuẩn: <b>{savedProfile.neutralYawDeg ?? "—"}° / {savedProfile.neutralPitchDeg ?? "—"}°</b></span>
          <span>Gaze: <b>{savedProfile.gazeCalibrated ? "CALIBRATED" : "OPTIONAL"}</b></span>
        </div>
      )}

      <small className="cal-wiz-footnote">
        Không hiệu chuẩn khi tài xế đang buồn ngủ/mất tập trung. Chỉ lưu tham số scalar trong phiên bảo mật, không lưu ảnh khuôn mặt hay log sinh trắc học.
      </small>
    </section>
  );
}
