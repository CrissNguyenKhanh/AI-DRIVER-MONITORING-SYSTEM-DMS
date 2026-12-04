# DMS V7 — Final quality report

28/11/2026, branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`. Worktree đã dirty trước phiên; không commit/push/reset/clean. V7 đã có source nâng cấp và QA local; **chưa hoàn tất nghiệm thu sản phẩm/accuracy/webcam thật**. Không đặt tỷ lệ hoàn thành hoặc tuyên bố chứng nhận an toàn.

## A. Tổng quan và phạm vi

Baseline trực tiếp: backend196 PASS/1 SKIP, frontend222 PASS. Kế thừa các bản sửa V6.3/V6.4 về PID/readiness, camera frozen frame, gaze warm-up/scheduler/sync, HUD/3D và auth/grants. V7 bổ sung product workspace, modes, fatigue evidence/alert lifecycle, reports, privacy controls, catalog VI/EN/KO/local speech và dependency hardening. Snapshot125 source/docs và package files riêng trong `.runtime/dms-v7/`; **46/46 protected files không đổi**, bao gồm `.env`, artifacts, ADAS và các module identity/auth được bảo vệ.

MySQL hiện **PASS** qua read-only preflight và health; lỗi2003 trong V6.2 là lịch sử, không phải trạng thái V7. App local cuối phiên: frontend5173/backend8000 HTTP200, vision anonymous401; Telegram/tích hợp ngoài tắt bằng environment tiến trình, không đổi `.env`.

## B. Trạng thái chức năng

| Chức năng | Mức bằng chứng hiện tại | Bằng chứng / phần chưa hoàn thiện |
|---|---|---|
| FaceMesh/camera/iris/468–478 | INTEGRATION TESTED + BROWSER MOCK VERIFIED | Graph JS/WASM thật tải và callbacks trên fake pattern; overlay geometry/freeze/reconnect tests. Mặt người thật/occlusion/ánh sáng chưa nghiệm thu |
| EAR/lim dim/nhắm lâu/PERCLOS | UNIT TESTED | Backend temporal/calibration/frame-gap regressions; fatigue evidence fresh source. Chưa đo recall/false alerts trên kính/ánh sáng/người thật |
| Yawning/MAR | UNIT TESTED | Duration/reset/cooldown fixtures; phân biệt nói/cười chưa accuracy validated |
| Head pose/distraction | UNIT TESTED | solvePnP/neutral/reprojection/sign/continuity fixtures. General head-away giữ riêng; chưa coi là gaze-to-road đã đánh giá |
| Phone YOLO visibility | INTEGRATION TESTED | ONNX thật24 forward; class/letterbox/NMS/contracts giữ V6.4. Chưa có box labels/recall/mAP hoặc ảnh false-positive người dùng từng phản ánh |
| L2CS arrow/calibration | INTEGRATION TESTED + BROWSER MOCK VERIFIED | Strict load/hash/forward thật, benchmark và overlay/reference tests. Dấu trên cơ thể/mirror qua webcam, angular error và reference quality chưa có ground truth |
| Phone-specific warning | BLOCKED live positive | Không có independently evaluated target adapter. UNKNOWN không ép thành CONFIRMED; phone visible/nhìn xuống không tạo audio/event. Positive fixture không chứng minh live positive |
| Hand classifier/HUD/pinch | INTEGRATION TESTED + BROWSER MOCK VERIFIED | Model thật vector63→HTTP200; input bool400; skeleton/pinch/hover/debounce/context tests. sklearn VERSION_MISMATCH1.6.1→1.7.2, chưa đo false actions |
| Composite head3D | BROWSER MOCK VERIFIED | Giữ procedural head có mắt/mũi/miệng/tai; WebGL pixel/context recovery/dispose/lazy load. Reduced-motion/low-resource; không dùng presentation để suy luận AI |
| Returning/enroll/replace/approval | BROWSER MOCK VERIFIED + UNIT TESTED | Giữ owner/admin/grant/expiry/replay/session binding và fallback. Không enroll/gửi Telegram/ghi biometric thật; FAR/FRR/PAD chưa đánh giá |
| Alerts/audio | UNIT TESTED + BROWSER MOCK VERIFIED | Evidence tiers/onset/ack/resolve/history RAM; giữ audio source gate cũ, volume/mute/local speech tests. Chưa nghe audio/voice thực trên thiết bị |
| Sessions/history/reports | BROWSER MOCK VERIFIED + UNIT TESTED | List/detail sở hữu, filters/actual counts/duration/CSV/print action và print CSS. Đủ9 loại aggregate; `high_risk` từ cockpit nay được backend chấp nhận thay vì HTTP400. GET/auth validation SELECT-only. Không có event timestamp/UNKNOWN coverage trong schema; native PDF pagination chưa thử |
| MySQL/startup | INTEGRATION TESTED read-only | Preflight/SELECT1/health và stop/start ownership thật PASS. Business DB writes/concurrency chưa thử |
| Workspace/modes/privacy/settings | BROWSER MOCK VERIFIED | Navigation giữ camera/session chung; Privacy ẩn pixels; Driving khóa phức tạp; low-resource tắt optional modules. Không cảm biến tốc độ xe thật |
| VI/EN/KO/local voice | IMPLEMENTED + UNIT/BROWSER TESTED | Catalog workspace mới, locale dates, optional local voice. Legacy engineering/enrollment copy chưa dịch hết, native voice availability chưa thử |
| Privacy requests/offline/fleet | IMPLEMENTED một phần / NOT IMPLEMENTED | Checklist yêu cầu dữ liệu và clear study RAM; chưa server deletion/retention workflow. Loaded assets có degraded operation; chưa cold-offline app/local attention/durable sync. Fleet mới không triển khai |

Không chức năng nào được gắn **REAL WEBCAM VERIFIED** hoặc **ACCURACY VALIDATED** trong phiên này.

## C. UI/UX và source đã sửa

`src/cockpit/CockpitView.jsx` giữ monitor DOM/video mounted khi mở các trang mới; `SmartDriverCockpit.jsx` bọc `ProductProvider`. `productPreferences.js` whitelist preferences; xác nhận đỗ xe chỉ RAM và reset khi rời monitor/chuyển mode. `v7.css` dark navy/cyan, focus/skip link/responsive/reduced motion/text scale/print styling. Reports có padding/scroll trong bảng sau visual review, không dồn cột.

Màn giám sát/tài xế/calibration giữ flow và các controls cũ; thêm Sessions, Analytics, Privacy, Settings, Diagnostics. `SessionReports.jsx` lazy load, auth list/detail, abort khi rời trang/driver đổi, retry/error/empty/filter. `sessionReport.js` bỏ free labels/identity/ảnh khỏi export; invalid calendar date/null counts không thành số0. Allowlist report đồng bộ đủ9 loại với backend; field lạ bị loại. Analytics chỉ aggregate có sẵn, không dựng safety score/timeline/coverage.

`EvidencePanel.jsx` dùng `alertEvidence.js`: signal allowlist, fresh FaceMesh + timestamp capture của response attention, không phụ thuộc phone socket để chứng minh mắt; tiers/dedup/ack/resolution và100 history RAM, hiển thị5 resolved gần nhất. Ack không mute/xóa nguồn. `audioAlerts.js`/`alertSpeech.js` chỉ local browser voice đúng ngôn ngữ, fallback beep, cooldown15s và cancellation theo source; mute/volume rõ ràng.

Ảnh đã tạo/xem, tất cả **mock API/MediaPipe hoặc fake pattern**, không chứng minh accuracy:

- `output/playwright/dms-completion/after-welcome-desktop.png`, `after-monitoring-desktop.png`.
- `gaze-hand-calibration-desktop.png`, `virtual-desktop.png`, `after-monitoring-mobile.png`, `phone-visible-gaze-unknown.png`.
- `v7-analytics-desktop.png`, `v7-analytics-korean.png`, `v7-privacy-desktop.png`, `v7-settings-mobile.png`, `v7-report-print-style.png`.

Artifacts private/ignored, không đưa mock telemetry FPS trong ảnh thành performance thật. Banner auth legacy vẫn ghi V6; cockpit chính ghi V7, auth module không sửa chỉ để đổi nhãn.

## D. Phone/Gaze root cause và AI inventory

Các nguyên nhân tách biệt: CPU latency/cold load có thể làm response quá750ms; latest phone response không luôn gần thời điểm gaze nên cần capture-history matching≤300ms (đã có từ V6.4); sáu reference/2D arrow-box intersection không chứng minh target3D. V7 giữ scheduler một inflight, no queue, warm-up chuẩn, bounded phone history, context/freshness guards và diagnostics requested/accepted/stale/sync. Không hạ threshold, không đổi model để có warning.

Study mở rộng **10 scenario**, thêm PHONE_POSITION_CHANGED. Consent/đỗ xe, pseudonym người/recording, scalar allowlist≤2Hz/1200mẫu/10phút thu trong RAM; Stop rồi export/blank observer labels. Có Clear study từ RAM, không xóa file đã tải. Scenario không phải truth; evaluator split người/recording, missing/leakage→BLOCKED, không auto promotion. Chi tiết [protocol](../audit/DMS-PHONE-STUDY-PROTOCOL.md).

| Artifact / framework | Purpose / input-output | Evidence V7 / accuracy / provenance |
|---|---|---|
| `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors`,95.773.960bytes, PyTorch ResNet50 | RGB face crop224→upstream Resize448/ImageNet→2heads90bins yaw/pitch/vector; confidence null | Hash/strict load + numerical comparison +48 timed forwards thật PASS. SHA256 `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`; Py-Feat revision `241076966f03b197773ce75d23adc60299473ccd`. No angular/target accuracy; Gaze360 upstream, không train local |
| `backend/driver_training/models/phone_yolo.onnx`,12.161.678bytes, ONNX Runtime | FloatRGB1×3×640×640, single class phone, output1×5×8400→visibility boxes |24forward patterns PASS; hash giữ nguyên `09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d`. Chưa independent mAP/recall; local train/eval provenance chưa đủ để certify |
| `backend/driver_training/models/hand_model.pkl`,209.427bytes, sklearn |63 wrist-relative/max-abs→map/music/no_sign/open/phonecall | Artifact thật load + Flask200 trên zero vector; invalid bool400. VERSION_MISMATCH train1.6.1/runtime1.7.2. Không suy accuracy từ probability/vector giả |
| `backend/driver_training/models/landmark_model.pkl`,6.449.221bytes, sklearn legacy | Legacy face landmark classifier | Artifact không đổi, không còn loop full-frame classifier trong cockpit; không reprobe inference V7, compatibility limit từ báo cáo cũ chưa benchmark |
| Browser MediaPipe FaceMesh0.4.1633559619 / Hands0.4.1675469240 | Face/iris/hand landmarks, shared camera pump | JS/WASM HTTP200 + callbacks thật trên blank fake pattern. Không accuracy/real face/hand validation; không train |

EAR/MAR/PERCLOS/head pose là geometric/temporal pipeline, không checkpoint học mới. Smoking tiếp tục fail-closed vì landmark experiment không chứng minh cigarette/smoke pixels. Code MIT L2CS và weights research conditions là hai phạm vi riêng; xem `backend/data/gaze/NOTICE.md`. Không tải/train/export ONNX/promote/phân phối lại weights trong V7.

## E. Kiểm thử đã thực thi

| Check | Kết quả cuối | Phạm vi |
|---|---|---|
| Backend full unittest | **201 PASS /1 SKIP**,202total,exit0 | In-process/mock/synthetic; gồm contract9 loại và route persistence `high_risk`; optional ByteTrack ngoài DMS skip |
| Frontend Node | **229 PASS**,exit0 | Freshness/sync/geometry/phone/gesture/report/privacy/catalog/audio và legacy contracts |
| Lint | **0 errors /2 warnings**,exit0 | Hooks cũ ở `User/khanhku.jsx:60`, `User/vippoint.jsx:22` |
| Production build `VITE_API_BASE=/` | **PASS**,exit0 | Optional Three chunk>500kB còn; không bỏ warning để làm đẹp kết quả |
| Full cockpit browser | **126 PASS /0 page errors /0 invalid WebGL ops** | Chrome headless, native fake camera/WebGL/audio graph; thêm detail/CSV đủ alert contract; MediaPipe/API/Socket.IO/GPS/map tiles mock |
| Production routes | **19 PASS** | Lazy auth-before-load/chunk failure bounded/manual recovery; API mock, camera không mở |
| Report print probe | **5 PASS** | Nút gọi print đúng một lần, print CSS giữ report/ẩn auth bar/actions/identity labels; không native print dialog/PDF pagination |
| Mobile settings probe | **2 PASS** | Trang Settings thực ở390px, không page overflow; API mock, không camera |
| Real graph probe | **10 PASS**,13CDN200,0failed requests/pageerrors | Pinned MediaPipe/WASM/WebGL thật, fake pattern640×480,0session/enrollment writes |
| Real model execution | **PASS** | L2CS/phone benchmark + hand Flask200/400, auth mock/synthetic, không DB |
| Runtime helpers | **19+5+1 PASS** | PID/path/start-time/readiness19, Python selection5, missing-dotenv negative preflight1 |
| Startup/MySQL/hash | **PASS** | CheckOnly/read-only, actual owned stop/start, main health200/frontend200/anonymous vision401, gaze CheckOnly hash; protected46/46 unchanged |
| Npm audit full | **0 vulnerabilities** | Sau scoped prod/dev lockfile fixes; registry tại thời điểm chạy. Python scanner chưa có, NOT TESTED |
| Webcam/audio nghe thật/identity/PAD/Telegram/business DB writes | **NOT VERIFIED** | Không dùng tài khoản/mặt/approval thật hoặc gửi tin trong unattended QA |
| Phone target live positive/accuracy | **BLOCKED** | Thiếu target adapter và ground truth đủ điều kiện |

Các lỗi trong quá trình sửa đều được xử lý/rerun: export `drowsinessEvidence` bị thiếu do sửa file có sẵn, fixture scenario9→10, selector calibration mơ hồ, CLI VM không hỗ trợ dynamic import để đọc download, thứ tự clear study trước download labels, catalog trùng key. Đối chiếu cuối phát hiện cockpit phát `high_risk` nhưng API từ chối và report bỏ `identity_lock/landmark_risk/other`; contract hai đầu cùng unit/route/browser regressions đã sửa. Lượt Chrome đầu sau sửa giữ preference của session trước và timeout; fixture nay xóa riêng preference test, session sạch đạt126PASS. Source cuối giữ lại export cũ và full regression PASS. Một lệnh build chạy nhầm repo root đã lỗi ENOENT; build frontend đúng cwd sau đó PASS. Không dùng lỗi harness làm kết luận model hỏng.

## F. Performance đã đo

Python3.11.9, torch2.14.0+cpu, ORT1.19.2, sklearn1.7.2, CPU Intel64 family6/model158,8 logical cores; gaze4threads/channels_last/FP32; GPU N/A. Không cài package Python mới.

| Phép đo cùng checkpoint/input | Median | p95 | Giới hạn |
|---|---|---|---|
| L2CS gốc24forwards |399,53ms|706,28ms|Sáu RGB patterns tổng hợp, không accuracy/camera |
| L2CS Conv–BN folded24forwards |328,53ms|491,51ms|Tối ưu in-memory đã có từ V6.4, strict load trước folding; không đổi artifact |
| Phone ONNX24forwards |142,58ms|231,74ms|Pattern không có phone label/box ground truth |

Sáu numerical comparisons: max logit delta4,24385e-5, angle0,00234985°, vector component3,94876e-5, PASS. Lượt benchmark độc lập khác baseline/fused median439,79/359,88ms,p95604,07/493,28ms; biến động do tải CPU. Không lấy lượt nhanh nhất thành cam kết runtime.

In-process resource sampler: peakRSS747,2MiB, process CPU52,16s / wall36,57s. **Gồm hai bản model để đối chiếu, imports và ONNX**, không RAM single-model hoặc CPU% toàn hệ thống. Phép đo parent venv launcher3,5MB/0CPU ban đầu không hợp lệ, đã loại và đo lại đúng process. Real Hands graph snapshot17,7callbacks/s trên blank fake camera; không FPS hands người thật hay full pipeline. Preview FPS/end-to-end warning delay/stale rate/CPU contention trên webcam thật **NOT VERIFIED**. Bật L2CS không bảo đảm accepted rate đạt setting; low-resource là tùy chọn chủ động.

## G. Security và privacy

[Scoped security review](DMS-V7-SECURITY-REVIEW.md): bảo toàn auth/role/grants/REST/socket/ownership, GET không DDL, safe export/consent/bounds, pinned model. Npm audit production5→0 và full dev15→0 sau cập nhật có dry-run, không force/lifecycle scripts. Không gọi đây là security-complete: bearer localStorage, CDN integrity/CSP/deployment controls, auth quotas, retention/data-rights và Python supply chain còn cần đánh giá. Checklist yêu cầu dữ liệu không phải xóa/export server đã hoàn tất. Không compliance/safety certification.

## H. Blockers và ưu tiên tiếp

1. **P0 live acceptance/data:** chạy webcam protocol theo người/phiên/ánh sáng, kiểm tra signs/mirror/camera/false positives trước training. Đo accepted/stale/latency/CPU và audio thật.
2. **P0 phone target:** nhãn observer độc lập cho10scenario, đăng ký tiêu chí/holdout/release record, implement/evaluate candidate adapter riêng rồi mới nối warning. Giữ UNKNOWN tới lúc đó.
3. **P0 core accuracy/compatibility:** đánh giá mắt/ngáp/head/hands/identity; cô lập sklearn1.6.1 candidate environment để so1.7.2 trước quyết định retrain/migrate; không đổi artifact production.
4. **P1 product completeness:** native review VI/EN/KO legacy copy, privacy request/retention và event schema có version trên DB demo để có timeline/coverage thật; chưa chạy migration production.
5. **P1 hardening/offline:** auth/CDN/CSP/dependency review, local assets/attention/queue có consent, profile/bundle sau đo thực tế; fleet/mobile sau core.

## I. How to run — Windows PowerShell

```powershell
Set-Location D:\mirofish\dms-master-v3
$py='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly -NoExternalIntegrations -PythonPath $py
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -PythonPath $py
# Mở https://127.0.0.1:5173/test3, dùng tài khoản hiện có, Ignition ON.
# Dừng có kiểm tra ownership:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

Không cần chạy Start lần nữa nếu dịch vụ đang chạy. `-NoExternalIntegrations` tắt Telegram trong process, không sửa secrets; muốn test approval ngoài phải chủ động chọn phiên integration hợp lệ. MySQL hiện dùng dịch vụ local hiện có; nếu lỗi2003 trở lại, kiểm tra service/port/config trước, không tự đổi credentials. [Test commands + webcam guide](../product/DMS-V7-TEST-PLAN.md).

## J. HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- **Branch/state:** branch/HEAD ở đầu báo cáo; dirty từ trước, không reset/commit/push. Snapshot125+package backup, protected46hashes tại private `.runtime/dms-v7`.
- **Architecture:** một browser camera/shared FaceMesh+Hands pump→refs/canvas; backend attention; phone ONNX socket; face-crop async L2CS với bounded scheduler/history sync; ProductProvider preferences/workspace; backend-owned auth/identity/grants/session và read-only report pages. Không ADAS/vehicle actuation mới.
- **Working evidence:** full201backend+229frontend;126cockpit+19routes+5print+2mobile mocks;10real graph fake pattern; actual gaze/phone/hand weights chạy synthetic; startup/MySQL read-only thật PASS. Webcam/accuracy chưa verified.
- **Confirmed limitations:** phone target adapter không tồn tại/evaluated→UNKNOWN; hand sklearn mismatch1.6.1/1.7.2; legacy localization, no persisted event timeline/coverage/retention/data-delete workflow, no cold-offline local attention. Three chunk warning/two legacy hook warnings còn.
- **Security:** npm full0advisory; không suy Python/deployment/PAD an toàn. Giữ bearer/auth/grants compatibility, xem scoped review trước hardening.
- **Relevant files:** `backend/data/api/api.py` đổi3functions history/auth (`_authenticate_request`,`driving_sessions_list`,`driving_session_detail`) và thêm `high_risk` vào allowlist alert; `backend/tests/test_dms_v7.py`; `src/cockpit/{CockpitView,ProductProvider,SessionReports,EvidencePanel,V7Workspace}.jsx`, `productPreferences.js`,`productMessages.js`,`sessionReport.js`,`v7.css`; `src/dms/{alertEvidence,audioAlerts,alertSpeech,attentionTransport,phoneStudy}.js`; `src/testdata/thucmuctest.jsx`; tests `productV7`,`alertEvidence`,`phoneStudy`, `e2e/cockpit.completion.smoke.js`; evaluator scenario extension `scripts/Evaluate-DmsPhoneStudy.py`.
- **First step:** chạy read-only preflight, mở cockpit khi xe đỗ, kiểm tra reason/requested/accepted/stale/sync và arrow signs, làm manual labels theo protocol. Không audit lại cả repo, không train/hạ freshness để làm đẹp demo. Top5 ở mụcH, backlog ở [Roadmap](../product/DMS-V7-ROADMAP.md).
- **Skills actually applied:** project safe-refactor/ML-evaluation/regression/vision-debug, installed React best practices, Playwright CLI, security-best-practices; không cài skills/HF/model/dependencies Python. Npm chỉ cập nhật các fixes nêu trên.

Các tài liệu đi kèm: [Master checkpoint](DMS-V7-MASTER-PROGRESS.md), [Requirements](../product/DMS-V7-PRODUCT-REQUIREMENTS.md), [User flows](../product/DMS-V7-USER-FLOWS.md), [Test plan](../product/DMS-V7-TEST-PLAN.md), [Roadmap](../product/DMS-V7-ROADMAP.md). Không có Telegram message, biometric enrollment, database migration/business write thật, training/promotion, xóa dữ liệu hay commit/push trong QA V7.
