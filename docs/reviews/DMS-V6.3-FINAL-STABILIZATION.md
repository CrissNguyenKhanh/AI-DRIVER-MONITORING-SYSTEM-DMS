# DMS V6.3 — Final Stabilization

Chốt kiểm chứng ngày 26/11/2026. Workspace `D:\mirofish\dms-master-v3`; branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`. Worktree đã dirty từ trước; không reset/commit/push.

**Bổ sung sau khi người dùng giải phóng ổC:** thêm probe graph MediaPipe thật,10checksPASS/0pageerrors/0failedRequests,13CDNresponsesHTTP200 trên Chromium fake camera640x480. Auth/API/Socket.IO vẫn mock; không có mặt/tay thật, không accuracy. Browser đã tải runtime assets theo URL pin hiện hữu (gồm WASM/data/TFLite của graph), không tải thêm checkpoint L2CS hoặc đổi model files trong repo. Xem [bổ sung kiểm chứng](DMS-V6.3-CONTINUATION-VALIDATION.md).

## 1. Executive Summary

**Follow-up27/11:** đã sửa báo process thoát giả do mixed `/`/`\` trong PATH venv; ownership checks nay canonical hóa full paths, vẫn giữ PID/start-time/exe validation.17PSchecks và hai actual PATH/venv lifecycle cycles PASS. Ứng dụng đã dừng sau test để người dùng start bình thường; các ghi chú “đang chạy” bên dưới là lịch sử. Xem [startup path fix](DMS-V6.3-STARTUP-PATH-FIX.md).

**Bổ sung startup trên môi trường người dùng:** venv3.11.9 thiếu dotenv, đã cài đúng python-dotenv1.2.4 và safetensors0.8.0, thêm preflight/interpreter selection và stop không hỏi Y/N sau ownership check. Backend179PASS/1SKIP và lifecycle2cyclesPASS trên chính3.11.9. Xem [startup repair](DMS-V6.3-STARTUP-REPAIR.md); ghi nhận “không install” ở lượt chốt gốc không áp dụng cho hai dependency bổ sung này.

**Runtime mới nhất sau continuation:** MySQL3306/backend8000/frontend5173 đang chạy; backend health DBavailable và `/test3` HTTP200. Giữ ứng dụng cho người dùng thử webcam với `-NoExternalIntegrations`; probe browser/port5179 đã đóng. Phần cleanup cuối báo cáo gốc là trạng thái lượt chốt trước.

Đã triển khai stabilization và hoàn tất automated/local integration trong phạm vi môi trường cho phép. MySQL hiện PASS; lỗi2003 của V6.2 không tái hiện khi XAMPP đang chạy. Đã sửa stale PID/startup readiness, stale attention, health recovery, warm-up/performance gaze, audio lifecycle và debug overlay che controls. Có target adapter thay thế được và bộ manual acceptance/export an toàn.

**Chưa chứng minh một demo end-to-end trên webcam thật.** Accuracy, loa thật, live enrollment/Telegram/history và gaze-to-phone target còn thiếu bằng chứng. Không gán phần trăm hoàn thành hoặc tuyên bố an toàn xe thật.

| Milestone | Mức bằng chứng hiện tại |
|---|---|
| M0 bảo toàn | Snapshot `.runtime/dms-v6.3/before`; baseline backend172PASS/1SKIP, frontend180PASS; protected31/31 không đổi cuối phiên |
| M1 DB/startup | IMPLEMENTED + LOCAL INTEGRATION: SELECT1/preflight và hai chu kỳ start/health/stop PASS |
| M2 core camera/AI | AUTOMATED TESTED + BROWSER VERIFIED với mock; watchdog mới có regression; webcam NOT VERIFIED |
| M3 gaze | IMPLEMENTED + weights thật warm-up/12 route probes PASS trên crop tổng hợp; accuracy/webcam NOT VERIFIED |
| M4 hands/phone | AUTOMATED/BROWSER mock PASS; hand/phone artifact thật infer PASS; qualified phone target chưa có |
| M5 identity/enrollment | Regression và browser mock PASS; không đổi quyền/grants/biometric; live writes NOT VERIFIED |
| M6 cockpit/audio | IMPLEMENTED + AUTOMATED/BROWSER mock; autoplay/lifecycle có test, loa thật NOT VERIFIED |
| M7 validation | Backend179PASS/1SKIP, frontend189PASS, browser54checksPASS; lint/build/preflight PASS; manual checklist đã có |

## 2. Actual current architecture

- `SmartDriverCockpit → DriverMonitorDMS` (`src/testdata/thucmuctest.jsx`) sở hữu một browser camera/frame pump, một FaceMesh và một Hands graph; refs/canvas nhận cùng transform contain/cover/mirror/resize. Không thêm camera hoặc graph mặt liên tục thứ hai.
- FaceMesh → compact `/api/dms/attention` → `AttentionAnalyzer`, `EyeStateTracker`, `TimestampPerclos`, `YawnTracker`, `HeadPoseEstimator/Tracker`; frontend watchdog loại dữ liệu quá750ms ngay cả khi frame pump dừng.
- Phone frame → ONNX visibility/boxes; không tự thành distraction. Hands →63features wrist-relative/max-abs → REST sklearn classifier → controller debounce/cooldown/epoch → ứng dụng demo.
- L2CS: authenticated `/api/gaze/prepare` warm-up một lần → crop mặt mới → một request `/api/gaze/estimate` đang chạy → hash-pinned safetensors/PyTorch → vector camera → arrow/calibration/fusion. Không queue ảnh cũ, confidence luôn null.
- Auth tài khoản, identity match, enrollment/replace approval, one-use grant và driving session là các state riêng. Inference không cấp quyền. Alert outbox/idempotency/session ownership giữ nguyên; history server là số đã xác nhận.
- `AudioAlertController` sở hữu context/timer; `ValidationPanel` thu scalar opt-in trong RAM. Backend health/DB và Socket.IO hiển thị riêng.

## 3. Những lỗi đã xác nhận

| Lỗi | Bằng chứng và vị trí |
|---|---|
| PID metadata cũ chặn start dù process/listener đã mất | `.runtime/dev-processes.json` đầu phiên còn PID cũ, không có8000/5173; `scripts/Start-DmsDevelopment.ps1` cũ chặn chỉ theo file tồn tại |
| Launcher chưa xác nhận backend ready trước frontend | Review source đầu phiên; hiện lifecycle thật và `/health` có kiểm tra service/DB |
| DB error gây PowerShell abort trước summary, diagnostic khó đọc | V6.2 logs + đường stderr của probe cũ; đổi JSON sanitized thay raw exception |
| Attention cache có thể giữ NORMAL/DROWSY khi FaceMesh freeze hoặc request chậm | `attentionTransport.js` trước sửa không có expiry độc lập; `tests/attentionStale.test.js` tái hiện bằng clock/request giả |
| Response no-face có thể khôi phục behavioral state không hợp lệ | Regression transport; giờ no-face không được publish DROWSY từ response |
| Cold/busy L2CS quá gate750ms | Benchmark thật: nhiều lượt1thread vượt750ms; xem §9, không suy chỉ từ build |
| Debug bar che System Health/controls | Screenshot browser V6.3 trước sửa; `AiDiagnostics.jsx` fixed/z-index9000 |

Không xác nhận lại các lỗi lim dim/ngáp/head pose bằng người thật trong phiên này. Không gán mọi false negative lịch sử cho model hỏng.

## 4. Root cause

PID file được xem như bằng chứng process sống; startup chưa chờ readiness. Transport gắn expiry vào vòng gửi frame nên khi vòng này dừng, state cũ không tự hết hạn. Gaze cold load/CPU1thread chiếm ngân sách tuổi frame trước khi trả kết quả; tốc độ phụ thuộc tải máy. Debug fixed-position được tái sử dụng trong flex cockpit gây che controls.

Lỗi DB2003 lịch sử **chưa có root cause xác định**: phiên này phát hiện XAMPP đã chạy sẵn và read-only kết nối được. Không có bằng chứng credentials sai hoặc DB hỏng; không sửa cấu hình để đoán.

## 5. Những lỗi đã sửa và cơ chế bảo vệ

- `scripts/DmsRuntime.ps1::{Get-DmsOwnedProcess,Read-DmsPidEntries,Archive-DmsPidFile,Wait-DmsReady}`: xác minh PID/start-time/executable và service allowlist; archive metadata trong `.runtime`, không kill process khác; backend health ready trước frontend, strict ports và cleanup process đã tạo khi lỗi.
- `Probe-DmsDatabase.py`: SELECT1 duy nhất, JSON class/numeric code, không raw connection error/secrets. `/health` có `service=dms`; DB unavailable503. `app.py` đọc adjacent `.env`, ưu tiên process environment; launcher bind loopback. `python-dotenv` đã có, chỉ bổ sung khai báo requirements.
- `-NoExternalIntegrations` chặn `_telegram_call` và Telegram receiver trong process test. Không đổi `.env`; normal workflow giữ nguyên.
- `attentionTransport.js`: watchdog≤250ms, maxAge750ms, dispose clear timer; freeze/in-flight quá hạn thành UNKNOWN, no-face response không khôi phục cảnh báo cũ.
- `GazeEstimationService.prepare/_prepare_worker`: init lock + một daemon warm-up, output tổng hợp không phát thành gaze; UI chờ ready rồi mới capture. Có retry rõ khi model không sẵn sàng. CPU channels_last/4threads trên máy hiện tại; cùng weights/FP32/RGB/448px/mean/std và hash strict.
- `useL2csGaze.js/visionRequest.js`: một in-flight, abort/context/freshness giữ nguyên, lấy mẫu sau response với pacing theo latency; telemetry median/p95/stale và calibration feedback mới. Không hạ gate750ms.
- `targetAssociation.js`: seam cho predictor đã được đánh giá độc lập; mặc định không qualified. Phone attention thêm session binding, nhận L2CS/pose/calibration nhưng không tự bịa target.
- `audioAlerts.js::AudioAlertController`: unlock qua user gesture, state thực của AudioContext, một alarm loop, dọn timeout/interval khi stop/dispose. `CockpitView` có retry backend, INITIALIZING/DATABASE_UNAVAILABLE/BACKEND_DISCONNECTED và UNKNOWN khi health lỗi; không để cached green NORMAL.
- Panels tay/gaze thu gọn mặc định nhưng vẫn hiển thị trạng thái; debug đặt dưới footer, không chiếm cột/che controls. Sửa dependencies/callback ổn định trong engine; không sửa ADAS.

## 6. Tính năng có bằng chứng thực thi

| Chức năng | Bằng chứng | Còn thiếu |
|---|---|---|
| FaceMesh/camera/overlay | Browser mock canvas pixels,468/478,resize/mirror,5modes,face-loss/reconnect PASS | CDN/WASM và mặt thật |
| EAR/lim dim/closure/PERCLOS | Backend synthetic temporal regression PASS; không đổi thresholds để tạo warning | Người thật, kính/ánh sáng, false/missed alerts |
| MAR/ngáp | Duration/cooldown/reset synthetic PASS; browser alert UI PASS | Ngáp/nói/cười thật; geometry chưa có semantic classifier |
| Head pose | solvePnP/reprojection/direction regression PASS; UNKNOWN giữ nguyên khi thiếu dữ liệu | Dấu yaw/pitch/roll và drift trên webcam thật |
| Phone | ONNX thật load/forward, boxes/freshness/visibility contracts PASS | Phone recall/mAP/ảnh thực tế và target ground truth |
| Hands | Artifact thật route200, browser21/42points/action gates PASS | False actions trên người thật |
| Gaze | Weights thật/strict hash/forward và warm routes PASS; browser arrow/calibration PASS | Angular error, trái/phải vật lý, full-system FPS |
| Auth/identity/enrollment | Backend ownership/grants và browser workflows mock PASS | PAD/FAR/FRR, DB/Telegram transaction thật |
| Alerts/audio/history | Temporal/outbox/idempotency regression; audio timer/autoplay tests | Nghe loa, history write và recovery live |

## 7. Chưa xác minh

REAL WEBCAM VERIFIED và ACCURACY VALIDATED đều chưa đạt. Chưa đo end-to-end FPS/latency/CPU% khi face+hands+phone+gaze chạy đồng thời; không dùng FPS60 hoặc inference12ms trong mock screenshots làm benchmark thật. Chưa thử microphone/loa vật lý, Telegram thật, enrollment/replace/history writes thật, migration schema hay PAD/liveness. Không thu mặt hoặc gửi tin nhắn để hoàn thành số test.

## 8. AI model inventory

Đường dẫn backend dưới `DiQuaMuaHaa/backend`, frontend dưới `DiQuaMuaHaa/frontend/demothuattoanpro`.

| Artifact | Framework/purpose | V6.3 loading/inference | Accuracy/training evidence |
|---|---|---|---|
| `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors`,95.773.960bytes | PyTorch/torchvision ResNet50 L2CS gaze | Hash strict/load/warm-up/12 route inference PASS, CPU | Angular error/target accuracy NOT AVAILABLE; upstream Gaze360, không train local |
| `backend/driver_training/models/hand_model.pkl`,209.427bytes | sklearn hand63 classifier | Load PASS; route200 với vector tổng hợp;5labels map/music/no_sign/open/phonecall; compatibility LOADED | Không có precision/recall/false actions thật mới; probability không là accuracy |
| `backend/driver_training/models/phone_yolo.onnx`,12.161.678bytes | ONNX Runtime phone visibility | Load PASS; input1x3x640x640/output1x5x8400; pipeline237,68ms trên một ảnh hằng,0boxes | Không suy recall/mAP từ ảnh hằng; không train/đổi artifact |
| `backend/driver_training/models/landmark_model.pkl`,6.449.221bytes | sklearn legacy face classifier | Hash giữ nguyên; không chạy vòng classifier full-frame trong cockpit, chưa probe mới | Giới hạn version mismatch từ V5/V6.1 chưa giải quyết; không dùng nó làm gaze/identity |
| Browser MediaPipe FaceMesh/Hands | Landmark graphs pin hiện hữu | Graph mock/canvas PASS, graph thật NOT VERIFIED | Không có tracking accuracy dataset mới |
| FaceMesh geometry identity | Geometry/reference profile, không phải embedding/PAD model mới | Auth/grant contract tests; không thay profile format hoặc artifact | FAR/FRR/PAD NOT AVAILABLE |
| Smoking landmark artifact | Runtime fail-closed từ phiên trước | Không enable/probe mới | Không tuyên bố smoking detection hoạt động |

L2CS SHA256 `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`, Py-Feat conversion revision `241076966f03b197773ce75d23adc60299473ccd`. Không download/train/promote/overwrite weights trong V6.3. MIT code và điều kiện nghiên cứu pretrained Gaze360 là hai phạm vi riêng, xem `backend/data/gaze/NOTICE.md` và provenance V6.2. Weights vẫn là ignored local cache, không commit/phân phối.

## 9. L2CS performance đo thật

Python3.10.11, torch2.10.0+cpu, torchvision0.25.0+cpu, safetensors0.7.0 đã có; CUDA false, GPU memory N/A; CPU4physical/8logical. Không cài dependency. Các p95 dưới đây là nearest-rank trên mẫu nhỏ, nhạy với tải máy.

| Probe | n | Median/p95(ms) | Quá750ms | Phạm vi |
|---|---:|---:|---:|---|
| Contiguous1thread | 8 | 636,72 / 784,92 | 1/8 | Forward crop tổng hợp, benchmark threads |
| Contiguous2threads | 8 | 623,83 / 703,40 | 0/8 | Cùng probe threads |
| Contiguous4threads | 8 | 464,62 / 577,50 | 0/8 | Cùng probe threads |
| Contiguous1thread, probe layout riêng | 6 | 995,88 / 1283,08 | 6/6 | Tải máy khác; không gộp thành benchmark ổn định |
| Contiguous4threads, probe layout | 6 | 595,61 / 606,69 | 0/6 | FP32/input448 giữ nguyên |
| Channels_last4threads, probe layout | 6 | 466,26 / 527,92 | 0/6 | Max logits difference≤5,35e-5 so reference trên một crop hằng, chưa accuracy |
| Optimized warm Flask route | 12 | **446,67 / 504,91** | **0/12**,12accepted theo age gate | Decode/forward/serialize thật, auth mock/crop tổng hợp; không TCP/browser |

Warm-up optimized gồm import/load/forward:4565,84ms; browser không capture crop người dùng trong lúc cold. Thread probe4threads dùng CPUtime5,469s/wall3,771s so1thread2,078s/5,318s: nhanh hơn nhưng CPUtime tăng. Giới hạn default≤nửa logicalcores,max4; có thể hạ `DMS_GAZE_CPU_THREADS` trong process environment khi máy tải cao. Vẫn cần đo với browser/ONNX cùng chạy trước kết luận FPS demo.

Không đổi model/input size/precision hoặc tăng freshness gate. Layout được tham khảo từ [PyTorch channels-last tutorial](https://docs.pytorch.org/tutorials/intermediate/memory_format_tutorial.html); số đo trong bảng là local probe của phiên này, không phải số quảng cáo upstream.

Logs private: `.runtime/dms-v6.3/{gaze-thread-benchmark.json,gaze-layout-benchmark.json,gaze-warm-route-probe.json,retained-model-probe.json}`. Gaze confidence null; calibration sáu hướng chỉ reference, không target accuracy. Không đủ dữ liệu yêu cầu train lại: sửa/đo pipeline trên webcam trước, rồi mới quyết định bằng holdout dataset.

## 10. Gaze-to-phone limitations

Một webcam + gaze vector + phone box2D + sáu reference chưa đủ xác minh mục tiêu nhìn3D. Không xem ray/box intersection hoặc nhìn xuống là confirmation. `PhoneTargetAssociationAdapter` có thể thay predictor, yêu cầu release record được review/independent evaluation/protocol, một phone, đúng camera/stream/driver/session và probability thực hợp lệ. Analyzer bên ngoài vẫn gate freshness/timeline và2,5s.

**Runtime hiện không có evaluated predictor/release record: target UNKNOWN, không phát GAZE_AT_PHONE_CONFIRMED hoặc PHONE_DISTRACTION_WARNING từ visibility/looking down.** Positive/negative fixtures chỉ chứng minh logic gate. Điều này là chức năng còn thiếu bằng chứng, không phải đã hoàn tất AI target recognition. Protocol/suggested demo criteria trong manual document chưa là kết quả hoặc tiêu chuẩn xe thật.

## 11. Hand controls

Giữ model và chuẩn hóa63features. Mapping `open→open_menu`, `no_sign→close_menu`, `map→maps`, `music→music`, `phonecall→phonecall`.21/42points và handedness presentation có browser mock checks; hai tay/mất tay/stale/confidence thấp/held duplicate/context đổi không action. Control mặc định OFF, yêu cầu session hợp lệ, chỉ điều khiển UI demo. Chưa đo gesture accuracy/false actions/phút trên người thật; hand không thực hiện hành động nhạy cảm hoặc điều khiển xe.

## 12. Enrollment workflow và bảo toàn quyền

First-time: account được cấp quyền → camera → enrollment request → owner/admin approval → one-use grant đúng purpose → commit → verify/session. Returning: load server profile → camera/verify → session; không enroll lại. Unknown: không tự nhận owner; fallback approval không biến unmatched face thành recognized owner. Replace luôn cần approval mới.

Browser mock PASS cho pending/approve/reject/cancel, reload profile, returning không duplicate, pause/camera-disconnect/logout cleanup và retry fresh recognition. Backend regression auth/grants/session ownership PASS. Không bypass, enroll hoặc overwrite face thật. Protected auth/verification/identity files giữ nguyên. Geometry profile vẫn chưa có identity/PAD benchmark; đây là quyền monitoring prototype, không phải khóa xe sinh trắc học đã chứng nhận.

## 13. Tests executed

| Kiểm tra | Kết quả cuối | Giới hạn/evidence |
|---|---|---|
| `python -B -m unittest discover -s tests -v` | **179PASS / 1SKIP**,180total, exit0 | `.runtime/dms-v6.3/backend-final{-result.json,.log}`; includes auth/identity/alerts/phone/gaze/runtime, synthetic/mock; optional ByteTrack skip ngoài DMS |
| `node --test tests/*.test.js` | **189PASS**,exit0 | `frontend-final.log`; temporal/transport/context/phone/hand/privacy/audio/calibration |
| `npm.cmd run lint` | **0errors/5warnings**,exit0 | `lint-final.log`; remaining legacy User/khanhku.jsx,User/vippoint.jsx,OtoLiveMapPanel.jsx; engine hooks mới không warning |
| `VITE_API_BASE=/` + build | **PASS**,exit0 | `build-final.log`; main bundle1659,30kB/gzip469,97kB, còn >500kB warning |
| Playwright Chrome isolated | **54checksPASS/0pageerrors** | `browser-final-result.json`; camera giả, API/Socket.IO/MediaPipe mock, có canvas pixels thật; một console network error khi cố tình abort health |
| Runtime ownership/archive fixtures | **9PASS** | `scripts/tests/Test-DmsRuntime.ps1`; PID recycle/exe mismatch/outside-root rejected, JSON array đúng |
| Actual start/health/stop/restart | **2cyclesPASS** | `lifecycle-result.json`; local services thật, SELECT1 only, Telegram disabled, không ghi DB |
| Startup `-CheckOnly` | **PASS** | `preflight-final.log`; read-only, không install/migrate/start |
| Retained hand/phone artifacts | **PASS** | Hand route200; ONNX load/forward thật trên input tổng hợp; không accuracy |
| L2CS real weights | **PASS** | Warm-up/12 optimized real routes, §9 |
| Protected manifest/AST | **31/31 không đổi** | `preservation-final.json`; API chỉ đổi `_telegram_call`,receiver,health,DBavailability; không sửa identity/ADAS routes |
| Webcam/audio audibility/live Telegram/enrollment/history writes | **NOT VERIFIED** | Không thực hiện trong phiên này |

Trong quá trình test đã sửa fixture cũ mong `logger.exception` thành assertion sanitized warning (vẫn kiểm tra response/log không có secret), sửa lỗi gọi biến evaluator trong fixture mới và lỗi probe gọi OpenCV trước lazy-init. Full run cuối PASS. Đây không phải bằng chứng model/DB hỏng. Khi thử đưa diagnostics về static, screenshot phát hiện nó chiếm cột flex; đã chuyển vào body dưới footer và thêm browser regression kiểm tra vị trí.

Ảnh đã xem tại `output/playwright/dms-v6.3/`: desktop overview, hand/calibration và mobile. Ảnh fake camera không chứng minh accuracy. Artifacts/logs/snapshots ignored, không đưa auth/biometric/secrets vào Git.

## 14. Database and startup status

**PASS hiện tại.** Có XAMPP controller và `D:\xamppoii\mysql\bin\mysqld.exe` đang chạy từ trước kiểm tra; không có Windows MySQL service, Docker không sẵn có. Config loopback/default3306, TCP và SELECT1 PASS. Không start/stop MySQL, không sửa credentials/`.env`, không schema/data writes.

Backend/frontend thật trả HTTP200, anonymous `/api/auth/me`401. Hai chu kỳ launch/health/stop xác minh listener8000/5173 và DBavailable; sau test chỉ dừng process DMS do test tạo. Startup test dùng `-NoExternalIntegrations`, không gửi Telegram. Read-only health không chứng minh schema/migration hoặc enrollment/history writes đã đúng trên DB thật.

Metadata stale được archive trong `.runtime/pid-archive`; không xóa checkpoint. Stop bỏ qua PID không xác minh được. Không tự chiếm port/kill process của người dùng.

## 15. Bugs/limitations còn tồn tại và bước tiếp theo

| Blocker/giới hạn | Bằng chứng/file | Bước tiếp theo |
|---|---|---|
| Webcam/accuracy chưa đánh giá | Chỉ mock/synthetic; manual checklist | Người dùng thử tại chỗ với consent; export scalar, đối chiếu người/phiên/ánh sáng; không train chỉ vì test tổng hợp |
| Chưa có phone-target predictor qualified | `targetAssociation.js`, default unavailable | Thu ground truth độc lập; đánh giá target + false warning/time; chỉ promote sau review |
| Gaze có thể vẫn stale khi full system tải cao | Gate750 giữ nguyên; benchmark chưa chạy tất cả module | Ghi30–60s sau warm-up, median/p95/stale; ưu tiên FaceMesh, hạ rate/tắt gaze/giảm threads nếu cần |
| Live approval/enrollment/history/audio chưa chạy | Không có quyền unattended writes/Telegram hoặc loa thật | Người dùng tự thử tài khoản/DB demo và approval; checklist §18 |
| Identity/PAD assurance chưa có; legacy sklearn compatibility | Geometry model cũ/landmark classifier ngoài cockpit | Đánh giá FAR/FRR/PAD riêng, không khẳng định chống giả; không tự thay biometric format |
| Bundle lớn/5hooks warnings legacy | build/lint logs | Profile trước code-splitting; không sửa ADAS ngoài scope chỉ để xóa warning |
| Outbox chưa bền qua browser crash | Giới hạn kiến trúc từ V6 | Thiết kế persistence không chứa biometric, kiểm tra session ownership/consent trước triển khai |
| ỔC từng đầy, Windows112 chặn edit/test | Lỗi môi trường thực tế; sau đó lệnh chạy lại | Duy trì dung lượng trống trước demo; không xóa source/model/data để làm test PASS |

Không còn lỗi regression cuối phiên đã biết trong phạm vi tests đã chạy. Những giới hạn thực địa trên vẫn mở.

## 16. Demo readiness checklist

- [x] Khởi động local, DB read-only, health và stop/restart có bằng chứng thật.
- [x] Returning/enrollment/reconnect/overlays/alerts UI đã browser-verified với mock; không gọi là webcam verified.
- [x] Error/UNKNOWN/model unavailable không biến thành SAFE; retry và controls còn đầy đủ.
- [x] Model gaze/hand/phone thật chạy input tổng hợp; không train hoặc sửa weights.
- [x] Manual acceptance và scalar exporter/offline evaluator có sẵn.
- [ ] Chạy rehearsal webcam thật với tài khoản demo; kiểm chứng lim dim/closure/yawn/head pose/gaze sign và hands false actions.
- [ ] Nghe audio thật sau unlock; xác nhận events/history/session cleanup trên DB demo được phép ghi.
- [ ] Telegram approve/reject/expire do người dùng chủ động thử.
- [ ] Full-system performance30–60s và ground truth accuracy độc lập.

Có thể bắt đầu diễn tập local. **Chưa đủ bằng chứng kết luận demo thực tế ổn định toàn hệ thống hoặc bảo vệ bằng số accuracy.** Phone target confirmation phải trình bày là chưa validated.

## 17. Hướng dẫn chạy Windows

Máy này đã có dependencies/checkpoint; không cần cài hoặc tải lại. Đảm bảo XAMPP MySQL hiện hữu đang chạy; dùng tài khoản hợp lệ. Không copy `.env.example` đè `.env` đã có.

```powershell
Set-Location D:\mirofish\dms-master-v3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Fetch-DmsGazeModel.ps1 -CheckOnly
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly
# Chạy local, chặn Telegram trong process để kiểm tra trước:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations
# Mở https://127.0.0.1:5173/test3 ; health: http://127.0.0.1:8000/health
# Dừng trước khi start lại:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

Khi người dùng muốn tự kiểm tra Telegram, dùng start bình thường sau stop; polling theo cấu hình hiện hữu có thể bắt đầu. Không bỏ qua authorization/enrollment để thử camera.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1
```

Độc lập tests, không gọi backend entrypoint/Telegram:

```powershell
Set-Location D:\mirofish\dms-master-v3\DiQuaMuaHaa\backend
python -B -m unittest discover -s tests -v
Set-Location D:\mirofish\dms-master-v3\DiQuaMuaHaa\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build
Set-Location D:\mirofish\dms-master-v3
& ./scripts/tests/Test-DmsRuntime.ps1
# Chỉ khi chưa có DMS của người dùng chạy; script tự start/stop process của test:
& ./scripts/tests/Test-DmsLifecycle.ps1
```

Nếu máy khác thiếu dependencies, xem `docs/RUN_PROJECT.md` và optional `backend/requirements-gaze.txt`; phiên này không install. Không cần đổi phiên bản Python của máy này chỉ để chạy lại tests đã PASS.

## 18. Manual webcam checklist và đánh giá

Làm theo [DMS-V6.3-WEBCAM-ACCEPTANCE.md](DMS-V6.3-WEBCAM-ACCEPTANCE.md), ngồi yên: forward/blink/closed3–4s/partial/yawn/head-turn/face-loss; phone visible+road/down-no-phone/look-phone;0/1/2hands và5gestures; reconnect/audio/returning; enrollment/Telegram chỉ trên demo và do người dùng chủ động cho phép.

Mở HAND/GAZE panel; bật L2CS1–2fps, đợi Warm-up READY;6steps calibration và reset khi đổi context. Không suy calibrated reference thành target confirmed. Start/Stop/Export trong DEMO VALIDATION là opt-in; tối đa1200samples/10phút, no network/auto-save, không ảnh/landmarks/token/ID; angles mặc định không xuất.

`scripts/Evaluate-DmsAcceptance.py` chỉ tính sample precision/recall và warning-onset rate khi có annotation cung cấp độc lập. Không dùng khoảng chưa gán nhãn làm negative exposure. Không có GT → NOT_AVAILABLE; angular error null, qualification luôn NOT_PROMOTED. Gesture false actions/event-level/identity/gaze angular benchmark cần protocol/observer riêng; không suy từ số frame hoặc xác suất classifier.

Ví dụ sau khi đã tự export JSON và tạo CSV `sample_index,expected_warning`0/1, dùng đường dẫn private:

```powershell
python -B scripts/Evaluate-DmsAcceptance.py --input .runtime/manual/dms-manual-acceptance.json
# Chỉ thêm annotations sau khi đã gán nhãn độc lập:
python -B scripts/Evaluate-DmsAcceptance.py --input .runtime/manual/dms-manual-acceptance.json --annotations .runtime/manual/annotations.csv --channel warning --output .runtime/manual/evaluation.json
```

`--output` không ghi đè file đã có. Không có dataset thật trong V6.3 nên chưa có precision/recall/angular error/false-action rate thực tế.

## 19. Skills thực sự áp dụng

Repository: `.agents/skills/{dms-safe-refactor,dms-vision-debug,dms-ml-evaluation,dms-regression,react-best-practices}/SKILL.md`. Official: `C:/Users/duong/.codex/skills/{playwright,security-best-practices}/SKILL.md` và refs Flask/React/JS phù hợp. Không cài skill/package/library; không nhận đã dùng Hugging Face skill hoặc web-design skill khi không áp dụng.

Security changes giới hạn ở code đang sửa: auth cho warm-up, driver binding/crop bounds, checkpoint hash/safetensors, PID ownership, loopback dev, sanitized DB logs và allowlist telemetry. Không thay secrets, owner approval, enrollment grant, threshold identity hay quy tắc authorization.

## 20. HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- **Branch/HEAD:** `fix/dms-ai-detection-overhaul` / `2fd5dda2fb45ae4693574272cd78bf0406063d86`; dirty từ trước, không commit/push/reset. Snapshot V6.3 ở `.runtime/dms-v6.3/before`;31protected hashes cuối phiên không đổi. Chỉ diff/rollback phần V6.3, không đè toàn bộ snapshot lên worktree.
- **Architecture:** một browser camera/FaceMesh/Hands; compact attention + independent freshness watchdog; phone ONNX visibility; hand63 REST; gaze prepare→fresh crop REST→pinned FP32 model CPU4threads/channels_last→canvas/calibration/fusion; identity/approval/grants/session/history giữ nguyên.
- **Actual working evidence:** local DB/preflight/http/start-stop2cycles thật PASS; L2CS12real-weight routes tổng hợp PASS; hand thật route200 và phone ONNX thật forward PASS. Browser54mockchecks/0pageerrors; backend179PASS/1SKIP,frontend189PASS,lint0errors5warnings,buildPASS. Không gán webcam working từ mock.
- **Confirmed fixed:** stale PID blocker/readiness, ambiguous DB diagnostics, stale attention/no-face resurrection, cold gaze capture/performance, backend false-green UI, audio timer/unlock ownership, debug z-index/layout.
- **Open/unverified:** webcam/accuracy/sign/mirror thật, full-system load/latency, live audio/Telegram/enrollment/history writes, PAD/identity benchmark, legacy sklearn compatibility, bundle/warnings. DB2003 lịch sử hiện không tái hiện; không xác định root cause quá khứ.
- **Phone target:** seam đã có nhưng default unqualified, runtime UNKNOWN. Không bật synthetic adapter/giả confidence/giảm750ms để demo.6reference hoặc ray2D không chứng minh target3D.
- **AI inventory:** L2CS safetensors pinned exact hash/revision ở §8; hand/landmark sklearn và phone ONNX cũ giữ hash; browser graphs pin cũ. Không train/download/install/promote/overwrite. Accuracy thật NOT_AVAILABLE.
- **Top5 tiếp theo:** (1) rehearsal webcam và đo sign/partial/yawn/pose/hand; (2) nghe audio và thử session/history/approval trên DB demo có phép; (3) ground truth độc lập theo người/phiên/ánh sáng; (4) đánh giá target predictor trước promotion; (5) profile tải/bundle, giảm contention rồi tối ưu theo số đo.
- **First debugging step:** chạy preflight → account/session chuẩn → L2CS Warm-up READY → xem latency/stale/context reasons khi thử forward/left/right. Nếu stale tăng khi bật nhiều module, đo full pipeline và giảm rate/tắt gaze tạm; không đụng weights/thresholds trước bằng chứng.
- **Relevant source:** `scripts/{Start-DmsDevelopment,Stop-DmsDevelopment,DmsRuntime}.ps1`, `Probe-DmsDatabase.py`, `Evaluate-DmsAcceptance.py`; `backend/{app.py,data/api/{api,vision}.py,data/gaze/service.py,tests/test_dms_v63.py}`; frontend `src/dms/{attentionTransport,visionRequest,useL2csGaze,l2csGaze,targetAssociation,phoneAttention,audioAlerts,acceptanceTelemetry,AiDiagnostics}.*`, `src/cockpit/{CockpitView,HandControlPanel,GazePanel,ValidationPanel,cockpitState}.*`, `src/testdata/thucmuctest.jsx`, `tests/e2e/cockpit.v63.smoke.js` và targeted unit tests.
- **Exact commands:** §17 cho startup/tests, §18 cho offline metrics. Không cần audit lại V5/V6 toàn bộ; bắt đầu từ giới hạn webcam/GT hiện tại.

Không sửa `.env`, ADAS, old models hoặc biometric records; không DB migration/write, Telegram message, training/download/install, commit/push trong V6.3. Lỗi Windows112 từng chặn công cụ tạm thời; sau khi có chỗ trống đã chạy lại kiểm thử thành công, không xóa dữ liệu để vượt lỗi.

Kết thúc phiên đã đóng browser test `dmsv63`, dừng đúng Vite test5179 theo PID/start-time/cwd; không còn listener test8000/5173/5179. MySQL/XAMPP của người dùng giữ chạy. `Fetch-DmsGazeModel.ps1 -CheckOnly` PASS; evaluator CLI trên hai scalar samples mock trả NOT_AVAILABLE/NOT_PROMOTED khi không có annotation, đúng hợp đồng. Evidence: `.runtime/dms-v6.3/cleanup-final.json`.
