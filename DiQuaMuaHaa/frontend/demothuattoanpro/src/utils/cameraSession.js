export function cameraErrorMessage(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Quyền camera bị từ chối. Hãy cho phép camera trong cài đặt trình duyệt rồi thử lại.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Không tìm thấy camera trên thiết bị này.";
    case "NotReadableError":
    case "TrackStartError":
      return "Camera đang được ứng dụng khác sử dụng hoặc không thể khởi động.";
    case "OverconstrainedError":
      return "Camera không hỗ trợ cấu hình video được yêu cầu.";
    case "AbortError":
      return "Trình duyệt đã hủy yêu cầu mở camera. Vui lòng thử lại.";
    default:
      return error?.message || "Không thể mở camera.";
  }
}

/** Owns one webcam request/stream; late permission results are always released. */
export function createCameraSession({
  getUserMedia,
  getVideo,
  checkSupport,
  onStatus,
  onError,
  constraints = {
    video: { width: 1280, height: 720, facingMode: "user" },
    audio: false,
  },
  activeStatus = "active",
  permissionTimeoutMs = 15000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let stream = null;
  let pending = null;
  let wanted = false;
  let disposed = false;
  let detachEnded = () => {};

  const handleUnexpectedEnd = (acquired) => {
    if (disposed || !wanted || stream !== acquired) return;
    stream = null;
    wanted = false;
    detachEnded();
    release(acquired);
    const video = getVideo();
    if (video) video.srcObject = null;
    onError("Kết nối camera đã bị ngắt. Hãy kiểm tra thiết bị rồi thử lại.");
    onStatus("error");
  };

  const release = (value) => {
    value?.getTracks().forEach((track) => track.stop());
  };

  function stop() {
    wanted = false;
    const previous = stream;
    stream = null;
    detachEnded();
    release(previous);
    const video = getVideo();
    if (video) video.srcObject = null;
    if (!disposed) onStatus("idle");
  }

  function start() {
    if (disposed || stream) return Promise.resolve();
    wanted = true;
    if (pending) return pending;

    const supportError = checkSupport();
    if (supportError) {
      onError(supportError);
      onStatus("error");
      return Promise.resolve();
    }

    onError("");
    onStatus("loading");
    pending = (async () => {
      let expired = false;
      let finishPlaybackWait;
      const deadline = setTimer(() => {
        expired = true;
        const previous = stream;
        stream = null;
        detachEnded();
        release(previous);
        const video = getVideo();
        if (video && video.srcObject === previous) video.srcObject = null;
        finishPlaybackWait?.();
        if (!disposed && wanted) {
          wanted = false;
          onError("Khởi động camera quá hạn. Hãy kiểm tra quyền camera và thiết bị rồi thử lại.");
          onStatus("error");
        }
      }, permissionTimeoutMs);
      try {
        // Always reach await, including when an adapter throws synchronously.
        let acquisition;
        try { acquisition = getUserMedia(constraints); }
        catch (error) { acquisition = Promise.reject(error); }
        const acquired = await acquisition;
        const video = getVideo();
        if (disposed || expired || !wanted || !video) {
          release(acquired);
          return;
        }
        stream = acquired;
        const handlers = [];
        acquired.getVideoTracks?.().forEach((track) => {
          const handler = () => handleUnexpectedEnd(acquired);
          handlers.push([track, handler]);
          track.addEventListener?.("ended", handler, { once: true });
        });
        detachEnded = () => {
          handlers.forEach(([track, handler]) => track.removeEventListener?.("ended", handler));
          detachEnded = () => {};
        };
        video.srcObject = acquired;
        await Promise.race([
          video.play?.(),
          new Promise(resolve => { finishPlaybackWait = resolve; }),
        ]);
        if (!disposed && wanted && stream === acquired) onStatus(activeStatus);
      } catch (error) {
        const previous = stream;
        stream = null;
        detachEnded();
        release(previous);
        const video = getVideo();
        if (video && video.srcObject === previous) video.srcObject = null;
        if (!disposed && wanted) {
          onError(cameraErrorMessage(error));
          onStatus("error");
        }
      } finally {
        clearTimer(deadline);
        pending = null;
      }
    })();
    return pending;
  }

  function dispose() {
    disposed = true;
    stop();
  }

  return { start, stop, dispose };
}
