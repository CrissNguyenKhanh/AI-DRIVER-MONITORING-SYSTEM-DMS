# DMS V7 — Product requirements

28/11/2026. Prototype nghiên cứu/demo; không chứng nhận an toàn ô tô, PAD, GDPR hay khả năng điều khiển phương tiện thật. Kết quả thực thi ở [quality report](../reviews/DMS-V7-FINAL-QUALITY-REPORT.md).

## Người dùng và phạm vi

Personal driver cần vào phiên nhanh, hiểu cảnh báo và quản lý dữ liệu. Owner/admin phê duyệt enrollment/thay mặt theo quyền hiện có. Researcher dùng diagnostics/calibration/study khi xe đỗ. Fleet là future scope, không có role/tenant mới.

| ID / ưu tiên | Yêu cầu và acceptance | Evidence / giới hạn |
|---|---|---|
| P0-01 | Một camera; không suy luận ảnh đóng băng; mất nguồn→UNKNOWN; reconnect không giữ quyền phiên cũ | Unit + browser synthetic; webcam thật chưa nghiệm thu |
| P0-02 | Giữ EAR/PERCLOS/yawn/head pose; fatigue evidence giải thích nguồn, không score tự đặt | Backend temporal regressions + freshness tests; kính/ánh sáng cần bộ nhãn thật |
| P0-03 | Phone visible không tạo phone audio/event; target phải independently evaluated, đồng bộ≤300ms và mới≤750ms | Negative browser/tests PASS; live positive BLOCKED vì thiếu target adapter |
| P0-04 | Returning driver: ON→recognition→server grant/session; unknown không enroll/owner tự động | Browser/auth/grants fixtures; live identity/PAD chưa đánh giá |
| P0-05 | Giữ composite head3D, all overlays, HUD/pinch/app demo; hand control chỉ Demo + xác nhận đứng yên mới + session | Browser WebGL/canvas/gesture tests; không phần cứng xe |
| P0-06 | Privacy ẩn pixels nhưng giữ pipeline; Driving giảm tương tác; low-resource tắt optional modules | Browser shared stream/no extra session checks |
| P0-07 | Alert tiers/reason/source/onset/resolve/ack; ack không xóa bằng chứng; mute rõ ràng | Evidence manager RAM + audio source pipeline, tests; không audio nghe thật |
| P1-01 | Sessions/detail/filter/tổng đếm/CSV/print-to-PDF theo ownership; không dữ liệu giả | SELECT-only GET tests + browser export; DB không có event timeline/coverage |
| P1-02 | VI/EN/KO catalog, local voice fallback beep, volume/mute, keyboard/reduced motion/text size | Workspace mới implemented; legacy copy và native voice availability còn hạn chế |
| P1-03 | Privacy processing/retention minh bạch, opt-in scalar study, clear RAM, yêu cầu dữ liệu có hướng dẫn | Không có server deletion/export toàn bộ hoặc retention job đã kiểm chứng |
| P1-04 | Diagnostics scalar allowlist; model/freshness/latency/accepted/stale state | Không chứa ảnh/landmarks/auth/driver/session identifiers trong diagnostic export |
| P2-01 | Offline core khi assets đã tải; không giả quyền hay kết quả backend lúc offline | Degraded semantics; chưa có offline-first cold start/service worker |

## Invariants và dữ liệu

- Cùng camera/frame/context cho overlays. Head3D là presentation, không cung cấp bằng chứng cho AI.
- Freshness/sync là guard hiện có, không nới gate để tăng tỷ lệ mũi tên. Confidence L2CS luôn null vì chưa được hiệu chuẩn.
- Phone study scenario là nhiệm vụ, nhãn ROAD/PHONE/OTHER/UNKNOWN do quan sát độc lập; token người dùng nghiên cứu nhất quán giữa phiên để chặn leakage. Không thu ảnh/video tự động.
- Preferences local chỉ whitelist tùy chọn, không telemetry/biometric. Auth legacy vẫn bearer localStorage; không gọi đó là privacy-complete.
- Database hiện có aggregate counts. Không migration production; chưa có coverage/timestamp từng event thì không dựng timeline hoặc safety score.

## Chỉ số và release

Phải báo accepted/request Hz, stale rate, inference/HTTP p50/p95, UNKNOWN coverage, false warnings theo thời gian, target precision/recall theo người/phiên và onset/release delay. Ngưỡng release phải đăng ký trước trên holdout; V7 chưa có dữ liệu để chốt tiêu chí accuracy định lượng. Unit/E2E PASS chỉ cấp trạng thái TESTED WITH MOCKS; REAL WEBCAM VERIFIED/ACCURACY VALIDATED đòi bằng chứng riêng.

Không tự động promote checkpoint/target adapter, ghi enrollment, gọi Telegram hay điều khiển xe trong QA.
