# DMS V6.2 — Gaze & Hand Intelligence

Trạng thái chốt 26/11/2026: triển khai V6.2 và automated/local model checks hoàn tất; webcam thật chưa xác minh, live DB đang lỗi kết nối2003. Branch `fix/dms-ai-detection-overhaul`.

## Checkpoint M0 — Baseline và bảo toàn

- Đọc AGENTS, báo cáo V5/V6/V6.1, audit đường camera, Hands, classifier và cockpit.
- Snapshot 161 source files trước V6.2 trong `.runtime/dms-v6.2/before`; hash 31 file bảo vệ trong `protected-hashes.json`.
- Baseline backend: 160 PASS, 1 SKIP / 161; frontend: 160 PASS.
- Giữ thay đổi chưa commit trước phiên; không sửa `.env`, ADAS, model cũ hoặc enrollment.

## Checkpoint M1 — Hands và checkpoint gaze

- Khôi phục overlay 21/42 điểm từ cùng browser Hands graph, không mở thêm camera/graph; classifier nhận vector 63 số đúng chuẩn wrist-relative/max-abs.
- Mapping `open→open_menu`, `no_sign→close_menu`, `map→maps`, `music→music`, `phonecall→phonecall`; cockpit chỉ chọn ứng dụng demo.
- Chặn hai tay, stale, confidence thấp, gesture giữ lâu, duplicate, đổi camera; debounce/cooldown có cấu hình, control mặc định tắt.
- Targeted `handControl.test.js` + `visionGeometry.test.js`: 16/16 PASS (dữ liệu tổng hợp).
- L2CS safetensors: 95.773.960 bytes, SHA256 `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`, Py-Feat conversion, revision `241076966f03b197773ce75d23adc60299473ccd`.
- Đã load strict state dict và forward 6 crop RGB hằng trên CPU: 6 kết quả hữu hạn; 481,69–684,26 ms/lượt; RSS 18,3→378,6 MB; CPU time 4,21875s / wall 9,023s gồm load/import/chờ. Không đo accuracy/real webcam/FPS toàn hệ thống.
- Python thực tế 3.10.11, torch 2.10.0+cpu, torchvision 0.25.0+cpu, safetensors 0.7.0; CUDA false. Không cài dependency.
- Code upstream MIT; pretrained Gaze360 có điều kiện nghiên cứu riêng. Checkpoint chỉ cache local ignored; không commit/phân phối.

## Checkpoint M2 — Gaze pipeline và UI đã tích hợp

- `backend/data/gaze/service.py::GazeEstimationService`: lazy load ResNet50 local, hash SHA256 trước load safetensors, strict state dict, `eval()`/`inference_mode()`. Không tải backbone/execute remote code/unpickle checkpoint mới. CPU mặc định một thread, có fallback CPU khi yêu cầu CUDA nhưng CUDA không có.
- `backend/data/api/vision.py::register_vision_routes`: `GET /api/vision/status` có auth; `POST /api/gaze/estimate` yêu cầu driver đăng nhập khớp body, crop JPEG/PNG 32–512px và giới hạn payload. Kết quả echo frame/stream/timestamp; inference không cấp grant hay mở session.
- `src/dms/useL2csGaze.js`: dùng cùng video và FaceMesh; chỉ crop khuôn mặt, không gửi toàn khung. RGB JPEG 224px → backend Resize224/448 → ImageNet mean/std. Không dùng warp/roll alignment không được upstream quy định; chưa đánh giá mặt nghiêng lớn.
- `visionRequest.js`: một request đang chạy, lấy mẫu mới nhất sau khi hoàn tất, không queue ảnh cũ; timeout/abort và từ chối kết quả đổi camera/driver/session/frame hoặc quá 750ms. Cold load hoặc CPU chậm có thể trả UNKNOWN do quá hạn; không giữ vector cũ.
- `l2csGaze.js::GazeSmoother`: kiểm tra vector hữu hạn/unit, góc hữu hạn, thứ tự thời gian; EMA chỉ để vẽ. Không dùng head pose hay iris để giả vector L2CS. Confidence luôn `null` vì model không cung cấp confidence đã hiệu chuẩn.
- `GazeDirectionOverlay.jsx` + `gazeProjection.js::projectGaze`: xuất phát giữa hai mắt của crop, chiếu vector camera lên ảnh, cùng contain/cover/mirror/resize transform. Forward gần trục là vòng tròn tại gốc; không tự bịa hướng ngang. Xóa khi mất mặt, stale, model lỗi hoặc tắt arrow. Cyan cho vector hợp lệ, grey cho unavailable; nhìn xuống không đổi đỏ.
- `cockpit/GazePanel.jsx`: bật L2CS độc lập (mặc định tắt), giới hạn 1–5 lượt/s, arrow/yaw/pitch/vector/calibration; Face/Eye/Head dùng năm chế độ overlay V6.1. Panel gaze/hand có thể thu gọn.
- Loại vòng REST classifier mặt toàn frame khỏi cockpit; đường legacy vẫn giữ. Cockpit dùng FaceMesh browser + `/api/dms/attention`, tránh graph mặt liên tục thứ hai chỉ để debug classifier cũ.

### Tọa độ và hiệu chuẩn

`fc_yaw_gaze` là góc ngang, `fc_pitch_gaze` là góc dọc; softmax 90 bins, kỳ vọng ×4−180 (độ). Vector camera: `[-cos(pitch)sin(yaw), -sin(pitch), -cos(pitch)cos(yaw)]`, dùng radian trong công thức; x phải ảnh, y xuống ảnh, forward −z. Mirror chỉ ở presentation. Đã kiểm tra dấu bằng dữ liệu tổng hợp; hướng trái/phải cơ thể trên webcam **NOT VERIFIED**.

`GazeCalibration` thu FORWARD / LEFT / RIGHT / UP / DOWN / PHONE_REFERENCE: mỗi bước ≥8 timestamp riêng, span ≥1,8s, độ phân tán ≤6°. Sampler CPU 1Hz được phép cách mẫu ≤2s; từng mẫu vẫn phải mới ≤750ms. Ở rate thấp, một bước thường cần lâu hơn 1,8s. Không chấp nhận duplicate/NaN/noisy; camera, độ phân giải, stream, driver hoặc session đổi thì reset. Lưu trong RAM, có reset, completion và quality. LEFT/RIGHT yaw và UP/DOWN pitch phải cách nhau ≥10° để quality thành `REFERENCE_ONLY_UNVALIDATED`; không đủ tách biệt là `INSUFFICIENT_SEPARATION`.

Đây là tham chiếu cá nhân, chưa là mô hình ánh xạ tia nhìn đến vật thể. Không lưu calibration dùng lại cho camera/phiên khác.

### PhoneGazeFusion và cảnh báo

`PhoneGazeFusion` nhận FaceMesh, gaze, phone boxes, pose availability, calibration và context. Yêu cầu nguồn mới ≤750ms, lệch timestamp gaze/phone ≤300ms, cùng camera/stream/driver/session; nhiều mục tiêu trả UNKNOWN. Trả `PHONE_NOT_DETECTED`, `PHONE_VISIBLE`, `GAZE_FORWARD`, `GAZE_DOWN` hoặc `GAZE_TARGET_UNKNOWN` theo bằng chứng; `confirmed=false`, target `UNKNOWN`.

**Chưa có target adapter được đánh giá độc lập nên không phát `GAZE_AT_PHONE_CONFIRMED` trong runtime.** Tia chiếu 2D hoặc sáu reference chưa chứng minh nhìn đúng phone box trong không gian. Fusion là telemetry, không đưa bằng chứng giả vào warning pipeline. `phoneAttention.js::PhoneAttentionAnalyzer` giữ gate V6.1: 2,5 giây chỉ có ý nghĩa khi adapter cung cấp qualified target evidence; reset khi unknown/mất mặt/stale/đổi context. Positive warning/release có test fixture tổng hợp, chưa xác minh người nhìn điện thoại thật. Phone visible và nhìn xuống không tạo audio hay event điện thoại.

## Checkpoint M3 — Model và integration probe thật

| Artifact | Framework / vai trò | Kết quả phiên V6.2 | Accuracy / dataset |
|---|---|---|---|
| `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` (95.773.960 bytes) | PyTorch ResNet50 L2CS, gaze | Hash PASS; strict load + 6 forward thật trên crop hằng PASS; Flask route thật 200 với auth mock/crop tổng hợp, `valid=true`, target UNKNOWN, confidence null | Chưa đo angular error/target accuracy; upstream Gaze360, không train local |
| `backend/driver_training/models/hand_model.pkl` (209.427 bytes) | sklearn, 63 wrist-relative/max-abs features | Artifact thật load PASS, năm labels `map/music/no_sign/open/phonecall`; `/api/hand/predict` thật 200 trên vector tổng hợp; compatibility LOADED không version warning trong probe | Chưa đo precision/recall/false actions trên người thật; không suy accuracy từ xác suất 0,944 của một vector giả |
| `backend/driver_training/models/landmark_model.pkl` (6.449.221 bytes) | sklearn legacy face classifier | Giữ nguyên hash; không còn vòng full-frame classifier trong cockpit; chưa chạy probe mới cho model này | Mismatch sklearn từ V5/V6.1 vẫn là giới hạn, không train/sửa artifact |
| `backend/driver_training/models/phone_yolo.onnx` (12.161.678 bytes) | ONNX Runtime, phone visibility | Giữ nguyên artifact/pipeline; regression contract PASS, chưa đánh giá ảnh điện thoại thật mới | Chưa có recall/mAP mới |
| Browser MediaPipe FaceMesh/Hands | Landmark graphs phiên bản pin hiện hữu | Cùng camera/frame pump; canvas 468/478 mặt và 21/42 tay test bằng graph giả | CDN/WASM/webcam tracking thật NOT VERIFIED trong V6.2 |

### Nguồn và giấy phép

- [L2CS-Net chính thức](https://github.com/Ahmednull/L2CS-Net), [code MIT](https://github.com/Ahmednull/L2CS-Net/blob/main/LICENSE); giữ notice tại `backend/data/gaze/NOTICE.md`.
- Google Drive folder được README upstream trỏ tới trả 404 khi kiểm tra; không khẳng định checkpoint lấy trực tiếp từ tác giả. Dùng [Py-Feat L2CS safetensors](https://huggingface.co/py-feat/l2cs) tại revision `241076966f03b197773ce75d23adc60299473ccd`, [conversion script](https://github.com/cosanlab/py-feat/blob/main/scripts/convert_l2cs_pickle_to_safetensors.py).
- SHA256 `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`; manifest cache local ghi URL, revision, bytes và hash. `scripts/Fetch-DmsGazeModel.ps1` tải pinned artifact khi thiếu, xác minh bytes/hash và không ghi đè file đã có. `-CheckOnly` hiện PASS, không tải lại.
- [Notice pretrained weights](https://huggingface.co/py-feat/l2cs/blob/main/LICENSE-NOTICE.md) và [Gaze360 §2(3)](https://github.com/erkil1452/gaze360/blob/master/LICENSE.md) tách điều kiện nghiên cứu của weights khỏi MIT code. Không suy quyền phân phối/commercial từ badge MIT cũ. Cache weights ignored, không commit/phân phối; cần làm rõ quyền riêng trước commercial/redistribution.
- Môi trường thực tế là Python **3.10.11**, không phải 3.11.9 trong yêu cầu. Dùng các package đã có: torch2.10.0+cpu, torchvision0.25.0+cpu, safetensors0.7.0; CUDA false, GPU memory N/A. Không cài global/venv package nào, dependency mới tải: **0 bytes**; artifact mới 95,8MB. `requirements-gaze.txt` là danh sách optional cho venv máy khác.
- Trước tải: RAM 15,9GB tổng / khoảng 2,3GB available, D trống khoảng 11,5GB; không train hoặc tải checkpoint trùng.

### Performance đã đo và chưa đo

| Phép đo | Kết quả thực tế | Giới hạn |
|---|---|---|
| 6 L2CS forward CPU riêng | 684,26 / 483,29 / 485,47 / 481,69 / 487,28 / 500,79 ms; warm median 485,47ms | Crop RGB hằng, không chạy đồng thời toàn bộ DMS, chưa accuracy |
| Process resource probe | RSS 18,3→378,6MB; process CPU time 4,21875s / wall 9,023s gồm load/import/chờ | Không phải RAM/CPU% toàn hệ thống liên tục; không suy FPS camera |
| Flask + model thật | Gaze HTTP200, inference 931,82ms trong lượt cold/busy; hand HTTP200; cả probe wall16,55s gồm load cả hai model | Auth mock, crop/vector tổng hợp; lượt >750ms bị browser bỏ theo freshness policy |
| FaceMesh/Hands FPS | UI đếm callback theo cửa sổ3s; gaze UI đếm accepted results3s | Các số60fps/25ms trong screenshots là mock, **không** phải benchmark MediaPipe/L2CS thật |
| Webcam full pipeline latency/FPS, CPU%, GPU% | **NOT VERIFIED**, GPU N/A | Cần đo trực tiếp trên máy chạy demo; không tuyên bố toàn hệ thống realtime từ build hoặc mock |

Queue chỉ một request gaze/hand, không chặn browser frame pump; rate setting là giới hạn tối đa, không bảo đảm đạt rate đó. Có thể tắt L2CS/Hands riêng để ưu tiên eye/yawn. Throttled UI telemetry4Hz; geometry nằm trong refs/canvas.

## Checkpoint M4 — Kết quả test cuối

| Kiểm tra | Kết quả | Phạm vi |
|---|---|---|
| `python -B -m unittest discover -s tests -v` | **172 PASS / 1 SKIP**, 173 total, exit0 | Auth/ownership/grants/identity/session/alerts/phone và gaze routes; synthetic/in-process/mock; optional ByteTrack skip ngoài DMS |
| `node --test tests/*.test.js` | **180 PASS**, exit0 | Gồm 11 hand, 6 L2CS/calibration/projection/fusion, 3 generic vision transport mới; các test V6.1 giữ PASS |
| `npm.cmd run lint` | **0 errors / 7 warnings**, exit0 | Cảnh báo hooks cũ, không thêm warning |
| `VITE_API_BASE=/` + `npm.cmd run build` | **PASS**, exit0 | Còn bundle >500kB, chưa xử lý trong scope này |
| Playwright Chrome cách ly | **47 PASS / 0 page errors**, exit0, gồm pixel skeleton tay thật trên canvas | Camera giả Chromium; MediaPipe/API/Socket.IO mock, không phải camera/DB/Telegram thật |
| Model real local route probe | **PASS** | L2CS + hand weights thật, auth mock, không DB/Telegram |
| Fetch gaze `-CheckOnly` | **PASS** | Hash/size đúng; không download/inference |
| Startup `-CheckOnly` | **FAIL ở DB probe**, cả sandbox và ngoài sandbox | Script dừng vì stderr từ kết nối; diagnostic riêng trả MySQL OperationalError2003, không in credentials |
| MySQL connect + `SELECT 1` | **FAIL**, OperationalError2003 | Hiện DB endpoint không kết nối được; PASS của V6.1 là lịch sử, không đại diện hiện tại |
| Protected manifest | **31/31 không đổi** trước chốt | `.env`, old models, ADAS, auth/verification/identity modules; AST api chỉ sửa hand parser/classifier và thêm vision route |
| Webcam thật, audio thật, enrollment/Telegram/history write thật | **NOT VERIFIED** | Không gửi tin nhắn, enroll, migrate hoặc ghi DB thật trong test |

Các lỗi phát hiện và xử lý trong phiên:

1. **Đã xác nhận:** cockpit V6 không render hand overlay/menu dù browser Hands và model cũ còn tồn tại; controls cũ nằm trong JSX legacy bị `renderCockpit` trả về sớm che khuất. Khôi phục bằng `runtime.hand`, `HandControlPanel`, mở rộng `VisionOverlay`.
2. **Đã xác nhận:** `/api/hand/predict` gọi loader chung khởi tạo cả backend MediaPipe. Đổi sang `_ensure_hand_classifier_loaded` chỉ sklearn; test xác nhận không gọi graph mặt/loader legacy. Đây không phải thay hand model.
3. **Đã xử lý:** hand input không finite/bounded trước đây có thể vào inference; nay sai shape/NaN/Inf/bool/out-of-range trả400. Epoch đổi khi mất tay/hai tay/đổi handedness để bỏ classification đang về từ observation cũ.
4. **Probe lỗi ban đầu:** gọi thẳng `load_hand_model` bỏ qua lazy joblib init; đã sửa probe đi qua helper chuẩn, lần cuối thật PASS. Không kết luận model hỏng từ lỗi fixture này.
5. **Regression fixture:** test model unavailable cũ chỉ mock loader chung nên tự load artifact thật khi đường classifier tách; cập nhật mock trạng thái đã-attempted, vẫn assert503. Full backend sau sửa PASS.
6. **Còn tồn tại ngoài vision:** DB không kết nối được (2003); preflight xử lý stderr khiến dừng trước phần summary. Chưa sửa script/cấu hình DB trong V6.2.

Logs/snapshots riêng tại `.runtime/dms-v6.2/`. Ảnh browser giả lập tại `output/playwright/dms-v6.2/`: `hand-restored-desktop.png`, `gaze-hand-calibration-desktop.png`, `monitoring-gaze-hand-overview.png`, `after-monitoring-mobile.png`, `phone-visible-gaze-unknown.png`. Đã xem layout desktop và trạng thái thu gọn; screenshot không chứng minh accuracy. Các file này ignored để không xuất auth/debug artifacts lên Git.

## Manual webcam acceptance — chưa thực hiện

Chạy trên DB demo được người dùng quản lý, tài khoản/consent hợp lệ. Mở `/test3`, bật DMS rồi chờ recognition/session chuẩn. Mở HAND GESTURE CONTROL và GAZE TRACKING; bật L2CS, bắt đầu 1–2fps, tăng nếu máy đáp ứng. Hand tracking mặc định bật nhưng control tắt; chỉ bật control sau khi có session hợp lệ. Không bỏ qua approval/enrollment để thử.

| Nhóm | Cần thử thật | Bằng chứng cần ghi |
|---|---|---|
| Tay | 0/1/2 tay, trái/phải, xoay cổ tay, gần/xa, từng gesture cũ, confidence thấp, giữ lâu, chuyển nhanh, mất tay, reconnect | Video chỉ khi có consent; số action/mỗi gesture, false actions/phút, drift overlay, model/graph status; không gửi biometric vào báo cáo công khai |
| Gaze | Forward/left/right/up/down; đầu quay nhưng mắt nhìn thẳng; đầu thẳng mắt lệch; kính/ánh sáng; mất mặt/reconnect/missing checkpoint | So hướng arrow vật lý, angular error nếu có ground truth, warm/cold latency, rejected-stale rate; xác minh signs và mirror |
| Calibration | Sáu bước, thiếu mẫu/noisy/nhìn cùng hướng, đổi camera/resolution/session/reset | Quality/completion đúng; calibration cũ không dùng lại |
| Phone | Cầm phone nhìn đường; phone chỉ hiện; nhìn xuống không phone; target UNKNOWN; nhiều phone; mất frame | Không có phone audio/history trong các ca không đủ bằng chứng; positive live phải đợi adapter được đánh giá, không ép CONFIRMED để demo |
| Regression | Returning/enrollment/replace + owner/admin approval, pause/end/logout, eye closure/lim dim/yawn/head pose/audio, REST/Socket auth | DB demo đúng owner; lịch sử/event idempotency, face loss reset, nghe âm thanh thật; Telegram chỉ khi người dùng chủ động thử |
| Performance | Đo30–60s sau warm-up với face/hand/phone cùng bật, rồi tắt từng module | FaceMesh/Hands/gaze accepted fps, latency median/p95, camera preview smoothness, CPU%, RSS và frame stale; GPU N/A ở môi trường này |

## Top 5 công việc tiếp theo

1. Khôi phục kết nối MySQL demo và chạy lại read-only preflight; xác minh host/port/service trước, không in hoặc thay secrets trong báo cáo.
2. Thử webcam thật theo bảng trên; xác minh arrow yaw/pitch/mirror và gesture mappings trên nhiều tư thế, đo false actions và warm latency trước khi chỉnh threshold.
3. Đánh giá dataset độc lập theo người/phiên/ánh sáng cho gaze và hands; chưa có cơ sở yêu cầu train lại chỉ từ code/synthetic PASS.
4. Thiết kế/đánh giá gaze-to-phone target adapter có calibration camera và ground truth; đo target precision/false warnings theo thời gian trước khi nối warning2,5s. Giữ UNKNOWN cho tới khi đạt tiêu chí.
5. Kiểm chứng live approval/enrollment/session/audio/history trên DB demo; tối ưu tải/bundle sau khi có performance profile, giữ option tắt module và snapshot rollback.

## HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- **Current branch:** `fix/dms-ai-detection-overhaul`, base HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`; worktree dirty từ trước, không commit/push/reset.
- **Architecture:** một camera browser; cùng FaceMesh/Hands frame pump → refs → canvas; compact backend attention; hand63 REST classifier-only; gaze face-crop REST async → hash-pinned PyTorch service; gaze overlay/calibration/fusion riêng. Identity/enrollment/Telegram/grants/session/history giữ V6.1.
- **Actual working evidence:** weights gaze và hand thật load/infer qua Flask local trên input tổng hợp; automated source contracts và browser UI/canvas mock PASS. Không gán nhãn webcam thật là working.
- **Confirmed open issue:** MySQL OperationalError2003, preflight FAIL; chưa có target adapter live. Accuracy/PAD/identity assurance từ V6.1 vẫn chưa benchmark.
- **Unverified:** webcam/WASM/CDN thật, physically correct left/right/pitch across people, head/eye dissociation, false gesture rates, live audio/Telegram/enrollment/history, full-pipeline performance.
- **AI inventory:** L2CS ResNet50 safetensors ở ignored cache, exact hash/revision ở trên; hand63 sklearn thật; landmark/phone ONNX/MediaPipe cũ không thay.
- **Tests executed:** backend172PASS/1SKIP; frontend180PASS; lint0errors/7warnings; buildPASS; browser47PASS/0pageerrors; thật local model routesPASS; DBFAIL2003.
- **Relevant files:** `backend/data/gaze/{service.py,NOTICE.md}`, `backend/data/api/{vision.py,api.py}`, `backend/tests/test_dms_v62.py`, `src/dms/{handControl.js,visionRequest.js,l2csGaze.js,useL2csGaze.js,gazeProjection.js,GazeDirectionOverlay.jsx,VisionOverlay.jsx,visionGeometry.js}`, `src/cockpit/{HandControlPanel.jsx,GazePanel.jsx,CockpitView.jsx,cockpit.css}`, `src/testdata/thucmuctest.jsx`, `tests/{handControl,l2csGaze,visionRequest}.test.js`, `tests/e2e/cockpit.v62.smoke.js`, `scripts/Fetch-DmsGazeModel.ps1`.
- **First debugging step:** sửa trạng thái kết nối DB demo trước khi kiểm tra luồng đăng nhập live; sau đó enable L2CS và đọc reason/inference_ms/stale rejection để phân biệt crop/sign/model/resource. Không train hay hạ freshness gate nhằm làm đẹp demo.
- **Rollback:** snapshot161 source files ở `.runtime/dms-v6.2/before`, 31 protected hashes; so diff từng phần, không chép toàn bộ lên worktree dirty. Có thể tắt hai module trong UI hoặc `DMS_GAZE_ENABLED=0` trong environment tiến trình, không cần đổi `.env`/schema/models cũ.
- **Skills thực sự áp dụng:** `dms-safe-refactor`, `dms-ml-evaluation`, `dms-regression` trong repository và Playwright CLI có sẵn. Không cài thêm skill, không nạp cả thư viện hoặc nhận là đã dùng HF skill khi chưa có.

### Exact commands (PowerShell)

```powershell
Set-Location D:\mirofish\dms-master-v3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Fetch-DmsGazeModel.ps1 -CheckOnly
# Nếu máy khác thiếu checkpoint và dùng cho nghiên cứu:
# powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Fetch-DmsGazeModel.ps1

# Chạy lại sau khi MySQL demo được khôi phục:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly
# Khi preflight/database đã sẵn sàng, khởi động bình thường (có thể bật polling Telegram theo config hiện hữu):
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1
```

Kiểm thử độc lập, không chạy backend entrypoint/Telegram:

```powershell
Set-Location D:\mirofish\dms-master-v3\DiQuaMuaHaa\backend
python -B -m unittest discover -s tests -v
Set-Location D:\mirofish\dms-master-v3\DiQuaMuaHaa\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build
```

Không có migration, model training, promotion, xóa artifact, Telegram message hoặc commit/push trong V6.2. Không đưa token/password/ảnh người dùng vào báo cáo.
