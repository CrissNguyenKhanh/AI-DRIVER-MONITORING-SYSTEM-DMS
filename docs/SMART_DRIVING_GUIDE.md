# SafeDrive AI — Smart Driving Cockpit Guide (`/smart-driving`)

## 1. Tổng quan

**Lái xe thông minh — Smart Driving Cockpit** (`/smart-driving`) là không gian trình diễn & kiểm thử tích hợp giữa:
1. **Live DMS (webcam thật)**: Tái sử dụng trực tiếp runtime `DriverMonitorDMS` (`FaceMesh`, `EAR/PERCLOS`, `Yawning/MAR`, `Head Pose`, `Gaze`, `Phone Detection`, `Hand Gesture`, `AI Runtime Profiles`, xác thực khuôn mặt & phiên lái từ máy chủ). **Không tạo luồng camera thứ hai hay inference worker trùng lặp.**
2. **ADAS / Virtual Road 3D (`SIMULATION ONLY`)**: Tái sử dụng deterministic simulator Three.js (`SimulationController` + `VirtualRoadScene`), mở rộng cho xe dẫn đầu phanh gấp (`OBSTACLE_DECEL`), người đi bộ băng qua (`OBSTACLE_CROSS`), lệch làn (`LANE_DRIFT`) và giữ dừng cho đến khi phục hồi (`HOLD_STOP`).
3. **Combined Risk Fusion & AI Explainability (`Vì sao AI cảnh báo?`)**: Bảng quyết định rõ ràng (không dùng tổng trọng số tùy tiện), ghi rõ nguồn `LIVE` / `SIMULATED` / `SHADOW` / `UNKNOWN`, bảo toàn kiểm soát chống trùng lặp cảnh báo BUG-018 và Recovery Guard.

> Các màn hình hiện có (`/test3`, `/adas-simulation`, `/demo/road-driving`) được giữ nguyên hoàn toàn độc lập.

## 2. Ba chế độ vận hành

- **Live DMS + Đường ảo (Mặc định):** Hành vi thực từ webcam của tài xế kết hợp trực tiếp với tình huống giao thông 3D mô phỏng.
- **Mô phỏng Offline:** Dùng kịch bản định trước (gắn nhãn rõ `OFFLINE FIXTURE — KHÔNG PHẢI webcam thật`), không cần webcam.
- **Live DMS + Video ADAS:** Dùng webcam DMS thật kết hợp phân tích video đường đi thông qua endpoint `/api/adas/process-frame` hiện có.

## 3. Cách sử dụng & nghiệm thu nhanh

1. Khởi động ứng dụng (thêm `-EnableLan` để truy cập từ iPhone 15 Pro Max cùng mạng Wi-Fi):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -EnableLan
   ```
2. Đăng nhập DMS và mở mục **Lái xe thông minh** trong sidebar (hoặc truy cập trực tiếp `/smart-driving`).
3. Chọn kịch bản trong **Scenario Lab (13 kịch bản `SD01`–`SD13`)** — ví dụ `SD12 (Rủi ro kết hợp khẩn cấp)` hoặc `SD09 (Người đi bộ băng qua)`.
4. Bấm **Bật Cam** để xác minh tài xế (`LIVE`), sau đó bấm **Bắt đầu mô phỏng** và thực hiện hành vi hướng dẫn trong bảng kịch bản.
5. Quan sát:
   - Tốc độ thực sự giảm hoặc dừng (`km/h`) trên HUD 3D khi có cảnh báo kết hợp.
   - Khu vực **Vì sao AI cảnh báo?** hiển thị nguyên nhân tiếng Việt, mã lý do (`reasonCodes`) và phân tách rõ model `SHADOW / CANDIDATE-ONLY`.
   - Khi mở mắt nhìn thẳng lại trên `SD13`, **Recovery Guard** giữ 2 giây ổn định trước khi xác nhận hồi phục và gỡ khóa tốc độ.
6. **Điều khiển cử chỉ ảo (chỉ khi xe mô phỏng dừng):** Khi xe đang chạy, cử chỉ bị khóa cứng. Tạm dừng/dừng xe, bật **Demo / Kỹ thuật**, tích xác nhận **PARKED_DEMO** để máy chủ cấp quyền `/api/dms/hand/context` rồi giơ **Open Palm** (hoặc nút Mở bảng ảo).
7. **iPhone 15 Pro Max:** Nhấn **Chế độ Ô tô** và xoay ngang điện thoại để dùng giao diện infotainment toàn màn hình; có thể chọn **Thêm vào Màn hình chính** trên Safari iOS để ẩn thanh địa chỉ.
