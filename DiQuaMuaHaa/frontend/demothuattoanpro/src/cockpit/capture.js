import { abortableWait } from "./driverFlow.js";

export const QUALITY_MESSAGES = {
  lighting_insufficient: "Tăng ánh sáng phía trước mặt, tránh ngược sáng.",
  image_blurred: "Giữ camera và khuôn mặt ổn định, làm sạch ống kính.",
  face_too_far: "Đưa khuôn mặt gần camera hơn.", face_too_close: "Lùi ra xa camera một chút.",
  face_out_of_frame: "Đặt toàn bộ khuôn mặt vào khung.",
  face_alignment_required: "Nhìn thẳng, giữ đầu cân bằng.",
  face_samples_inconsistent: "Giữ một người trong khung và chụp lại.",
  face_not_recognized: "Khuôn mặt chưa khớp hồ sơ. Thử lại hoặc yêu cầu phê duyệt.",
};

/** New video frames and fresh FaceMesh evidence are required after the action starts.
 * This is capture freshness, not a PAD/liveness guarantee.
 */
export async function captureFreshFrames({ getVideo, getObservation, signal,
  now = () => performance.now(), wait = abortableWait, encode, count = 3 }) {
  const video = getVideo(), stream = video?.srcObject;
  const ready = () => video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 &&
    video.paused !== true && video.ended !== true && Number.isFinite(video.currentTime);
  if (!stream || !ready()) throw Error("Camera chưa sẵn sàng.");
  const started = now(), frames = [];
  let lastStamp = started, lastTime = video.currentTime;
  while (frames.length < count && now() - started < 6000) {
    if (signal?.aborted || getVideo() !== video || video.srcObject !== stream) throw new DOMException("Camera đã đổi hoặc dừng.", "AbortError");
    const observation = getObservation();
    const capturedAt = observation?.timestampMs, current = now();
    if (ready() && observation?.state === "FACE_DETECTED" && Number.isFinite(capturedAt) && capturedAt > lastStamp &&
        capturedAt <= current && current - capturedAt <= 750 && video.currentTime !== lastTime) {
      const frame = (encode || encodeFrame)(video);
      if (frame && !frames.includes(frame)) frames.push(frame);
      lastStamp = observation.timestampMs; lastTime = video.currentTime;
    }
    if (frames.length < count) await wait(120, signal);
  }
  if (frames.length !== count) throw Error("Chưa có đủ mẫu mặt mới. Nhìn thẳng trong vùng sáng và thử lại.");
  return frames;
}

function encodeFrame(video) {
  const canvas = document.createElement("canvas");
  canvas.width = 480; canvas.height = Math.round(480 * video.videoHeight / video.videoWidth);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Không thể lấy ảnh camera.");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", .8);
}
