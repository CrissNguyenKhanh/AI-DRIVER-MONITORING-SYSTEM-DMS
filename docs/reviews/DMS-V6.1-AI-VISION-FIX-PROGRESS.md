# DMS V6.1 — AI Vision Fix

Ngày 26/11/2026. Branch `fix/dms-ai-detection-overhaul`. Giữ worktree V5/V6;
snapshot 151 file tại `.runtime/dms-v6.1/before`, manifest 31 file bảo vệ.
Không sửa `.env`, ADAS, model, enrollment data; không train/download/commit/push.

## M1 — FaceMesh overlay

Root cause xác nhận: `DriverMonitorDMS` trả `renderCockpit(...)` trước legacy JSX chứa
overlay; `CockpitView` chỉ render video/guide, không có canvas landmarks. Legacy renderer
cũng map trực tiếp theo W/H, bỏ letterbox/crop và có EAR fallback giả `0.3`.

Đã thêm `src/dms/{VisionOverlay.jsx,visionGeometry.js}`; nối cùng observation/metrics refs
của engine V5 vào cockpit và legacy route, không tạo FaceMesh/camera thứ hai.
Canvas DPR tối đa 2, refresh tối đa 30 Hz, ResizeObserver/metadata/cleanup; bù contain/cover,
mirror một lần, không dùng fake EAR. Modes full/eyes/mouth/pose/hide và phone boxes/iris toggle.
468 points vẫn vẽ, gaze thiếu iris là UNKNOWN; callback engine tránh truy cập iris không tồn tại.

## M2 — Phone visibility không còn tự cảnh báo

Root cause xác nhận: `phoneDetection.active` khởi động timer và trực tiếp tạo phone alert/audio;
cockpit còn tô warning từ `PHONE_DETECTED`, bridge publish `phone_usage=true` từ visibility.
Đã bỏ các đường này; mọi phone audio/count/bridge phải dùng qualified `phoneAttention.warning`.
Backend `_phone_result_payload` nêu `PHONE_VISIBILITY_ONLY`, gaze UNKNOWN, warning false;
giữ detector/ONNX/preprocessing/auth/transport. Response trùng/khác frame/stream không cập nhật.

## M3 — Gaze và temporal state

`DriverGazeEstimator` dùng tỷ lệ iris hai mắt sau calibration nhìn thẳng, quality/open-eye/
freshness gate và hướng tương đối. Không có gaze ray/phone target model đã được đánh giá.
`PhoneAttentionAnalyzer` production không gắn target adapter: không thể tự CONFIRMED chỉ do
phone + looking down. Threshold thử nghiệm 2,5 giây, timestamp/driver/camera/stream/frame binding,
gap reset, hysteresis/cooldown được test bằng adapter **synthetic chỉ trong unit tests**.

## M4 — UI/Debug AI đã nối và kiểm browser

`CockpitView` có 5 chế độ overlay; bật/tắt phone boxes/iris direction. Canvas hiển thị trong
camera auth/locked/monitoring, không ngụ ý face detected là identity verified. Mắt/iris/mouth/nose/
contour dùng cùng landmarks đang có; pose axes chỉ vẽ khi angles finite, confidence >=0.5 và
reason `ok`. Thiếu iris ở 468 points không tạo pupil/gaze giả. Không gọi `toFixed()` trên giá trị
không finite hoặc dùng EAR giả để vẽ. Capture/enrollment/auth/grants V6 được giữ nguyên.

Panel phân biệt detector, relative gaze, gaze-to-phone, duration, alert, inference. Phone-visible
không tô đỏ; phone warning chỉ có khi analyzer xác nhận. Telemetry dùng kết quả detector hiện tại,
không gắn nhãn positive từ hysteresis box sau frame âm tính; dữ liệu stale/unavailable hiển thị
unknown. General distraction/drowsiness/yawn giữ chính sách V5, không đổi looking-down thành
phone distraction. Debug AI có scalar allowlist cho iris/gaze/association reason/duration và
toggle nhóm EAR/MAR, pose, phone/gaze. Panel/export debug không có trong production bundle.

## M5 — kiểm thử cuối đã thực thi

Baseline V6.1 đã chạy lại: backend **158 PASS/1 SKIP** (159 tổng), frontend **135 PASS**.

| Kiểm tra | Kết quả cuối | Phạm vi bằng chứng |
|---|---|---|
| Targeted đầu M1–M3 + face lifecycle | 27/27 PASS | Synthetic canvas/geometry/state và fake camera lifecycle; các test bổ sung nằm trong full suite |
| Backend targeted V6.1 | 2/2 PASS | Serializer không nhận YOLO visibility là gaze/warning; REST vẫn yêu cầu auth |
| Backend full unittest | **160 PASS / 1 SKIP**, 161 tổng, exit 0 | Có auth/Socket.IO/enrollment/replace/grants/eye/yawn/pose/phone preprocessing/outbox SQL tests; optional ByteTrack ngoài DMS skip |
| Frontend full Node tests | **160 PASS / 0 FAIL**, exit 0 | 5 vision geometry + 5 gaze + 15 phone attention tests mới; giữ regression V5/V6 |
| Lint | **PASS**, 0 errors/7 warnings, exit 0 | Còn warnings cũ ở runtime legacy/Medical/map |
| Build `VITE_API_BASE=/` | **PASS**, exit 0 | `.runtime/dms-v6.1/build`; chunk lớn >500 kB vẫn còn |
| Production diagnostics guards | **PASS** | Không có marker panel/export/processed_fps/gaze_calibrated trong bundle |
| Chrome Playwright | **31 kiểm tra PASS, 0 page errors**, exit 0 | Canvas pixel thật trong browser; camera giả, FaceMesh/Hands/API/Socket.IO mock |
| Preflight `-CheckOnly` | **PASS**, exit 0 | Python 3.10.11, Node 22.16.0, package/config checks; MySQL `SELECT 1` PASS, không start/migrate/install |
| Protected manifest | **31/31 không đổi** | `.env`, model/ADAS, auth.py/verification.py/identity_policy.py; AST `adas_process_frame` không đổi |
| Webcam/CDN-WASM/gaze-to-phone/AI accuracy/audio/FPS thật | **NOT VERIFIED** | Không được nâng nhãn từ browser mock thành live inference PASS |
| Enrollment/Telegram/history write DB thật | **NOT VERIFIED** | Chỉ mock/contracts; DB đã probe đọc, không thử ghi biometric/events hoặc gửi tin nhắn |

Phone tests TC01–12 đã có: cầm/để phone nhìn trước; nhìn xuống không phone; qualified target
chưa/đủ 2,5 giây; gaze unknown; mất/multiple face; reconnect/driver/stream đổi; stale/out-of-order/
desync; multiple phone; nhìn về đường release/cooldown; model missing. Bổ sung gap, malformed box/
frame binding và export privacy. TC05 dùng adapter giả nằm trong unit test, không nằm trong app live.

Browser chứng minh: returning không enroll lại; canvas có pixel, điểm mắt đúng vị trí mirror +
letterbox, resize; 5 mode/hide; mất mặt xóa điểm; 468 points không crash; calibration cho relative
FORWARD; phone hiện >2,5 giây không có phone warning hoặc phone event history; relative LOOKING_DOWN
có phone vẫn target UNKNOWN; box/toggle; mobile không tràn ngang; V6 enrollment/pending/approve/
reject/cancel/reload/unknown/fallback/pause/camera denial-retry/logout cleanup vẫn qua.
Console 409 ở nhánh unknown là response dự kiến; không có JavaScript page error.

Hai lỗi fixture trong phát triển đã sửa rồi chạy lại: đọc pixel ngay lúc ResizeObserver vừa
clear canvas, và tên nút tiếng Việt bị mất dấu khi tạo script qua PowerShell. Không dùng kết quả
chạy fail làm PASS. Log cuối riêng ở `.runtime/dms-v6.1/*-final.log`; không public log/auth artifacts.
Sau lượt tiếp tục, server Vite kiểm thử cũ đã dừng nên có một lần `ERR_CONNECTION_REFUSED`;
đã khởi động lại đúng server 5177 và chạy lại source cuối: 31 checks PASS, 0 page errors.

## File/function đã thay đổi

Các đường frontend dưới `DiQuaMuaHaa/frontend/demothuattoanpro/`:

| File | Thay đổi |
|---|---|
| `src/dms/visionGeometry.js` | `videoTransform`, `drawVision`: contain/cover/mirror, contours/points/eyes/iris/mouth/nose/pose, stale clear |
| `src/dms/VisionOverlay.jsx` | Canvas observer/RAF/DPR/cleanup; chỉ đọc refs, không chạy graph mới |
| `src/dms/faceTracking.js` | Chấp nhận 468/478, tách iris availability; vẫn loại multiple/invalid face |
| `src/dms/driverGaze.js` | `irisGeometry`, `DriverGazeEstimator`: binocular ratios + calibration + hysteresis/reset |
| `src/dms/phoneAttention.js` | `PhoneAttentionAnalyzer`: policy/evidence/temporal states; không có target adapter live |
| `src/testdata/thucmuctest.jsx` | Cấp refs cho cockpit, bỏ renderer cũ, loại phone-visible timer/audio/bridge trigger, current raw detector telemetry, capture timestamp/context và bỏ response trùng |
| `src/cockpit/{CockpitView.jsx,cockpitState.js,cockpit.css}` | Overlay controls, panel phone/gaze/calibration, severity không phụ thuộc visibility |
| `src/dms/{AiDiagnostics.jsx,diagnostics.js}` | Gaze telemetry allowlist và nhóm toggle; không export landmarks/ảnh/token/driver identity |
| `tests/{visionGeometry,driverGaze,phoneAttention,faceTracking}.test.js` | Synthetic geometry, temporal/privacy và 468 compatibility regression |
| `tests/e2e/cockpit.v61.smoke.js` | Browser UI/canvas regression độc lập, không cần baseline server V5 |

Backend: `DiQuaMuaHaa/backend/data/api/api.py` chỉ thay symbol `_phone_result_payload` so với
snapshot V6.1; thêm `DiQuaMuaHaa/backend/tests/test_dms_v61.py`. Không thay threshold/weights/
normalization/NMS/letterbox/RGB pipeline YOLO, schema hoặc identity/enrollment logic.

## Phone Attention cũ → mới

```mermaid
flowchart LR
  A[YOLO thấy điện thoại] --> B[Phone visibility + box + frame/stream]
  C[FaceMesh cùng camera] --> D[Relative iris gaze sau calibration]
  B --> E{Có target evidence đã đánh giá và đồng bộ?}
  D --> E
  E -->|Không: live hiện tại| F[UNKNOWN hoặc UNCONFIRMED; không phone warning]
  E -->|Có: adapter tương lai / unit fixture| G[Continuous timestamps + 2.5s + hysteresis/cooldown]
  G --> H[Phone warning → audio / session event]
```

Cũ: `PhoneTracker.active` kéo dài 3 giây → phone alert/audio/history, mặc dù chỉ là object presence.
Mới: object detection chỉ cung cấp visibility. Source phải có frame hợp lệ, cùng camera/stream/driver,
age <=750 ms, lệch gaze/phone <=300 ms, một phone/face, target evidence đúng frame và confidence
đủ theo adapter mới có thể tích lũy. Gap >500 ms, stale/unknown/face loss, target/context đổi reset;
quay về trước release ngay; cooldown mặc định 3 giây. Tất cả ngưỡng này là thử nghiệm, chưa benchmark
trên người thật. `maxGap` và đồng bộ không được suy từ FPS cố định.

Không cài target model nên **phone-specific warning hiện bị chặn trên live**, thay vì tự khẳng định
người lái nhìn điện thoại. Đây là giới hạn chức năng rõ ràng, không phải đã hoàn thành nhận diện
gaze-to-phone. Phone detection/bounding boxes và general distraction vẫn hoạt động độc lập.
API alert history hiện vẫn nhận số đếm từ authenticated client, chưa có server attestation của
gaze evidence; không thay quyền session hoặc sửa/xóa lịch sử phone cũ trong DB/outbox.

## Gaze thực tế và tối đa hai candidate model

Thuật toán live: `iris_relative_geometry_v1`, projection iris vào trục hai mắt, loại mắt nhắm/
geometry bất thường/không đồng thuận, thu tối thiểu 12 mẫu mới ổn định qua >=1,5 giây khi người dùng
nhìn thẳng; FORWARD/AWAY/LOOKING_DOWN dùng displacement và hysteresis. Calibration chỉ trong RAM,
reset theo camera/độ phân giải capture/stream/driver, mất mắt/mặt quá lâu phải hiệu chuẩn lại. Không sử dụng head pose
đơn độc làm gaze-to-phone; iris offset/pose axes là hình học tương đối, không phải đường nhìn 3D.

Candidate dưới đây chỉ tra cứu nguồn chính thức ngày 26/11/2026, **chưa tải/cài/chạy**:

| Candidate | Vai trò / license | Latency & phần cứng |
|---|---|---|
| [Gaze-LLE ViT-B](https://github.com/fkryan/gazelle) | Gaze target heatmap theo head box, có variant in/out-frame; code [MIT](https://raw.githubusercontent.com/fkryan/gazelle/main/LICENSE). Cần review riêng backbone/checkpoint/dataset trước tích hợp | Tác giả công bố **15 ms/~66 FPS trên RTX 4090** cho ViT-B, không phải số đo DMS; [paper §9](https://arxiv.org/html/2412.09586v2#S9). CPU/latency/VRAM máy hiện tại NOT MEASURED |
| [L2CS-Net ResNet50](https://github.com/Ahmednull/L2CS-Net) | Ước lượng gaze direction, chưa trực tiếp biết phone target; code [MIT](https://raw.githubusercontent.com/Ahmednull/L2CS-Net/main/LICENSE), pretrained/dataset cần review riêng | Official pipeline hỗ trợ CPU hoặc GPU/PyTorch; không có latency phù hợp máy DMS đã được đo trong phiên. Cần benchmark CPU/CUDA và thêm camera/target calibration |

Nhận định thiết kế: Gaze-LLE gần bài toán target trong ảnh hơn một model chỉ trả góc nhìn; vẫn cần
đánh giá head/phone association, occlusion, phone ngoài ảnh và đặc thù driver camera. Không chọn
model thắng dựa vào benchmark khác domain, không hứa chạy realtime trên laptop từ số RTX 4090.
`huggingface-best` được đọc để tham khảo bước lọc candidate; public HF official-benchmark API lookup
không truy cập được qua web tool nên không có leaderboard/ranking/score HF được xác nhận.

## Giới hạn và performance

- Không có ground truth gaze, head/phone 3D calibration hoặc dataset driver độc lập. Không báo
  precision/recall/FAR/FRR/mAP từ synthetic tests. Kính/occlusion/góc đầu/ánh sáng có thể làm iris UNKNOWN.
- Chưa chạy MediaPipe CDN/WASM và camera người thật trong browser; pixel checks chỉ dùng landmarks
  mock, dù canvas/resize/mirror/render là thật. 468 fallback chưa có inference gaze và không thay
  định dạng 1434 chiều profile identity cũ.
- Overlay dùng canvas, không hàng trăm React elements; loop giới hạn 30 Hz, dashboard update hiện có
  4 Hz, debug sample 2 Hz; đây là cấu hình, **không phải FPS đo trên webcam thật**. Chưa benchmark mức
  giảm FPS với model thật. AI fps ~60 trong ảnh là fake graph, không phải performance MediaPipe.
- `landmark_model.pkl` sklearn mismatch V5/V6 (artifact 1.7.2/runtime 1.6.1) vẫn chưa xử lý;
  identity geometry/PAD chưa được đánh giá. Không thay model danh tính hoặc dữ liệu enrollment.
- Không thực hiện Telegram approval hoặc ghi DB demo trong phiên; read-only preflight MySQL hiện
  PASS (khác trạng thái connection-refused được ghi ở báo cáo V6 trước đó).

## Screenshots và cách chạy

Ảnh đã mở để kiểm desktop/mobile; camera test pattern và landmarks/mock detections được gắn nhãn
ở đây, không phải ảnh mặt hay kết quả gaze người thật. Artifacts local được Git ignore.

- [Phone visible + looking down, target UNKNOWN, không warning](../../output/playwright/dms-v6.1/phone-visible-gaze-unknown.png).
- [Cockpit overlay desktop](../../output/playwright/dms-v6.1/after-monitoring-desktop.png).
- [Responsive mobile](../../output/playwright/dms-v6.1/after-monitoring-mobile.png).
- [Enrollment pending](../../output/playwright/dms-v6.1/after-enrollment-pending.png).
- [Welcome](../../output/playwright/dms-v6.1/after-welcome-desktop.png).
- [Ảnh V6 phiên trước để đối chiếu](../../output/playwright/dms-v6/after-monitoring-desktop.png).

```powershell
cd D:\mirofish\dms-master-v3
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -CheckOnly
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1
```

Mở `https://127.0.0.1:5173/test3` (cockpit), `/test5` (cùng Driver setup),
`/dms/admin/enrollment` (admin authorization). Nếu launcher báo có PID file của lần chạy cũ,
kiểm tra process rồi dùng `scripts/Stop-DmsDevelopment.ps1` theo [RUN_PROJECT](../RUN_PROJECT.md)
trước start lại; không xóa `.env`/model/biometric để xử lý lỗi khởi động.

### Manual webcam acceptance bắt buộc

1. Dùng app session/profile hợp lệ, Ignition ON. Mở Debug AI kiểm face state, EAR/MAR, pose,
   latency. Nhìn overlay trên chính mắt/môi/mũi; thử năm mode và phone box/iris toggle.
2. Resize desktop/mobile, kiểm border/letterbox/mirror. Mất mặt/che mặt/đổi camera phải xóa điểm
   cũ, invalid gaze, không giữ identity authorization qua reconnect; Retry camera cần verify mới.
3. Hiệu chuẩn nhìn thẳng, mở mắt/đầu ổn định khoảng 3–6 giây. So sánh FORWARD/AWAY/LOOKING_DOWN
   với hành vi thật; nếu không ổn định phải giữ UNKNOWN, không sửa threshold để ép nhận.
4. Giơ phone khi nhìn thẳng >2,5 giây: detector có thể positive nhưng không phone warning/audio/
   history. Phone trong khung + nhìn xuống cũng chưa được CONFIRMED khi thiếu target model.
   Không phone + nhìn xuống chỉ có thể tạo general distraction theo policy hiện có.
5. Thử multiple people/phones, mắt nhắm/kính, camera mất/reconnect, model unavailable/stale,
   phone đứng yên/mạng chậm; không ghép nhầm target hoặc giữ duration từ stream cũ.
6. Kiểm drowsy/yawn/head direction và audio riêng (autoplay phải được mở từ thao tác Start).
   Kiểm returning không enroll/Telegram lại, first enrollment/admin fallback/Telegram pending/
   approve/reject/expiry/cancel và replace đúng purpose trên DB demo được cho phép.
7. Ghi expected labels/time/driver-session split và consent trước quay video đánh giá. Đo CPU/GPU,
   processed FPS/latency/false-alert rate với overlay ON/HIDE cùng điều kiện. Không dùng ảnh fake
   hay TC05 synthetic để tuyên bố nhận diện nhìn điện thoại thành công.

### Commands kiểm thử

```powershell
cd D:\mirofish\dms-master-v3\DiQuaMuaHaa\backend
python -B -m unittest discover -s tests -v
cd ..\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build -- --outDir '../../../.runtime/dms-v6.1/build'
# Browser dev server test riêng (không backend thật):
npm.cmd run dev -- --host 127.0.0.1 --port 5177 --strictPort
```

Terminal khác ở root, dùng CLI/browser/config có sẵn tại máy này; không cài/download mới:

```powershell
$env:PWTEST_DAEMON_SESSION_DIR="$PWD\.runtime\dms-v6.1\playwright-daemon"
$pwCli="$PWD\.runtime\dms-v5\browser-tools\node_modules\.bin\playwright-cli.cmd"
& $pwCli -s=dmsv61 open about:blank --config .runtime/dms-v6.1/playwright.config.json
& $pwCli -s=dmsv61 run-code --filename DiQuaMuaHaa/frontend/demothuattoanpro/tests/e2e/cockpit.v61.smoke.js
& $pwCli -s=dmsv61 close
```

Nếu môi trường không cho mở browser, ghi BLOCKED và dùng manual checklist; không bypass approval.
Skills thực tế dùng cho sửa/test: `dms-vision-debug`, `dms-regression`, `react-best-practices`,
`security-best-practices`, `playwright`; không cài skill mới. `web-design-guidelines` chưa có
trong inventory. Model finder chỉ tham khảo nguồn như đã nêu, không gọi đó là benchmark thực thi.

## HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- Branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`;
  V5/V6/V6.1 source vẫn uncommitted. Giữ worktree, snapshot `.runtime/dms-v6.1/before`.
- Main path: protected `/test3` → SmartDriverCockpit → engine V5 render seam → CockpitView;
  cùng camera/FaceMesh refs cho VisionOverlay/gaze/attention. Không tạo graph thứ hai để vẽ.
- Đã xác nhận/sửa root causes: canvas không nằm trong V6 render tree; visibility timer/audio/
  severity/bridge bị dùng làm phone distraction; stale-positive presentation; unsafe 468 iris access.
- Working evidence: 31 browser checks cho UI/canvas/mock flow; backend 160 PASS/1 SKIP;
  frontend 160 PASS; lint 0/7; build/preflight/MySQL đọc PASS; protected 31/31 và ADAS route không đổi.
- Live policy: `new PhoneAttentionAnalyzer()` không target adapter, nên phone warning không thể
  được bật chỉ từ YOLO + head pose/iris. TC05 positive chỉ là qualified synthetic fixture.
- Models: YOLO ONNX/landmark/hand/MediaPipe V5 giữ nguyên; không gaze target/PAD model mới.
  Candidate Gaze-LLE/L2CS chỉ tra cứu, chưa được tải/tích hợp/đánh giá trên DMS.
- NOT VERIFIED: actual webcam/WASM, gaze-to-phone, real accuracy/audio/FPS, Telegram và DB writes.
  Không gọi model loaded, fake graph FPS hoặc mock identity là bằng chứng live detection.
- Next priorities: (1) manual overlay/camera/AI V5 theo checklist, (2) consented labeled gaze/phone
  evaluation set tách người/phiên, (3) benchmark candidate + license/dependency review, (4) chỉ gắn
  target adapter khi có independent evidence và reliable subject/frame association, (5) đánh giá
  latency/false alerts + regression auth/session/outbox/DB demo thật. Không train YOLO trước khi
  phân biệt failure detector, coordinate mapping, gaze evidence và transport.
- First debugging step: mở `/test3` với camera thật, xem Debug AI/Face state và canvas mode FULL.
  Nếu không có điểm: kiểm FaceMesh load/callback/fresh observation → canvas dimensions/mapping;
  nếu phone visible nhưng target UNKNOWN, đó là policy hiện tại, không phải YOLO bị tắt.
- Exact commands và source files nằm ngay trên; khi đổi source, chạy targeted rồi full regression,
  build và browser lại. Không sửa `.env`, ADAS hoặc enrollment để làm test pass.
