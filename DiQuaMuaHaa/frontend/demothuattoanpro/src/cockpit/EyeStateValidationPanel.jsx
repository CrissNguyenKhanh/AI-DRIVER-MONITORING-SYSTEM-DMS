import { useEffect, useRef, useState } from "react";
import { EYE_STEPS, eyeValidationCsv, eyeValidationMetrics, scalarEyeObservation } from "./eyeValidation.js";
import "./eyeValidation.css";

const pct = value => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "--";
const decimal = (value, unit = "") => Number.isFinite(value) ? `${value.toFixed(2)}${unit}` : "--";
const label = (value, fallback = "UNKNOWN") => value ?? fallback;

function download(content, type, suffix) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `eye-state-validation-${new Date().toISOString().replaceAll(":", "-")}.${suffix}`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function EyeStateValidationPanel({ runtime, cameraOn }) {
  const shadow = runtime.eyeShadow;
  const attention = runtime.attention;
  const [steps, setSteps] = useState(() => EYE_STEPS.map(step => ({ ...step, samples: [], confirmed: false, groundTruth: "", startedAt: null, endedAt: null })));
  const [selected, setSelected] = useState(EYE_STEPS[0].id);
  const [active, setActive] = useState(null);
  const [truth, setTruth] = useState("");
  const [environment, setEnvironment] = useState("");
  const [sessionStartedAt] = useState(() => new Date().toISOString());
  const lastObservation = useRef(null);
  const activeRef = useRef(null);
  const selectedStep = steps.find(step => step.id === selected);
  const metrics = eyeValidationMetrics(steps);
  const cnn = shadow?.enabled ? attention?.eye_cnn : null;
  const left = cnn?.left, right = cnn?.right;
  const faceMissing = !cameraOn || attention?.eye_state === "UNKNOWN";

  useEffect(() => {
    if (!active || !shadow?.enabled || !cameraOn) return;
    const observation = attention?.transport?.observation_timestamp_ms;
    const key = Number.isFinite(observation) ? observation : `${attention?.reason}:${Date.now()}`;
    if (key === lastObservation.current) return;
    lastObservation.current = key;
    const sample = scalarEyeObservation(attention, runtime.cameraFps);
    setSteps(previous => previous.map(step => step.id === active && step.samples.length < 1200
      ? { ...step, samples: [...step.samples, sample] } : step));
  }, [active, attention, cameraOn, runtime.cameraFps, shadow?.enabled]);

  useEffect(() => {
    if (active && (!shadow?.enabled || !cameraOn)) {
      setSteps(previous => previous.map(step => step.id === active ? { ...step, endedAt: new Date().toISOString() } : step));
      setActive(null);
      activeRef.current = null;
    }
  }, [active, shadow?.enabled, cameraOn]);

  function begin() {
    if (!shadow?.enabled || !cameraOn || activeRef.current) return;
    lastObservation.current = null;
    activeRef.current = selected;
    setTruth("");
    setSteps(previous => previous.map(step => step.id === selected ? { ...step, samples: [], confirmed: false, groundTruth: "", startedAt: new Date().toISOString(), endedAt: null } : step));
    setActive(selected);
  }
  function end() {
    if (!active) return;
    setSteps(previous => previous.map(step => step.id === active ? { ...step, endedAt: new Date().toISOString() } : step));
    activeRef.current = null;
    setActive(null);
  }
  function confirm() {
    if (!truth || !selectedStep?.endedAt) return;
    setSteps(previous => previous.map(step => step.id === selected ? { ...step, groundTruth: truth, confirmed: true } : step));
  }
  function report() {
    return { schema_version: 1, source: "manual_webcam_shadow", webcam_validation: "USER_RECORDED_UNVERIFIED",
      started_at: sessionStartedAt, exported_at: new Date().toISOString(),
      environment: environment.trim().slice(0, 500), model_version: cnn?.version || null,
      metrics: eyeValidationMetrics(steps), steps };
  }

  return <details className="cockpit-card eye-validation" data-testid="eye-cnn-diagnostics">
    <summary>Eye State · Realtime validation · Shadow Mode</summary>
    <p>Chỉ kiểm thử khi ngồi yên. CNN không thay đổi cảnh báo EAR/PERCLOS hay cấp quyền điều khiển. Crop mắt chỉ hiển thị trong bộ nhớ khi bật và không nằm trong báo cáo.</p>
    <label className="eye-shadow-switch"><input data-testid="eye-shadow-toggle" type="checkbox" checked={Boolean(shadow?.enabled)} disabled={!cameraOn}
      onChange={event => shadow?.toggle(event.target.checked)} /> Bật Eye State CNN cho phiên kiểm thử này</label>
    <p role="status">Camera: {cameraOn ? "ON" : "OFF"} · Face/EAR: {faceMissing ? "UNKNOWN" : attention.eye_state} · CNN/model health: {shadow?.enabled ? label(cnn?.status, "AWAITING_SAMPLE") : "OFF"} {cnn?.reason ? `(${cnn.reason})` : ""}</p>
    {runtime.attentionError && <p role="alert">Attention API: {runtime.attentionError}</p>}
    <div className="eye-crops">
      {["left", "right"].map(side => <figure key={side}>
        {shadow?.enabled && shadow.preview?.[side] && !faceMissing ? <img src={shadow.preview[side]} alt={`Crop mắt ${side}`} /> : <div className="eye-crop-empty">UNKNOWN / không có crop mới</div>}
        <figcaption>{side === "left" ? "Mắt trái" : "Mắt phải"}</figcaption>
      </figure>)}
    </div>
    <div className="eye-diagnostics">
      <span>CNN trái/phải: {label(left?.state)} / {label(right?.state)}</span>
      <span>Closed probability: {pct(left?.closed_probability)} / {pct(right?.closed_probability)}</span>
      <span>Open probability: {pct(left?.open_probability)} / {pct(right?.open_probability)}</span>
      <span>EAR thực tế: {decimal(attention?.ear?.left)} / {decimal(attention?.ear?.right)}</span>
      <span>EAR classification: {label(attention?.eye_state)}</span>
      <span>CNN classification: {left?.state === right?.state ? label(left?.state) : "UNKNOWN"}</span>
      <span>EAR/CNN disagreement: {cnn?.status === "ACTIVE" && ["OPEN", "CLOSED"].includes(attention?.eye_state) && left?.state === right?.state && ["OPEN", "CLOSED"].includes(left?.state) ? (attention.eye_state === left.state ? "NO" : "YES") : "UNKNOWN"}</span>
      <span>Hybrid candidate: {label(cnn?.hybrid?.state)} · {label(cnn?.hybrid?.reason, "--")}</span>
      <span>PERCLOS: {pct(attention?.perclos)}</span>
      <span>Blink duration: {decimal(attention?.blink?.last_duration_seconds, " s")}</span>
      <span>Eye closure duration: {decimal(attention?.eye_closed_duration_seconds, " s")}</span>
      <span>Inference latency L/R: {decimal(left?.inference_ms, " ms")} / {decimal(right?.inference_ms, " ms")}</span>
      <span>Full pipeline FPS: {decimal(runtime.cameraFps)}</span>
      <span>ROI quality: {label(left?.reason, "OK")} / {label(right?.reason, "OK")}</span>
      <span>Model version: {label(cnn?.version, "--")}</span>
    </div>
    <section className="eye-wizard" aria-label="Interactive eye validation wizard">
      <h3>Wizard kiểm thử webcam</h3>
      <p>Chọn bài, Bắt đầu, làm theo hướng dẫn, Kết thúc, rồi xác nhận nhãn thực tế. Nhãn do bạn chọn; dự đoán CNN không được dùng làm ground truth.</p>
      <label>Điều kiện môi trường (ánh sáng, kính, webcam, khoảng cách)
        <input value={environment} maxLength={500} onChange={event => setEnvironment(event.target.value)} placeholder="Ví dụ: sáng phòng, không kính, laptop 60 cm" />
      </label>
      <label>Bài kiểm thử ({EYE_STEPS.length})
        <select value={selected} disabled={Boolean(active)} onChange={event => { setSelected(event.target.value); setTruth(""); }}>
          {steps.map((step, index) => <option key={step.id} value={step.id}>{index + 1}. {step.title} {step.confirmed ? "✓" : ""}</option>)}
        </select>
      </label>
      <p className="eye-instruction">{selectedStep?.instruction}</p>
      <div className="eye-actions">
        <button type="button" disabled={!shadow?.enabled || !cameraOn || Boolean(active)} onClick={begin}>Bắt đầu</button>
        <button type="button" disabled={active !== selected} onClick={end}>Kết thúc</button>
        <span>{active === selected ? "ĐANG GHI NHẬN" : selectedStep?.confirmed ? "ĐÃ XÁC NHẬN" : "CHƯA XÁC NHẬN"} · {selectedStep?.samples.length || 0} mẫu scalar</span>
      </div>
      <label>Ground truth do người kiểm thử xác nhận
        <select value={truth} disabled={!selectedStep?.endedAt || Boolean(active)} onChange={event => setTruth(event.target.value)}>
          <option value="">Chọn trạng thái thực tế</option><option value="OPEN">Hai mắt mở</option><option value="CLOSED">Hai mắt nhắm</option>
          <option value="ONE_EYE">Một mắt nhắm</option><option value="UNKNOWN">Không xác định / bị che khuất / không có mặt</option>
        </select>
      </label>
      <button type="button" disabled={!truth || !selectedStep?.endedAt || Boolean(active)} onClick={confirm}>Xác nhận ground truth</button>
      <p>Kết quả quan sát: EAR {selectedStep?.samples.at(-1)?.ear_only || "UNKNOWN"}; CNN {selectedStep?.samples.at(-1)?.cnn_only || "UNKNOWN"}; Hybrid {selectedStep?.samples.at(-1)?.hybrid || "UNKNOWN"}; UNKNOWN {selectedStep?.samples.filter(sample => sample.cnn_only === "UNKNOWN").length || 0}/{selectedStep?.samples.length || 0}.</p>
      <p>Thời gian: {selectedStep?.startedAt || "--"} → {selectedStep?.endedAt || "--"}. Ghi nhận sự kiện: blink rejection {String(metrics.blink_rejection_observed ?? "PENDING")}; sustained closure {String(metrics.sustained_closure_detected ?? "PENDING")}.</p>
      <div className="eye-results">
        {Object.entries(metrics.methods).map(([method, value]) => <div key={method}><strong>{method}</strong><br />n={value.samples}, known={value.known}, UNKNOWN={pct(value.unknown_rate)}<br />Accuracy {pct(value.accuracy)} · Precision {pct(value.precision)} · Recall/Closed Eye Recall {pct(value.recall)} · F1 {pct(value.f1)}<br />FP {value.fp} · FN {value.fn}</div>)}
      </div>
      <p>Tổng {metrics.samples_total} mẫu · inference {decimal(metrics.inference_latency_ms_mean, " ms")} · FPS {decimal(metrics.pipeline_fps_mean)}. Accuracy chỉ dùng đoạn ổn định OPEN/CLOSED đã được xác nhận; các bài động được báo cáo dạng quan sát. Chưa kết luận Hybrid tốt hơn EAR.</p>
      <div className="eye-actions"><button type="button" disabled={!metrics.samples_total} onClick={() => download(JSON.stringify(report(), null, 2), "application/json", "json")}>Xuất JSON</button>
        <button type="button" disabled={!metrics.samples_total} onClick={() => download(eyeValidationCsv(report()), "text/csv;charset=utf-8", "csv")}>Xuất CSV</button></div>
    </section>
  </details>;
}
