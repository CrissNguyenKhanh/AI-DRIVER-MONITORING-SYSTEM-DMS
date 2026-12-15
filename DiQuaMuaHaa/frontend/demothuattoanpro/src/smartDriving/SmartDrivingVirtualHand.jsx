import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Hand,
  HelpCircle,
  Lock,
  X,
} from "lucide-react";
import { VirtualHandController } from "../dms/virtualHand.js";
import { normalizeHandGestureLabel } from "../dms/handControl.js";

const SMART_HAND_ACTIONS = [
  { id: "prev_scenario", label: "Kịch bản trước", icon: ChevronLeft },
  { id: "next_scenario", label: "Kịch bản tiếp", icon: ChevronRight },
  { id: "cycle_camera", label: "Đổi góc nhìn 3D", icon: Camera },
  { id: "toggle_explain", label: "Vì sao AI cảnh báo?", icon: HelpCircle },
  { id: "goto_dms", label: "Về DMS Cockpit", icon: Compass },
  { id: "close", label: "Đóng bảng ảo", icon: X },
];

export default function SmartDrivingVirtualHand({
  open,
  gestureGate,
  hand,
  handsRef,
  getContext,
  virtualPointerRef,
  onSelectAction,
  onClose,
}) {
  const navigate = useNavigate();
  const controllerRef = useRef(new VirtualHandController());
  const latestRef = useRef(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [statusView, setStatusView] = useState({
    state: "PARKED_READY",
    pointer: null,
    progress: 0,
    lastExecuted: "",
  });

  useEffect(() => {
    latestRef.current = {
      open,
      gestureGate,
      hand,
      handsRef,
      getContext,
      virtualPointerRef,
      onSelectAction,
      onClose,
      selectedIndex,
    };
  });

  const executeTile = (tileId) => {
    if (!gestureGate?.allowed) return;
    if (tileId === "close") {
      onClose?.();
      return;
    }
    if (tileId === "goto_dms") {
      onClose?.();
      navigate("/test3");
      return;
    }
    onSelectAction?.(tileId);
    setStatusView((prev) => ({ ...prev, lastExecuted: tileId }));
  };

  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!open || !gestureGate?.allowed) {
      ctrl.reset();
      if (virtualPointerRef) virtualPointerRef.current = null;
      return undefined;
    }
    const timer = setInterval(() => {
      const v = latestRef.current;
      if (!v?.open || !v?.gestureGate?.allowed || !v?.hand) return;
      const now = performance.now();
      const context = JSON.stringify(v.getContext?.() || {});
      const rawGesture = normalizeHandGestureLabel(v.hand.gesture || "");
      const next = ctrl.update({
        observation: v.handsRef?.current,
        context,
        now,
        enabled: true,
        allowCloseGesture: true,
        classifierGesture: rawGesture,
        classifierConfidence: v.hand.confidence ?? 0,
      });
      if (v.virtualPointerRef) {
        v.virtualPointerRef.current = next.pointer
          ? { x: next.pointer.x, y: next.pointer.y, progress: next.progress || 0, pinching: Boolean(next.pinching) }
          : null;
      }
      let nextIdx = v.selectedIndex;
      if (next.pointer && Number.isFinite(next.pointer.x) && Number.isFinite(next.pointer.y)) {
        const col = Math.min(2, Math.max(0, Math.floor(next.pointer.x * 3)));
        const row = next.pointer.y >= 0.5 ? 1 : 0;
        nextIdx = Math.min(SMART_HAND_ACTIONS.length - 1, row * 3 + col);
        setSelectedIndex(nextIdx);
      }
      if (next.command === "SWIPE_RIGHT") {
        nextIdx = (v.selectedIndex + 1) % SMART_HAND_ACTIONS.length;
        setSelectedIndex(nextIdx);
      } else if (next.command === "SWIPE_LEFT") {
        nextIdx = (v.selectedIndex - 1 + SMART_HAND_ACTIONS.length) % SMART_HAND_ACTIONS.length;
        setSelectedIndex(nextIdx);
      } else if (next.command === "CLOSE_PANEL" || rawGesture === "Closed_Fist") {
        v.onClose?.();
        return;
      } else if (next.command === "PINCH_SELECT") {
        const target = SMART_HAND_ACTIONS[nextIdx];
        if (target) {
          if (target.id === "close") v.onClose?.();
          else if (target.id === "goto_dms") {
            v.onClose?.();
            navigate("/test3");
          } else {
            v.onSelectAction?.(target.id);
          }
          setStatusView({
            state: "PINCH_EXECUTED",
            pointer: next.pointer || null,
            progress: next.progress || 0,
            lastExecuted: target.label,
          });
          return;
        }
      }
      setStatusView((prev) => ({
        state: next.state || "HAND_READY",
        pointer: next.pointer || null,
        progress: next.progress || 0,
        lastExecuted: prev.lastExecuted,
      }));
    }, 90);
    return () => {
      clearInterval(timer);
      ctrl.reset();
      if (virtualPointerRef) virtualPointerRef.current = null;
    };
  }, [open, gestureGate?.allowed, navigate, virtualPointerRef]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="sd-smart-hand-portal"
      data-testid="smart-driving-virtual-hand"
      role="dialog"
      aria-modal="false"
      aria-label="Điều khiển cử chỉ ảo Smart Driving (PARKED_DEMO)"
    >
      <div className="sd-smart-hand-card">
        <header className="sd-smart-hand-head">
          <div className="sd-smart-hand-title">
            <Hand size={16} aria-hidden="true" />
            <strong>Bảng cử chỉ ảo · PARKED_DEMO</strong>
            <span className="sd-smart-badge sd-badge-sim">DEMO ONLY</span>
          </div>
          <button
            type="button"
            className="sd-smart-icon-btn"
            aria-label="Đóng bảng cử chỉ ảo"
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        {!gestureGate?.allowed ? (
          <div className="sd-smart-hand-locked" role="status" data-testid="smart-hand-locked-banner">
            <Lock size={16} aria-hidden="true" />
            <span>{gestureGate?.reasonVi || "Cử chỉ tay đang bị khóa."}</span>
          </div>
        ) : (
          <>
            <p className="sd-smart-hand-hint">
              Ngón trỏ di chuyển con trỏ · Chụm ngón (Pinch) để chọn · Vẫy ngang đổi mục · Nắm tay (Closed Fist) để đóng.
              Không thể tắt cảnh báo an toàn bằng cử chỉ.
            </p>
            <div className="sd-smart-hand-grid">
              {SMART_HAND_ACTIONS.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === selectedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`sd-smart-hand-tile ${active ? "is-hovered" : ""}`}
                    data-testid={`smart-hand-tile-${item.id}`}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeTile(item.id)}
                  >
                    <Icon size={18} aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <footer className="sd-smart-hand-foot">
              <span>Trạng thái: <strong>{statusView.state}</strong></span>
              {statusView.lastExecuted && (
                <span>Đã thực thi: <strong>{statusView.lastExecuted}</strong></span>
              )}
            </footer>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
