import { AlertBanner, Modal } from "../design-system/Primitives.jsx";
import StatusBadge from "../design-system/StatusBadge.jsx";

const GESTURE_ITEMS = [
  {
    id: "Open_Palm",
    name: "Mở bàn tay (Open Palm)",
    mode: "command",
    modeLabel: "Lệnh Demo",
    description: "Giữ lòng bàn tay mở hướng về camera để kích hoạt Màn hình điều khiển ảo trong chế độ Demo đứng yên.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 11V6a2 2 0 0 0-4 0v4" />
        <path d="M14 10V4a2 2 0 0 0-4 0v6" />
        <path d="M10 10V5a2 2 0 0 0-4 0v9" />
        <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2a8 8 0 0 1-8-8V9a2 2 0 1 1 4 0" />
      </svg>
    ),
  },
  {
    id: "Closed_Fist",
    name: "Nắm bàn tay (Closed Fist)",
    mode: "command",
    modeLabel: "Lệnh Demo",
    description: "Nắm chặt tay để đóng nhanh Màn hình điều khiển ảo (hoặc nhấn phím Esc trên bàn phím).",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="7" width="14" height="11" rx="4" />
        <path d="M9 7v4M12 7v4M15 7v4" />
        <path d="M5 12h14" />
      </svg>
    ),
  },
  {
    id: "Pointing_Up",
    name: "Chỉ ngón trỏ (Pointing Up)",
    mode: "command",
    modeLabel: "Con trỏ ảo",
    description: "Di chuyển đầu ngón trỏ để điều hướng con trỏ ảo trên các nút Bản đồ, Nhạc và Điện thoại Demo.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3a1.8 1.8 0 0 1 1.8 1.8V11" />
        <path d="M10.2 11V4.8A1.8 1.8 0 0 1 12 3" />
        <path d="M7 13a2 2 0 0 1 3.2-1.6V11h5.8a2.5 2.5 0 0 1 2.5 2.5V16a5 5 0 0 1-5 5H11a4 4 0 0 1-4-4v-4Z" />
      </svg>
    ),
  },
  {
    id: "Pinch",
    name: "Chụm chọn (Pinch)",
    mode: "command",
    modeLabel: "Lệnh Demo",
    description: "Giữ con trỏ trên một nút rồi chụm đầu ngón cái và ngón trỏ để nhấn chọn ứng dụng demo.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="2.2" />
        <path d="M6 15c1.5-3.5 3.2-5 5-5.5" />
        <path d="M18 15c-1.5-3.5-3.2-5-5-5.5" />
        <path d="M8 19h8" />
      </svg>
    ),
  },
  {
    id: "Swipe_Left",
    name: "Vuốt trái (Swipe Left)",
    mode: "command",
    modeLabel: "Điều hướng UI",
    description: "Vuốt ngang sang trái khi Màn hình ảo đang mở để chuyển nhanh mục điều hướng sang trái.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 12H5" />
        <path d="m11 6-6 6 6 6" />
      </svg>
    ),
  },
  {
    id: "Swipe_Right",
    name: "Vuốt phải (Swipe Right)",
    mode: "command",
    modeLabel: "Điều hướng UI",
    description: "Vuốt ngang sang phải khi Màn hình ảo đang mở để chuyển nhanh mục điều hướng sang phải.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </svg>
    ),
  },
  {
    id: "Thumb_Up",
    name: "Ngón cái lên (Thumb Up)",
    mode: "recognition",
    modeLabel: "Chỉ nhận diện",
    description: "Được MediaPipe Gesture Recognizer phân loại làm tín hiệu xác nhận; chỉ ghi nhận trong phạm vi Demo/Test.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 11v9H4v-9h3Z" />
        <path d="M7 11l3.5-6.5A1.8 1.8 0 0 1 13.7 5.5L13 10h5.2a2 2 0 0 1 1.9 2.5l-1.3 5.5a2 2 0 0 1-1.9 1.5H7" />
      </svg>
    ),
  },
  {
    id: "Thumb_Down",
    name: "Ngón cái xuống (Thumb Down)",
    mode: "recognition",
    modeLabel: "Chỉ nhận diện",
    description: "Phân loại cử chỉ phủ định trong bộ nhận diện; không thực thi hành động can thiệp an toàn.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 13V4H4v9h3Z" />
        <path d="M7 13l3.5 6.5a1.8 1.8 0 0 0 3.2-1L13 14h5.2a2 2 0 0 0 1.9-2.5l-1.3-5.5a2 2 0 0 0-1.9-1.5H7" />
      </svg>
    ),
  },
  {
    id: "Victory",
    name: "Chữ V (Victory)",
    mode: "recognition",
    modeLabel: "Chỉ nhận diện",
    description: "Cử chỉ tĩnh phục vụ kiểm thử nhận diện đa lớp; chưa gắn lệnh điều khiển ngoài giao diện Demo.",
    svg: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 12 7 4.5" />
        <path d="M13 12 15 4.5" />
        <path d="M7 12h10v4a5 5 0 0 1-10 0v-4Z" />
      </svg>
    ),
  },
];

export default function GestureGuideModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Hướng dẫn điều khiển bằng cử chỉ tay (Demo đứng yên)" maxWidth={780} testId="gesture-guide-modal">
      <div style={{ display: "grid", gap: 14 }}>
        <AlertBanner
          tone="info"
          title="Phân biệt Nhận diện cử chỉ và Thực thi lệnh"
          description="Hệ thống chỉ kích hoạt lệnh giao diện Demo khi phiên tài xế đã xác minh, ở chế độ Demo / kỹ thuật và người dùng xác nhận mô phỏng xe đứng yên (server-side context PARKED_DEMO). Không điều khiển xe thật và không tắt cảnh báo an toàn."
        />

        <div className="sd-gesture-guide-grid">
          {GESTURE_ITEMS.map((item) => (
            <article key={item.id} className="sd-gesture-guide-item" data-gesture-id={item.id}>
              <div className="sd-gesture-guide-head">
                <span className="sd-gesture-svg-box" aria-hidden="true">
                  {item.svg}
                </span>
                <div>
                  <strong>{item.name}</strong>
                  <StatusBadge
                    status={item.mode === "command" ? "ACTIVE" : "SHADOW"}
                    label={item.modeLabel}
                    size="sm"
                    showIcon={false}
                  />
                </div>
              </div>
              <small>{item.description}</small>
            </article>
          ))}
        </div>
      </div>
    </Modal>
  );
}
