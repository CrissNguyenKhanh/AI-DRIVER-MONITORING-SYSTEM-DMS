# DMS V6.4 — Phone Attention 2.0 & Product Roadmap

Chốt phiên 28/11/2026, branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`. Đã triển khai và kiểm thử các sửa pipeline/công cụ P0 dưới đây; webcam và accuracy người thật chưa xác minh. Không phải chứng nhận an toàn xe thương mại.

## Checkpoint M0 — Bảo toàn và baseline

- Đã đọc AGENTS, skills safe-refactor/ML-evaluation/regression/vision-debug, báo cáo V6.2/V6.3 và stability follow-up mới nhất. Git working tree có nhiều thay đổi từ trước; không reset/commit/push.
- Snapshot 117 file liên quan tại `.runtime/dms-v6.4/before`; 46 protected hashes khớp trước sửa. Không sửa secrets, ADAS, enrollment hoặc model artifacts.
- Preflight thực tế `Start-DmsDevelopment.ps1 -CheckOnly -NoExternalIntegrations -PythonPath ...3.11.9...` PASS; MySQL read-only PASS. Lỗi2003 trong V6.2 là lịch sử, không đại diện trạng thái phiên này.

## Checkpoint M1 — Phone + Gaze

- `visionRequest.js`: sửa chu kỳ start-to-start thay vì cộng thời gian inference rồi chờ đủ chu kỳ; `start()` idempotent, một request đang chạy, không queue crop cũ. Repro với CPU300ms và2Hz: trước800ms/lượt, sau500ms/lượt bằng fake clock; đây không phải FPS webcam.
- `PhoneObservationHistory`: tối đa8 kết quả trong750ms, ghép capture timestamp gần gaze nhất trong300ms; không ghép theo giờ server hay giờ nhận. Context khác/lỗi stream/latest stale không phục hồi detection cũ. Test gaze1000/phone1000,1200,1400 tại1450: chọn1000 thay vì1400, fusion DOWN nhưng target vẫn UNKNOWN.
- `referenceGazeZone`: chỉ vùng tham chiếu cá nhân, yêu cầu calibration tách biệt; ngoài vùng/chồng lấn trả UNKNOWN. Không có vùng PHONE tự xác nhận, không nối heuristic này vào audio/history/general warning.
- Giữ nguyên gate warning điện thoại: chỉ adapter được đánh giá độc lập mới cấp target evidence. Runtime chưa có adapter đó. Face loss/stale/multiple targets/context change vẫn fail-closed.
- `GazeEstimationService`: thêm folding FP32 Conv–BatchNorm sau strict load/eval, CPU channels-last; mặc định bật sau hai benchmark có đối chiếu số học. Có thể tắt bằng environment tiến trình `DMS_GAZE_FUSE_BN=0`; không đổi checkpoint/preprocessing/threshold.

## Checkpoint M2 — Thu thập và đánh giá

- Panel `PHONE STUDY`: cần đồng ý telemetry/góc gaze và xác nhận xe đỗ; token người tham gia ngẫu nhiên dùng lại giữa các phiên, token recording mới mỗi lượt; không lấy driver/session ID làm mã nghiên cứu.
- RAM tối đa1200 mẫu,2Hz,10phút; đổi camera/phiên dừng; chỉ xuất JSON khi bấm tải sau Stop. Không ảnh/video/landmarks/secrets/biometric ID; mã ngẫu nhiên và góc vẫn cần lưu riêng có kiểm soát.
- Chín tình huống được hỗ trợ. Scenario là hướng dẫn thao tác, không phải ground truth. Nhãn CSV riêng để người quan sát độc lập điền target ROAD/PHONE/OTHER/UNKNOWN và phone visible YES/NO/UNKNOWN.
- `Evaluate-DmsPhoneStudy.py`: bắt buộc train/validation/test theo người và recording không trùng; thiếu group/consent/labels hoặc nhãn chồng lấn thì BLOCKED. Xuất confusion, coverage/UNKNOWN, precision/recall, false-warning runs theo thời gian có nhãn liên tục và latency từ scalar samples; không tự promote/đánh dấu accuracy validated.
- Hiện chỉ có fixture tổng hợp cho evaluator; chưa thu dữ liệu người thật có nhãn độc lập. Không train hoặc tải model mới.

## Kết quả đang tổng hợp

- Backend:195 PASS /1 SKIP,196 total; frontend222 PASS; lint0 errors/2 warnings cũ; build PASS.
- Hai benchmark CPU thật, sáu mẫu tổng hợp: median baseline/fused300,76/282,98ms (12 lượt),444,69/356,34ms (24 lượt); p95 repeat800,00/546,25ms. Sai khác logits tối đa4,244e-5, góc0,00235°, vector component3,949e-5. Đây là execution/equivalence, chưa đo angular accuracy hay toàn pipeline webcam.
- Python3.11.9, torch2.14.0+cpu, ORT1.19.2,4threads/channels-last. Phone ONNX24 forwards: median174,49/p95236,25ms, ảnh tổng hợp; không suy recall/mAP/false positives thực tế.
- Browser E2E99PASS/0pageerrors/0invalidGL; production routes19PASS; panel desktop/mobile không overflow, đổi context dừng ghi; probe Flask8/8HTTP200 với weights thật;46/46protected hashes không đổi.

## Phone + Gaze — root cause và giới hạn đã phân biệt

| Phát hiện | Bằng chứng | Kết luận / xử lý |
|---|---|---|
| Cộng inference latency vào khoảng chờ rate | `visionRequest.js`, test fake clock300ms/2Hz | Lỗi scheduling đã tái hiện và sửa start-to-start; double-start cũng không tạo request song song |
| Latest phone không cùng capture time với gaze CPU chậm | `phoneSynchronization.test.js`: gaze1000, latest phone1400,now1450 | Chọn nearest retained observation1000; source age450ms và gap0ms hợp lệ. Không nới750/300ms |
| Model CPU vẫn có tail latency | Benchmark24 vòng: baseline p95800ms, fused546,25ms | Warm-up + folding giúp compute; request thật có thể vẫn bị stale khi máy bận. Không hứa đạt rate setting |
| Chưa có predictor target được đánh giá | `targetAssociation.js::phoneTargetAdapter`, `PhoneAttentionAnalyzer.update` | Nguyên nhân quyết định phone-specific warning chưa hoạt động live; không phải cứ phone visible là lỗi warning |
| Continuity warning yêu cầu gap≤500ms | `phoneAttention.js`, test long evidence gap | 1Hz không đủ duy trì evidence kể cả adapter fixture; jitter>500ms reset. Giữ gate, cần đánh giá rate/temporal protocol trước phát warning thật |
| Camera reference chưa là object mapping | `GazeCalibration.state`, `referenceGazeZone`, `PhoneGazeFusion.update` | Sáu hướng không chứng minh nhìn phone; vùng reference chỉ diagnostic, không chuyển thành CONFIRMED |
| YOLO false positives và signs vật lý chưa có mẫu thật mới | ONNX contract/forward tổng hợp PASS; không có bộ box/target ground truth trong phiên | Chưa xác nhận false-positive cụ thể đã hết; không đổi confidence/NMS, không đảo yaw/pitch dựa vào ảnh giả |
| MySQL2003 là lỗi lịch sử V6.2 | Preflight hiện tại + `/health.database.available=true` | Hiện read-only PASS; không sửa secrets/schema/production records |

Yaw lấy từ `fc_yaw_gaze`, pitch từ `fc_pitch_gaze`; hai head90 bins, expectation×4−180 độ. Vector camera `[-cos(pitch)sin(yaw),-sin(pitch),-cos(pitch)cos(yaw)]`; mirror chỉ ở presentation. Source upstream `model.py` trả head yaw rồi pitch; `pipeline.py` có tên biến pitch/yaw khác thứ tự nên không dùng tên biến wrapper để tự đảo head. Hướng vật lý trái/phải/lên/xuống và head-eye dissociation phải thử thật. [Upstream model](https://github.com/Ahmednull/L2CS-Net/blob/main/l2cs/model.py), [upstream pipeline](https://github.com/Ahmednull/L2CS-Net/blob/main/l2cs/pipeline.py).

Giữ general head-distraction/eye-fatigue pipeline riêng. **Chưa triển khai warning eyes-off-road mới suy từ gaze reference**: cần target ROAD/non-ROAD ground truth và ngưỡng temporal được đánh giá độc lập. Không dùng gaze DOWN, phone box hay calibration làm evidence giả.

## Benchmark thực tế — checkpoint M3

Python3.11.9, torch2.14.0+cpu, ONNX Runtime1.19.2, CPU4threads, channels-last, FP32, input224RGB→preprocessing448 cũ. Không install package, không tải/thay/export checkpoint. Hai network trong cùng process, luân phiên thứ tự chạy; sáu pattern RGB không phải mặt thật. Script `scripts/Benchmark-DmsVision.py`.

| Phép đo | Baseline median / p95 | Fused median / p95 | Phạm vi |
|---|---|---|---|
| Lần1,12 forward mỗi cấu hình |300,76 /409,85ms|282,98 /364,17ms|Model forward, warm; thứ tự baseline/fused luân phiên |
| Lần2,24 forward mỗi cấu hình |444,69 /800,00ms|356,34 /546,25ms|Máy đồng thời chạy dev/browser/công cụ, có contention; không benchmark FPS toàn hệ thống |
| Flask thật,8 crop JPEG tổng hợp |N/A|median408,72ms;range304,75–521,72ms|Weights + preprocessing thật, auth mock, HTTP200 cả8; không network/browser/camera thật |
| YOLO ONNX24 forward |174,49 /236,25ms|Không đổi phone model|Tensor640RGB tổng hợp, chưa gồm toàn luồng capture/JPEG/NMS/socket |

Đối chiếu baseline/fused trên sáu inputs: max abs logit delta `4,24385e-5`, góc `0,00234985°`, vector component `3,94876e-5`, trong tolerance đặt trong script trước khi đo (`1e-3`, `0,01°`, `1e-4`). Đây là numerical equivalence trong phạm vi mẫu kiểm tra, **không chứng minh accuracy bảo toàn trên toàn phân phối**. Eval-only BN folding theo [API PyTorch chính thức](https://docs.pytorch.org/docs/stable/generated/torch.nn.utils.fuse_conv_bn_eval.html); kiểm tra thực tế bằng torch đang cài. Không dùng FP16/quantization/giảm crop để đổi lấy tốc độ.

Tần suất inference/request thật webcam, stale rate toàn phiên, CPU%/RSS/p95 full pipeline: **NOT VERIFIED**. UI hiện hiển thị request Hz và accepted Hz theo cửa sổ3s, stale/context drops/errors/invalid, HTTP median/p95, source ages và sync gap. Benchmark forward không được dùng thay các số đó.

## Model và dữ liệu

| Artifact / implementation | Vai trò / trạng thái V6.4 | Còn thiếu |
|---|---|---|
| `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors`,95.773.960bytes | Strict load/hash/forward và route PASS; CPU BN folding trong RAM; SHA256 `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e` | Ground truth target/angles, camera protocol, angular error/coverage/false warnings theo người |
| `backend/driver_training/models/phone_yolo.onnx`,12.161.678bytes | ONNX Runtime, class0 phone exact, input1×3×640×640/output1×5×8400; giữ hash `09ce78348bd89f3868ea38b3f903f77f9619acd57de66d28aa9f78968b3b724d` | Real phone/near-object/occlusion/low-light annotated boxes, precision/recall/mAP và false positives |
| `backend/driver_training/models/hand_model.pkl` | Giữ nguyên, hand63 classifier/gesture regression PASS | Accuracy/false actions người thật, compatibility evidence lịch sử không được coi là accuracy mới |
| `backend/driver_training/models/landmark_model.pkl` | Giữ nguyên legacy; cockpit không gọi vòng full-frame classifier cũ | Không probe lại accuracy, không dùng làm evidence identity/PAD |
| Browser MediaPipe FaceMesh/Hands | Graph/CDN/WASM thật:10checksPASS trên camera giả,13responses200 | Tracking mặt/tay, FPS và tính đúng hình học trên người thật |

Checkpoint L2CS giữ provenance/notice V6.2; weights cache ignored, không suy quyền commercial/redistribution từ license code MIT. Không chạy conversion/unpickle mới. [Py-Feat conversion chỉ đổi định dạng state dict](https://github.com/cosanlab/py-feat/blob/main/scripts/convert_l2cs_pickle_to_safetensors.py).

Chưa có bộ study người thật được thu/gán nhãn trong V6.4. Có **fixture tổng hợp có nhãn** cho9conditions,3group/split độc lập để kiểm evaluator, luôn `TESTED_WITH_MOCKS`. CLI9mẫu test trả UNKNOWN100%, target recall0, precision undefined: đây là kiểm tra abstention, không phải kết quả người thật. Không đủ cơ sở yêu cầu train lại L2CS/YOLO. Sửa transport trước đã làm; bước tiếp theo là thu nhãn độc lập và phân tích error buckets, sau đó mới cân nhắc candidate/training theo consent và license.

## Kết quả kiểm thử — checkpoint M4

| Kiểm tra | Kết quả mới nhất | Giới hạn |
|---|---|---|
| Backend unittest discover |**196PASS /1SKIP**,197total,exit0|Mock/in-process/synthetic; ByteTrack optional ngoài scope skip |
| Frontend node tests |**222PASS**,exit0|Gồm cadence, pairing, reference zones, consent/privacy/limits; positive warning dùng adapter fixture |
| Lint |**0errors /2warnings cũ**,exit0|User/khanhku.jsx60 và User/vippoint.jsx22 |
| Build, `VITE_API_BASE=/` |**PASS**,exit0|Entry247,79kB; Three chunk516,16kB warning còn |
| Cockpit E2E |**99PASS**,0pageerrors,0invalidGL|Fake camera + API/Socket/FaceMesh/Hands mocks; WebGL/canvas/audio context/UI thật |
| Production routing smoke |**19PASS**|Auth/chunk loading/reload/404; API mocks, không DB writes |
| Study visual/lifecycle |**PASS** desktop/mobile390px,không overflow;context change dừng|Camera giả; xem screenshots không suy accuracy |
| MediaPipe/CDN/WASM thật |**10PASS**,13HTTP200,0failedrequests,0pageerrors|Fake pattern640×480; Hands19,3callback/s trong3s, không FPS trên người |
| Model benchmark + Flask route |**PASS**,số đo ở trên|Real weights/input tổng hợp/auth mock; không accuracy |
| Dataset/evaluator CLI |**PASS** synthetic3split/9scenario;missing dataset **BLOCKED/exit2**|Leakage/consent/labels/index/time tests PASS; không tự cấp promotion |
| Runtime ownership/Python selector |**19+5PASS**|Fixtures; start thật kiểm riêng |
| Negative preflight |**PASS**|Thiếu dotenv giả trong child bị chặn trước startup, không uninstall |
| Startup/DB/hash |**PASS**|Stop đúng owned PID + start mới;MySQL read-only;frontend200/backend200/anonymous vision401;46/46 protected unchanged;gaze CheckOnlyPASS |
| Webcam/audio nghe được/identity enrollment/Telegram/history write live |**NOT TESTED / NOT VERIFIED**|Không bỏ qua auth/approval, không gửi Telegram/ghi business DB để làm test |

Full backend wrapper lần đầu lỗi Unicode khi in đuôi log sau khi unittest đã exit0; đọc summary trực tiếp và chạy lượt cuối thành công. Không coi lỗi encoding wrapper là lỗi model/test suite. Log private: `.runtime/dms-v6.4/`; screenshot `output/playwright/dms-completion/v64-phone-study-{desktop,mobile}.png`. Không đưa runtime/auth artifacts lên Git. Đã đóng ba browser QA và hai Vite QA5178/5179 đúng ownership; giữ app5173/backend8000 hoạt động, health/DB cuối PASS. Checkpoint cuối: `.runtime/dms-v6.4/checkpoint-M4.json`.

## Core monitoring và cockpit được giữ

`EyeStateTracker`, `TimestampPerclos`, `YawnTracker`, `HeadPoseEstimator/HeadPoseTracker`, `AttentionAnalyzer`, hand controller và audio regression vẫn PASS bằng fixture; không đổi threshold hay core classifier trong phiên. Face/EAR/PERCLOS/ngáp/head/distraction/hand/audio trên người thật chưa được xác minh lại.

Giữ 3D head, FaceMesh, gaze arrow, phone boxes, virtual hand control, quick apps, returning-driver/enrollment, Debug AI, driving session/history. E2E kiểm camera đơn, returning tự verify theo server, enrollment/replacement pending/reject, logout/end/retry, audio context/WebGL pixels và phone-negative không tạo warning. Hand control vẫn tắt mặc định và cần session hợp lệ. Panel study mặc định đóng; không thêm tương tác khi lái. Không sửa ADAS, secrets, enrollment, model files, auth guards hoặc schema DB.

## Product backlog P0/P1/P2

Đây là backlog, không tuyên bố tất cả đã triển khai. Effort là **ngày công kỹ sư ước lượng**, chưa gồm tuyển người/thu dữ liệu/review pháp lý. Metrics và acceptance bên dưới là mục tiêu đề xuất cần chốt trước pilot, không phải số đã đạt.

### P0 — AI model evaluation pipeline (8–15 ngày + thu dữ liệu)

- **Problem / story:** Không phân biệt model sai với stale/transport; người đánh giá cần kết quả tái lập trên người/phiên độc lập.
- **Scope / dependencies:** V6.4 đã có collector/evaluator/benchmark; bổ sung dataset registry, consent/provenance, locked split, confidence intervals, run/model hashes; phụ thuộc người tham gia và nhãn độc lập.
- **Acceptance / metrics:** Chặn100% group leakage/thiếu consent trong negative fixtures; báo precision/recall/coverage, false warnings/hour, median/p95 và từng9scenario, CI theo người; test set không dùng chọn threshold, không auto-promote.
- **Privacy:** Chỉ scalar mặc định, pseudonym/retention riêng; ảnh/biometric cần protocol khác. **Priority P0**.

### P0 — Personalized calibration (6–10 ngày)

- **Problem / story:** Góc camera và người khác nhau làm reference sai; người lái muốn thiết lập một lần cho đúng context.
- **Scope / dependencies:** Chẩn đoán sáu hướng hiện có + zone abstention đã làm; tiếp theo quality score/camera geometry/versioning và re-calibration UX; phụ thuộc ground truth/camera protocol, không coi reference là phone target.
- **Acceptance / metrics:** Reset mọi camera/resolution/session change; đo completion/time-to-calibrate, separation/abstention, repeatability error và sai dấu vật lý trên người; không dùng profile cũ sai context.
- **Privacy:** Profile calibration là dữ liệu cá nhân, persistence chỉ opt-in với scope/retention rõ. **Priority P0**.

### P0 — Smart alert manager (7–12 ngày)

- **Problem / story:** Người lái dễ bị cảnh báo trùng hoặc lời báo sai bằng chứng; họ cần một cảnh báo ngắn theo mức độ và lý do đúng.
- **Scope / dependencies:** Giữ backend attention nguồn chính; thiết kế priority/escalation/dedup và nguồn PHONE/HEAD/EYE tách biệt; phụ thuộc target adapter/general gaze evaluation và audio mapping.
- **Acceptance / metrics:** Không audio/history PHONE khi visibility-only/UNKNOWN; một onset→một event và release/reset xác định; đo duplicate rate, onset/release delay, false warnings/hour và audio comprehensibility theo ngôn ngữ.
- **Privacy:** Event lưu tối thiểu, ownership giữ nguyên, không nhúng ảnh/token vào alert. **Priority P0**.

### P0 — Privacy and data management (6–12 ngày)

- **Problem / story:** Người dùng cần biết cái gì được xử lý/lưu và rút consent; không muốn dữ liệu nghiên cứu âm thầm upload.
- **Scope / dependencies:** Consent và RAM-only study đã làm; tiếp theo bảng data categories/export/retention, quyền truy cập, quy trình xóa có review/backup; phụ thuộc ownership/auth/schema được phê duyệt.
- **Acceptance / metrics:** Network capture chứng minh study không upload;0image/token/driverID trong scalar export tests; kiểm quyền export/delete, revocation và retention compliance theo policy đã thống nhất.
- **Privacy:** Trọng tâm của tính năng; study token vẫn giả danh, không tự nhận anonymous. **Priority P0**.

### P1 — Adaptive fatigue detection (10–18 ngày)

- **Problem / story:** Kính, hình thái mắt và thói quen blink khác nhau; người lái muốn giảm báo nhầm mà không mất phát hiện nhắm mắt kéo dài.
- **Scope / dependencies:** Personal EAR/eye baseline có bounds, PERCLOS coverage và yawn temporal; phụ thuộc nhãn fatigue theo người/phiên/ánh sáng, calibration, alert manager; không tự giảm threshold khi demo.
- **Acceptance / metrics:** Ordinary blink không thành drowsy; stale/missing không tính NORMAL; so recall/detection delay/FPR/hour và subgroup gaps với baseline trên locked test, review non-inferiority trước release.
- **Privacy:** Đặc trưng mỏi mắt nhạy cảm; opt-in profile, không suy chẩn đoán bệnh. **Priority P1**.

### P1 — Offline-first monitoring (10–18 ngày)

- **Problem / story:** Mất mạng khiến monitoring ngắt; người lái cần core local và trạng thái giới hạn rõ.
- **Scope / dependencies:** Versioned local assets/cache, core browser inference, bounded queue/event idempotency; auth/session expiry và quyền offline phải thiết kế riêng, không tự cấp grant khi mất server.
- **Acceptance / metrics:** Mạng ngắt/khôi phục không giữ vector cũ hay duplicate event; đo recovery time, local monitoring availability, cache/version mismatch và replay count.
- **Privacy:** Queue mã hóa/retention phù hợp, clear scope dữ liệu cục bộ, không lưu crop mặc định. **Priority P1**.

### P1 — Driver safety reports (6–10 ngày)

- **Problem / story:** Người lái cần xem các sự kiện của chuyến và hiểu UNKNOWN, không bị chấm điểm giả khi thiếu dữ liệu.
- **Scope / dependencies:** Read-only trip timeline, exposure/coverage, source reasons, CSV/PDF export; phụ thuộc session-owned idempotent events và metric definitions đã đánh giá.
- **Acceptance / metrics:**100% event count khớp source trong fixtures; phân biệt no-event với no-data; đo reconciliation errors, coverage và time-to-find-event trong usability test.
- **Privacy:** Chỉ chủ dữ liệu/role được phép, export tối thiểu, không biometric. **Priority P1**.

### P1 — English / Vietnamese / Korean localization (7–12 ngày)

- **Problem / story:** Người dùng quốc tế cần hiểu trạng thái và phục hồi lỗi ngay; thuật ngữ raw AI gây nhầm.
- **Scope / dependencies:** Catalog VI/EN/KO, format/time/plural, reviewed alert/error/consent copy, layout responsive; phụ thuộc state vocabulary và reviewer người bản ngữ.
- **Acceptance / metrics:**100% chuỗi user-facing trong inventory có key/review;0missing key/overflow ở390–1440px và text zoom; đo hiểu đúng UNKNOWN/cảnh báo bằng test người dùng.
- **Privacy:** Không gửi nội dung nhận diện/ngữ cảnh riêng lên dịch vụ dịch tự động. **Priority P1**.

### P1 — Audio localization (4–8 ngày)

- **Problem / story:** Người lái không thể đọc dài; cần tiếng báo ngắn, nghe rõ đúng ngôn ngữ.
- **Scope / dependencies:** Reviewed phrases VI/EN/KO, local licensed audio/voice fallback, severity/cooldown và user mute controls; phụ thuộc alert manager/localization và người thử nghe.
- **Acceptance / metrics:** Một event không chồng nhiều voice; test suspend/resume/browser gesture; đo onset latency, mức hiểu thông điệp và annoyance rate, không dùng âm lượng để bù false alerts.
- **Privacy:** Không đọc tên/biometric/tài khoản; không cloud TTS chứa dữ liệu riêng mặc định. **Priority P1**.

### P1 — Low-light camera support (8–15 ngày + phần cứng)

- **Problem / story:** Ánh sáng yếu làm mất landmark/phone; người lái cần biết khi camera không đủ tin cậy.
- **Scope / dependencies:** Quality/illumination telemetry, camera capability guidance, candidate IR/exposure evaluation; phụ thuộc phần cứng và labeled low-light/glasses data; không “sửa” bằng sharpen rồi gọi accuracy tốt.
- **Acceptance / metrics:** Unreliable→UNKNOWN; đo face availability, eye/phone recall/FPR theo lux/kính/camera và recovery time, so candidate trên cùng split.
- **Privacy:** IR vẫn có thể là biometric; consent/retention tương đương ảnh thường nếu cần dataset riêng. **Priority P1**.

### P2 — Mobile companion app (20–35 ngày)

- **Problem / story:** Người dùng muốn xem chuyến và cấu hình ngoài lúc lái, không thao tác nhiều trên cockpit.
- **Scope / dependencies:** Read-only trip summary/settings sync và notifications opt-in; phụ thuộc stable API, auth/device binding, offline/version contracts; không điều khiển xe vật lý.
- **Acceptance / metrics:** Revoked device không đọc được trip; idempotent sync; đo sync success/latency, battery impact và task completion trên mobile.
- **Privacy:** Least privilege, consent push, không chuyển ảnh mặt mặc định. **Priority P2**.

### P2 — Fleet management (25–45 ngày)

- **Problem / story:** Đội xe cần tình trạng vận hành tổng hợp, tài xế cần tránh bị giám sát quá phạm vi đồng ý.
- **Scope / dependencies:** Tenant/role isolation, aggregate coverage/incidents, audit và retention; phụ thuộc validated event semantics, pháp lý/consent tổ chức, privacy/reporting/auth.
- **Acceptance / metrics:**0cross-tenant access trong ownership tests; aggregate khớp trip; đo reconciliation, authorized task completion và retention/audit coverage; không xếp hạng sức khỏe chưa được kiểm chứng.
- **Privacy:** Quyền tài xế, mục đích xử lý và quyền xem dữ liệu riêng rõ ràng; không kho biometric tập trung mặc định. **Priority P2**.

## Lộ trình V6.5–V7.0 và năm việc tiếp theo

1. **V6.5:** Pilot tại chỗ có consent: xác minh dấu yaw/pitch/mirror, camera geometry, request/accepted Hz, stale/sync/CPU khi chạy toàn bộ; kiểm9conditions và ghi label provenance. Chốt protocol/acceptance trước mở test.
2. **V6.5:** Thu/đối chiếu nhãn độc lập, gán split theo người/phiên; đo YOLO visibility, gaze/reference coverage và negative gần phone. Scalar không đủ cho mAP/angular error thì lập protocol dữ liệu bổ sung, không suy số từ forward tổng hợp.
3. **V6.6:** Phát triển candidate target adapter và đánh giá locked test, confidence/UNKNOWN/onset/release/false warnings/time. Chỉ review promotion sau bằng chứng; sửa pipeline trước, train candidate riêng chỉ khi error analysis ủng hộ. Giữ target UNKNOWN nếu chưa đạt.
4. **V6.7–V6.8:** Đánh giá eyes-off-road riêng và smart alerts/fatigue/calibration; privacy controls, VI/EN/KO/audio, offline recovery. Kiểm usability người lái, không dùng interaction tay/menu khi đang lái.
5. **V7.0:** Controlled product pilot: real session/enrollment/approval/history/audio, target performance và recovery regression trên máy demo; reports/retention/operational docs. Mobile/fleet đi sau core evidence. Không tự đồng nhất pilot này với chứng nhận an toàn thương mại.

## Hướng dẫn kiểm thử webcam cho người dùng

Ứng dụng hiện để sẵn tại **https://127.0.0.1:5173/test3**, backend8000, MySQL read-only PASS; Telegram tắt trong phiên dev bằng process flag, `.env` không đổi.

- Xe đỗ an toàn, đủ sáng, một người trong khung. Đăng nhập tài khoản sẵn có → Ignition ON; returning phải qua verify server, chưa có profile thì dùng enrollment/approval hiện hữu, không bypass.
- Kiểm một stream: overlay mặt/tay/3D head theo đúng người, che mặt→UNKNOWN, tháo/mở lại camera→xóa kết quả cũ và verify lại. Nhắm mắt/lim dim/ngáp/đầu quay theo từng ca; đo onset/release, blink bình thường không báo. Nghe audio thật và thử pause/logout/end bằng DB demo được phép.
- Bật L2CS, chờ READY, bắt đầu2Hz. Nhìn vùng đường, trái/phải/lên/xuống; quay đầu mà mắt giữ mục tiêu và đầu thẳng mà mắt lệch. Kiểm mirror so hướng cơ thể, không chỉ hướng trên canvas. Thu sáu reference, quality không đủ phải UNKNOWN; đổi camera cần thu lại.
- Mở PHONE STUDY, đọc consent và tạo/reuse pseudonym. Thử9conditions trong [protocol](../audit/DMS-PHONE-STUDY-PROTOCOL.md); observer ghi nhãn độc lập. Dừng rồi tải scalar/blank labels, giữ file riêng. Phone visible/nhìn xuống/cầm phone nhìn đường **không được tự tạo audio/history điện thoại**.
- Sau warm-up đo30–60s: request/accepted Hz, inference/HTTP median/p95, stale/errors, source ages/gap, CPU/RSS và preview. Lặp tắt Hands/L2CS để phân biệt contention. Không nới freshness/gap hoặc đặt target confirmed để demo.
- Telegram/enrollment/history writes thật chỉ thử chủ động với tài khoản/DB demo và consent hợp lệ. Phiên V6.4 không tự thực hiện các tác động đó.

## HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- **Branch/HEAD:** `fix/dms-ai-detection-overhaul` / `2fd5dda2fb45ae4693574272cd78bf0406063d86`; dirty có từ trước. Không commit/push/reset.
- **Architecture:** một browser camera → FaceMesh/Hands frame pump; phone Socket.IO one-in-flight + capture metadata; gaze face-crop REST warmed FP32 ResNet50; nearest phone history≤8/750ms; smoother chỉ presentation; reference zone/fusion telemetry; qualified adapter seam giữ fail-closed; backend attention/auth/enrollment/session/history giữ nguyên.
- **IMPLEMENTED:** cadence/idempotent start, CPU BN fusion/rollback option, timestamp pairing, diagnostic zones/metrics, consented scalar study+blank labels, grouped offline evaluator và benchmark CLI.
- **TESTED WITH MOCKS:** frontend222,backend196PASS/1SKIP,cockpit99,route19; E2E dùng camera/API/graphs giả. MediaPipe graph thật10checks vẫn dùng camera giả. Actual model weights/Flask8routes đã thực thi trên input tổng hợp.
- **REAL WEBCAM VERIFIED / ACCURACY VALIDATED:** chưa có. **BLOCKED:** positive live phone warning vì thiếu independently evaluated target predictor/data; full-pipeline performance và physical signs phải người dùng thử.
- **Open risks:** CPU tail có thể stale;1Hz không đáp ứng max-gap500ms của warning; phone false positives chưa có ảnh/box labels thật; camera reference không xác định vật thể. Identity assurance/PAD và real approval/audio/history chưa benchmark mới.
- **Model inventory:** L2CS safetensors hash pinned ở trên; phone ONNX giữ nguyên; hand63/legacy landmark/MediaPipe giữ nguyên. Không training/download/promote.
- **Tests:** bảng M4 là kết quả cuối; logs/snapshots private `.runtime/dms-v6.4/`;protected46/46 không đổi;MySQL hiện PASS, không dùng trạng thái2003 lịch sử như lỗi hiện tại.
- **Top5 priorities:** đúng năm bước V6.5–V7.0 ở trên; ưu tiên evidence/data/target trước backlog mở rộng.
- **Relevant source:** `backend/data/gaze/service.py::{fuse_resnet_eval,GazeEstimationService}`; `src/dms/{visionRequest,phoneSynchronization,l2csGaze,useL2csGaze,phoneStudy,phoneAttention,targetAssociation}.js`; `src/cockpit/{GazePanel,PhoneStudyPanel,CockpitView}.jsx`; `src/testdata/thucmuctest.jsx`; `scripts/{Benchmark-DmsVision,Evaluate-DmsPhoneStudy}.py`; `backend/tests/{test_dms_v64,test_phone_study_evaluation}.py`; frontend tests `phoneSynchronization/phoneStudy/visionRequest` và cockpit E2E.
- **First debugging step:** dùng webcam thật tại chỗ, xem READY→requestHz/acceptedHz→stale/source age/sync gap và dấu yaw/pitch. Thu9conditions bằng consented collector; observer không nhìn output AI để gán ground truth. Không train/hạ threshold trước khi biết lỗi do model hay pipeline.
- **Rollback:** snapshot117source tại `.runtime/dms-v6.4/before`; so diff từng file vì worktree dirty. Tắt L2CS qua UI hoặc `DMS_GAZE_FUSE_BN=0` trong process rồi restart để về compute baseline; không chép snapshot cả cây, không đụng models/.env/DB.
- **Skills dùng thật:** repository safe-refactor/ML-evaluation/regression/vision-debug, React best practices hiện có và Playwright CLI đã cài. Không cài skill/package mới, không nhận đã dùng HF/security skill khi chưa áp dụng.

### Exact commands — PowerShell

```powershell
Set-Location D:\mirofish\dms-master-v3
$py='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly -NoExternalIntegrations -PythonPath $py
# Khi cần restart, chỉ dùng script ownership hiện có:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -PythonPath $py

# Chọn output mới; không ghi đè báo cáo/weights đã có.
& $py -B scripts/Benchmark-DmsVision.py --output .runtime/dms-v6.4/benchmark-next.json --repeats 24
# Chỉ chạy khi đã có file với consent + label độc lập theo protocol:
& $py -B scripts/Evaluate-DmsPhoneStudy.py --manifest .runtime/phone-study/study-manifest.json --output .runtime/phone-study/evaluation-next.json

Set-Location DiQuaMuaHaa\backend
& $py -B -m unittest discover -s tests -v
Set-Location ..\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build
```

Không migration, business DB write, training, checkpoint download/promotion, xóa dữ liệu, Telegram message, ADAS change hay commit/push trong V6.4. Report không chứa secrets/ảnh/identity của người dùng.


## HANDOFF TO CHATGPT — Tiếp nối trên Codex Cloud

Baseline GitHub `main` ở `f2feb8c` đã chứa V6.4 và các thay đổi V7. Bản tiếp nối tập trung vào hai lỗi đã tái hiện trong Phone Study. Spec, plan và tasks theo workflow GitHub Spec Kit nằm ở [specs/001-phone-study-reliability](../../specs/001-phone-study-reliability/).

- **IMPLEMENTED** — Dọn timer sau khi đổi context hoặc mode từng ghi đè lý do dừng thành `USER_STOP`. Recorder giờ giữ lý do dừng đầu tiên, và vẫn hỗ trợ Clear.
- **IMPLEMENTED** — Mẫu cảnh báo nhầm bị cô lập từng tham gia tử số theo giờ dù nằm ngoài exposure. Repro có 0,5 giây exposure và một mẫu rời cho kết quả 7.200 đợt/giờ. Sửa bằng cách tính riêng số đợt chạm exposure hợp lệ. Mẫu rời vẫn hiện trong số đợt quan sát.
- **TESTED WITH MOCKS** — Chromium chạy component Phone Study thật với runtime camera giả lập. Đã kiểm tra consent, dừng khi đổi context, JSON xuất đúng lý do, target UNKNOWN, Clear và route bảo vệ. Regression cũng kiểm tra ranh giới nhãn và các khoảng trống khi tính exposure.
- **BENCHMARK** — L2CS baseline/fused median 234,44/212,43 ms, p95 282,53/247,03 ms. Phone ONNX median 71,67 ms và p95 84,14 ms. Xem [môi trường và phép đối chiếu số học](../audit/MODEL_EVALUATION.md).
- **BLOCKED** — MySQL ở workspace cloud trả mã 2003, nên `/health` trả 503 dù Vite trả 200 và Flask chặn request attention vô danh bằng 401. Đây là kết quả cloud, còn kết quả MySQL Windows ở các checkpoint trên là lịch sử.
- **REAL WEBCAM VERIFIED / ACCURACY VALIDATED** — Chưa thực hiện. Bước kế tiếp là thu các ca positive/negative khi xe đỗ theo [protocol hiện hành](../audit/DMS-PHONE-STUDY-PROTOCOL.md), với nhãn độc lập theo người và phiên. Chỉ xét target warning sau đánh giá độc lập. Runtime tiếp tục trả UNKNOWN khi thiếu bằng chứng. Giữ general head-distraction/eye-fatigue riêng.

Chi tiết kiểm thử phiên cloud nằm trong [validation matrix](../audit/VALIDATION_MATRIX.md). Các mục backlog và hướng dẫn webcam phía trên vẫn áp dụng.
