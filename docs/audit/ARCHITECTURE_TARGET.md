# DMS — kiến trúc đã triển khai

## Ghép scheduler L2CS từ Windows · 29/11/2026

`useL2csGaze` dùng `DeadlineAwareInferenceController` để đặt khoảng cách giữa các request theo p95, tỷ lệ stale và tỷ lệ lỗi. Xử lý vẫn một request mỗi lượt qua `createVisionRequest`. Giới hạn độ tuổi kết quả vẫn 750 ms. Lỗi mạng trước mẫu độ trễ đầu tiên cũng giảm nhịp. Bảng chẩn đoán đọc sự hiện diện WebGPU, WebNN, WebCodecs và trạng thái isolation. L2CS tiếp tục suy luận qua API backend.

Cockpit giữ đăng nhập và báo cáo Cloud, bổ sung điều khiển scheduler từ Windows và hiển thị Debug AI sau footer khi mở công cụ kiểm tra. Quy tắc xử lý UNKNOWN và cổng xác nhận nhìn điện thoại giữ hợp đồng hiện hành.

## Luồng đăng nhập và báo cáo

`DmsAuthFrame` dùng chung bố cục cho đăng nhập, kiểm tra phiên và mất kết nối. Khi trình duyệt báo đã có mạng, guard kiểm tra lại token đang giữ với máy chủ trước khi mở cockpit. Đăng xuất chốt phiên trước, gửi yêu cầu thu hồi đúng token ban đầu và chỉ xóa dữ liệu xác thực nếu token đó vẫn còn hiện hành. Giao diện xác nhận thu hồi khi server trả `ok: true`.

`SessionReports` dùng chung bộ lọc cho Phiên lái và Báo cáo. Cả danh sách và chi tiết đang mở tải lại khi nhận xác nhận đóng phiên. Kết quả tải thành công gần nhất có thể xem khi refresh lỗi, còn xuất dữ liệu cần một lần đọc thành công. Ngày giờ hiển thị và nhóm ngày dùng múi giờ thiết bị. CSV tiếp tục dùng UTC. Bản in giữ đúng bộ lọc và phân trang theo bảng.

Route danh sách phiên lấy danh sách theo quyền hiện có, sau đó đọc tổng cảnh báo cho các mã phiên được trả bằng một truy vấn tham số hóa. Tổng hợp từ các bản ghi đã lưu. Trạng thái ngày kết thúc sai định dạng và trường thiếu có biểu diễn riêng.

## Cockpit giám sát

`CockpitNavigation` trình bày cùng các trang bằng thanh bên desktop hoặc menu Thêm trên mobile. Camera giữ cùng video element và bộ điều khiển khi chuyển trang. Nút camera dùng cùng các hành động runtime ở màn hình chính và thanh thu gọn của báo cáo/cài đặt. Khi được bấm ngoài màn hình chính, thao tác mở camera đưa người dùng về vùng xác minh.

Trước khi máy chủ cấp phiên, thẻ giám sát hiển thị bước chuẩn bị hoặc xác minh. Chỉ phiên được cấp quyền mới hiển thị trạng thái attention và số đo trực tiếp. Khi health lỗi, giao diện ẩn kết quả quan sát cũ. Cảnh báo mức warning/critical có nhãn trong khung camera trên mobile và trạng thái live vẫn do thẻ giám sát đọc cho trình đọc màn hình.

`/test3` và `/test5` dùng nút đăng xuất trong cockpit. Hành động đến từ `DmsProtectedRoute`, vẫn chờ cleanup phiên trước khi thu hồi token. Các trang bảo vệ khác tiếp tục dùng thanh phiên mặc định.

## A02 — Khôi phục đóng phiên

`useSessionCloseQueue` sở hữu hàng đợi của driver và API hiện tại. Mỗi phiên có một snapshot đã chuẩn hóa theo `sessionAlerts.js`, lưu đồng bộ trước keepalive POST. Pause, Stop, logout, teardown và pagehide dùng chung hành động chốt snapshot. Hàng đợi tự phục hồi sau reload/reconnect, giới hạn mỗi tab một request và dùng exponential backoff có jitter. Nếu HTTP xác nhận, xóa snapshot và làm mới lịch sử đang xem. 401 giữ snapshot chờ xác thực. Lỗi quyền không chặn các phiên còn gửi được. Dashboard và diagnostics chỉ dùng trạng thái và số đếm cần thiết.

Route end có `elapsed_ms` tùy chọn, đo từ lúc browser nhận start và chốt lúc dừng theo đồng hồ monotonic. Backend nhận thời gian này như báo cáo client và giới hạn trong tuổi phiên theo đồng hồ server. Hợp đồng terminal idempotency và transaction ghi tổng vẫn giữ nguyên.

## A01 — Cảnh báo kết hợp trong báo cáo phiên

`dms/sessionAlerts.js` dùng chung taxonomy cho outbox và report, giữ các loại hiện có cho CSV. Tracker ghi onset trong phiên đang active. HIGH_RISK lấy từ attention verdict của backend. UNKNOWN giữ trạng thái đợt trước cho đến khi có quan sát hợp lệ khác. Cảnh báo thành phần giữ tổng độc lập. Cockpit hiển thị tổng theo loại và số cảnh báo kết hợp đã được server xác nhận. Outbox gửi tổng `target_count`, đóng phiên mang `final_counts`; backend dùng hợp đồng cũ và phép MAX cho retry.

## V6.4 — 28/11/2026

Gaze REST có warm-up/FP32 eval Conv–BN folding/channels-last, hash-pinned checkpoint không đổi. `createVisionRequest` giới hạn start-to-start và idempotent start; không queue crop cũ. Phone Socket.IO capture metadata vào `PhoneObservationHistory`≤8/750ms, nearest capture pairing≤300ms; latest failed/stale/context khác không được hồi sinh history. Reference zones chỉ diagnostics, không target evidence hay general gaze warning mới.

`PhoneStudyPanel`→`PhoneStudyRecorder`: explicit consent+stationary, pseudonymous person/recording tokens, bounded scalar RAM, context-change stop, local explicit export và blank observer labels. `Evaluate-DmsPhoneStudy.py` read-only dùng participant/recording-disjoint manifest, independent interval labels, coverage/UNKNOWN và conservative exposure; không train/promote. Auth/enrollment/grants/session/history/camera/ADAS boundaries giữ nguyên. [V6.4 handoff](../reviews/DMS-V6.4-PHONE-ATTENTION-PRODUCT-ROADMAP.md).

## Follow-up — 28/11/2026

App pages tải theo route, `RoutePage` cung cấp Suspense/error/reload và 404 recovery; DMS/admin guards vẫn bao ngoài trang lazy. Shared `createVideoFrameGate` ưu tiên presented-frame counter, fallback media time; chặn RAF lặp/paused/ended, bind source/resolution/context. Frame pump có generation riêng và gate Hands ngay lúc capture sau await FaceMesh; phone sender dùng cùng helper/camera. Gaze resize xóa validity cùng pixel buffer; capture yêu cầu clock hữu hạn, không nằm tương lai và đúng video/stream. Offline evaluator tính exposure theo annotated windows, kiểm dữ liệu trước khi đếm. Không đổi thresholds/models/schema.

`Get-DmsProcessIdentity` cung cấp reason codes cho PID/start-time/executable checks; readiness chỉ chờ metadata chưa đọc được tới deadline, không coi TCP listener là đủ khi chưa xác minh ownership. Wrong executable hoặc recycled PID bị từ chối ngay; Stop dùng cùng ownership check. [Bằng chứng/giới hạn](../reviews/DMS-STABILITY-FOLLOWUP-2026-11-28.md).

## V6.3.x — cockpit restoration (27/11/2026)

Hoàn thiện tiếp: `DemoAppWorkspace` nhận `runtime.hand.app`, tách app đang mở khỏi menu; map tái dùng `OtoLiveMapPanel` ở embedded mode/GPS opt-in, audio local có generation cancellation và pause khi DMS warning, phone là local simulation. Session/control loss unmount các app. Virtual screen chỉ mount khi mở. Head3D vẽ theo thay đổi, giữ drawing buffer của canvas nhỏ và bắt buộc redraw khi resize; dọn cache listeners trong context-lost trước khi dùng lại renderer sau restore. Probe pixel/mobile/desktop và ba recovery cycles/unmount không invalid GPU operations. L2CS có shortcut cạnh camera, cùng state và request owner hiện có.

- `VirtualHandScreen` + `VirtualHandController`: cùng Hands observation refs/classifier V6.2, surface pointer riêng, dwell/pinch, confidence/session gate, timeout mất tay và cooldown dispatch chung. Menu ngoài panel thu gọn; không camera/graph/inference mới.
- `DriverHead3D` phục hồi composite geometry của Head3D legacy, đọc pose/mắt/L2CS từ refs, renderer20Hz tối đa và dispose geometry/material/RAF/observer khi unmount. Freshness dùng `performance.now()` lúc xử lý, tránh timestamp RAF đầu frame đi trước observation.
- `SessionHistoryPanel` đọc endpoint history có ownership hiện hữu khi người dùng mở; không tự fetch/write history trong test thật. Phone ONNX decoder yêu cầu exact class-zero phone metadata và schema5channels; PhoneGazeFusion bind thêm session.
- Chi tiết/giới hạn webcam và independent target evaluation: [báo cáo restoration](../reviews/DMS-FULL-COCKPIT-RESTORATION-REPORT.md).

Follow-up27/11: executable paths được canonical hóa trong Python selector và process identity checker, tránh mixed-separator PATH bị hiểu thành backend-exit. Không bỏ PID/start-time/exe checks; readiness phân biệt exit với identity mismatch. Đã hai lifecycle cycles thật bằng activated/PATH Python3.11.9, không explicit PythonPath. [Bằng chứng](../reviews/DMS-V6.3-STARTUP-PATH-FIX.md).

Startup follow-up V6.3: `DmsRuntime.ps1::Resolve-DmsPython` chọn explicit `-PythonPath`, sau đó backend-local venv, sau đó activated/PATH; preflight dùng cùng interpreter và kiểm tra dotenv trước start. Stop/failed-start cleanup chỉ force-stop process đã qua ownership check, bỏ prompt Y/N. Đã actual lifecycle2cycles trên venv3.11.9; không đổi API/identity/schema. Chi tiết [startup repair](../reviews/DMS-V6.3-STARTUP-REPAIR.md).

## V6.2 — cập nhật gaze/hand

**V6.3 supersedes runtime status:** DB local read-only và hai chu kỳ lifecycle đã PASS. Attention transport có watchdog750ms độc lập frame callback; health failure đưa presentation về UNKNOWN. L2CS có authenticated prepare/warm-up riêng trước crop mới, CPU channels_last với threads bounded, telemetry latency/stale và retry. PhoneTargetAssociationAdapter là seam chưa qualified; thêm session binding, không tạo false target. AudioAlertController sở hữu timer/context và unlock theo gesture; ValidationPanel xuất whitelist scalar opt-in/RAM. Không đổi identity/grants/schema. Xem [V6.3](../reviews/DMS-V6.3-FINAL-STABILIZATION.md) cho bằng chứng và giới hạn.

`SmartDriverCockpit → DriverMonitorDMS → CockpitView` giữ quyền sở hữu một browser camera/frame pump. Một FaceMesh và một Hands browser graph cung cấp refs cho canvas; cockpit bỏ vòng legacy full-frame face-classifier REST liên tục. Eye/yawn/pose dùng compact `/api/dms/attention` có sẵn. Identity capture/approval vẫn là transaction riêng.

Hands21/42 landmarks dùng chung transform video; chỉ một hand mới được chuẩn hóa63features và gửi `/api/hand/predict`. Loader classifier mới chỉ sklearn, không tạo backend Hands graph. Controller yêu cầu phiên lái hợp lệ, confidence/debounce/cooldown, epoch/context/timestamp; hai tay/mất tay/stale không tạo action. Mapping cũ giữ labels, cockpit chỉ chọn ứng dụng demo.

`useL2csGaze → captureGazeCrop → createVisionRequest → /api/gaze/estimate → GazeEstimationService`: crop RGB nhỏ, một in-flight request, lazy pinned safetensors PyTorch CPU, bật/tắt và rate riêng. Auth/driver check không cấp quyền từ inference. `GazeDirectionOverlay` chiếu vector L2CS camera sang video, không lấy head pose làm gaze. Calibration RAM gắn camera/resolution/driver/stream/session; fusion giữ target UNKNOWN cho tới khi adapter được đánh giá. PhoneAttentionAnalyzer V6.1 tiếp tục sở hữu warning gate.

Không schema/migration hoặc thay identity/model cũ. DB hiện lỗi kết nối2003; production webcam/Telegram/history chưa xác minh. [Báo cáo V6.2](../reviews/DMS-V6.2-GAZE-HAND-INTELLIGENCE.md).

## Lịch sử V6

Cập nhật 26/11/2026. Xem [báo cáo V6](../reviews/DMS-V6-SMART-COCKPIT-PROGRESS.md).

- `App.jsx`: `/test3` và `/test5` qua `DmsProtectedRoute`; app authentication tách khỏi face enrollment/verification và driving session.
- `cockpit/SmartDriverCockpit.jsx` tái sử dụng `DriverMonitorDMS` trong `testdata/thucmuctest.jsx` qua prop `renderCockpit`. Engine V5 vẫn sở hữu một camera, FaceMesh/Hands, attention transport, phone tracker, audio và outbox. JSX legacy được giữ để tương thích, chưa tách toàn bộ file lớn.
- `cockpit/CockpitView.jsx`: presentation, camera/face readiness, wizard và lifecycle. `driverFlow.js` sở hữu một transaction async; AbortController, freshness và generation ownership chặn callback cũ. `capture.js` lấy ba frame mới, chỉ giữ trong RAM.
- `data/api/cockpit.py`: entry challenge/verify, cancel và admin inspection. Mọi route có server authentication; entry grant chỉ có purpose `start_driving_session`, ràng buộc driver và app session, một lần, có expiry. Entry verify gọi cùng implementation `identity_verify`, không tin flag client.
- `data/identity_policy.py`: adapter seam cho geometry v1 và quality rejection. Không thay vector/schema/threshold cũ, không có embedding/PAD model mới. `UNVALIDATED`/`NOT_VERIFIED` là giới hạn thật.
- `api.py`: giữ enrollment/replace transaction và Telegram/admin approval có sẵn. End session khóa row, merge monotonic final alert totals và đóng phiên cùng transaction; alert mới sau end bị từ chối. SQL mới có contract tests MySQL/Postgres, chưa chạy ghi DB thật.
- Auth admin là quyền quản trị; app session là yếu tố xác thực chính của prototype. Geometry match chỉ cấp quyền monitoring cho driver đã được cấp tài khoản, không xác nhận owner và không điều khiển xe.

Giới hạn: legacy `is_owner` còn trong API tương thích; V6 diễn giải là match geometry. Không có PAD, 1:N recognition, chống giả ảnh, identity benchmark hoặc end-request queue bền vững khi browser crash. ADAS không nằm trong lần refactor này.

## V6.1 — vision presentation và phone attention

`VisionOverlay.jsx`/`visionGeometry.js` đọc cùng FaceMesh observation refs trong engine, render canvas trong cockpit thay vì bị bỏ qua bởi early return. Dùng một mapping contain/cover/mirror, resize/DPR/RAF cleanup; không tạo MediaPipe hoặc webcam thứ hai. Legacy renderer được thay bằng cùng component; 468 points được vẽ nhưng thiếu iris không tạo gaze.

`DriverGazeEstimator` là relative iris geometry có hiệu chuẩn trong RAM, không phải target model. `PhoneAttentionAnalyzer` tách object visibility, relative gaze và qualified target evidence theo camera/driver/stream/frame/time. Production không có target adapter được đánh giá nên chặn phone warning khi chỉ có YOLO/nhìn xuống; giữ general distraction riêng. Chỉ `phoneAttention.warning` được dùng cho phone audio/history/bridge. Backend serializer ghi rõ visibility-only, không tự suy gaze.

Không đổi mô hình, identity profile, schema hoặc auth/grants. Positive target adapter chỉ tồn tại trong test fixture. Details/evidence: [V6.1 report](../reviews/DMS-V6.1-AI-VISION-FIX-PROGRESS.md).

## V9 focused seam (2026-12-11)

`pairedTargetGeometry` in the frontend synchronization module emits only bounded, synchronized diagnostic box/origin coordinates to the opt-in Phone Study. It does not feed `PhoneTargetAssociationAdapter` or grant phone confirmation. `RoadObjectDetector` checks local trust plus a pinned SHA-256 before invoking the `.pt` loader. See `docs/ai/AI_SYSTEM_BASELINE.md` and `docs/ai/ADAS_MODEL_STATUS.md`.

## V9 M2 fail-closed seams (2026-12-11)

The compact authenticated `/api/dms/attention` contract owns eye/mouth/head observations and timestamped temporal state. Missing eye intervals carry no open/closed exposure; PERCLOS is unavailable until both minimum observed seconds and window coverage are met. Missing face returns `UNKNOWN` and clears live closure/distraction durations; a confirmed yawn keeps its rearm guard until an observed close. Additive `perclos_coverage` exposes measurement availability without claiming calibrated probability. Eye, yawn and head evidence remains separate in `active_signals`; head `DOWN` is distraction, never phone fixation.

The Phone Study scalar exporter and its grouped evaluator remain diagnostic. Neither can set production phone target confirmation without a reviewed predictor and independent labels. ADAS object perception is a separate road-video domain: trust/hash refusal or inference failure remains unavailable and risk `UNCERTAIN`. The offline attention evaluator reads separate telemetry and observer labels and cannot train, promote, authorize a driver, or send an alert. No DB, biometric, UI or model artifact migration is part of M2.

## V9 driver intelligence seam (2026-12-11)

`TemporalFeatureEngine` reads scalar attention, phone, calibrated-reference L2CS and hand observations into a bounded per-driver/session/camera/stream window. It does not infer models, own media, or persist identity data. `DriverStateFusion` maps fresh backend signal codes and eye/head coverage to descriptive states with reason/timeline fields. The Cockpit consumes these as technical explanations only; the existing backend attention and phone target gates remain authoritative for alerts. Offline grouped evaluator/trainer scripts are separate and never loaded by runtime. See `docs/ai/DRIVER_STATE_CONTRACT.md`.

## V9.5 Driver Copilot seam (2026-12-12)

The temporal scalar adapter now exposes 2/10/30-second summaries while retaining its 5-second fusion decision window. Separate `DriverActionRecognizer` and `GazeZoneTracker` take fresh same-context source data and emit candidate-only geometric action/reference-zone diagnostics. `PersonalBaseline` requires an explicit session calibration request and cannot alter backend thresholds. `ScenarioLab` replays isolated synthetic fixtures through these modules and a simulated alert lifecycle; it never calls production alert, audio, Telegram or vehicle-control paths. `modelHealthFromFeatures` maps fresh availability to registry contracts without inventing version or latency. The Cockpit only presents these diagnostics. Offline state/action RF and histogram boosting trainers remain disconnected and require independent grouped real data. No DB, biometric artifact or existing alert contract changes.

## V10 diagnostic seam (2026-12-12)

`DriverInsightTracker` consumes only the existing temporal feature, fusion and explicit session baseline outputs. It owns bounded in-memory PERCLOS samples and state transitions; quality and anomaly calculations are pure scalar adapters. The Cockpit receives `driverIntelligence.insights` for technical presentation, while backend attention and phone target logic retain all production alert decisions. Scenario Lab reuses the same tracker with 16 synthetic fixtures; replay timing is scoped to rule execution. `Evaluate-DriverInsights.py` is offline and cannot import runtime models, persist biometric data or promote artifacts. This avoids duplicate camera acquisition or inference and keeps missing data as UNKNOWN.
