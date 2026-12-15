export const EYE_STEPS = Object.freeze([
  ["straight", "Nhìn thẳng, mắt mở", "Ngồi yên, nhìn thẳng vào webcam và giữ hai mắt mở tự nhiên.", "stable"],
  ["blink", "Chớp mắt nhanh", "Chớp mắt bình thường vài lần, rồi mở mắt. Quan sát cảnh báo sai.", "event"],
  ["brief", "Nhắm hai mắt ngắn", "Nhắm cả hai mắt khoảng một giây rồi mở lại.", "event"],
  ["sustained", "Nhắm hai mắt kéo dài", "Khi ngồi yên, nhắm cả hai mắt ít nhất 3 giây rồi mở lại.", "event"],
  ["wink", "Nhắm một mắt", "Giữ một mắt nhắm, mắt kia mở; xác nhận trạng thái một mắt.", "event"],
  ["gaze", "Nhìn trái/phải", "Giữ đầu tương đối yên, nhìn lần lượt sang trái và phải.", "event"],
  ["phone", "Nhìn xuống điện thoại", "Khi đang ngồi yên, nhìn xuống điện thoại; không điều khiển phương tiện.", "event"],
  ["head", "Quay đầu", "Quay đầu từ từ sang trái rồi phải.", "event"],
  ["glasses", "Đeo kính", "Đeo kính và giữ hai mắt mở trong đoạn ổn định.", "stable"],
  ["light", "Thay đổi ánh sáng", "Thay đổi ánh sáng môi trường; không chiếu đèn trực tiếp vào mắt.", "event"],
  ["distance", "Thay đổi khoảng cách", "Di chuyển gần và xa webcam trong phạm vi an toàn.", "event"],
  ["occlusion", "Che khuất mắt", "Che một hoặc cả hai mắt rồi bỏ che; kiểm tra UNKNOWN.", "event"],
  ["leave", "Rời vùng camera", "Rời khỏi khung hình; kiểm tra NO FACE/UNKNOWN.", "event"],
  ["return", "Quay lại vùng camera", "Trở lại khung hình và nhìn thẳng, mở mắt.", "event"],
].map(([id, title, instruction, kind]) => ({ id, title, instruction, kind })));

const binary = state => state === "OPEN" || state === "CLOSED" ? state : "UNKNOWN";
const number = value => Number.isFinite(value) ? value : null;

export function scalarEyeObservation(attention, fps, at = Date.now()) {
  const cnn = attention?.eye_cnn;
  const left = cnn?.left || {}, right = cnn?.right || {};
  const cnnState = cnn?.status === "ACTIVE" && left.state === right.state ? binary(left.state) : "UNKNOWN";
  return {
    at, observation_ms: attention?.transport?.observation_timestamp_ms ?? null,
    ear_only: binary(attention?.eye_state), cnn_only: cnnState,
    hybrid: binary(cnn?.hybrid?.state),
    cnn_status: cnn?.status || "UNAVAILABLE", cnn_reason: cnn?.reason || null,
    left_state: binary(left.state), right_state: binary(right.state),
    left_closed_probability: number(left.closed_probability), right_closed_probability: number(right.closed_probability),
    ear_left: number(attention?.ear?.left), ear_right: number(attention?.ear?.right),
    perclos: number(attention?.perclos),
    blink_seconds: number(attention?.blink?.last_duration_seconds),
    closure_seconds: number(attention?.eye_closed_duration_seconds),
    candidate_sustained: cnn?.hybrid?.candidate_sustained === true,
    inference_ms: number(left.inference_ms) !== null && number(right.inference_ms) !== null ? left.inference_ms + right.inference_ms : null,
    pipeline_fps: number(fps), quality: cnn?.hybrid?.reason || cnn?.reason || attention?.reason || null,
  };
}

export function eyeValidationMetrics(steps) {
  const labeled = steps.flatMap(step => step.confirmed && step.kind === "stable" && ["OPEN", "CLOSED"].includes(step.groundTruth)
    ? step.samples.map(sample => ({ ...sample, truth: step.groundTruth })) : []);
  const perMethod = {};
  for (const [name, field] of [["EAR-only", "ear_only"], ["CNN-only", "cnn_only"], ["Hybrid candidate", "hybrid"]]) {
    const counts = { tp: 0, tn: 0, fp: 0, fn: 0, unknown: 0 };
    for (const sample of labeled) {
      const prediction = binary(sample[field]);
      if (prediction === "UNKNOWN") counts.unknown++;
      else if (prediction === "CLOSED" && sample.truth === "CLOSED") counts.tp++;
      else if (prediction === "OPEN" && sample.truth === "OPEN") counts.tn++;
      else if (prediction === "CLOSED") counts.fp++;
      else counts.fn++;
    }
    const known = counts.tp + counts.tn + counts.fp + counts.fn;
    const div = (a, b) => b ? a / b : null;
    const precision = div(counts.tp, counts.tp + counts.fp);
    const recall = div(counts.tp, counts.tp + counts.fn);
    perMethod[name] = { samples: labeled.length, known, ...counts,
      accuracy: div(counts.tp + counts.tn, known), precision, recall,
      f1: precision !== null && recall !== null ? div(2 * precision * recall, precision + recall) : null,
      closed_eye_recall: recall, unknown_rate: div(counts.unknown, labeled.length),
      coverage: div(known, labeled.length),
    };
  }
  const all = steps.flatMap(step => step.samples);
  const finite = values => values.filter(Number.isFinite);
  const average = values => { const valid = finite(values); return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null; };
  const blink = steps.find(step => step.id === "blink");
  const sustained = steps.find(step => step.id === "sustained");
  return { methods: perMethod, samples_total: all.length,
    inference_latency_ms_mean: average(all.map(sample => sample.inference_ms)),
    pipeline_fps_mean: average(all.map(sample => sample.pipeline_fps)),
    blink_rejection_observed: blink?.confirmed && blink.samples.length ? !blink.samples.some(sample => sample.candidate_sustained) : null,
    sustained_closure_detected: sustained?.confirmed && sustained.samples.length ? sustained.samples.some(sample => sample.candidate_sustained) : null,
    note: "Accuracy uses only user-confirmed stable OPEN/CLOSED intervals. UNKNOWN is excluded from accuracy and reported separately. Event steps are descriptive, not frame-level ground truth.",
  };
}

export function eyeValidationCsv(report) {
  const columns = ["step", "ground_truth", "confirmed", "at", "ear_only", "cnn_only", "hybrid", "cnn_status", "left_state", "right_state", "ear_left", "ear_right", "perclos", "blink_seconds", "closure_seconds", "inference_ms", "pipeline_fps", "quality"];
  const safe = value => { const raw = String(value ?? ""); const protectedValue = /^[\s]*[=+@-]/.test(raw) ? `'${raw}` : raw; return `"${protectedValue.replaceAll('"', '""')}"`; };
  return [columns.join(","), ...report.steps.flatMap(step => step.samples.map(sample => columns.map(column => safe(column === "step" ? step.id : column === "ground_truth" ? step.groundTruth : column === "confirmed" ? step.confirmed : sample[column])).join(",")))].join("\r\n");
}
