import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, Camera, CheckCircle2, Cpu, Eye, Hand, Play, Radio, RefreshCw, ShieldAlert, Smartphone, Smile, Square, Compass } from "lucide-react";
import { dmsAuthHeaders } from "../utils/authApi.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";
import { captureEyeCrops } from "../dms/eyeCrops.js";
import { captureYawningFrame } from "../dms/yawningFrame.js";
import StatusBadge from "../design-system/StatusBadge.jsx";
import { AlertBanner } from "../design-system/Primitives.jsx";
import AIRuntimeProfilePanel from "./AIRuntimeProfilePanel.jsx";

const AI_TEST_MODELS = Object.freeze([
  {
    key: "eye_state",
    registryId: "eye_state_v1",
    title: "Eye State CNN",
    subtitle: "So sánh CNN (MobileNetV3 96×96) với EAR / PERCLOS nền tảng",
    icon: Eye,
    compareLabel: "So sánh với EAR / PERCLOS",
  },
  {
    key: "yawning",
    registryId: "yawning_v1",
    title: "Yawning CNN",
    subtitle: "So sánh CNN (MobileNetV3 224×224) với MAR & kiểm tra BlazeFace ROI",
    icon: Smile,
    compareLabel: "So sánh với MAR baseline",
  },
  {
    key: "gaze",
    registryId: "gaze_v1_onnx",
    title: "Gaze L2CS-Net",
    subtitle: "Giải mã logits 90 bins (gaze_logits_0=Yaw, gaze_logits_1=Pitch)",
    icon: Compass,
    compareLabel: "So sánh với Head Pose",
  },
  {
    key: "head_pose",
    registryId: "head_pose_pnp_v1",
    title: "Head Pose SolvePnP",
    subtitle: "6 landmarks MediaPipe → Yaw / Pitch / Roll + reprojection error",
    icon: Activity,
    compareLabel: "Ngưỡng thử nghiệm ±20° / ±15°",
  },
  {
    key: "hand_gesture",
    registryId: "hand_gesture_v1",
    title: "Hand Gesture Recognition",
    subtitle: "MediaPipe GestureRecognizer (.task) + Temporal Guard (Demo/Sim)",
    icon: Hand,
    compareLabel: "So sánh với hand_model.pkl",
  },
  {
    key: "phone",
    registryId: "phone_yolo_v1_onnx",
    title: "Phone Detection + Association",
    subtitle: "YOLO ONNX bounding boxes + kết hợp tay/hướng nhìn + Stage 2 status",
    icon: Smartphone,
    compareLabel: "Visibility-only · Stage 2 readiness",
  },
]);

function captureVideoJpeg(video, maxW = 320) {
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, maxW / video.videoWidth);
  const w = Math.max(160, Math.round(video.videoWidth * scale));
  const h = Math.max(120, Math.round(video.videoHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.85);
}

function captureFaceCropJpeg(video, observation) {
  if (!video || !video.videoWidth || !observation?.landmarks?.length) return null;
  const xs = observation.landmarks.map((p) => p.x).filter(Number.isFinite);
  const ys = observation.landmarks.map((p) => p.y).filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  const minX = Math.max(0, Math.min(...xs) - 0.08) * video.videoWidth;
  const minY = Math.max(0, Math.min(...ys) - 0.1) * video.videoHeight;
  const maxX = Math.min(1, Math.max(...xs) + 0.08) * video.videoWidth;
  const maxY = Math.min(1, Math.max(...ys) + 0.1) * video.videoHeight;
  const sw = Math.max(32, maxX - minX);
  const sh = Math.max(32, maxY - minY);
  const canvas = document.createElement("canvas");
  canvas.width = 224;
  canvas.height = 224;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, minX, minY, sw, sh, 0, 0, 224, 224);
  return canvas.toDataURL("image/jpeg", 0.88);
}

function formatMs(val) {
  return Number.isFinite(val) ? `${val.toFixed(1)} ms` : "—";
}

function formatPct(val) {
  return Number.isFinite(val) ? `${(val * 100).toFixed(1)}%` : "—";
}

export default function AIEngineeringTestCenter({ runtime, cameraOn }) {
  const [enabledMap, setEnabledMap] = useState({
    eye_state: true,
    yawning: true,
    gaze: true,
    head_pose: true,
    hand_gesture: true,
    phone: true,
  });
  const [results, setResults] = useState({});
  const [running, setRunning] = useState({});
  const [registry, setRegistry] = useState(null);
  const [pipeline, setPipeline] = useState(null);
  const [phoneModelChoice, setPhoneModelChoice] = useState("v1_onnx");
  const [liveAutoMode, setLiveAutoMode] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [loadError, setLoadError] = useState("");
  const runProbeRef = useRef(null);
  const enabledMapRef = useRef(enabledMap);
  useEffect(() => {
    enabledMapRef.current = enabledMap;
  }, [enabledMap]);

  const refreshMetadata = useCallback(async () => {
    setLoadError("");
    const [regRes, pipeRes] = await Promise.all([
      requestIdentityJson(`${runtime.apiBase}/api/dms/models/registry`, { headers: dmsAuthHeaders() }, { timeoutMs: 4000 }),
      requestIdentityJson(`${runtime.apiBase}/api/dms/pipeline/metrics`, { headers: dmsAuthHeaders() }, { timeoutMs: 4000 }),
    ]);
    if (regRes.ok) setRegistry(regRes.data);
    else setLoadError(regRes.data?.error || "Cần phiên đăng nhập DMS hợp lệ để đọc Model Registry.");
    if (pipeRes.ok) setPipeline(pipeRes.data);
  }, [runtime.apiBase]);

  useEffect(() => {
    void refreshMetadata();
  }, [refreshMetadata]);

  async function runProbe(modelKey, preferredMode = "live") {
    if (!enabledMap[modelKey]) return;
    setRunning((prev) => ({ ...prev, [modelKey]: true }));
    try {
      const video = runtime.videoRef?.current;
      const obs = runtime.observationRef?.current;
      const attn = runtime.attention || {};
      const hands = runtime.vision?.handsRef?.current;
      const useLive = preferredMode === "live" && cameraOn && Boolean(video?.videoWidth);

      const body = {
        model: modelKey,
        driver_id: runtime.driverId,
        mode: useLive ? "live" : "fixture",
        ...(modelKey === "phone" ? { phone_model: phoneModelChoice } : {}),
        baseline: {
          eye_state: attn.eye_state || "UNKNOWN",
          ear: attn.ear?.average ?? null,
          perclos: attn.perclos ?? null,
          mouth_state: attn.mouth?.state || "UNKNOWN",
          mar: attn.mouth?.mar ?? null,
          direction: attn.direction || "UNKNOWN",
          yaw: attn.head_pose?.yaw ?? null,
          pitch: attn.head_pose?.pitch ?? null,
          legacy_hand_label: runtime.hand?.gesture?.label || "no_sign",
        },
      };

      if (useLive) {
        if (modelKey === "eye_state" && obs?.landmarks?.length) {
          const crops = captureEyeCrops(video, {
            face_detected: true,
            timestamp_ms: performance.now(),
            landmarks: obs.landmarks.map((p, index) => ({ index, ...p })),
          });
          if (crops) body.eye_crops = crops;
          else body.mode = "fixture";
        } else if (modelKey === "yawning") {
          const frame = captureYawningFrame(video, { face_detected: true, timestamp_ms: performance.now() });
          if (frame) body.image = frame;
          else body.mode = "fixture";
        } else if (modelKey === "gaze") {
          const crop = captureFaceCropJpeg(video, obs);
          if (crop) body.image = crop;
          else body.mode = "fixture";
        } else if (modelKey === "head_pose" && obs?.landmarks?.length) {
          const indices = [1, 152, 33, 263, 61, 291];
          body.landmarks = indices
            .filter((idx) => obs.landmarks[idx])
            .map((idx) => ({ index: idx, x: obs.landmarks[idx].x, y: obs.landmarks[idx].y, z: obs.landmarks[idx].z || 0 }));
          body.frame_width = video.videoWidth;
          body.frame_height = video.videoHeight;
        } else if (modelKey === "hand_gesture" || modelKey === "phone") {
          const frame = captureVideoJpeg(video, 320);
          if (frame) body.image = frame;
          else body.mode = "fixture";
          if (modelKey === "hand_gesture" && hands?.hands?.[0]?.landmarks) {
            body.landmarks = hands.hands[0].landmarks.map((p) => [p.x, p.y, p.z || 0]);
          }
          if (modelKey === "phone" && hands?.hands?.length) {
            body.hand_boxes = hands.hands.map((h) => {
              const xs = h.landmarks.map((p) => p.x);
              const ys = h.landmarks.map((p) => p.y);
              return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
            });
            body.head_pose = {
              reason: attn.head_pose?.reason || "unavailable",
              direction: attn.direction || "UNKNOWN",
              pitch: attn.head_pose?.pitch ?? null,
              yaw: attn.head_pose?.yaw ?? null,
            };
          }
        }
      }

      const res = await requestIdentityJson(
        `${runtime.apiBase}/api/dms/test-center/probe`,
        {
          method: "POST",
          headers: dmsAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(body),
        },
        { timeoutMs: 8000 },
      );

      setResults((prev) => ({
        ...prev,
        [modelKey]: res.ok
          ? { ok: true, data: res.data, ranAt: new Date().toLocaleTimeString() }
          : { ok: false, error: res.data?.error || res.data?.code || `HTTP ${res.status}`, ranAt: new Date().toLocaleTimeString() },
      }));
      void refreshMetadata();
    } finally {
      setRunning((prev) => ({ ...prev, [modelKey]: false }));
    }
  }

  runProbeRef.current = runProbe;

  async function runAllEnabled(preferredMode = "fixture") {
    if (batchRunning) return;
    setBatchRunning(true);
    try {
      for (const item of AI_TEST_MODELS) {
        if (enabledMapRef.current[item.key]) {
          // Sequential execution prevents competing CPU threads during single-laptop inspection.
          await runProbeRef.current(item.key, preferredMode);
        }
      }
    } finally {
      setBatchRunning(false);
    }
  }

  useEffect(() => {
    if (!cameraOn && liveAutoMode) {
      setLiveAutoMode(false);
    }
  }, [cameraOn, liveAutoMode]);

  useEffect(() => {
    if (!liveAutoMode || !cameraOn) return undefined;
    let cancelled = false;
    let timerId = null;

    const cycle = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.hidden) {
        timerId = setTimeout(cycle, 2000);
        return;
      }
      for (const item of AI_TEST_MODELS) {
        if (cancelled) return;
        if (enabledMapRef.current[item.key] && runProbeRef.current) {
          await runProbeRef.current(item.key, "live");
        }
      }
      if (!cancelled) {
        timerId = setTimeout(cycle, 2000);
      }
    };

    void cycle();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [liveAutoMode, cameraOn]);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      {runtime.runtimeProfile && <AIRuntimeProfilePanel runtimeProfile={runtime.runtimeProfile} />}
      <section className="cockpit-card ai-test-center" data-testid="ai-engineering-test-center" aria-label="AI Engineering Test Center">
      <header className="aitc-header">
        <div>
          <span className="hud-eyebrow">ENGINEERING MODE · AUTHENTICATED LIVE AI TEST SANDBOX</span>
          <h2>AI Engineering Test Center</h2>
          <p>
            Kiểm thử độc lập hoặc liên tục bằng webcam trực tiếp từng mô hình AI (không cần sửa <code>.env</code>) và đối chiếu với baseline EAR/MAR/SolvePnP.
            Chế độ kiểm thử <strong>không</strong> tạo authentication bypass, <strong>không</strong> lưu ảnh webcam thô và <strong>không</strong> cấp quyền phát cảnh báo chính thức.
          </p>
        </div>
        <div className="aitc-head-actions">
          <span className="hud-pill is-warn">
            <ShieldAlert size={14} aria-hidden="true" /> ALERT AUTHORITY: LOCKED (SHADOW ONLY)
          </span>
          <span className="hud-pill">RAW WEBCAM STORAGE: OFF</span>
          <button type="button" className="button-secondary" onClick={() => void refreshMetadata()}>
            <RefreshCw size={15} aria-hidden="true" /> Đồng bộ Registry
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={batchRunning}
            onClick={() => void runAllEnabled("fixture")}
          >
            <Play size={15} aria-hidden="true" /> Chạy toàn bộ (Fixture)
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={!cameraOn || batchRunning}
            title={!cameraOn ? "Bật camera để kiểm thử toàn bộ model bằng khung hình trực tiếp" : "Chạy 1 lượt kiểm thử toàn bộ model đang bật bằng khung hình camera thật"}
            onClick={() => void runAllEnabled("live")}
            data-testid="aitc-run-all-live"
          >
            <Camera size={15} aria-hidden="true" /> Chạy toàn bộ (Live Frame)
          </button>
          <button
            type="button"
            className={liveAutoMode ? "button-danger" : "button-secondary"}
            disabled={!cameraOn}
            aria-pressed={liveAutoMode}
            data-testid="aitc-live-auto-toggle"
            title={!cameraOn ? "Bật camera để bật Live AI Test Mode" : "Tự động kiểm thử các model đang bật mỗi 2 giây bằng khung hình camera thật"}
            onClick={() => setLiveAutoMode((prev) => !prev)}
          >
            {liveAutoMode ? <Square size={14} aria-hidden="true" /> : <Radio size={14} aria-hidden="true" />}
            {liveAutoMode ? " Dừng Live Test" : " Live Auto-Probe (2s)"}
          </button>
        </div>
      </header>

      {loadError && (
        <p className="cockpit-error" role="alert">
          <AlertTriangle size={15} aria-hidden="true" /> {loadError}
        </p>
      )}

      {registry?.yawning_blazeface && (
        <div className={registry.yawning_blazeface.ready ? "aitc-ready-banner" : "aitc-blocker-banner"} role="status">
          {registry.yawning_blazeface.ready ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
          <div>
            <strong>
              Yawning BlazeFace ROI: {registry.yawning_blazeface.ready ? "READY (Official MediaPipe Tasks float16/1)" : `BLOCKED (${registry.yawning_blazeface.reason})`}
            </strong>
            <p>{registry.yawning_blazeface.recovery_steps}</p>
          </div>
        </div>
      )}

      {registry?.phone_stage2?.provenance?.stage1_duplicate_detected && (
        <AlertBanner
          tone="warning"
          title="Phone V2 Stage 2 Provenance Guard: Đã chặn bản sao Stage 1"
          description="File trong Phone_V2_Stage2 trùng SHA-256 với Stage 1 (20 epochs). Hệ thống chặn gắn nhãn giả Stage 2; bạn vẫn có thể kiểm thử Phone V2 Stage 1 ONNX (960×960)."
        />
      )}

      {/* Dedicated Phone Model Comparison Matrix (Real Registry + Verified Provenance Only) */}
      <section className="sd-phone-compare-card" data-testid="phone-model-comparison" aria-label="So sánh mô hình nhận diện điện thoại">
        <div className="sd-section-head">
          <span className="sd-section-title">
            <Smartphone size={15} aria-hidden="true" />
            So sánh mô hình Điện thoại (V1 vs V2 Stage 1 vs V2 Stage 2)
          </span>
          <StatusBadge status="SHADOW" label="Holdout độc lập: PENDING" size="sm" />
        </div>
        <div className="sd-phone-compare-grid">
          <article className="sd-phone-model-box">
            <div className="sd-section-head">
              <strong style={{ fontSize: "0.84rem" }}>Phone YOLO V1 ONNX</strong>
              <StatusBadge status={registry?.models?.phone_yolo_v1_onnx?.load_status || "UNKNOWN"} label="Active Baseline" size="sm" />
            </div>
            <dl>
              <div><dt>Độ phân giải</dt><dd>640×640 (Baseline)</dd></div>
              <div><dt>Trạng thái runtime</dt><dd>{registry?.models?.phone_yolo_v1_onnx?.load_status || "UNKNOWN"}</dd></div>
              <div><dt>Latency trung bình</dt><dd>{formatMs(registry?.models?.phone_yolo_v1_onnx?.mean_latency_ms)}</dd></div>
              <div><dt>Quyền cảnh báo</dt><dd>Visibility-only (không tự báo động)</dd></div>
            </dl>
          </article>

          <article className="sd-phone-model-box">
            <div className="sd-section-head">
              <strong style={{ fontSize: "0.84rem" }}>Phone V2 Stage 1 ONNX</strong>
              <StatusBadge status={registry?.models?.phone_v2_stage1?.load_status || "SHADOW"} label="Shadow (20 ep)" size="sm" />
            </div>
            <dl>
              <div><dt>Kiến trúc / Res</dt><dd>YOLO11s · 960×960</dd></div>
              <div><dt>Trạng thái runtime</dt><dd>{registry?.models?.phone_v2_stage1?.load_status || "SHADOW"}</dd></div>
              <div><dt>Latency trung bình</dt><dd>{formatMs(registry?.models?.phone_v2_stage1?.mean_latency_ms)}</dd></div>
              <div><dt>Promotion Gate</dt><dd>{registry?.models?.phone_v2_stage1?.promotion_gate || "SHADOW_ONLY"}</dd></div>
            </dl>
          </article>

          <article className="sd-phone-model-box">
            <div className="sd-section-head">
              <strong style={{ fontSize: "0.84rem" }}>Phone V2 Stage 2 ONNX</strong>
              <StatusBadge
                status={registry?.models?.phone_v2_stage2?.load_status || "SHADOW"}
                label="Shadow (30 ep)"
                size="sm"
              />
            </div>
            <dl>
              <div><dt>Reference / Exp</dt><dd>960×960 (Ref) · 640×640 (Exp)</dd></div>
              <div><dt>Trạng thái runtime</dt><dd>{registry?.models?.phone_v2_stage2?.load_status || "UNKNOWN"}</dd></div>
              <div><dt>Latency trung bình</dt><dd>{formatMs(registry?.models?.phone_v2_stage2?.mean_latency_ms)}</dd></div>
              <div><dt>Training-fit 200 HN</dt><dd>0% FP (chỉ trên tập train)</dd></div>
              <div><dt>Independent Holdout</dt><dd>PENDING · chưa cấp quyền cảnh báo</dd></div>
            </dl>
          </article>
        </div>
        <small style={{ color: "var(--sd-text-muted)", fontSize: "0.74rem", lineHeight: 1.45 }}>
          Lưu ý minh bạch: Kết quả 0% FP trên 200 ảnh hard negatives chỉ phản ánh mức học trên dữ liệu huấn luyện (training-set fit), <strong>không</strong> phải bằng chứng tổng quát hóa. Stage 2 chỉ được xem xét nâng cấp sau khi vượt qua tập holdout độc lập và kiểm thử webcam thực tế.
        </small>
      </section>

      <div className="aitc-grid">
        {AI_TEST_MODELS.map((item) => {
          const Icon = item.icon;
          const regEntry = registry?.models?.[item.registryId];
          const chanKey = item.key === "phone" ? "phone" : item.key;
          const pipeEntry = pipeline?.channels?.[chanKey];
          const probe = results[item.key];
          const data = probe?.data;
          const isEnabled = enabledMap[item.key];
          const isBusy = Boolean(running[item.key]);

          return (
            <article key={item.key} className={`aitc-card ${!isEnabled ? "is-disabled" : ""}`} data-testid={`aitc-card-${item.key}`}>
              <header className="aitc-card-head">
                <div className="aitc-card-title">
                  <span className="aitc-icon"><Icon size={18} aria-hidden="true" /></span>
                  <div>
                    <h3>{item.title}</h3>
                    <small>{item.subtitle}</small>
                  </div>
                </div>
                <label className="aitc-toggle">
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={(e) => setEnabledMap((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                  />
                  <span>{isEnabled ? "Bật test" : "Tắt"}</span>
                </label>
              </header>

              <div className="aitc-badges">
                <StatusBadge status="ACTIVE" label={`v${data?.version || regEntry?.version || "1.0.0"}`} size="sm" showIcon={false} />
                <StatusBadge
                  status={data?.runtime_status || regEntry?.load_status || "UNKNOWN"}
                  label={data?.runtime_status || regEntry?.load_status || "UNKNOWN"}
                  size="sm"
                />
                <StatusBadge
                  status="UNVERIFIED"
                  label={data?.validation_status || regEntry?.evaluation_status || "UNVERIFIED"}
                  size="sm"
                  showIcon={false}
                />
                <StatusBadge status="SHADOW" label="Alerts: OFF" size="sm" showIcon={false} />
              </div>

              <dl className="aitc-metrics">
                <div><dt>Latency</dt><dd>{formatMs(data?.latency_ms ?? regEntry?.mean_latency_ms)}</dd></div>
                <div><dt>Confidence</dt><dd>{formatPct(data?.confidence)}</dd></div>
                <div><dt>Frequency / Mode</dt><dd>{Number.isFinite(data?.effective_hz) ? `${data.effective_hz} Hz · ${data.execution_mode || "idle"}` : pipeEntry ? `${pipeEntry.effective_hz} Hz · ${pipeEntry.execution_mode || "idle"}` : `${regEntry?.inference_count ?? 0} runs`}</dd></div>
                <div><dt>Last Inference</dt><dd>{probe?.ranAt || (regEntry?.last_inference_time_ms ? new Date(regEntry.last_inference_time_ms).toLocaleTimeString() : "—")}</dd></div>
                <div><dt>Fallback</dt><dd>{data?.fallback_status || regEntry?.fallback_strategy || "FAIL_CLOSED"}</dd></div>
                <div><dt>Reason Codes</dt><dd>{Array.isArray(data?.reason_codes) ? data.reason_codes.join(" · ") : (regEntry?.alert_activation_reason || "shadow_only")}</dd></div>
              </dl>

              {item.key === "phone" && (
                <label className="aitc-model-select">
                  <span>Phone ONNX target:</span>
                  <select
                    aria-label="Phone ONNX model selector"
                    value={phoneModelChoice}
                    onChange={(e) => setPhoneModelChoice(e.target.value)}
                  >
                    <option value="v1_onnx">Phone YOLO V1 ONNX (640×640 · Active Baseline)</option>
                    <option value="v2_stage1">Phone V2 Stage 1 ONNX (YOLO11s 960×960 · Shadow)</option>
                    <option value="v2_stage2">Phone V2 Stage 2 ONNX (YOLO11s 960×960 · 30-Epoch Shadow)</option>
                  </select>
                </label>
              )}

              <div className="aitc-actions">
                <button
                  type="button"
                  className="button-secondary"
                  disabled={!isEnabled || isBusy}
                  onClick={() => void runProbe(item.key, "fixture")}
                >
                  <Cpu size={14} aria-hidden="true" /> {isBusy ? "Đang chạy…" : "Test Fixture"}
                </button>
                <button
                  type="button"
                  className="button-primary"
                  disabled={!isEnabled || isBusy || !cameraOn}
                  title={!cameraOn ? "Bật camera để kiểm thử khung hình trực tiếp" : "Gửi một khung hình hiện tại từ camera"}
                  onClick={() => void runProbe(item.key, "live")}
                >
                  <Play size={14} aria-hidden="true" /> Test Live Frame
                </button>
              </div>

              {probe && (
                <div className={`aitc-result ${probe.ok ? "is-ok" : "is-err"}`} role="status">
                  {probe.ok ? (
                    <>
                      <div className="aitc-result-head">
                        <span><CheckCircle2 size={14} aria-hidden="true" /> Source: <b>{data.input_source}</b></span>
                        <time>{probe.ranAt}</time>
                      </div>
                      {data.error_reason && (
                        <p className="aitc-warn-line"><AlertTriangle size={13} aria-hidden="true" /> Reason: {data.error_reason}</p>
                      )}
                      <div className="aitc-compare-grid">
                        <div>
                          <span>Shadow / Processed</span>
                          <pre>{JSON.stringify(data.shadow_result, null, 2)}</pre>
                        </div>
                        <div>
                          <span>{item.compareLabel}</span>
                          <pre>{JSON.stringify(data.baseline_comparison, null, 2)}</pre>
                        </div>
                      </div>
                      <details className="aitc-raw">
                        <summary>Raw output &amp; input contract</summary>
                        <pre>{JSON.stringify({ input: data.input_summary, raw: data.raw_prediction, processed: data.processed_prediction }, null, 2)}</pre>
                      </details>
                    </>
                  ) : (
                    <p className="aitc-warn-line"><AlertTriangle size={14} aria-hidden="true" /> {probe.error}</p>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
    </div>
  );
}
