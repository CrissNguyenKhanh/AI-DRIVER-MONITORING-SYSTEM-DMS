# DMS V5 — tiến độ sửa AI

Ngày: 26/11/2026 (Asia/Bangkok). Branch: `fix/dms-ai-detection-overhaul`.
HEAD: `2fd5dda2fb45ae4693574272cd78bf0406063d86`; không commit/push.

## Phase 0 — hoàn thành

- Đã đọc `DMS-CURRENT-STATUS-HANDOFF.md`, AGENTS.md và inventory skills.
- Dùng skills sẵn có: dms-vision-debug, dms-safe-refactor, dms-regression,
  react-best-practices, dms-ml-evaluation, security-best-practices;
  Playwright được đọc cho browser smoke. Không cài thêm skill.
- Baseline mới: backend 125 tests, **124 PASS / 1 SKIP** (optional ByteTrack dependency
  ngoài phạm vi DMS); frontend **102/102 PASS**.
- Snapshot source hiện có và hash `.env`/model/ADAS ở `.runtime/dms-v5/`.
  Không sửa ADAS hoặc model/enrollment, không train/download model mới.

## Phase 1 — đã sửa và kiểm thử logic Camera / Face Detection

Root causes và thay đổi:

- `src/utils/cameraSession.js`: camera ended làm mất tham chiếu trước khi release;
  nay release mọi track, gỡ listener, chặn callback stream cũ ảnh hưởng stream mới.
  Thêm deadline permission, release kết quả đến muộn và tránh active sau stop lúc play pending.
- `src/dms/faceTracking.js`: một session FaceMesh, initialization rõ ràng,
  một frame in-flight, timestamp thời điểm gửi, chặn callback trùng/epoch cũ,
  không gửi video chưa có dimensions, chặn continuation sau cleanup.
- `src/testdata/thucmuctest.jsx`: tích hợp session/frame pump; chặn async initialization
  sau unmount; đóng graph sau pending task; không set React state mỗi frame.
  Hiển thị FACE_DETECTED / NO_FACE / FACE_PARTIAL / FACE_UNRELIABLE /
  CAMERA_UNAVAILABLE / MODEL_UNAVAILABLE. Không phát minh tracking confidence.
- `src/dms/attention.js`: landmark bị đánh dấu không tin cậy không tạo face evidence.
- Pin script và asset cùng version: face_mesh `0.4.1633559619`, hands
  `0.4.1675469240`, không thay checkpoint. Nguồn phiên bản chính thức:
  https://www.npmjs.com/package/@mediapipe/face_mesh và https://www.npmjs.com/org/mediapipe.

Kiểm chứng:

- `node --test tests/cameraSession.test.js tests/faceTracking.test.js tests/attentionTransport.test.js`:
  **22/22 PASS** (mock camera/graph): lost/reappearing face, partial/multiple/invalid,
  stale landmarks, reconnect epochs, permission timeout, StrictMode cancellation,
  missing dimensions, initialization failure, duplicate callbacks, stop/unmount.
- ESLint các file phase 1: **0 errors / 11 warnings có sẵn trong dashboard**.
- Build `VITE_API_BASE=/`, output `.runtime/dms-v5/build`: **PASS**; còn warning bundle lớn.
- Playwright CLI có ở cache riêng trên D; browser smoke **BLOCKED** bởi automatic approval review
  do giới hạn sử dụng. Chưa mở Chrome hoặc chạy browser smoke thành công.
- Webcam thật, CDN/WASM browser thật, accuracy/FAR/FRR: **NOT VERIFIED**.

## Phase 2 — đã sửa và kiểm thử Owner Verification

- Graph FaceMesh backend trước đây dùng temporal tracking chung cho HTTP images của
  nhiều request, không có khóa inference. Nay initialization được khóa, inference
  tuần tự, static-image mode cho ảnh độc lập; browser vẫn tracking theo video.
- Không thay định dạng embedding/threshold/enrollment hiện có. Chặn NaN/Inf,
  vector lưu sai shape/zero và hồ sơ không active; không auto sửa dữ liệu DB.
- Response nêu rõ `facemesh_geometry_v1`, `UNVALIDATED`, `NOT_VERIFIED` liveness.
  Đây vẫn là phương pháp hình học chưa benchmark FAR/FRR, không nâng mức bảo đảm sinh trắc.
- `data/api/api.py`, `tests/test_dms_v5.py`: **4/4 PASS** bằng mock;
  định dạng profile cũ vẫn verify qua contract, không có commit DB.
- Chưa thay model nhận diện: thiếu tập nhiều danh tính độc lập và benchmark để chọn
  pretrained embedding có license/dependency/hardware phù hợp. Rollback source có snapshot.

## Phase 3–5 — Eye / Yawn / Pose

- Root cause eye: một cặp mắt lệch mạnh do wink/occlusion vẫn được lấy trung bình thành
  nhắm hai mắt; baseline lấy max dễ bị một outlier kéo cao. Đã chuyển bootstrap baseline
  sang median, reject bất đối xứng nghiêm trọng và xuất calibration-ready.
- Root cause yawn: một eye channel không hợp lệ làm return/reset toàn bộ analyzer,
  xóa chuỗi ngáp dù miệng vẫn có dữ liệu. Nay eye unavailable chỉ ngắt eye/PERCLOS evidence,
  mouth và pose hợp lệ được phân tích riêng; không suy đoán NORMAL khi eye không đủ dữ liệu.
- Root cause pose: estimate có confidence rất thấp vẫn tạo direction/distraction.
  Nay confidence thấp trả UNKNOWN với reason, giữ chính sách neutral calibration hiện có.
- Sửa thêm reason của pose sau mất mặt: không giữ `ok` từ frame thành công trước;
  `HeadPoseTracker.reset` xóa reason và analyzer xuất `face_not_detected`.
- Files: `data/dms/{eye_metrics,attention,head_pose}.py`, `tests/test_dms_v5.py`.
- Regression bao gồm mắt bình thường/lim dim/nhắm lâu/blink/gap, một mắt thiếu dữ liệu,
  ngáp khi eye unavailable, nói ngắn, smile geometry, ngáp lặp/cooldown, mouth missing,
  roll invariance và pose confidence thấp. Hai test mới lỗi fixture constructor ban đầu
  đã được sửa rồi chạy lại; ghi kết quả cuối ở phần tổng kiểm thử.
- Các kiểm tra hình học synthetic không chứng minh phân biệt cười/ngáp trên người thật
  hoặc độ chính xác pose nghiêng; các trường hợp đó vẫn NOT VERIFIED.

## Phase 6 — Phone / inference authentication

- REST landmark/hand/phone/smoking inference nay yêu cầu session phía server;
  client chính và hand demo gửi bearer header theo auth pattern sẵn có.
- Socket handshake xác thực bearer, chỉ giữ session hash trong RAM; mỗi frame kiểm
  tra lại expiration/revocation/driver binding, không thực thi inference khi bị từ chối.
  Reconnect lấy token hiện tại, token không đưa vào URL. Giới hạn resident socket sessions.
- Phone response gắn stream_id + frame_id; client bỏ kết quả epoch cũ/ID thiếu/sai.
- ONNX vẫn model cũ: xác thực shape single-class, loại output NaN/Inf/confidence ngoài
  phạm vi. Thêm test RGB/letterbox/normalization/tọa độ, không hạ threshold.
- Full backend sau auth: **139 tests: 138 PASS / 1 SKIP ngoài DMS**.
  Frontend sau phase 1: **110/110 PASS**. Regression bổ sung tiếp tục được chạy.
- Phone thật/recall/precision chưa có video gán nhãn: **NOT VERIFIED**.

## Phase 7 — Alerts / realtime

- Sửa duration/progress của cảnh báo: không dùng tổng thời gian quan sát PERCLOS
  làm thời gian nhắm mắt hoặc mức độ. Tách `drowsinessEvidence` và regression cho lỗi này.
- Alert outbox giữ các transition khi mạng lỗi, retry/resume sau reload; chỉ lưu
  session ID số, loại cảnh báo và tổng đếm, không lưu biometric/token/ảnh.
- Request lưu alert có timeout 10 giây + abort + retry cùng tổng đếm. Queue của phiên cũ
  trả 403/404 không chặn cảnh báo có quyền của phiên hiện tại. Permission/playback camera
  timeout 15 giây release track; permission đến muộn bị bỏ, không mở request camera trùng.
- API thêm `target_count` dùng atomic GREATEST cho MySQL/Postgres; retry cùng tổng không
  tăng trùng khi mất response sau commit. Không cần migration, không ghi DB thật ở phiên này.
  Contract: một browser writer cho mỗi driving session mới; không trộn delta legacy và
  target_count trong cùng session. Nhiều writer dùng chung một session cần event ledger riêng.
- Audio context được resume từ thao tác Start; callback beep cũ không phát sau đổi/tắt alarm.
- `alertEvidence.js`, `alertOutbox.js`, `drivingSessionApi.js`, `thucmuctest.jsx`,
  `api.py`, tests: targeted frontend **21/21 PASS**; backend bổ sung đang tổng kiểm thử.

## Phase 8 — Diagnostics development-only

- `AiDiagnostics.jsx`, `diagnostics.js`: panel chỉ render khi `import.meta.env.DEV`,
  sampling 2 Hz khi mở, tối đa 600 mẫu; export JSON theo allowlist scalar.
- Face/camera/model state, latency đo từ request/callback, EAR/MAR/baseline,
  closure/partial/PERCLOS/pose/phone/socket/model health/alert reason.
- Tracking confidence không có trong legacy FaceMesh được giữ UNAVAILABLE;
  không xuất raw landmarks, embeddings, token, ảnh/video hoặc driver ID.
- `processed_fps` là tốc độ xử lý AI; FPS camera thật chưa đo nên `camera_fps=null`.
  `backend_round_trip_ms` là HTTP round trip, không phải riêng thời gian inference.
  Health được đọc khi mở panel và sau mỗi request hoàn tất + 10 giây, timeout 5 giây;
  lỗi mạng làm health unavailable. Panel bị loại khỏi production bundle.
- Test export privacy, request latency và outbox fault/reload/coalescing PASS trong suite mục tiêu.

## Phase 9 — compatibility

- Health trả compatibility status/version của sklearn artifact khi thực sự load;
  không che cảnh báo version mismatch và không tự train/ghi đè model.
- Chưa đổi Python global. Cần chốt environment theo version gốc từng artifact và
  independent evaluation trước khi re-export/promote candidate; chỉ load được không
  chứng minh tương thích/accuracy. Landmark 1.7.2 so với runtime 1.6.1 vẫn là hạn chế.

## Phase 10 — kết quả cuối đã chạy

Các số test ở từng phase phía trên là checkpoint trung gian; bảng này là kết quả cuối.
Các lỗi được sửa đã tái hiện ở mức code/synthetic/mock, chưa chứng minh đó là nguyên nhân
duy nhất của những lần webcam thực tế người dùng phản ánh.

| Kiểm tra | Kết quả | Phạm vi bằng chứng |
|---|---|---|
| Backend full `python -B -m unittest discover -s tests -v` | **143 PASS / 1 SKIP**, 144 tổng, exit 0 | Synthetic geometry, state machine, mock DB/auth/Telegram, Flask và Socket.IO test clients; ByteTrack optional ngoài DMS bị skip |
| Frontend full `node --test tests/*.test.js` | **121 PASS / 0 FAIL**, exit 0 | Pure JS, fake camera/graph/network/storage; không phải browser thật |
| `npm.cmd run lint` | **PASS**, 0 errors / 16 warnings | Còn cảnh báo hooks, không tuyên bố lint sạch warning |
| Build `VITE_API_BASE=/` | **PASS**, exit 0 | Output riêng `.runtime/dms-v5/build`; còn warning chunk lớn hơn 500 kB |
| Diagnostics production guard | **PASS** | Không tìm thấy marker panel/export/processed_fps trong JS bundle đã build |
| `Start-DmsDevelopment.ps1 -CheckOnly` | **PASS**, exit 0 | Python/Node/packages/config/model paths; MySQL read-only probe PASS; không start service/migrate/install |
| Model thật local | **PASS load + synthetic inference** | sklearn, ONNX CPU, FaceMesh blank image; không đo accuracy |
| Protected hash | **PASS 19/19 không đổi** | `.env`, model artifacts và các file ADAS trong manifest đầu phiên; hàm `adas_process_frame` cũng không đổi so snapshot |
| Browser smoke (Playwright) | **BLOCKED** | Automatic approval review từ chối lệnh mở Chrome vì giới hạn sử dụng; không có kết quả browser PASS |
| Webcam, audio, pose/phone/identity thật | **NOT VERIFIED** | Cần bài test có người dùng, chưa có tập positive/negative độc lập |
| Telegram/enrollment/ghi lịch sử thật | **NOT VERIFIED** | Chỉ có mock/contract tests; không gửi Telegram, đăng ký khuôn mặt hoặc ghi DB thật trong phiên sửa |

Regression mới gồm: camera ended/permission/play timeout/synchronous adapter failure;
StrictMode/unmount, face epochs và callback trùng; EAR outlier/asymmetric eye;
yawn không bị xóa vì eye unavailable; yawn cooldown/short speech/roll geometry;
pose confidence thấp và reason sau mất mặt; REST/socket anonymous denial, socket revocation,
authorized phone response echo frame/stream ID; RGB/letterbox/box mapping; model compatibility;
PERCLOS UI; outbox mất ACK/reload/in-flight/coalescing/403/request treo; diagnostic export privacy.

Hai test compatibility ban đầu lỗi fixture vì `api.joblib` được lazy-load (đang None).
Đã mock dependency đúng tầng và chạy lại full suite PASS; không sửa model để làm test qua.

Log/checkpoint riêng (đã ignore, không chia sẻ nguyên log):
`.runtime/dms-v5/{backend-final,frontend-final,lint-final,build-final,preflight-final}.log`,
`model-probe-final.json`, `protected-hashes.json`, `before/`.
Server Vite tạm dành cho smoke đã được dừng; không dừng dịch vụ khác.

## Model và environment đã xác minh lại

Runtime probe: Python **3.10.11**, sklearn **1.6.1**, MediaPipe **0.10.21**,
OpenCV **4.11.0**, ONNX Runtime **1.23.2**; Node **22.16.0**, npm **10.9.2**.
Đây là môi trường đang có, chưa tạo virtualenv tương thích mới.

Đường dẫn model dưới `DiQuaMuaHaa/backend/`:

| Artifact / phương pháp | Purpose / framework | Kết quả và giới hạn |
|---|---|---|
| `driver_training/models/landmark_model.pkl` | sklearn classifier `drowsy/safe`, 1434 features | Load + `predict_proba` zeros PASS, output `[1,2]`; health **VERSION_MISMATCH**, trained 1.7.2/runtime 1.6.1; accuracy NOT MEASURED |
| `driver_training/models/hand_model.pkl` | sklearn 63 features, map/music/no_sign/open/phonecall | Load + synthetic prediction PASS `[1,5]`; không gặp version warning trong lần load này; accuracy NOT MEASURED |
| `driver_training/models/phone_yolo.onnx` | Single-class phone, ONNX Runtime CPU | Load/inference PASS, input `[1,3,640,640]`, output `[1,5,8400]`; ảnh đen/trắng có candidate max 0.2713/0.4333, chưa phải nhận diện điện thoại thật |
| MediaPipe FaceMesh / Hands | Landmark models trong package backend; graph/assets browser pin version | Backend FaceMesh load + blank-image no-face PASS; browser CDN/WASM và Hands thật NOT VERIFIED |
| `facemesh_geometry_v1` | Owner verification cosine normalized 1434 coordinates | Không phải pretrained identity embedding; response UNVALIDATED, liveness NOT_VERIFIED; FAR/FRR chưa đo |
| Smoking | Disabled/unavailable | Không bật lại landmark smoking; không có bằng chứng visual detector hợp lệ |

Không thay model, train, tải model/dataset hoặc ghi enrollment. Eye/yawn/pose chính là
pipeline hình học + temporal evidence, không phụ thuộc việc classifier legacy có nhãn yawning.
Dataset landmark audit có 471 mẫu drowsy/yawning, thiếu safe; không đủ để tự train đè artifact
safe/drowsy. Không có evaluation tách người/phiên cho phone/identity trong phiên này.

Compatibility tiếp theo: tạo environment riêng theo version gốc đã xác định của từng artifact,
chạy lại regression + tập holdout độc lập, lưu dependency manifest; chỉ re-export/promote candidate
sau so sánh được kết quả và có rollback. Không nâng sklearn global hoặc che mismatch bằng đổi metadata.

## File/function đã thay đổi trong V5

`B = DiQuaMuaHaa/backend`, `F = DiQuaMuaHaa/frontend/demothuattoanpro`.

- `B/data/api/api.py`: `_ensure_face_mesh_loaded`, image-to-landmark helpers,
  `_normalize_face_embedding`, `_cosine_similarity`, `identity_verify`,
  `_principal_for_session_hash`, inference auth decorators, socket connect/frame authorization,
  `_phone_result_payload`, `_yolo_onnx_detect`, `driving_session_alert`, `_compat_joblib_load`, `health`.
- `B/data/dms/{eye_metrics,attention,head_pose}.py`: eye bootstrap/validity,
  `AttentionAnalyzer.update/_result`, `HeadPoseTracker.update/reset`.
- `F/src/utils/{cameraSession,authApi,drivingSessionApi}.js`: camera lifecycle,
  socket auth callback, `syncDrivingAlertCount`.
- `F/src/dms/{attention,attentionTransport,phoneTracking}.js`: validity/freshness,
  measured round trip, phone stream/frame matching.
- Mới: `F/src/dms/{faceTracking,alertEvidence,alertOutbox,diagnostics}.js`, `AiDiagnostics.jsx`.
- `F/src/testdata/thucmuctest.jsx`: tích hợp lifecycle/transport/outbox/diagnostics/audio/progress.
- `F/src/systeamdetectface/face_detect.jsx`: pin FaceMesh script/assets.
- `F/src/hand-dection/dectionhand.jsx`: inference bearer headers.
- Tests: `B/tests/{test_hardening,test_dms_v5}.py`,
  `F/tests/{cameraSession,phoneTracking,faceTracking,dmsV5}.test.js`.

Worktree vẫn có nhiều thay đổi từ trước V5: **44 tracked modified / 22 untracked entries**
ở thời điểm chốt trước cập nhật docs cuối. Không quy toàn bộ Git diff cho phiên V5.
Không reset, xóa dữ liệu, commit hoặc push. Snapshot là bản cục bộ riêng; khi rollback chỉ phục hồi
đúng hunk của V5, không reset toàn bộ branch hoặc mất thay đổi người dùng.

## Cách chạy và bài webcam còn thiếu

Từ PowerShell, giữ `.env` hiện có; không copy đè và không chạy train/migrate:

```powershell
cd D:\mirofish\dms-master-v3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -CheckOnly
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1
```

Mở **https://127.0.0.1:5173/test3**, chấp nhận chứng chỉ development nếu được hỏi,
đăng nhập bằng phiên/enrollment code hợp lệ theo `docs/RUN_PROJECT.md` và cấp quyền camera.
Bắt đầu phiên lái theo challenge/grant hiện có; không bypass owner/Telegram.
Script Start có thể chạy Telegram polling theo `.env`; lệnh này dành cho người dùng chủ động chạy,
không được thực thi unattended trong phiên sửa. Cổng backend 8000; frontend 5173.

Ngồi yên, không lái xe. Mở **Debug AI — development**, nhìn thẳng/mở mắt để có baseline,
ghi nhận `eye_calibration_ready`, EAR/MAR, durations, pose reason, stream/socket/phone state.
Chạy lần lượt; những expected dưới đây là tiêu chí cần kiểm chứng, chưa phải kết quả PASS:

1. Nhìn thẳng, chớp bình thường: FACE_DETECTED, không có prolonged-closure giả.
2. Nhắm mắt 3–4 giây; lim dim 5–6 giây: duration tăng theo mẫu mới, tín hiệu đúng sau ngưỡng cấu hình.
3. Ngáp rõ và nói/cười ngắn: ngáp cần đủ duration; đánh dấu báo giả/bỏ sót nếu có.
4. Quay trái/phải, cúi/ngẩng: kiểm dấu/góc và direction; UNKNOWN phải có reason, không ép FORWARD.
5. Che/mất mặt: UNKNOWN/NO_FACE/unreliable phù hợp, evidence cũ không tiếp tục tích lũy.
6. Cầm điện thoại đứng yên rồi di chuyển, nhiều vị trí/ánh sáng: đối chiếu candidate/confidence,
   PHONE_DETECTED/LOW_CONFIDENCE/UNAVAILABLE, không hạ threshold để che lỗi recall.
7. Ngắt/reconnect hoặc đổi camera bằng UI/trình duyệt nếu có: track cũ được release,
   không nhân đôi inference và kết quả stream cũ không được nhận.
8. Kiểm banner + âm thanh sau thao tác Start; dừng phiên thì cảnh báo ngừng.
9. Trong DB demo được phép, thử offline/online: cảnh báo đợi trong outbox rồi đồng bộ đúng một lần.
10. Tự kiểm approve/reject/expire/replace Telegram và owner khác nhau trong môi trường demo;
    giữ nguyên quyền và dữ liệu thật. Không gọi đó là anti-spoof/liveness đã đạt.

Export JSON chỉ chứa telemetry allowlist; không chụp/lưu ảnh mặt hay gửi token cho người khác.
Đo FPS/latency thực tế và recall/false-alert/FAR/FRR cần tập dữ liệu và tiêu chí chấp nhận riêng.

## HANDOFF — phiên phát triển tiếp theo

- Branch: `fix/dms-ai-detection-overhaul`, HEAD giữ nguyên như đầu báo cáo.
- Architecture: camera → FaceMesh browser → compact observations → authenticated attention REST
  → analyzer EAR/MAR/PERCLOS/pose; JPEG → authenticated phone Socket.IO → ONNX → PhoneTracker;
  UI alert → persistent count outbox → owned driving session API. Identity/grants/Telegram là luồng riêng.
- Đã có bằng chứng automated cho các sửa pipeline; **chưa đủ bằng chứng tuyên bố toàn bộ AI ổn định
  hoặc sẵn sàng demo toàn luồng**. Không đưa tỷ lệ hoàn thành/accuracy tự tạo.
- Top 5 ưu tiên: (1) browser smoke + webcam telemetry có kiểm soát;
  (2) environment tương thích artifact và holdout; (3) dataset lỗi phone/eye/yawn/pose và đo bỏ sót/báo giả;
  (4) identity FAR/FRR/liveness và Telegram demo; (5) rehearsal alert/outbox/history trên DB demo,
  bao gồm mất mạng, rồi mới quyết định có train candidate hay không.
- Bước debug đầu: tại `/test3`, đối chiếu FACE state + timestamps + EAR baseline/calibration + duration
  khi nhắm/lim dim; nếu không cảnh báo, phân loại lỗi graph/geometry/transport/temporal/UI theo telemetry.
  Với phone, lưu confidence/frame age/stream state dạng số và gán nhãn thủ công; chưa thay checkpoint.
- Phase 0–9: code/automated checkpoint đã có; phase 10: automated PASS, browser BLOCKED,
  real-world NOT VERIFIED; phase 11: báo cáo đã cập nhật. Không bỏ qua các acceptance còn thiếu.

Lệnh regression chạy lại (không có lệnh train/download/migrate):

```powershell
cd D:\mirofish\dms-master-v3\DiQuaMuaHaa\backend
python -B -m unittest discover -s tests -v
cd ..\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build -- --outDir '../../../.runtime/dms-v5/build'
```
