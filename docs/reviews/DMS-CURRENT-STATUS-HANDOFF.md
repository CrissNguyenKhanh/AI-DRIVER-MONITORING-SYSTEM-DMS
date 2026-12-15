# DMS — kiểm tra hiện trạng và bàn giao

Ngày: 26/11/2026, Asia/Bangkok. Workspace: `D:\mirofish\dms-master-v3`.

**Kết luận:** DMS đã có luồng ứng dụng, phân tích hành vi theo thời gian, model local, xác thực/phê duyệt và lưu phiên lái. Kiểm thử tự động đang đạt, nhưng chưa đủ bằng chứng để khẳng định độ tin cậy nhận diện trên webcam thật hoặc sẵn sàng demo toàn bộ luồng. Không quy đổi tiến độ thành phần trăm.

Phiên này chỉ audit; không sửa source/config, train/tải model, ghi database, xóa file hoặc commit/push. ADAS không thuộc phạm vi. Các thay đổi chưa commit từ trước được giữ nguyên. SHA-256 các source/config được đối chiếu trước/sau audit: **0 file thay đổi**. Chỉ tạo báo cáo này và artifact kiểm tra trong `.runtime/dms-status-audit/`.

Quy ước đường dẫn:

- `B` = `DiQuaMuaHaa/backend`.
- `F` = `DiQuaMuaHaa/frontend/demothuattoanpro`.
- `PASS` chỉ áp dụng cho phép kiểm tra được mô tả; không đồng nghĩa nhận diện thực tế chính xác.
- `CODE REVIEW ONLY`: đã đọc code, chưa chạy luồng thật. `NOT TESTED`: chưa thực hiện. `BLOCKED`: thiếu điều kiện/bằng chứng.

## 1. Tiến độ từng chức năng

| Chức năng | Trạng thái | Bằng chứng | Lỗi tồn tại / bước tiếp theo | Ưu tiên |
| --------- | ---------- | ---------- | --------------------------- | ------- |
| Face Detection / camera | Có code, tích hợp; test camera giả lập PASS; FaceMesh backend load/inference ảnh trống PASS | `F/src/testdata/thucmuctest.jsx`: `fm.onResults`, vòng gửi FaceMesh; `F/src/utils/cameraSession.js`; `B/data/api/api.py:_ensure_face_mesh_loaded` | Webcam thật, ánh sáng/kính/che mặt và FaceMesh trên browser: NOT TESTED. Asset browser tải từ CDN chưa khóa phiên bản | P1 |
| Drowsiness | Có code, tích hợp REST; regression tổng hợp PASS | `B/data/dms/attention.py:AttentionAnalyzer.update`; `eye_metrics.py:EyeStateTracker`; `perclos.py:TimestampPerclos` | Có CLOSED/PARTIAL, baseline cá nhân, PERCLOS, kiểm soát gap. Chưa đo bỏ sót/báo giả trên người thật; thời gian/mức độ hiển thị còn vấn đề ở mục 4 | P1 |
| Yawning | Có code, tích hợp; synthetic PASS | `B/data/dms/mouth_metrics.py:YawnTracker`; `AttentionAnalyzer.update`; `F/src/dms/attentionTransport.js` | MAR nhiều cặp điểm + baseline + thời gian + cooldown. Chưa phân biệt ngáp/nói/cười trên video gán nhãn thật | P1 |
| Head Pose | Có code, tích hợp; projected-face tests PASS | `B/data/dms/head_pose.py:HeadPoseEstimator.estimate`, `HeadPoseTracker.update`; dashboard `poseRef` | Có solvePnP, kiểm tra reprojection/rotation, smoothing và neutral calibration. Chưa đo sai số góc thực; UNKNOWN có reason, chưa xác định nguyên nhân trên webcam người dùng | P1 |
| Distraction | Có code, tích hợp; synthetic PASS | `AttentionAnalyzer._update_distraction`; `head_pose.py:classify_direction`; dashboard `syncAlarm` | Dựa trên hướng đầu và thời gian; chưa chứng minh suy luận mất tập trung khi đầu vẫn hướng trước | P1 |
| Phone Detection | Có code, tích hợp Socket.IO; ONNX thật load/inference PASS; tracker tests PASS | `B/data/api/api.py:_ensure_yolo_loaded`, `_yolo_onnx_detect`, `handle_phone_frame`; `F/src/dms/phoneTracking.js:PhoneTracker` | Chưa kiểm tra điện thoại thật. Có box confidence thấp trên ảnh đồng nhất; endpoint inference thiếu auth, xem mục 4 | P1 |
| Driver Identity / enrollment | Có code, tích hợp; auth/grant/ownership tests dùng mock PASS | `api.py:identity_register`, `identity_verify`; `F/src/systeamdetectface/face_detect.jsx`, `OwnerVerifyGate.jsx`; `identityEnrollmentApi.js` | Nhận diện dùng cosine của FaceMesh landmarks, chưa có model embedding danh tính chuyên dụng/benchmark FAR-FRR; enrollment thật NOT TESTED | P1 |
| Telegram Approval | Có code, tích hợp; callback/grant tests dùng mock PASS | `api.py:telegram_webhook`, `_decide_verification_challenge`, `start_telegram_update_receiver`; `B/data/verification.py` | Có binding chủ sở hữu, hạn dùng, purpose/session và chống replay. Thay mặt phải dùng operation `replace` + enrollment grant. Bot/callback/phê duyệt thật NOT TESTED | P1 |
| Alerts âm thanh / hình ảnh | Có code, tích hợp; contract tests PASS; browser audio CODE REVIEW ONLY | `thucmuctest.jsx:startAlarm`, `syncAlarm`, effect ghi `recordDrivingAlert` | Chưa nghe thử âm thanh; mức độ hiển thị có thể bị phóng đại. Ghi event khi mạng lỗi chưa có retry/idempotency trong luồng đã đọc | P1/P2 |
| Realtime dashboard | Có code và build PASS; transport/camera tests PASS | `F/src/testdata/thucmuctest.jsx`, `src/dms/attentionTransport.js`, `src/utils/DriverMonitoringAdapter.js` | Attention qua REST, phone qua Socket.IO; chưa đo FPS/latency toàn luồng thật; còn cảnh báo hooks | P1 |
| Database / lịch sử | MySQL SELECT 1 và kiểm tra schema chỉ đọc PASS; persistence tests dùng mock PASS | `api.py:driving_session_start`, `driving_session_alert`, `driving_sessions_list`; `B/data/auth.py`, `data/verification.py` | DB có dữ liệu, nhưng chưa thực hiện phiên lái ghi thật. Alert được lưu dạng bộ đếm theo loại/phiên; chưa thấy nhật ký từng observation có timestamp riêng trong bảng này | P1/P2 |

Ngưỡng mặc định đọc từ `B/data/dms/config.py`: nhắm mắt liên tục 2 giây; PARTIAL liên tục 4 giây; PERCLOS 0,40 với tối thiểu 3 giây quan sát; ngáp tối thiểu 1,5 giây; hướng đầu vượt yaw 20°/pitch 15° trong 2 giây. Đây là cấu hình thuật toán, **chưa phải ngưỡng đã được xác nhận trên người dùng thật**.

## 2. Model AI thực tế

Cấu hình hiệu lực khi nạp `.env`: phone và hand không bị disable; smoking bị disable. Chỉ kiểm tra sự hiện diện của cấu hình Telegram/admin; không xuất giá trị bí mật.

| Model / đường dẫn | Framework và mục đích | Load / inference trong audit | Accuracy / dữ liệu và giới hạn |
| ---------------- | -------------------- | --------------------------- | ----------------------------- |
| `B/driver_training/models/landmark_model.pkl` — 6.449.221 byte | scikit-learn Pipeline, 1.434 features; nhãn thật `drowsy`, `safe`; classifier legacy vẫn được dashboard gọi qua `/api/landmark/predict_from_frame` | Load PASS; `predict`/`predict_proba` trên vector zero PASS, hữu hạn; có cảnh báo version | Không có metric trong artifact. Artifact lưu bằng sklearn 1.7.2, runtime 1.6.1. CSV hiện tại có 471 mẫu: yawning 371, drowsy 100, không có safe; thiếu `landmarks_manifest.csv`. Không chứng minh được artifact được tạo từ CSV hiện có |
| `B/driver_training/models/hand_model.pkl` — 209.427 byte | scikit-learn Pipeline, 63 features; `map`, `music`, `no_sign`, `open`, `phonecall`; điều khiển Quick Apps | Load và predict/proba synthetic PASS | Metadata lưu `test_acc=0.9890`, `cv_mean=0.9835`; **không phải accuracy độc lập đo trong phiên này**. CSV có 1.212 mẫu: 300 mỗi lớp trừ no_sign chỉ 12. `train_hands.py` dùng train_test_split và CV theo mẫu, chưa bảo đảm tách người/phiên |
| `B/driver_training/models/phone_yolo.onnx` — 12.161.678 byte | YOLO single-class qua ONNX Runtime CPU; input `[1,3,640,640]`, output `[1,5,8400]`, metadata `{0:'phone'}` | Load và inference thật PASS; ba ảnh đồng nhất mất khoảng 115–150 ms/ảnh ở probe này | Không có mAP/precision/recall độc lập. Ảnh đen có box 0,2713, trắng có box 0,4333; ảnh xám không có box. Cả hai box dưới ngưỡng confirm hiệu lực 0,45. Không tìm thấy manifest/provenance tại các đường dẫn dataset mặc định đã kiểm tra |
| MediaPipe FaceMesh: `D:/python/lib/site-packages/mediapipe/modules/face_detection/face_detection_short_range.tflite` và `face_landmark/face_landmark_with_attention.tflite` | MediaPipe/TFLite; phát hiện mặt và landmarks | Backend graph khởi tạo PASS; ảnh trống trả không có mặt PASS | Không đo accuracy. Browser dùng `@mediapipe/face_mesh` từ jsDelivr; load/inference browser NOT TESTED |
| MediaPipe Hands: `D:/python/lib/site-packages/mediapipe/modules/hand_landmark/hand_landmark_full.tflite` và `palm_detection/palm_detection_full.tflite` | MediaPipe/TFLite; landmarks bàn tay cho classifier phụ trợ | File tồn tại; backend graph khởi tạo được; inference Hands riêng NOT TESTED | Chưa có đánh giá trên bàn tay thật; browser dùng graph riêng |
| Identity | Không có checkpoint nhận diện danh tính chuyên dụng trong luồng đã kiểm tra | `_get_face_embedding_from_image` chuẩn hóa 1.434 FaceMesh coordinates, so cosine | Chưa có FAR/FRR, đánh giá nhiều danh tính hay kiểm tra ảnh phát lại; không được xem cosine similarity là accuracy |

`phone_model.pkl`, `phone_yolo.pt`, `smoking_model.pkl`, `smoking_model.json` không tồn tại tại đường dẫn runtime. Phone ONNX vẫn chạy; thiếu `.pt` không chặn luồng đang dùng. Smoking được đóng an toàn, không phải tính năng đã hoàn thiện.

Các lỗi buồn ngủ/ngáp chính hiện dùng hình học và temporal state, **không phụ thuộc classifier landmark legacy để quyết định cảnh báo**. `phonecall` của hand model cũng không phải detector điện thoại YOLO.

## 3. Kiểm thử và tích hợp đã chạy

| Kiểm tra | Kết quả thực tế | Phạm vi |
| -------- | --------------- | ------- |
| Backend DMS | **PASS 93/93** | `test_auth` 29; `test_database` 6; `test_dms_attention` 21; `test_hardening` 25; `test_verification` 4; `test_training_guards` 8. Chặn kết nối socket outbound trong test runner; DB/Telegram dùng mock |
| Frontend DMS | **PASS 56/56** | Chín file: apiEndpoints, attentionTransport, authApi, cameraSession, dmsInferenceFailSafe, driverMonitoringAdapter, drivingSessionApi, identityEnrollmentApi, phoneTracking |
| ESLint, bỏ qua ADAS | **PASS: 0 errors, 16 warnings** | Chưa phải lint sạch warning; nhiều warning thuộc React hooks |
| Production build | **PASS**, 22,53 giây | `VITE_API_BASE=/`; output riêng ở `.runtime/dms-status-audit/build`, không thay dist đang dùng. Bundle chính khoảng 1,60 MB, có cảnh báo chunk >500 kB; build toàn app không phải đánh giá chức năng ngoài DMS |
| `scripts/Start-DmsDevelopment.ps1 -CheckOnly` | **PASS**, MySQL read-only probe PASS | Không start service, migrate hoặc cài dependency |
| Kiểm tra DB chỉ đọc | **PASS** | Có bảng auth/challenge/grant/security audit/identity/Telegram/session. Có 194 dòng driving_sessions, 65 dòng driving_session_alerts, 1 dòng driver_identity; không đọc/xuất danh tính hoặc embeddings |
| Model local | **PASS các phép load/synthetic inference nêu ở mục 2** | Không sử dụng ảnh/video cá nhân, không train/tải model |
| Socket.IO in-process không auth | **Xác nhận hành vi thiếu bảo vệ** | Client không token kết nối được; mock detector trả `NO_PHONE`, `available=true` qua `phone_result` |
| Webcam + âm thanh + FPS end-to-end | **NOT TESTED** | Không mở camera hoặc tương tác browser thực tế |
| Telegram thật, enrollment/replace thật, ghi phiên lái thật | **NOT TESTED** | Chủ động không gửi tin và không thay dữ liệu |
| Accuracy độc lập và mức sẵn sàng demo toàn luồng | **BLOCKED về bằng chứng** | Thiếu bộ kiểm thử gán nhãn, session thực tế và tiêu chí chấp nhận |

Không có test FAIL trong các suite đã chọn. Training-guard tests chỉ xác nhận từ chối trước huấn luyện; không chạy fit/download. Môi trường thực tế: Python 3.10.11; Node 22.16.0; Flask 3.0.0; MediaPipe 0.10.21; ONNX Runtime 1.23.2; sklearn 1.6.1. Khác một số version pin trong `B/requirements.txt`.

## 4. Lỗi xác nhận và các phản ánh cần điều tra

**Đã xác nhận:**

1. **P1 — lệch version artifact/runtime:** landmark artifact phát `InconsistentVersionWarning` 1.7.2 → 1.6.1. Load/predict synthetic được nhưng chưa bảo đảm tương thích đầy đủ. Bằng chứng: `api.py:_compat_joblib_load` và probe qua `_ensure_models_loaded`; ưu tiên đồng bộ môi trường rồi kiểm chứng lại, chưa cần train ngay.
2. **P1 — inference không được xác thực:** `api.py:handle_phone_frame` không kiểm principal; probe client không token vẫn nhận kết quả. `phone_detect_from_frame` cũng không có `@require_auth`. Đây là lỗ hổng kiểm soát truy cập tài nguyên inference, **không phải bằng chứng vượt qua identity/grant**.
3. **P2 — UI trộn thời gian quan sát với mức độ nguy hiểm:** `thucmuctest.jsx` đặt `drowsyEvidenceSeconds = max(closed_duration, partial_duration, perclos_observed_seconds)`, rồi dùng `drowsyAlert` cho thanh “MỨC ĐỘ NGUY HIỂM”. Ví dụ closure 2 giây, tổng quan sát 30 giây → giá trị hiển thị 30 và thanh đạt trần. Đã tái hiện biểu thức; chưa chạy render browser. Lỗi này thuộc trình bày mức độ, không chứng minh thuật toán phát hiện nhắm mắt sai.
4. **P1 về chất lượng bằng chứng — dữ liệu/artifact landmark không khớp:** model có safe/drowsy, CSV hiện có yawning/drowsy, thiếu manifest người/phiên. Training guard hiện chặn dataset thiếu safe; không nên train lại từ CSV này rồi thay runtime.
5. **P2 — phản hồi phone trên ảnh không có vật thể:** ONNX thật tạo box candidate trên đen/trắng. Ngưỡng hiện tại chưa xác nhận chúng thành PHONE_DETECTED. Cần đưa vào bộ negative tests; chưa đủ để kết luận tỷ lệ báo giả tổng thể.

**Phân loại các lỗi người dùng từng phản ánh:**

| Phản ánh | Kết luận audit hiện tại |
| -------- | --------------------- |
| Lim dim không cảnh báo | Đã có adaptive PARTIAL + 4 giây và regression PASS. Chưa tái hiện lỗi trên camera; cần log EAR/baseline/state và gap trước khi đổi threshold |
| Nhắm mắt lâu thiếu tin cậy | Regression startup nhắm mắt, closure khi pose lỗi, sample trễ/gap đều PASS. Lỗi hiển thị mức độ đã xác nhận; độ nhạy thực tế NOT TESTED |
| Ngáp kéo dài không nhận diện | Synthetic yawn/nói ngắn PASS. Chưa có video thật để kết luận baseline MAR, che khuất hoặc tracking gây lỗi |
| Cầm điện thoại nhưng không phát hiện | Model load/inference được, frontend test điện thoại đứng yên PASS. Chưa có mẫu positive thật; chưa xác nhận lỗi recall/class mapping. Metadata đúng là phone single-class |
| Pitch/Yaw/Roll bất thường | Projected-face và kiểm tra nhánh 180° PASS. Chưa đo webcam; cần so góc, reprojection error, camera orientation, neutral calibration |
| Head Direction UNKNOWN | Code trả UNKNOWN khi landmarks/face/solver/reprojection không đủ điều kiện. Đây có thể là trạng thái đúng; chưa biết reason thực tế của ca người dùng |
| Realtime không đồng bộ | Freshness/timeout/dispose/frame tracking tests PASS. CODE REVIEW ONLY: ghi alert bằng request một lần, cập nhật ref trạng thái ngay, không thấy hàng đợi retry/idempotency; có thể mất hoặc lặp số đếm khi mạng lỗi. Chưa fault-test toàn luồng |

Không dùng các lỗi ghi trong tài liệu audit cũ làm lỗi hiện tại nếu regression mới đã vượt qua. Chưa xác nhận lỗi P0 trong phạm vi này.

## 5. Trả lời về mức hoàn thiện và bước tiếp theo

1. **Đã hoàn thiện tới đâu?** Có prototype tích hợp và regression tự động đáng kể; chưa phải hệ thống đã được xác nhận độ tin cậy thực tế.
2. **Phần có bằng chứng tốt:** state machine EAR/MAR/PERCLOS/pose trên synthetic, fail-closed khi thiếu dữ liệu, camera/transport lifecycle bằng mock, auth/grant/ownership, model local load/inference và DB read-only.
3. **Phần chưa hoàn thiện:** đánh giá thực tế mắt/ngáp/pose/phone/identity, Telegram và lưu event end-to-end, chống ảnh phát lại, đồng bộ lỗi mạng, tương thích môi trường và cách thể hiện mức độ cảnh báo.
4. **Nghiêm trọng nhất:** thiếu bằng chứng nhận diện trên người thật; runtime/artifact lệch version; inference công khai không auth. Các vấn đề này cần giải quyết trước tuyên bố hệ thống ổn định hoặc mở dịch vụ cho nhiều người.
5. **Sửa pipeline hay train?** Mắt/ngáp/pose: debug quan sát, hình học, timing và calibration trước. Landmark: khớp dependency/nhãn/provenance trước, chỉ tạo candidate mới khi dataset đủ safe/drowsy/yawning và split người/phiên. Phone: đo precision/recall trước; chỉ cân nhắc fine-tune khi lỗi còn sau kiểm preprocessing/threshold/capture. Hand: cần đánh giá tách người/phiên và lớp no_sign ít mẫu. Identity: đánh giá phương pháp embedding và FAR/FRR; chưa có căn cứ chọn huấn luyện lại. Không train nào được thực hiện ở phiên này.
6. **Top 5 công việc theo thứ tự:**
   1. Chốt virtualenv/dependency tương thích artifact; lưu phiên bản và xác nhận lại model/luồng khởi động.
   2. Tái hiện webcam có kiểm soát: bình thường, chớp mắt, lim dim, nhắm lâu, ngáp, quay đầu, mất mặt; lưu telemetry đã ẩn danh và đối chiếu alert.
   3. Bảo vệ inference REST/Socket.IO; fault-test reconnect/timeout/late result và tính nhất quán lưu cảnh báo; sửa cách hiển thị mức độ.
   4. Tạo bộ đánh giá phone/identity có positive/negative và tách người/phiên; kiểm tra Telegram approve/reject/expire/replay trong môi trường demo được phép.
   5. Chạy rehearsal toàn luồng camera → nhận diện → cảnh báo → phê duyệt → phiên lái/lịch sử; đo bỏ sót/báo giả/latency, đặt tiêu chí chấp nhận và chỉ sau đó quyết định train candidate.
7. **Đủ demo/bảo vệ chưa?** Có nền tảng để chuẩn bị demo kỹ thuật có giới hạn; **chưa đủ bằng chứng xác nhận demo toàn luồng sẵn sàng**. Chưa kiểm chứng webcam, âm thanh, nhận diện chủ xe thật, Telegram thật, ghi phiên thật và accuracy độc lập. Các dòng DB hiện có không thay cho rehearsal trên source hiện tại.

## HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- **Current branch:** `fix/dms-ai-detection-overhaul`; HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`; working tree nhiều thay đổi chưa commit. Giữ nguyên, không reset/commit/push tùy tiện.
- **Current architecture:** `B/app.py` → Flask/Socket.IO trong `B/data/api/api.py`; React/Vite trong `F`; browser FaceMesh → compact landmarks → authenticated `/api/dms/attention` → `AttentionRegistry/AttentionAnalyzer`; phone JPEG → Socket.IO → ONNX → `PhoneTracker`; classifier legacy/hand qua REST; identity/enrollment/challenge/grant/Telegram tách trạng thái; MySQL lưu hồ sơ và phiên/counter.
- **Actual working features:** 93 backend + 56 frontend tests PASS; model sklearn/ONNX load và inference synthetic PASS; FaceMesh backend xử lý ảnh trống PASS; MySQL read-only/schema PASS; build PASS. Không suy ra webcam/Telegram thật hoạt động từ các kết quả này.
- **Confirmed bugs:** sklearn landmark 1.7.2/runtime 1.6.1; phone inference thiếu auth; UI dùng thời gian quan sát để đẩy thanh nguy hiểm; dataset landmark không khớp nhãn artifact; phone có candidate box trên ảnh đồng nhất dưới ngưỡng confirm.
- **Unverified features:** webcam/audio/real FPS; phone recall; pose angle accuracy; eye/yawn false-alert rate; identity FAR/FRR/anti-spoof; Telegram/enrollment/replace/session write end-to-end.
- **AI model inventory:** landmark_model.pkl (safe/drowsy), hand_model.pkl (5 gesture classes), phone_yolo.onnx (1 phone class), MediaPipe FaceMesh/Hands packaged models. Identity dùng landmark cosine; smoking unavailable. Chi tiết và giới hạn metric ở mục 2.
- **Tests executed:** sáu backend modules, chín frontend test files, lint bỏ ADAS, build riêng `.runtime`, startup CheckOnly, model probes, information_schema/count SELECT, in-process unauthenticated socket probe. Không ghi DB hay gửi Telegram.
- **Top 5 priorities:** dependency reproducibility → webcam telemetry reproduction → inference auth/realtime/event consistency → phone/identity/Telegram evaluation → rehearsal và tiêu chí demo.
- **Relevant source files:** `B/data/dms/{attention,config,eye_metrics,mouth_metrics,head_pose,perclos,geometry}.py`; `B/data/api/api.py`; `B/data/{auth,verification}.py`; `F/src/testdata/thucmuctest.jsx`; `F/src/dms/{attention,attentionTransport,phoneTracking}.js`; `F/src/systeamdetectface/{face_detect,OwnerVerifyGate}.jsx`; `F/src/utils/{cameraSession,drivingSessionApi,identityEnrollmentApi,DriverMonitoringAdapter}.js`; backend/frontend test files nêu ở mục 3.
- **Recommended first debugging step:** xác nhận đúng Python/sklearn, sau đó quan sát một phiên webcam có kiểm soát với EAR, baseline, CLOSED/PARTIAL duration, MAR/yawn duration, pose reason/calibration, timestamp/gap, phone status/confidence/frame ID và thời điểm alert. Chưa đổi threshold hoặc train khi chưa xác định tầng gây lỗi.
- **Exact commands cần chạy tiếp** (chỉ kiểm tra; không có lệnh train/migrate):

```powershell
cd D:\mirofish\dms-master-v3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -CheckOnly

cd DiQuaMuaHaa\backend
python -B -c "import sys, sklearn; print(sys.version); print(sklearn.__version__)"
python -B -m unittest discover -s tests -p test_dms_attention.py -v
python -B -m unittest discover -s tests -p test_hardening.py -v

cd ..\frontend\demothuattoanpro
node --test tests/attentionTransport.test.js tests/phoneTracking.test.js tests/cameraSession.test.js
```

Các lệnh trên không mở webcam hoặc chứng minh chất lượng nhận diện. Phiên phát triển tiếp theo cần được người dùng cho phép sửa code; phiên audit này không sửa lỗi.
