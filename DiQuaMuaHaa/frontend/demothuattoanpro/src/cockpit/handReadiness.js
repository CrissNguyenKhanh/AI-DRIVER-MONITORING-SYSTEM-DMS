import { resolveHandAction } from "../dms/handControl.js";

/** Explains the existing safety gates; this never enables a control. */
export function handReadiness({ cameraOn, sessionId, status, prefs, stationaryDemo, hand }) {
  if (!cameraOn) return { code: "CAMERA_OFF", message: "Camera chưa bật." };
  if (!sessionId || status !== "active") return { code: "SESSION_REQUIRED", message: "Cần phiên giám sát hợp lệ." };
  if (prefs?.mode !== "engineering") return { code: "ENGINEERING_REQUIRED", message: "Chọn Engineering Demo." };
  if (!stationaryDemo) return { code: "STATIONARY_REQUIRED", message: "Xác nhận xe đang dừng (Demo)." };
  if (prefs.lowPower) return { code: "LOW_POWER", message: "Tắt Low Power để dùng Hand Tracking." };
  if (!hand?.settings?.tracking) return { code: "TRACKING_OFF", message: "Bật Hand Tracking trong công cụ kiểm tra." };
  if (hand.modelState !== "ready") return { code: "MODEL_UNAVAILABLE", message: hand.modelState === "initialization_failed"
    ? "Hand Model không khả dụng." : "Đang tải Hand Model." };
  if (!hand.settings.enabled) return { code: "CONTROL_OFF", message: "Bật Virtual controls." };
  if (hand.state !== "HAND_DETECTED" || hand.hands?.length === 0)
    return { code: "HAND_MISSING", message: "Chưa có hand landmarks; giơ một bàn tay rõ trong khung hình." };
  if (hand.hands?.length !== 1) return { code: "TWO_HANDS", message: "Chỉ một bàn tay được điều khiển." };
  if (hand.classifierState === "unavailable") return { code: "CLASSIFIER_UNAVAILABLE", message: "Hand classifier không khả dụng; kiểm tra backend/model." };
  if (hand.menuOpen) return { code: "READY", message: "Màn hình ảo sẵn sàng: di chuyển ngón trỏ, giữ rồi pinch." };
  if (resolveHandAction(hand.gesture?.label) !== "open_menu") return { code: "AWAITING_OPEN", message: "Giơ bàn tay mở để hiện màn hình ảo." };
  if (!Number.isFinite(hand.gesture.prob) || hand.gesture.prob < hand.settings.minConfidence)
    return { code: "LOW_CONFIDENCE", message: "Gesture open chưa đủ confidence." };
  const progress = Math.min(100, Math.round(100 * (hand.durationMs || 0) / hand.settings.debounceMs));
  return { code: "OPEN_PROGRESS", message: `Giữ bàn tay mở: ${progress}% xác nhận gesture.` };
}
