# DMS V7 — User flows

## Khởi động và returning driver

1. Chạy preflight read-only rồi mở `https://127.0.0.1:5173/test3`. Khi thiếu phiên hoặc phiên hết hạn, nhập mã tài xế và mã dùng một lần. Nếu mất kết nối, màn chờ giữ phiên để máy chủ xác nhận lại khi có mạng. Có nút **Thử lại**.
2. Bấm **Bật camera** khi đã sẵn sàng. Nếu quyền camera bị từ chối, đọc lý do và dùng **Thử bật lại camera**.
3. Hồ sơ hiện có→capture/recognition→challenge/grant server-bound→driving session. Không yêu cầu enroll lại/Telegram cho nhận diện bình thường thành công.
4. Không khớp→NOT VERIFIED, fallback owner/admin approval hiện có. Fallback được duyệt chỉ được gắn nhãn quyền session, không nói mặt đã nhận diện đúng owner. PAD/FAR/FRR chưa benchmark.

## Enrollment và thay mặt

Account→owner/admin authorization→purpose/session-bound challenge→approval/grant có expiry→camera capture/quality→server validation→register. Thay mặt đi qua grant mới/anti-replay; không viết đè hồ sơ bởi UI hoặc fixture. Màn Tài xế chỉ quản lý hồ sơ hiện tại; trang Admin hiện có giữ guard admin. Chưa có multi-driver/fleet manager mới.

## Live cockpit / chế độ

- **Demo/kỹ thuật:** all overlays, head3D, model status/calibration, HUD/pinch/apps ảo. Xác nhận xe đỗ trong RAM trước bật hand control; chuyển mode hoặc rời monitor bỏ xác nhận. Không đồng nhất checkbox này với cảm biến tốc độ/đứng yên thật.
- **Driving:** ít telemetry/3D/hand menus, khóa calibration/reports/diagnostics khi camera đang chạy. Chỉ là HMI prototype, không suy trạng thái xe thật.
- **Privacy:** ẩn preview/biometric overlays; camera/pipeline vẫn chạy. Có tùy chọn ẩn preview độc lập. Muốn dừng camera dùng OFF.
- Low-resource tắt L2CS/Hands/3D tùy chọn; FaceMesh và attention giữ. Khi bỏ mode này, người dùng bật lại từng module theo nhu cầu.

## Calibration / phone evaluation

Khi xe đỗ, mở Calibration; giữ camera/session cố định. Hiệu chuẩn mắt/neutral head hiện có và sáu reference gaze FORWARD/LEFT/RIGHT/UP/DOWN/PHONE_REFERENCE. UI từ chối mẫu stale/noisy/duplicate; đổi context reset. Reference chưa là phép ánh xạ tia nhìn tới vật thể.

Bật L2CS, xem reason/latency/request vs accepted/stale/sync. Phone box chỉ chứng minh visibility. Thiếu target adapter đạt evaluation→UNKNOWN, không có phone warning. Mở PHONE STUDY với hai consent, dùng pseudonym ngẫu nhiên ổn định, thu mười tình huống tại chỗ, Stop→Export + nhãn trống. Clear study xóa RAM, không xóa file đã tải. Chi tiết [protocol](../audit/DMS-PHONE-STUDY-PROTOCOL.md).

## Alerts và reports

Evidence panel trình bày signal server/freshness, tiers và resolved history RAM. OK chỉ acknowledge presentation; không tắt audio/nguồn cảnh báo. Mute/volume được đặt rõ trong Settings. Spoken alerts chỉ dùng voice local đúng ngôn ngữ, thiếu voice giữ beep.

Trong **Phiên lái** và **Báo cáo**, tìm theo mã phiên như `#17` hoặc theo ngày giờ đang hiển thị. Bộ lọc dùng chung trong tối đa 100 phiên gần nhất tải từ máy chủ theo quyền tài khoản. Chi tiết hiển thị thời lượng và từng loại cảnh báo đã lưu. Khi máy chủ xác nhận đóng phiên, danh sách và chi tiết cập nhật cùng bộ lọc đang dùng. Thời gian trên màn hình dùng múi giờ thiết bị và CSV dùng UTC. CSV/PDF xuất phạm vi đã lọc, gồm mã phiên và số liệu báo cáo. Trường thiếu dùng dấu gạch. Lịch sử nguồn là dữ liệu tổng hợp theo phiên.

## Lỗi, logout và quyền riêng tư

Camera mất/đóng băng/network lỗi→stale expiry/UNKNOWN; retry không tự cấp lại session. Workspace giữ DOM camera chung, không mở stream thứ hai. Pause/end/logout phải hoàn tất cleanup/queue hiện có; browser crash/durable sync vẫn cần fault testing thật.

Privacy mô tả xử lý và chuẩn bị checklist export/delete. Đăng xuất chốt phiên rồi yêu cầu máy chủ thu hồi token. Khi mạng lỗi, thiết bị vẫn đăng xuất và hiển thị rằng máy chủ chưa xác nhận thu hồi. Ngoại tuyến giữ nguyên yêu cầu xác nhận của máy chủ.
