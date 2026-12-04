# DMS V6.3.x — Full Cockpit Restoration & AI Integration

## Kết quả tiếp nối — 28/11/2026

Chi tiết mới nhất: [stability follow-up](DMS-STABILITY-FOLLOWUP-2026-11-28.md). Những con số bên dưới mục này là lịch sử các lượt trước.

- Sửa frame đứng hình bị xử lý lại cho Hands/phone; ưu tiên presented-frame counter và gate riêng tại Hands capture để tránh media clock/await FaceMesh làm lặp ảnh. Sửa gaze canvas valid sai sau resize, lấy mẫu identity nhận timestamp tương lai và evaluator gộp false runs qua khoảng mất dữ liệu.
- Tải frontend theo route, giữ auth guard; entry JS từ khoảng1.677,21kB xuống247,79kB. Có loading/error/reload và 404 recovery; không phải benchmark FPS hoặc tổng dung lượng JavaScript.
- **Backend190PASS/1SKIP; frontend214PASS; cockpit browser93PASS/0pageerrors/0invalidGL; production routes19PASS; real MediaPipe graph10PASS/13CDN200/0failed requests trên fake camera.**
- Lint0errors/2warnings cũ; buildPASS (Three.js chunk>500kB warning còn). Preflight/SELECT1PASS. Runtime19checks + Python selector5checks + negativepreflightPASS; hai start/health/stop cycles thậtPASS.
- Startup thêm reason codes, chờ metadata chưa đọc được có giới hạn nhưng vẫn từ chối wrong path/PID. Một mismatch generic ban đầu chưa có nguyên nhân OS xác định; không suy rằng hai chu kỳ PASS chứng minh hết mọi lỗi startup.
- 46/46 protected hashes không đổi. Không install/train/promote model, đổi `.env`/ADAS/auth guard, commit/push hoặc live Telegram/enrollment/history write. Webcam/audio/accuracy thật và gaze-to-phone target qualification vẫn NOT VERIFIED.

## Bổ sung hoàn thiện cockpit — 27/11/2026

Yêu cầu tiếp nối: hoàn thiện các phần còn thiếu rồi để người dùng kiểm tra một lượt. Snapshot86 source/docs files tại `.runtime/dms-cockpit-completion/before`; giữ worktree dirty và manifest46 protected files từ lượt trước. Các kết quả và hành vi trong phần này thay thế thông tin cũ tương ứng ở dưới.

### Các phần đã hoàn thiện thêm

- **Quick Apps có nội dung và thao tác thật:** `DemoAppWorkspace.jsx` mở từ gesture/pinch qua `runtime.hand.app`, thay cho chỉ thông báo đã chọn. Bản đồ dùng lại `OtoLiveMapPanel` với `embedded=true`, giữ camera/cảnh báo không bị modal che; không xin GPS khi mở. Nút Làm mới vị trí dùng browser permission và hiển thị lỗi nếu bị từ chối. Tile server/GPS còn cần kiểm trên mạng và thiết bị thật.
- **Nhạc demo:** `demoAudio.js::DemoAudioPlayer` phát giai điệu WebAudio local khi bấm Phát, có dừng/volume; không autoplay bằng gesture. Epoch chặn resume về muộn sau pause/dispose; một oscillator/timer; dọn nodes/context khi đóng/chuyển app, tắt controls hoặc mất phiên. DMS cảnh báo tự pause và chặn phát lại trong lúc cảnh báo. Có link Spotify chỉ mở do người dùng bấm.
- **Điện thoại demo:** chọn liên hệ hư cấu, trạng thái CONNECTING→CONNECTED, đồng hồ và Kết thúc. Không tel/network message/call, không tạo phone distraction event. Timer được dọn khi app đóng/mất phiên.
- **Hand lifecycle:** mở menu và app được tách riêng; hạ tay đóng menu nhưng không tự chọn app mới. Tắt controls/tracking, pause/end/camera loss đóng workspace. Virtual screen chỉ mount khi cần, không còn setState10Hz khi camera/menu tắt. Qualification kiểm label/confidence/timestamp/context của classifier; hand-lost timeout đo từ timestamp capture, tránh kéo dài do callback về trễ.
- **Gaze dễ bật:** công tắc L2CS gaze cạnh camera dùng chung state với panel nâng cao; không tạo request loop thứ hai. Target association vẫn UNKNOWN khi chưa có independent evaluation, không ép CONFIRMED để hoàn thiện UI.
- **3D recovery/performance:** bỏ lượt vẽ GPU khi pose/eye/gaze/mouth/kích thước không đổi; tối đa20Hz khi đổi, không quảng cáo là FPS camera. WebGL loss xóa trạng thái tracking, dừng RAF; restore dùng cùng renderer. Đã tái hiện và sửa INVALID_OPERATION do disposal listeners của cache GPU cũ: dispose tài nguyên khi context đang lost, giữ CPU geometry để upload lại sau restore. Visual QA bắt thêm canvas trắng sau resize khi không vẽ liên tục: renderer nay giữ drawing buffer của canvas nhỏ và invalidates signature sau resize, không reset buffer nếu kích thước không đổi. Probe kiểm pixel thật trên static/mobile/desktop cùng ba loss/restore cycles/unmount PASS,0invalidGLoperations; đã xem `head-final-pixels.png`.
- **Map hooks/launcher:** dependencies primitive cho MapResizeAndFollow, giảm3warning map. `Start-DmsDevelopment.ps1 -NoExternalIntegrations` nay in đúng Telegram/polling/messages disabled, thay dòng polling gây hiểu nhầm. Không thay `.env` hoặc cấu hình bot.

### Checkpoint kiểm thử lượt hoàn thiện

| Kiểm tra | Kết quả / phạm vi |
|---|---|
| Backend3.11.9 |184PASS/1SKIP,185total,exit0; backend source không đổi trong lượt này|
| Frontend unit |204PASS,exit0; có4demo audio lifecycle/race tests và hand timeout test mới|
| Lint |0errors/2warnings,exit0; chỉ còn hai trang User cũ ngoài DMS|
| Build |PASS,exit0; main khoảng1.677kB/gzip475kB; bundle>500kB warning còn|
| Preflight/DB |PASS,SELECT1; no external integrations; không migration|
| Negative preflight |PASS,mô phỏng thiếu dotenv trong child environment; không uninstall|
| Runtime/Python selection |12+5checksPASS|
| WebGL recovery/pixel probe |16checksPASS,0pageerrors/0invalidGLoperations; pixel static/mobile/desktop, ba recovery cycles và unmount|
| Browser full |86PASS/0pageerrors/0invalidGLoperations; có pixel assertions sau resize; WebGL/audio/Leaflet UI thật, API/Socket.IO/MediaPipe/tiles/GPS mock, Chromium fake camera|
| Pinned MediaPipe graph |10checksPASS/0pageerrors,13CDNresponsesHTTP200/0failedrequests; graph/WASM/WebGL thật, fake camera640x480; API/auth/socket mock, không accuracy|

Lượt full browser đầu có83functional checks PASS/0pageerrors nhưng có warning GPU, đã giữ log và sửa. Lượt sau bắt lỗi GPU bằng assertion và không tính PASS. Final result được lưu riêng sau khi toàn bộ assertions thành công.

**Trạng thái bàn giao cuối:** frontend5173 và backend8000 GET HTTP200,DBavailable=true; checkpoint L2CS `-CheckOnly`PASS;46/46protected hashes không đổi. Browser và ViteQA5179 đã dọn bằng ownership checks; app/MySQL giữ chạy. Final browser86checks có kiểm pixel head, source cuối lint/buildPASS. Snapshots/logs của các lượt trung gian được giữ riêng để không làm mất bằng chứng lỗi đã sửa.

MediaPipe vẫn dùng đúng hai URL pin đã có. Browser tải runtime graph assets gồm WASM/data/TFLite từ CDN; không tải thêm checkpoint L2CS, không thay model artifacts trong repo. Hands callback45,3results/s đo trên pattern giả là bằng chứng graph chạy, không suy ra hand accuracy hay FPS toàn bộ DMS trên webcam người thật.

### Cách kiểm một lượt khi nhận bàn giao

Mở `https://127.0.0.1:5173/test3`, reload trang để lấy source mới. Đăng nhập, Ignition ON, chờ SESSION AUTHORIZED. Bật Virtual controls, một bàn tay `open`; dùng pointer/dwell/pinch hoặc gesture cũ chọn app. Bật L2CS gaze cạnh camera khi cần arrow, chờ model warm-up; panel nâng cao có calibration/status. Thử head/eye/yawn/audio/phone, hạ tay/hai tay, pause/end/reconnect/logout và lịch sử.

Telegram đang tắt trong tiến trình kiểm thử. Nếu chủ động kiểm approval Telegram thật, dừng app bằng Stop-DmsDevelopment rồi chạy Start-DmsDevelopment **không có** `-NoExternalIntegrations`, theo environment hiện hữu. Không có gửi Telegram, enrollment/replace hoặc DB write nghiệp vụ thật trong kiểm thử tự động. Webcam, audible sound, phone false positives và gaze-to-phone target accuracy vẫn NOT VERIFIED cho tới khi có phép thử thật/dữ liệu nhãn.

**Files thêm/đổi:** `cockpit/{DemoAppWorkspace.jsx,demoAudio.js,CockpitView.jsx,VirtualHandScreen.jsx,restoration.css}`, `dms/{DriverHead3D.jsx,virtualHand.js}`, `systeamdetectface/OtoLiveMapPanel.jsx`, `testdata/thucmuctest.jsx`, `tests/{demoAudio,cockpitRestoration}.test.js`, `tests/e2e/cockpit.completion.smoke.js`, launcher và tài liệu. No install/training/checkpoint download/commit/push/reset; model, `.env`, ADAS và auth guards giữ nguyên. Logs private ở `.runtime/dms-cockpit-completion/`, ảnh ở `output/playwright/dms-completion/`.

## Báo cáo lượt khôi phục trước — giữ lại bằng chứng lịch sử

Chốt kiểm chứng lượt trước ngày **27/11/2026**, workspace `D:\mirofish\dms-master-v3`.
Branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`.

Đã khôi phục virtual hand screen, con trỏ/pinch, đầu người 3D và lịch sử phiên vào cockpit; siết phone class contract, sửa đồng hồ render và binding fusion theo session. Automated/local checks PASS. **Webcam thật, accuracy và gaze-to-phone target vẫn chưa được xác minh.**

Ứng dụng được giữ chạy tại **https://127.0.0.1:5173/test3**; backend `http://127.0.0.1:8000`. GET frontend/health HTTP200, DBavailable=true. Telegram/external integrations tắt bằng environment tiến trình qua `-NoExternalIntegrations`; `.env` không đổi. Dòng launcher “Telegram updates: polling” vẫn mô tả config gốc, không phải bằng chứng bot đã chạy trong phiên này.

## Checkpoints M0–M7

| Milestone | Kết quả đã xác minh |
|---|---|
| M0 bảo toàn | Snapshot90 file tại `.runtime/dms-cockpit-restoration/before`;46/46 protected hashes không đổi. Baseline backend179PASS/1SKIP, frontend189PASS |
| M1 virtual hands | IMPLEMENTED + unit/browser mock PASS; chưa webcam |
| M2 đầu 3D | IMPLEMENTED + WebGL thật trên browser, tracking đầu/mắt bằng fixture; chưa webcam |
| M3 phone | Exact metadata/schema và real local ONNX blank-frame inference PASS; false-positive accuracy chưa đo |
| M4 gaze-to-phone | L2CS/canvas/calibration và session binding PASS; target confirmation chưa đủ điều kiện |
| M5 cockpit | Desktop/mobile/pointer/toggles/history PASS trên browser mock; đã xem screenshots |
| M6 auth | Backend + browser mock returning/new/replace-reject/approval/logout PASS; live biometric/TG/history writes chưa thử |
| M7 validation | Backend184PASS/1SKIP, frontend199PASS, browser70PASS/0pageerrors, lint/build/preflight/lifecycle PASS |

## 1. Root cause màn hình tay biến mất

`src/testdata/thucmuctest.jsx::DriverMonitorDMS` trả `renderCockpit(...)` trước legacy JSX chứa `HandQuickAppsMenu`. Trong cockpit V6.2, `QuickAppsMenu` lại nằm trong `<details>` của `HandControlPanel`, mặc định đóng. Vì vậy Hands graph, landmarks và classifier có thể hoạt động nhưng virtual menu không xuất hiện trong vùng dùng chính.

Đã kiểm source/Git log của `testdata`/`systeamdetectface` và các revision liên quan. Mapping cũ `open/no_sign/map/music/phonecall` được giữ; không thấy pinch implementation cũ trong các paths/history đã tìm. `HandQuickAppsMenu` cũ mở map/Spotify/tel; cockpit tiếp tục giới hạn các action ở ứng dụng demo theo V6.2, không tự mở cuộc gọi hoặc thiết bị thật.

## 2. Virtual hand screen đã phục hồi

`src/cockpit/VirtualHandScreen.jsx` được render riêng **ngay dưới camera**, ngoài panel thu gọn; tránh che khuôn mặt/cảnh báo. Dark glass/cyan, trạng thái tracking/selecting/action/lost, ba nút bản đồ/nhạc/điện thoại demo, con trỏ và hover progress.

Luồng: có phiên server hợp lệ → bật **Virtual controls** hoặc **Enable Hand Control** → một bàn tay → gesture `open` đủ confidence/debounce → menu mở. `no_sign`, nút đóng, tắt controls/tracking, mất phiên/camera hoặc mất tay kéo dài sẽ đóng menu. Hai tay được vẽ nhưng không có quyền điều khiển.

## 3. Gesture controls và mức bằng chứng

- `dms/handControl.js::GestureController` giữ classifier63 features wrist-relative/max-abs và mapping cũ.
- `dms/virtualHand.js::VirtualHandController`: index-tip pointer trên surface riêng theo tọa độ selfie; sensitivity0,6–1,8. Không dùng pointer này như một phép chiếu vật lý lên camera.
- Hover ≥600ms, pinch thumb/index so với palm width và giữ ≥120ms mới chọn. Cần release/cooldown để chọn tiếp; giữ một gesture/pinch không phát action mỗi frame.
- Mất tay: xóa pointer ngay, đóng sau1.200ms. Stale >750ms, hai tay, malformed/tiny hand, classification không đủ confidence, đổi handedness/context đều chặn chọn; đổi context đóng menu. Recalibrate/reset xóa state, không được quảng cáo là calibration ML.
- `performHandAction` có cooldown dispatch chung cho classifier và pinch để tránh hai đường cùng phát app action.
- Browser đã thử mở/đóng, settings thu gọn vẫn thấy menu, pointer di chuyển, pinch chọn nhạc/bản đồ, giữ lâu không lặp, hai tay, mất tay và đổi camera. **Graph/classifier trong ca browser là mock.** Route hand dùng artifact thật chạy riêng trên vector tổng hợp HTTP200; chưa chứng minh cùng một người thực hiện cử chỉ thật end-to-end.

## 4. Root cause đầu người 3D biến mất

`Head3D` vẫn còn ở legacy JSX sau early return, nhưng `CockpitView` chỉ có avatar chữ. Git HEAD và revision `11da29b` có composite procedural head; bản sau refactor nằm ở `src/features/dms/components/telemetry/Head3D.jsx`. Trong assets/paths đã kiểm không thấy GLB/GLTF head cần khôi phục loader.

## 5. Đầu người 3D đã khôi phục

`dms/DriverHead3D.jsx` dùng lại cấu trúc hình học cũ: cranium, jaw, nose, ears, eyes và mouth; thêm neck/pupils và L2CS vector. Đây là mô hình trực quan procedural, **không phải scan/nhận dạng khuôn mặt**.

`headPresentation.js::headPresentation` chỉ dùng pose hữu hạn, reason=ok, confidence≥0,5 và một face mới≤750ms. Pitch dương hiển thị cúi xuống; yaw phản chiếu theo selfie; roll cùng presentation. Kết hợp rotation ZYX. Mắt nhắm/lim dim/ngáp từ attention, gaze từ vector L2CS mới; không thay gaze bằng head pose. Khi mất mặt/stale: neutral + **NO FACE**, xóa gaze, ẩn pupils không có eye evidence. Chưa xác minh dấu theo cơ thể trên webcam.

Browser thực sự tạo WebGL canvas, kiểm ba góc, tắt/bật lại chỉ có một canvas, resize/mobile và NO FACE reset. Một renderer/RAF tối đa20Hz, pixel ratio≤1,5; dispose geometry/material, renderer/context và ResizeObserver khi unmount. Chưa có profile chứng minh hiệu ứng không làm giảm FPS toàn hệ thống.

Lỗi thời gian được tái hiện trong browser: RAF timestamp là đầu frame, observation có thể được ghi muộn hơn ngay trong frame đó, làm observation mới bị coi là future. `DriverHead3D`, `VisionOverlay`, `GazeDirectionOverlay` nay dùng `performance.now()` tại lúc xử lý. Không nới freshness gate.

## 6. Phone detector và false positives

Artifact thật: `DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx`,12.161.678bytes, ONNX Runtime CPU. Input float `[1,3,640,640]`; output `[1,5,8400]`; metadata **`{0:'phone'}`**. Model hiện có là single-class phone, không phải COCO80class bị gán tất cả thành phone.

Pipeline đã kiểm tại `data/api/api.py::{load_phone_yolo_model,_validate_phone_onnx_contract,_yolo_onnx_detect,_yolo_letterbox}`: BGR→RGB, float32/255, CHW, letterbox114, decoder5channels, NMS IoU0,5, undo padding/scale, normalized coordinates; frontend lọc label phone, frame/stream/timestamp và cùng contain/cover/mirror transform.

**Lỗi code đã xác nhận:** loader cũ chỉ tìm substring `phone`, nên metadata như `headphones` cũng có thể vượt kiểm tra. Đã đổi thành exact một class0 `phone/cell phone/mobile phone`, xác minh input/output layout cả khi gọi decoder trực tiếp; loại width/height≤0 trước NMS. Test wrong labels/multiclass/shape/NaN/negative/NMS/portrait/wide PASS. Phone boxes độc lập với chế độ ẩn FaceMesh và vẫn có toggle riêng.

**Chưa xác nhận:** vật thể phía trái trong ảnh người dùng nhắc có phải false positive của model hay không. File yêu cầu không đính kèm ảnh đó; không tự đoán object/class thực tế từ mô tả. Artifact đã mang đúng class phone nên sửa metadata gate chưa chứng minh giảm false positives của artifact hiện tại. Không đổi threshold, không train/replace weights, chưa có precision/recall/mAP hoặc độc lập negative set. Blank-frame inference thật187,01ms/0boxes chỉ chứng minh pipeline thực thi.

## 7. Gaze-to-phone

Giữ L2CS-Net thật: crop mặt từ cùng video/FaceMesh → authenticated async REST → hash-pinned service → vector/arrow/calibration. Có warm-up, một in-flight request, latest frame, stale/context rejection. Arrow bật trong GAZE TRACKING khi bật L2CS; mặc định L2CS tắt để người dùng chủ động chọn tải CPU.

`PhoneGazeFusion` nay kiểm thêm sessionId; nguồn cũ từ phiên trước không được dùng cho phiên mới. UI phân biệt phone visibility, L2CS forward/down, gaze unknown và lý do target unknown. Không có dữ liệu để gọi “looking at another object” hay “looking at phone confirmed”.

`PhoneTargetAssociationAdapter` chưa có independently evaluated predictor/release record. Do đó runtime **không phát GAZE_AT_PHONE_CONFIRMED**; phone visible/held/down/2D intersection/sáu calibration references không tạo audio/history phone. `PhoneAttentionAnalyzer` giữ ngưỡng thử nghiệm2.500ms, configurable qua constructor, chỉ có tác dụng sau qualified target evidence. Positive duration/release là synthetic fixture, không phải positive webcam test.

## 8. Model inventory và performance mới

| Model | Kết quả thật trong phiên | Accuracy / giới hạn |
|---|---|---|
| `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` | Hash-pinned service, warm-up +12Flask routes trên crop RGB hằng PASS; CPU4threads | Không angular error/target accuracy; Gaze360 upstream; weights research notice giữ nguyên |
| `backend/driver_training/models/hand_model.pkl` | Artifact thật,63features, năm labels, route200 | sklearn training1.6.1/runtime1.7.2 báo VERSION_MISMATCH; chưa đánh giá người thật |
| `backend/driver_training/models/phone_yolo.onnx` | Exact contract + blank-frame inference PASS,187,01ms/0boxes | Không phone recall/mAP/false-positive benchmark |
| `backend/driver_training/models/landmark_model.pkl` | Không sửa, không probe lại | Legacy face classifier; không còn full-frame loop trong cockpit |
| Browser MediaPipe FaceMesh/Hands | Giữ versions/graph/frame pump hiện hữu; browser suite mới dùng mock | Real CDN/WASM probe của phiên V6.3 trước là lịch sử; không chạy lại graph thật trong phiên này, webcam NOT VERIFIED |

L2CS hash giữ nguyên `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`.

Probe mới trên Python3.11.9, torch CPU, crop tổng hợp224px, mock auth, Flask in-process, không DB/Telegram:

- Warm-up3.126,87ms;12requests median**261,21ms**, p95**326,13ms**;0/12 vượt750ms.
- Process RSS15,91→491,70MiB; process CPU time16,531s trong wall11,878s gồm import/load/waits. Đây không phải peak RSS hay CPU% toàn máy liên tục.
- CUDA false; GPU memory N/A cho inference PyTorch. Chưa profile GPU/WebGL renderer.
- FaceMesh/Hands/gaze accepted fps, YOLO TX/RX, inference/HTTP latency và attention age có telemetry trong UI. Các số fps/25ms từ mock screenshot **không phải benchmark DMS thật**.
- Full webcam pipeline median/p95, FPS, CPU%, memory pressure và tác động bật/tắt3D: **NOT VERIFIED**.

Không cài package, tải checkpoint hay train model trong phiên restoration này.

## 9. Thay đổi UI

Trái: human head3D, face/eye/head/gaze và driver identity. Giữa: camera/FaceMesh/iris/gaze/phone/hands, independent toggles và virtual surface ngoài camera. Phải: attention/PERCLOS/blink/head/phone, hand/gaze controls thu gọn và health. Dưới: measurements, current session, synced alerts, local observation timeline, lịch sử server và Debug AI có toggle.

`SessionHistoryPanel` phục hồi endpoint `/api/driving/sessions` đã có ownership; chỉ fetch khi mở, timeout/abort, không biến lỗi thành “lịch sử trống”. Không ghi DB từ component. Nút virtual chọn ứng dụng demo thật trong UI; không tự gọi điện, mở Spotify hay điều khiển cơ cấu xe.

Đã xem `output/playwright/dms-restoration/{virtual-desktop,virtual-mobile,after-monitoring-desktop,after-monitoring-mobile}.png`. Browser assertions kiểm no horizontal overflow và overlay mapping. Ảnh dùng camera/landmarks giả, không ảnh biometric thật.

## 10. Authentication và enrollment

Không sửa auth/identity/enrollment/grants/Telegram endpoints hoặc schema. AST so với snapshot cho thấy api.py chỉ đổi ba definitions: `_validate_phone_onnx_contract`, `load_phone_yolo_model`, `_yolo_onnx_detect`.

Browser mock PASS: returning driver không enroll lại; new enrollment chờ phê duyệt; approved enroll một lần; replacement pending/rejected không gọi register/ghi đè hồ sơ; unknown face không owner/session; reject/cancel không start; fallback approval không gắn nhãn face matched; pause/disconnect mất quyền; logout end session trước revoke token. Backend suite bao gồm auth/ownership/grants/identity/replace/session/replay regressions.

Đây không phải live approval, PAD/liveness hay identity accuracy. Không thử Telegram thật, enroll/replace thật hoặc history write thật trong phiên.

## 11–13. Backend, frontend và browser tests

| Lệnh / probe | Kết quả cuối | Phạm vi |
|---|---|---|
| Python3.11.9 `-B -m unittest discover -s tests -v` | **184PASS/1SKIP**,185total,exit0 | Synthetic/in-process/mock; optional ByteTrack skip ngoài DMS |
| `node --test tests/*.test.js` | **199PASS**,exit0 | Có10restoration tests; hand/face/phone/gaze/auth transports |
| `npm.cmd run lint` | **0errors/5warnings**,exit0 | Warning cũ ở User và OtoLiveMapPanel; không thêm warning |
| `VITE_API_BASE=/` + `npm.cmd run build` | **PASS**,exit0 | Main1.671,18kB/gzip473,52kB; bundle warning>500kB còn |
| `cockpit.restoration.smoke.js` qua Playwright CLI/Chrome | **70PASS/0pageerrors** | WebGL/canvas/UI thật; MediaPipe/API/Socket.IO mock, camera Chromium fake |
| Hand/phone real-artifact probe | **PASS** | Local weights + input tổng hợp, auth mock, không DB |
| L2CS real weights +12routes | **PASS** | Crop tổng hợp; không accuracy/TCP/webcam |
| Startup `-CheckOnly`, read-only DB | **PASS** sau bật lại MySQL local | SELECT1, không migration |
| `Test-DmsLifecycle.ps1` | **2cyclesPASS** | Actual start/health/frontend/stop; external integrations disabled |
| Runtime/Python selector scripts | **12+5checksPASS** | Ownership/path/selection regressions |
| Final GET frontend/health | **HTTP200**,DBavailable=true | App giữ chạy trên5173/8000, MySQL local chạy |
| Protected hashes | **46/46unchanged** | `.env`, model files, ADAS backend, frontend auth |

Các lượt browser trung gian timeout được giữ trong private logs; không tính là PASS. Đã sửa RAF clock bug và sửa fixture: Unicode selector sai do pipeline PowerShell, chờ đủ478points, đường Driver setup đúng và heartbeat server Socket.IO. Fixture cũ thiếu ping gây reconnect/reset calibration sau45s; sửa fixture, không tắt reset/freshness trong ứng dụng. Lượt cuối70checks hoàn tất.

## 14. Webcam acceptance — NOT VERIFIED

App sẵn cho người dùng thử, không tự bật camera thật hoặc dùng credentials thật. Chưa nhận kết quả webcam tại thời điểm chốt.

1. Đăng nhập tài khoản có sẵn, Ignition ON, chờ SESSION AUTHORIZED; không bypass approval.
2. Bật Virtual controls, một tay mở; kiểm classifier label/confidence. Di chuyển pointer, giữ nút rồi pinch; giữ lâu, đổi gesture, hai tay, hạ tay và reconnect. Ghi false actions/phút và số action/lần.
3. Bật L2CS trong GAZE TRACKING, chờ warm-up, bắt đầu1–2fps; kiểm forward/left/right/up/down, kính/ánh sáng, đầu-mắt khác hướng, mirror và sáu calibration references. UNKNOWN không được ép thành target.
4. Thử nhắm mắt/lim dim/ngáp/head turn, nghe audio thật. Phone visible/nhìn xuống không được tạo phone warning khi adapter chưa qualified.
5. Đo30–60s sau warm-up với các module cùng bật, rồi tắt3D/L2CS/Hands từng cái; ghi fps/median/p95/stale rate/CPU%/RSS. Chỉ lưu video/ảnh khi có consent, không đưa biometric/secrets vào report công khai.

## 15. Blockers và ưu tiên tiếp theo

1. Webcam acceptance và đo gesture false actions, head/gaze signs/mirror, drowsiness/yawn/audio end-to-end trên máy demo.
2. Có ảnh/video phone/negative objects có consent và nhãn độc lập để tái hiện false positive đã phản ánh; đo precision/recall theo người/phiên/ánh sáng trước khi tune hoặc train.
3. Đánh giá hand_model trên người thật và xử lý sklearn compatibility có evidence; không thay artifact chỉ để tắt warning.
4. Xây dựng/đánh giá gaze-to-phone target adapter với camera calibration/ground truth trước khi promote confirmation/2,5s warning. Hiện tại đây là chức năng **chưa hoàn thiện có chủ đích** vì thiếu bằng chứng.
5. Live auth/approval/enrollment/history trên DB demo bằng thao tác chủ động của người dùng, rồi profile/tối ưu3D/bundle theo dữ liệu. Không tuyên bố đủ chuẩn an toàn/bảo vệ chỉ từ automated PASS.

MySQL2003 đầu phiên do service local không chạy; đã bật XAMPP hiện hữu và xác nhận SELECT1/lifecycle/health PASS. Không thay credentials, `.env` hoặc schema. Startup sẽ lại fail nếu dịch vụ bị dừng.

## 16. Run instructions và handoff

Hiện có thể mở trực tiếp **https://127.0.0.1:5173/test3**. Browser QA và Vite5179 đã đóng; MySQL + app5173/8000 giữ chạy cho người dùng. Telegram đang tắt trong tiến trình này.

```powershell
Set-Location D:\mirofish\dms-master-v3
# Preflight: cần MySQL local hiện hữu đang bật
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly -PythonPath D:/mirofish/AI-DRIVER-MONITORING-SYSTEM-DMS/.venv/Scripts/python.exe
# Khởi động để thử camera; không gửi/poll Telegram trong phiên này
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -PythonPath D:/mirofish/AI-DRIVER-MONITORING-SYSTEM-DMS/.venv/Scripts/python.exe
# Dừng app bằng ownership checks; MySQL được quản lý riêng
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

```powershell
Set-Location D:\mirofish\dms-master-v3\DiQuaMuaHaa\backend
& D:/mirofish/AI-DRIVER-MONITORING-SYSTEM-DMS/.venv/Scripts/python.exe -B -m unittest discover -s tests -v
Set-Location D:\mirofish\dms-master-v3\DiQuaMuaHaa\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build
```

**Relevant source:** `src/cockpit/{CockpitView,VirtualHandScreen,HandControlPanel,SessionHistoryPanel}.jsx`, `restoration.css`; `src/dms/{virtualHand,headPresentation,l2csGaze,visionGeometry}.js`, `{DriverHead3D,VisionOverlay,GazeDirectionOverlay}.jsx`; `src/testdata/thucmuctest.jsx::performHandAction`; backend `data/api/api.py` phone helper/loader/decoder; `tests/cockpitRestoration.test.js`, `tests/visionGeometry.test.js`, `tests/e2e/cockpit.restoration.smoke.js`, backend `tests/test_cockpit_restoration.py` và phone fixture trong `test_dms_v5.py`.

**Evidence/rollback:** private logs/results/snapshots ở `.runtime/dms-cockpit-restoration/`, screenshots ở ignored `output/playwright/dms-restoration/`. So từng diff với snapshot trước sửa, không chép đè cả dirty worktree. Skills thực sự dùng: `dms-safe-refactor`, `dms-vision-debug`, `dms-ml-evaluation`, `dms-regression`, React best practices và Playwright CLI. Không cài skills/packages mới.

**Không commit/push/reset, sửa `.env`/ADAS, xóa model, train hoặc tải checkpoint. Không thực hiện Telegram message, enrollment/replacement hoặc DB write nghiệp vụ thật.**
