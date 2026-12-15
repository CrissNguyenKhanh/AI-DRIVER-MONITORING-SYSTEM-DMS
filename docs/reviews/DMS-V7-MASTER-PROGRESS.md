# DMS V7 — Master progress

28/11/2026, tiếp nối sau khi phiên trước dừng ở probe frontend. Frontend `https://127.0.0.1:5173/` HTTP 200, backend `/health` HTTP 200 với MySQL available, vision chưa đăng nhập HTTP 401. Lần curl 000 trước đó là lỗi chứng chỉ của công cụ, không phải process thoát. Chrome phiên vẫn ghi nhãn V6; đã đổi đúng chữ hiển thị thành V7 trên thanh phiên và màn đăng nhập, không đổi luồng auth. Cài đặt/quyền riêng tư tách nhóm điều khiển; chẩn đoán tô UNKNOWN khác màu số đo và hiện trạng thái database/phone/hand/landmark từ health thật. Không train, không migration, không commit.

28/11/2026. Branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`, dirty từ trước, không reset/commit/push. Đây là checkpoint thực thi, không tuyên bố hoàn tất accuracy/webcam.

## M0 — Baseline & recovery: PASS

- Đã đọc yêu cầu V7 đính kèm, AGENTS, checkpoint V6.4 và kiểm tra worktrees. Snapshot125source/docs tại `.runtime/dms-v7/before`, protected46/46 khớp; không chạm secrets/model/ADAS/enrollment.
- Baseline backend196PASS/1SKIP,frontend222PASS; Python3.11.9 selected venv, không dùng Python3.10 trên PATH.
- Skills hiện có: project safe-refactor/ML-evaluation/regression/vision-debug, React best practices, Playwright CLI, security-best-practices. Không cài thêm.

## M1 — Database & startup: PASS read-only

`Start-DmsDevelopment.ps1 -CheckOnly -NoExternalIntegrations -PythonPath <venv3.11.9>` PASS; MySQL read-only PASS. Lỗi2003 là lịch sử. PID/readiness helper V6.3 đã có, không viết lại hoặc thay host/password. Runtime health kiểm cuối phiên.

## M2/M3 — Core evidence và Phone/Gaze

- Thêm `fatigueEvidence`/`AlertEvidenceManager`, có timestamp nguồn, freshness750ms, signal allowlist, severity, acknowledge không xóa nguồn, resolve/history100 mục RAM. Giữ nguyên API `drowsinessEvidence` và thresholds cũ; không dựng fatigue score.
- Study có10 điều kiện, thêm phone đổi vị trí; scalar có consent/đỗ xe, không ảnh/video/landmarks/driver ID, tối đa1200mẫu/10phút. Có nút xóa study khỏi RAM. Evaluator vẫn yêu cầu nhãn độc lập và split theo người/recording.
- L2CS benchmark thật: FP32 gốc/fused trên24crop tổng hợp, median399,53/328,53ms, p95706,28/491,51ms; sai khác góc tối đa0,00235°. Phone median142,58/p95231,74ms. Không đo accuracy hoặc FPS toàn DMS; không đổi checkpoint.
- Phone target runtime vẫn UNKNOWN: không có evaluated target predictor/ground truth mới. General distraction từ head pose giữ đường riêng; không coi đó là gaze-to-road đã được đánh giá.

## M4–M8 — Product seams đã triển khai

- V7 workspace: giám sát/tài xế/calibration/sessions/analytics/privacy/settings/diagnostics; giữ monitor DOM/camera chung khi chuyển trang. Identity/enrollment/grants/3D/FaceMesh/gaze/phone/hand HUD được giữ.
- Driving/Demo/Privacy; hand menu chỉ Demo với xác nhận đứng yên mới, không lưu xác nhận này. Privacy chỉ ẩn pixels. Low-resource tắt L2CS/Hands/3D tùy chọn, giữ FaceMesh/attention. Reduced motion/text size/volume/mute/preferences allowlist.
- VI/EN/KO cho workspace mới và optional speech bằng local browser voice; legacy enrollment/cockpit engineering copy còn một phần ngôn ngữ nguồn. Không tuyên bố localization toàn bộ.
- Reports dùng endpoint driver-bound hiện có, detail/filter/CSV/print-to-PDF và tổng đếm thật. Contract hai đầu giữ đủ9 loại (`drowsy/yawning/distraction/phone/smoking/high_risk/identity_lock/landmark_risk/other`); đã sửa backend từng từ chối `high_risk` do cockpit phát ra. Không dựng event timeline/coverage/safety score từ DB chỉ có aggregates. GET history/auth validation bỏ DDL; kiểm tra SELECT-only và cross-driver403.
- Scoped security: cập nhật dependencies bị advisory sau dry-run, `--ignore-scripts`, không force/major migration. Npm production audit5→0, sau đó full dev15→0. Auth/owner/grants không bị bỏ qua. Bearer localStorage/CDN integrity/retention vẫn cần hardening trước public deployment.

## M9 — Automated/local QA chốt; manual/accuracy còn thiếu

Backend201PASS/1SKIP (202total), frontend229PASS, lint0errors/2warnings cũ, buildPASS. Cockpit cuối **126PASS/0pageerrors/0invalidGL**, production routes19PASS; print button/privacy CSS5PASS và mobile settings riêng2PASS. Real MediaPipe/WASM10PASS trên camera giả640×480,13CDN200. Runtime19/Python selector5/negativepreflight1PASS. MySQLread-onlyPASS, frontend/backend200, visionanonymous401; owned stop/start thật PASS, app cuối chạy NoExternalIntegrations trên5173/8000. Npm full audit0; Python scanner NOT TESTED. Protected46/46 giữ nguyên; API V7 đổi3functions history/auth và allowlist alert `high_risk`.

Hand artifact thật Flask200 trên vector63 và invalid bool400, nhưng sklearn **train1.6.1/runtime1.7.2 VERSION_MISMATCH**; inference không chứng minh accuracy. Chưa có target adapter evaluated nên phone positive live vẫn BLOCKED, mọi accuracy/webcam thật NOT VERIFIED.

Files chính: `backend/data/api/api.py`, `backend/tests/test_dms_v7.py`; `src/cockpit/{CockpitView,ProductProvider,SessionReports,EvidencePanel,V7Workspace}.jsx`, `productPreferences.js`, `productMessages.js`, `sessionReport.js`, `v7.css`; `src/dms/{alertEvidence,audioAlerts,alertSpeech,attentionTransport,phoneStudy}.js`; `src/testdata/thucmuctest.jsx`; tests `productV7`, `alertEvidence`, `phoneStudy`, `e2e/cockpit.completion.smoke.js`.

Đã tạo đủ6deliverables yêu cầu + scoped security review; [final quality report](DMS-V7-FINAL-QUALITY-REPORT.md) chứa inventory, benchmark, screenshots, blockers và HANDOFF. Ảnh đã xem ở `output/playwright/dms-completion` gồm monitor/analytics/privacy/mobile/print, đều fake camera/mock. Bước tiếp theo chính xác: mở `/test3`, tài khoản hợp lệ, Ignition ON, làm manual webcam guide trong `docs/product/DMS-V7-TEST-PLAN.md`; không audit lại toàn repo hoặc train lại thiếu dữ liệu. Chỉ sửa lỗi tái hiện từ reason/freshness/labels, giữ target UNKNOWN tới independent evaluation.

Giới hạn được giữ: chưa có webcam thật/target labels mới; không training/promotion, Telegram message, database production write/migration hay thao tác xe thật.
