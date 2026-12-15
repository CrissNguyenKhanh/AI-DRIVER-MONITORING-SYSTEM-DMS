export function cameraErrorMessage(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Quyền camera bị từ chối (NotAllowedError). Trong Chrome, mở biểu tượng bên trái thanh địa chỉ → Cài đặt trang web → cho phép Camera, rồi thử lại.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Không tìm thấy camera trên thiết bị này. Hãy kiểm tra kết nối rồi thử lại.";
    case "NotReadableError":
    case "TrackStartError":
      return "Camera đang được ứng dụng khác hoặc tab khác sử dụng (NotReadableError). Hãy đóng ứng dụng đó rồi thử lại.";
    case "OverconstrainedError":
      return "Camera không hỗ trợ cấu hình video được yêu cầu.";
    case "AbortError":
      return "Trình duyệt đã hủy yêu cầu mở camera (AbortError). Vui lòng thử bật lại camera.";
    default:
      return "Không thể mở camera. Vui lòng kiểm tra thiết bị rồi thử lại.";
  }
}

/** Web Locks hold camera ownership across same-origin DMS tabs when supported. */
export function acquireDmsCameraLease(locks) {
  if (!locks?.request) return () => {};
  return new Promise((resolve, reject) => {
    locks.request("safedrive-dms-camera", { mode: "exclusive", ifAvailable: true }, async lock => {
      if (!lock) { resolve(null); return; }
      await new Promise(release => { resolve(release); });
    }).catch(reject);
  });
}

/** Owns one DMS stream. A stopped request cannot become the next Start's stream. */
export function createCameraSession({
  getUserMedia,
  getVideo,
  checkSupport,
  onStatus,
  onError,
  constraints = { video: { width: 1280, height: 720, facingMode: "user" }, audio: false },
  activeStatus = "active",
  permissionTimeoutMs = 15000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  acquireLease = () => () => {},
}) {
  const TIMEOUT = Symbol("camera_timeout");
  const STALE = Symbol("stale_camera_request");
  let stream = null;
  let boundVideo = null;
  let pending = null;
  let pendingGeneration = -1;
  let queued = null;
  let request = null;
  let generation = 0;
  let wanted = false;
  let disposed = false;
  let detachEnded = () => {};
  let activeLease = null;

  const release = value => value?.getTracks?.().forEach(track => track.stop());

  function clearVideo(value) {
    if (boundVideo?.srcObject === value) boundVideo.srcObject = null;
    const current = getVideo();
    if (current && current !== boundVideo && current.srcObject === value) current.srcObject = null;
    boundVideo = null;
  }

  function closeStream(value) {
    if (stream === value) stream = null;
    detachEnded();
    clearVideo(value);
    release(value);
    const releaseOwnedLease = activeLease;
    activeLease = null;
    releaseOwnedLease?.();
  }

  function handleUnexpectedEnd(acquired) {
    if (disposed || !wanted || stream !== acquired) return;
    generation += 1;
    wanted = false;
    if (request) {
      request.cancelled = true;
      request.finishPlaybackWait?.(STALE);
    }
    closeStream(acquired);
    onError("Kết nối camera đã bị ngắt hoặc thiết bị đã bị rút. Hãy kiểm tra thiết bị rồi thử bật lại.");
    onStatus("error");
  }

  function stop() {
    generation += 1;
    wanted = false;
    if (request) {
      request.cancelled = true;
      request.finishPlaybackWait?.(STALE);
    }
    if (stream) closeStream(stream);
    if (!disposed) onStatus("idle");
  }

  function start() {
    if (disposed) return Promise.resolve();
    if (stream) {
      syncVideo();
      return Promise.resolve();
    }
    wanted = true;
    if (pending) {
      if (pendingGeneration === generation) return pending;
      if (queued?.generation === generation) return queued.promise;
      onError("");
      onStatus("loading");
      const nextGeneration = generation;
      const next = pending.then(() => {
        if (!disposed && wanted && generation === nextGeneration) return start();
      });
      queued = { generation: nextGeneration, promise: next };
      next.then(() => { if (queued?.promise === next) queued = null; });
      return next;
    }

    const supportError = checkSupport();
    if (supportError) {
      wanted = false;
      onError(supportError);
      onStatus("error");
      return Promise.resolve();
    }
    onError("");
    onStatus("loading");
    const epoch = generation;
    pendingGeneration = epoch;
    pending = (async () => {
      const current = { epoch, cancelled: false, expired: false, acquired: null, leaseRelease: null, finishPlaybackWait: null };
      request = current;
      let expire;
      const timeout = new Promise(resolve => { expire = resolve; });
      const deadline = setTimer(() => {
        current.expired = true;
        if (stream === current.acquired) closeStream(stream);
        current.finishPlaybackWait?.(TIMEOUT);
        expire(TIMEOUT);
        if (!disposed && wanted && generation === epoch) {
          wanted = false;
          generation += 1;
          onError("Khởi động camera quá hạn. Hãy kiểm tra quyền camera và thiết bị rồi thử bật lại.");
          onStatus("error");
        }
      }, permissionTimeoutMs);
      try {
        let lease = acquireLease();
        if (lease && typeof lease.then === "function") {
          const trackedLease = lease.then(releaseLease => {
            if (current.cancelled || current.expired || disposed || generation !== epoch) {
              releaseLease?.();
              return STALE;
            }
            return releaseLease;
          });
          lease = await Promise.race([trackedLease, timeout]);
        }
        if (lease === TIMEOUT || lease === STALE) return;
        if (typeof lease !== "function") throw { name: "NotReadableError" };
        current.leaseRelease = lease;
        if (current.cancelled || current.expired || disposed || generation !== epoch) return;
        let acquisition;
        try { acquisition = getUserMedia(constraints); }
        catch (error) { acquisition = Promise.reject(error); }
        const handleAcquired = acquired => {
          if (current.cancelled || current.expired || disposed || generation !== epoch) {
            release(acquired);
            return STALE;
          }
          return acquired;
        };
        const tracked = Promise.resolve(acquisition).then(handleAcquired, err => {
          if (err?.name === "OverconstrainedError" && !current.cancelled && !current.expired && !disposed && generation === epoch) {
            return Promise.resolve(getUserMedia({ video: { facingMode: "user" }, audio: false })).then(handleAcquired);
          }
          throw err;
        });
        const acquired = await Promise.race([tracked, timeout]);
        if (acquired === TIMEOUT || acquired === STALE) return;
        current.acquired = acquired;
        const video = getVideo();
        if (!video || current.cancelled || !wanted || disposed || generation !== epoch) {
          release(acquired);
          if (!video && !disposed && wanted && generation === epoch) {
            wanted = false;
            onError("Không tìm thấy vùng hiển thị camera. Hãy thử bật lại.");
            onStatus("error");
          }
          return;
        }
        stream = acquired;
        activeLease = current.leaseRelease;
        current.leaseRelease = null;
        const handlers = [];
        acquired.getVideoTracks?.().forEach(track => {
          const handler = () => handleUnexpectedEnd(acquired);
          handlers.push([track, handler]);
          track.addEventListener?.("ended", handler, { once: true });
        });
        detachEnded = () => {
          handlers.forEach(([track, handler]) => track.removeEventListener?.("ended", handler));
          detachEnded = () => {};
        };
        video.playsInline = true;
        video.muted = true;
        video.srcObject = acquired;
        boundVideo = video;
        current.playbackVideo = video;
        const playbackStopped = new Promise(resolve => { current.finishPlaybackWait = resolve; });
        const playback = video.play?.();
        const result = await Promise.race([playback, playbackStopped, timeout]);
        if (result === TIMEOUT || result === STALE) return;
        if (!disposed && wanted && !current.cancelled && generation === epoch && stream === acquired && boundVideo === video) onStatus(activeStatus);
      } catch (error) {
        const ownsPlayback = !current.playbackVideo || boundVideo === current.playbackVideo;
        if (stream === current.acquired && ownsPlayback) closeStream(stream);
        if (!disposed && wanted && generation === epoch && ownsPlayback) {
          wanted = false;
          onError(cameraErrorMessage(error));
          onStatus("error");
        }
      } finally {
        clearTimer(deadline);
        current.leaseRelease?.();
        current.leaseRelease = null;
        if (request === current) request = null;
        pending = null;
        pendingGeneration = -1;
      }
    })();
    return pending;
  }

  function syncVideo() {
    if (!stream || disposed) return;
    const owned = stream;
    const video = getVideo();
    if (!video || video === boundVideo) return;
    if (boundVideo?.srcObject === owned) boundVideo.srcObject = null;
    video.playsInline = true;
    video.muted = true;
    video.srcObject = owned;
    boundVideo = video;
    try {
      Promise.resolve(video.play?.()).then(() => {
        if (stream === owned && video === boundVideo && wanted && !disposed) onStatus(activeStatus);
      }).catch(error => {
        if (stream === owned && video === boundVideo) {
          wanted = false;
          closeStream(owned);
          onError(cameraErrorMessage(error));
          onStatus("error");
        }
      });
    } catch (error) {
      if (stream === owned && video === boundVideo) {
        wanted = false;
        closeStream(owned);
        onError(cameraErrorMessage(error));
        onStatus("error");
      }
    }
  }

  function dispose() {
    disposed = true;
    stop();
  }

  return { start, stop, dispose, syncVideo };
}
