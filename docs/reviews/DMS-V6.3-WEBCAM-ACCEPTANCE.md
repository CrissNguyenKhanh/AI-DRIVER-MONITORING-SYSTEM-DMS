# DMS V6.3 — Webcam acceptance và ground truth

Trạng thái: **chưa thực hiện trên webcam thật**. Chỉ thử khi ngồi yên, không lái xe. Không enroll/thay mặt hoặc gửi Telegram nếu chưa có quyền và sự đồng ý riêng.

## Thực hiện

1. Bật XAMPP MySQL đã có; chạy `scripts/Start-DmsDevelopment.ps1 -CheckOnly`, rồi start dự án. Kiểm tra `/health`: DB available; mở `https://127.0.0.1:5173/test3`, dùng tài khoản và workflow phê duyệt chuẩn.
2. Bật camera, chờ FaceMesh và baseline mắt; returning driver vào session sau server verify. Không tự enroll lại. Kiểm tra cả 468/478 mặt, năm overlay modes và mirror/resize.
3. Mở Demo Validation. Bật ghi telemetry chỉ khi muốn; chọn tình huống ground-truth đúng lúc bắt đầu hành động. Stop/export theo nút chủ động; file không có ảnh, landmarks, embeddings, tokens, driver/session ID. Góc gaze/pose là lựa chọn riêng, mặc định không xuất.
4. Mỗi tình huống làm3–5lần, nghỉ giữa các lần; ghi đủ start/end và đánh giá độc lập video chỉ khi có consent. Không gửi mẫu biometric hoặc cấu hình thật vào báo cáo công khai.

| Tình huống | Kết quả cần đối chiếu |
|---|---|
| Nhìn thẳng20s | Face/eye trạng thái hợp lệ; không tự suy an toàn khi model thiếu |
| Chớp mắt thường | Có blink, không thành prolonged closure |
| Nhắm mắt3–4s | Closed duration tăng, cảnh báo khi đạt ngưỡng code và dữ liệu liên tục |
| Lim dim5–6s | PARTIAL và sustained-partial signal; không chỉnh threshold chỉ để tăng warning |
| Ngáp dài / nói / cười | MAR/duration/cooldown đúng; ghi false positives vì geometry chưa phân biệt ngữ nghĩa hoàn toàn |
| Quay đầu / mất mặt / freeze camera | Pose đúng dấu; không giữ metrics/vector/audio cũ khi source stale |
| Phone có nhưng nhìn đường | Chỉ visibility, không phone audio/history |
| Nhìn xuống không phone / nhiều phone | Không phone-specific warning |
| Nhìn phone | Target vẫn UNKNOWN khi adapter chưa được đánh giá; không ép confirmed |
| 0/1/2 tay, trái/phải | 21/42 điểm, skeleton đúng mirror; hai tay không action |
| open/no_sign/map/music/phonecall | Mapping UI demo, một action khi giữ gesture đủ debounce; loss/lowconfidence/reconnect không action cũ |
| Audio test / cảnh báo | Context running không chứng minh người dùng nghe được; nghe và ghi nhận thủ công |
| Pause/end/logout/returning/reconnect | Session ownership/reset đúng, returning không enroll lại |
| Enrollment/replace/Telegram approve/reject/expire | Chỉ trên DB demo và khi người dùng chủ động cho phép; hồ sơ cũ giữ nếu thất bại |

## Protocol `dms-phone-target-v1`

Một webcam monocular + yaw/pitch + 2D phone box không đủ chứng minh điểm nhìn3D. Calibration reference/arrow intersection không phải ground truth hoặc confidence. Adapter runtime chưa có predictor được promotion nên luôn unavailable.

- Thu mẫu theo người/phiên/camera với consent; tối thiểu5 người,2 phiên/người; nhiều vị trí phone, kính/ánh sáng và quay đầu/mắt nhìn khác hướng. Subject/session dùng mã giả riêng, không đưa vào telemetry export mặc định.
- Gán nhãn độc lập `PHONE_TARGET`, `ROAD_TARGET`, `OTHER`, `UNCERTAIN`; nhãn uncertain không dùng làm negative thuận tiện. Tách người/phiên của train/calibration và holdout; không random split các frame cùng video.
- Negative bắt buộc: phone visible nhìn đường, down không phone, phone cạnh camera, nhiều phone, mắt nhắm, lost face, frame gaps, đổi camera/session. Positive phải có người quan sát/thiết bị ground-truth phù hợp xác nhận nhìn phone, không gán nhãn từ chính L2CS.
- Chốt tiêu chí trước khi xem holdout. Đề xuất tiêu chí demo nghiên cứu: precision≥0,95, recall≥0,80, false warnings≤0,1/phút, ít nhất50 positive/50 negative trials và confidence intervals. Các số này là mục tiêu đánh giá, chưa là kết quả hoặc tiêu chuẩn an toàn xe.
- Đánh giá cả target prediction và event2,5s, release/cooldown; báo precision/recall, missed events, false warnings/min, median/p95 latency và stale rejection. Runtime gate chỉ dùng probability thực từ predictor đã đánh giá; không biến angular distance thành confidence giả.
- Người phát triển review artifact, license, dataset/protocol/version, independent metrics và camera-domain trước promotion record trong source. Không có UI/API/storage toggle tự xác nhận qualified adapter. Synthetic fixtures chỉ kiểm tra logic gate.

## Evidence và telemetry

Đếm trial/event, không lấy frame count làm số người độc lập. Dùng CSV annotation `sample_index,expected_warning` (0/1) cho file telemetry, không suy nhãn từ predicted state. `scripts/Evaluate-DmsAcceptance.py` tính các metric khi có annotation thật; chưa có dữ liệu thì ghi NOT AVAILABLE. Angular error chỉ tính khi có góc gaze ground-truth đã hiệu chuẩn cùng hệ tọa độ; script hiện không bịa góc thật từ nhãn hướng.

Các test mock chỉ đạt AUTOMATED TESTED/BROWSER VERIFIED (mock); chưa đạt REAL WEBCAM VERIFIED hoặc ACCURACY VALIDATED.

## Phiên và tích hợp bên ngoài — chỉ do người dùng chủ động thử

1. Returning driver: đăng nhập tài khoản demo đã có profile, bật camera → chờ verify → một session. OFF/ON và reload phải dùng lại profile, không tự gửi enrollment mới. Đổi camera/mất track phải bỏ quyền session cũ và xác minh lại.
2. Enrollment mới: dùng một tài khoản demo riêng đã được quản trị viên cấp quyền và DB demo được phép ghi; bật camera → Đăng ký tài xế → chờ approve. Trước approve không có commit/session. Sau approve chỉ commit một lần. Reject/cancel/expire phải giữ profile cũ, không cấp session. Không thử trên hồ sơ thật chỉ để lấy screenshot.
3. Thay mặt: yêu cầu mới có purpose replace và approval riêng; kiểm tra reject/expire không đổi profile. Chỉ kiểm tra positive khi người quản lý DB đồng ý ghi đè hồ sơ demo và đã chuẩn bị bản sao lưu.
4. Telegram: khởi động bình thường để cho phép tích hợp (không dùng `-NoExternalIntegrations`), người dùng tự tạo request và approve/reject; ca expire chỉ đợi hết hạn server. Đối chiếu đúng request/driver/purpose, approval không được dùng lại. Không gửi token, mã bind hoặc ảnh mặt vào báo cáo.
5. History/audio: trong session demo, thử mắt nhắm và ngáp; nghe trực tiếp sau nút Bật/thử âm thanh, kiểm tra event không nhân đôi khi reconnect và count thuộc đúng session. Kết thúc session rồi logout; không còn âm thanh, camera hay quyền ghi vào session cũ. Việc ghi history thật chưa được thực hiện trong automated test.

CSV phải do người quan sát gán nhãn độc lập. Evaluator chỉ dùng khoảng thời gian giữa các mẫu được gán nhãn liên tiếp (không tính đoạn thiếu nhãn vào thời gian quan sát); rate trả null nếu không đủ thời gian liên tục. Đây là metric theo mẫu, chưa thay thế đánh giá theo trial/người hoặc ground truth góc gaze.
