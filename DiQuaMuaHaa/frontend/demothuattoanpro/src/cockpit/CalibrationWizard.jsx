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
import { useVisualViewport } from "../utils/useVisualViewport.js";

const ORIENTATION_VI = Object.freeze({
  portrait: "Dọc (Portrait)",
  "landscape-left": "Xoay ngang · Camera trước ở cạnh trái",
  "landscape-right": "Xoay ngang · Camera trước ở cạnh phải",
  landscape: "Xoay ngang (Landscape)",
});

const STEP_VISUAL_GUIDE = Object.freeze({
  face_positioning: {
    lookAt: "Nhìn thẳng vào ống kính webcam phía trên màn hình",
    headGuide: "Đặt khuôn mặt ngay giữa khung hình, cách camera 45–65 cm, ánh sáng đều",
    holdSec: 2,
    dotPos: { left: "50%", top: "50%" },
  },
  neutral_pose: {
    lookAt: "Giữ ánh mắt nhìn thẳng điểm xanh trung tâm",
    headGuide: "Giữ đầu thẳng tự nhiên (|Yaw| ≤ 12° và |Pitch| ≤ 12°), không nghiêng",
    holdSec: 2,
    dotPos: { left: "50%", top: "50%" },
  },
  natural_eyes: {
    lookAt: "Nhìn thẳng và mở mắt tự nhiên (có thể chớp mắt bình thường)",
    headGuide: "Không nheo mắt, tránh ánh đèn phản chiếu chói lên kính",
    holdSec: 2,
    dotPos: { left: "50%", top: "50%" },
  },
  mouth_baseline: {
    lookAt: "Giữ ánh mắt thoải mái về phía trước",
    headGuide: "Khép miệng tự nhiên, không nói chuyện hoặc ngáp trong lúc thu mẫu",
    holdSec: 1.5,
    dotPos: { left: "50%", top: "50%" },
  },
  gaze_reference: {
    lookAt: "Nhìn thẳng điểm xanh hoặc dùng lưới 6 hướng L2CS bên dưới",
    headGuide: "Giữ đầu cố định, chỉ di chuyển mắt khi thu mẫu tham chiếu hướng nhìn",
    holdSec: 2,
    dotPos: { left: "50%", top: "50%" },
  },
});

const GAZE_STEP_GUIDE_VI = Object.freeze({
  FORWARD: { label: "Nhìn thẳng (Camera)", tip: "Nhìn thẳng vào chấm xanh giữa màn hình, giữ đầu cố định 2 giây.", pos: { left: "50%", top: "50%" } },
  LEFT: { label: "Nhìn sang trái", tip: "Giữ đầu thẳng, chỉ liếc mắt sang chấm xanh bên trái 2 giây.", pos: { left: "14%", top: "50%" } },
  RIGHT: { label: "Nhìn sang phải", tip: "Giữ đầu thẳng, chỉ liếc mắt sang chấm xanh bên phải 2 giây.", pos: { left: "86%", top: "50%" } },
  UP: { label: "Nhìn lên trên", tip: "Giữ đầu thẳng, hướng mắt lên mép trên màn hình 2 giây.", pos: { left: "50%", top: "16%" } },
  DOWN: { label: "Nhìn xuống dưới", tip: "Giữ đầu thẳng, hướng mắt xuống vùng bảng đồng hồ bên dưới 2 giây.", pos: { left: "50%", top: "84%" } },
  PHONE_REFERENCE: { label: "Vị trí đặt điện thoại", tip: "Nhìn vào vị trí thường đặt điện thoại (chỉ dùng tham chiếu tương đối, chưa chứng minh 3D).", pos: { left: "78%", top: "78%" } },
});

const FAILURE_REASON_TIPS = Object.freeze({
  camera_off: "Camera đang tắt — bật camera trước khi bắt đầu hiệu chuẩn.",
  unsafe_driver_state: "Hệ thống phát hiện dấu hiệu buồn ngủ/ngáp/mất tập trung nên tự động chặn hiệu chuẩn để không làm sai lệch ngưỡng an toàn.",
  face_missing: "Không thấy rõ khuôn mặt — điều chỉnh vị trí ngồi và nguồn sáng phía trước.",
  pose_low_quality: "Chất lượng điểm mốc khuôn mặt thấp — tăng sáng hoặc bỏ vật che mặt.",
  head_not_neutral: "Góc đầu đang lệch quá ±12° — xoay đầu về chính diện trước khi thu mẫu.",
  camera_offset_needs_neutral: "Trên điện thoại xoay ngang, camera trước nằm lệch bên (thường lệch Yaw 14–22° khi nhìn thẳng tâm màn hình). Hãy giữ đầu nhìn thẳng tâm màn hình 2 giây rồi nhấn 'Đặt góc thẳng này làm 0°'.",
  eye_quality_invalid: "Tín hiệu mắt dao động (chói kính hoặc nheo mắt) — mở mắt tự nhiên và giữ yên.",
  eyes_not_open: "Mắt chưa mở rõ (EAR thấp) — mở mắt tự nhiên và nhìn thẳng.",
  mouth_not_neutral: "Miệng đang mở hoặc đang nói chuyện — khép miệng tự nhiên 1,5 giây.",
  gaze_unavailable: "L2CS-Net chưa trả về hướng nhìn hợp lệ — chờ model ấm lên hoặc bỏ qua bước tùy chọn.",
});

/** Guided, quality-gated Adaptive Driver Calibration Wizard (driver+session+orientation isolated scalar profile only). */
export default function CalibrationWizard({ runtime, cameraOn }) {
  const viewport = useVisualViewport();
  const sessionScope = runtime.sessionId || null;
  const videoW = runtime.videoRef?.current?.videoWidth || 0;
  const videoH = runtime.videoRef?.current?.videoHeight || 0;
  const deviceScope = `${viewport.orientation}:${videoW}x${videoH}`;
  const [savedProfile, setSavedProfile] = useState(() =>
    loadCalibrationProfile(runtime.driverId, undefined, sessionScope, deviceScope),
  );
  const [status, setStatus] = useState(() =>
    loadCalibrationProfile(runtime.driverId, undefined, sessionScope, deviceScope) ? "COMPLETED" : "IDLE",
  ); // IDLE | RUNNING | TIMEOUT | BLOCKED | CANCELLED | COMPLETED
  const [stepIndex, setStepIndex] = useState(0);
  const [samples, setSamples] = useState(0);
  const [neutralCalBusy, setNeutralCalBusy] = useState(false);
  const [neutralCalMsg, setNeutralCalMsg] = useState("");
  const [feedback, setFeedback] = useState(() =>
    loadCalibrationProfile(runtime.driverId, undefined, sessionScope, deviceScope)
      ? "Đã nạp hồ sơ hiệu chuẩn scalar cách ly theo tài xế, phiên & chiều xoay camera. Bạn có thể hiệu chuẩn lại bất cứ lúc nào."
      : "Sẵn sàng hiệu chuẩn chuẩn cá nhân cho thiết bị và chiều xoay hiện tại.",
  );
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lastGate, setLastGate] = useState({ pass: false, blocked: false, reason: "idle", message: "" });
  const stepStartedRef = useRef(0);
  const latestRef = useRef({ runtime, cameraOn, sessionScope, deviceScope });

  useEffect(() => {
    const existing = loadCalibrationProfile(runtime.driverId, undefined, sessionScope, deviceScope);
    setSavedProfile(existing);
    setNeutralCalMsg("");
    setStatus((prev) => {
      if (existing && prev === "IDLE") return "COMPLETED";
      if (!existing && prev === "COMPLETED") return "IDLE";
      return prev;
    });
  }, [runtime.driverId, sessionScope, deviceScope]);

  useEffect(() => {
    latestRef.current = { runtime, cameraOn, sessionScope, deviceScope };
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
      setLastGate(gate);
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
              saveCalibrationProfile(
                rt.driverId,
                profile,
                undefined,
                latestRef.current.sessionScope,
                latestRef.current.deviceScope,
              );
              setSavedProfile(
                loadCalibrationProfile(
                  rt.driverId,
                  undefined,
                  latestRef.current.sessionScope,
                  latestRef.current.deviceScope,
                ),
              );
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
      saveCalibrationProfile(runtime.driverId, profile, undefined, sessionScope, deviceScope);
      setSavedProfile(loadCalibrationProfile(runtime.driverId, undefined, sessionScope, deviceScope));
      setStatus("COMPLETED");
      setFeedback("Đã hoàn tất các bước bắt buộc của hiệu chuẩn.");
    } else {
      setStepIndex((i) => i + 1);
      setSamples(0);
      setElapsedMs(0);
      stepStartedRef.current = performance.now();
    }
  }

  async function handleCalibrateNeutralNow() {
    if (!cameraOn || neutralCalBusy) return;
    setNeutralCalBusy(true);
    setNeutralCalMsg("");
    try {
      const res = await runtime.calibrateNeutralHeadPose?.();
      runtime.calibrateGaze?.();
      if (res?.ok) {
        const cal = res.calibration || {};
        setNeutralCalMsg(
          `Đã đặt chuẩn 0° cho ${ORIENTATION_VI[viewport.orientation] || viewport.orientation} (bù gốc Yaw ${cal.neutral_yaw ?? 0}° / Pitch ${cal.neutral_pitch ?? 0}°) và bắt đầu thu chuẩn hướng nhìn Iris.`,
        );
      } else {
        setNeutralCalMsg(res?.error || "Chưa đủ mẫu ổn định — mở mắt, nhìn thẳng vào tâm màn hình 2 giây rồi bấm lại.");
      }
    } finally {
      setNeutralCalBusy(false);
    }
  }

  async function handleResetNeutralNow() {
    await runtime.resetNeutralHeadPose?.();
    setNeutralCalMsg("Đã đặt lại gốc góc đầu về 0° mặc định của camera.");
  }

  function resetSavedProfile() {
    clearCalibrationProfile(runtime.driverId, undefined, sessionScope, deviceScope);
    void runtime.resetNeutralHeadPose?.();
    setSavedProfile(null);
    setStatus("IDLE");
    setStepIndex(0);
    setSamples(0);
    setFeedback("Đã xóa hồ sơ hiệu chuẩn phiên & đặt lại góc đầu gốc về 0°.");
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

  const stepVisual = STEP_VISUAL_GUIDE[currentStep.id] || STEP_VISUAL_GUIDE.neutral_pose;
  const remainingSamples = Math.max(0, currentStep.requiredSamples - samples);
  const estHoldSec = (remainingSamples * 0.3).toFixed(1);
  const yawVal = runtime.attention?.head_pose?.yaw;
  const pitchVal = runtime.attention?.head_pose?.pitch;
  const headCenteredNow = Number.isFinite(yawVal) && Number.isFinite(pitchVal) && Math.abs(yawVal) <= 12 && Math.abs(pitchVal) <= 12;
  const l2csCal = runtime.l2csGaze?.calibration || null;
  const activeGazeStep = l2csCal?.step ? GAZE_STEP_GUIDE_VI[l2csCal.step] : null;
  const targetPos = status === "RUNNING" && currentStep.id === "gaze_reference" && activeGazeStep ? activeGazeStep.pos : stepVisual.dotPos;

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
        {/* Visual Target & Posture Guidance Stage */}
        <div
          data-testid="calibration-visual-stage"
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(180px, 240px) 1fr",
            gap: 14,
            alignItems: "center",
            padding: 12,
            marginBottom: 12,
            borderRadius: 10,
            border: "1px solid var(--sd-border, #283544)",
            background: "rgba(11, 16, 24, 0.72)",
          }}
        >
          <div
            aria-label="Vùng điểm đích hướng nhìn"
            style={{
              position: "relative",
              height: 124,
              borderRadius: 8,
              border: "1px dashed rgba(85, 214, 190, 0.35)",
              background: "radial-gradient(circle at center, rgba(85,214,190,0.08), rgba(11,16,24,0.92))",
              overflow: "hidden",
            }}
          >
            <span style={{ position: "absolute", top: 6, left: 8, fontSize: "0.66rem", color: "#94a3b8" }}>ĐIỂM ĐÍCH HƯỚNG NHÌN</span>
            <span
              style={{
                position: "absolute",
                left: targetPos.left,
                top: targetPos.top,
                transform: "translate(-50%, -50%)",
                width: 24,
                height: 24,
                borderRadius: "50%",
                border: `2px solid ${status === "RUNNING" && lastGate.pass ? "#34d399" : "#55d6be"}`,
                background: status === "RUNNING" && lastGate.pass ? "rgba(52, 211, 153, 0.35)" : "rgba(85, 214, 190, 0.22)",
                boxShadow: "0 0 14px rgba(85, 214, 190, 0.55)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#55d6be" }} />
            </span>
            <span style={{ position: "absolute", bottom: 6, left: 8, right: 8, fontSize: "0.68rem", textAlign: "center", color: headCenteredNow ? "#34d399" : "#fbbf24" }}>
              {Number.isFinite(yawVal) && Number.isFinite(pitchVal)
                ? `Đầu: Yaw ${yawVal.toFixed(1)}° · Pitch ${pitchVal.toFixed(1)}° ${headCenteredNow ? "✓ Thẳng" : "⚠ Chỉnh ≤12°"}`
                : "Chưa đo được góc đầu"}
            </span>
          </div>

          <div style={{ display: "grid", gap: 6, fontSize: "0.82rem" }}>
            <div><strong style={{ color: "#55d6be" }}>Nhìn vào đâu:</strong> {stepVisual.lookAt}</div>
            <div><strong style={{ color: "#60a5fa" }}>Giữ đầu như thế nào:</strong> {stepVisual.headGuide}</div>
            <div>
              <strong style={{ color: "#f1f5f9" }}>Thời gian giữ yên:</strong>{" "}
              {status === "RUNNING"
                ? `Còn khoảng ${estHoldSec} giây (${samples}/${currentStep.requiredSamples} mẫu hợp lệ)`
                : `Giữ yên khoảng ${stepVisual.holdSec} giây mỗi bước (tối đa ${Math.round(currentStep.timeoutMs / 1000)}s)`}
            </div>
            <div>
              <strong style={{ color: status === "RUNNING" ? (lastGate.pass ? "#34d399" : "#fbbf24") : "#a0aec0" }}>
                Trạng thái dữ liệu:
              </strong>{" "}
              {status === "RUNNING"
                ? lastGate.pass
                  ? "Hợp lệ — đang tự động ghi mẫu chuẩn"
                  : `Tạm dừng đếm mẫu — ${FAILURE_REASON_TIPS[lastGate.reason] || lastGate.message}`
                : status === "COMPLETED"
                  ? "Dữ liệu hợp lệ — hồ sơ phiên đã được lưu"
                  : "Nhấn Bắt đầu hiệu chuẩn khi khuôn mặt và mắt đạt xanh bên dưới"}
            </div>
            <div>
              <strong style={{ color: "#fbbf24" }}>Lưu ý lệch ống kính di động ({ORIENTATION_VI[viewport.orientation] || viewport.orientation}):</strong>{" "}
              Khi cầm điện thoại xoay ngang, camera trước nằm lệch ở cạnh trái/phải nên nhìn vào <strong>tâm màn hình</strong> sẽ tạo góc Yaw tự nhiên ~15–20°. Giữ mắt mở, nhìn thẳng tâm màn hình theo tư thế xem thực tế rồi bấm nút bên dưới để đặt chuẩn 0° (không nới lỏng ngưỡng cảnh báo ±20°).
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="button-secondary sd-btn-sm"
                data-testid="wizard-calibrate-neutral-btn"
                disabled={!cameraOn || neutralCalBusy}
                onClick={handleCalibrateNeutralNow}
              >
                <Crosshair size={14} aria-hidden="true" />
                {neutralCalBusy ? "Đang đặt chuẩn 0°…" : "Đặt góc nhìn thẳng này làm chuẩn 0° (Đầu + Hướng nhìn)"}
              </button>
              {runtime.attention?.head_pose?.calibration?.source === "explicit" && (
                <button
                  type="button"
                  className="button-secondary sd-btn-sm"
                  data-testid="wizard-reset-neutral-btn"
                  onClick={handleResetNeutralNow}
                >
                  <RefreshCw size={14} aria-hidden="true" /> Đặt lại 0° gốc
                </button>
              )}
            </div>
            {neutralCalMsg && (
              <div data-testid="wizard-neutral-feedback" style={{ color: "#55d6be", fontSize: "0.78rem" }}>
                {neutralCalMsg}
              </div>
            )}
          </div>
        </div>

        {status === "BLOCKED" || status === "TIMEOUT" ? (
          <AlertBanner
            tone="warning"
            title={status === "BLOCKED" ? "Hiệu chuẩn tạm dừng để bảo đảm an toàn" : "Bước hiệu chuẩn đã quá thời gian"}
            description={`${feedback} ${FAILURE_REASON_TIPS[lastGate.reason] ? `Nguyên nhân: ${FAILURE_REASON_TIPS[lastGate.reason]}` : ""}`}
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

      {/* Optional 6-point L2CS Gaze Reference Quick Guide inside Calibration Workspace */}
      {runtime.l2csGaze && (
        <div
          data-testid="calibration-l2cs-guide"
          style={{
            padding: 10,
            borderRadius: 8,
            border: "1px solid var(--sd-border, #283544)",
            background: "rgba(18, 26, 37, 0.65)",
            display: "grid",
            gap: 8,
            fontSize: "0.8rem",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <strong>Hiệu chuẩn tham chiếu hướng nhìn L2CS-Net ({l2csCal?.completed || 0}/{l2csCal?.total || 6} hướng)</strong>
            <div style={{ display: "inline-flex", gap: 6 }}>
              {!runtime.l2csGaze.settings?.enabled ? (
                <button
                  type="button"
                  className="hud-mini-btn"
                  onClick={() => runtime.l2csGaze.updateSettings((s) => ({ ...s, enabled: true }))}
                >
                  Bật L2CS-Net để hiệu chuẩn 6 hướng
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="button-secondary sd-btn-sm"
                    disabled={!cameraOn || !runtime.l2csGaze.valid || l2csCal?.complete || l2csCal?.collecting}
                    onClick={runtime.l2csGaze.collect}
                  >
                    Thu mẫu: {activeGazeStep?.label || l2csCal?.step || "Hoàn tất"}
                  </button>
                  <button type="button" className="hud-mini-btn" onClick={runtime.l2csGaze.reset}>
                    Làm lại 6 hướng
                  </button>
                </>
              )}
            </div>
          </div>
          {runtime.l2csGaze.settings?.enabled && activeGazeStep && !l2csCal?.complete && (
            <p style={{ margin: 0, color: "var(--sd-text-secondary, #a0aec0)" }}>
              <strong>Hướng tiếp theo ({activeGazeStep.label}):</strong> {activeGazeStep.tip}
            </p>
          )}
        </div>
      )}

      {/* Clear Recalibration Triggers Checklist */}
      <div
        data-testid="calibration-when-to-recalibrate"
        style={{
          padding: "10px 12px",
          borderRadius: 8,
          border: "1px solid rgba(40, 53, 68, 0.7)",
          background: "rgba(11, 16, 24, 0.45)",
          fontSize: "0.78rem",
          color: "var(--sd-text-secondary, #a0aec0)",
        }}
      >
        <strong style={{ color: "var(--sd-text-primary, #f1f5f9)", display: "block", marginBottom: 4 }}>
          Khi nào cần hiệu chuẩn lại?
        </strong>
        <span>
          (1) Thay đổi vị trí ghế lái hoặc góc webcam · (2) Đổi sang tài xế khác · (3) Vừa đeo hoặc tháo kính · (4) Ánh sáng môi trường thay đổi mạnh hoặc bắt đầu phiên giám sát mới.
        </span>
      </div>

      <small className="cal-wiz-footnote">
        Không hiệu chuẩn khi tài xế đang buồn ngủ/mất tập trung. Chỉ lưu tham số scalar trong phiên bảo mật, không lưu ảnh khuôn mặt hay log sinh trắc học.
      </small>
    </section>
  );
}
