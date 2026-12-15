# DMS Phone Study v2 — giao thức thử tại chỗ

Phiên V6.4, 28/11/2026. Công cụ thu scalar/đánh giá đã triển khai; **chưa có bộ nhãn người thật, chưa xác minh accuracy, không tự promote adapter**. Mọi thử nghiệm ở đây thực hiện khi xe đỗ an toàn, không lái xe.

## Consent và định danh nghiên cứu

1. Người tham gia đồng ý rõ việc xử lý crop bởi gaze hiện có và việc thu scalar bổ sung (góc gaze, trạng thái, latency). Crop inference không tự được lưu. Không dùng ảnh/video/face embeddings cho bộ study v2 này.
2. Mở PHONE STUDY dưới cockpit, xác nhận consent và xe đỗ. Tạo mã `p-` +32 hex ngẫu nhiên; dùng cùng mã cho mọi phiên của cùng người. Token này vẫn là dữ liệu giả danh cần giữ riêng, không phải bảo đảm ẩn danh.
3. Mỗi lượt tự sinh recording token `r-` +32 hex. Mã nghiên cứu tách khỏi tài khoản/driver/session/camera ID. Đối chiếu người tham gia để rút consent do người điều phối giữ riêng có kiểm soát; không ghi vào Git/export scalar.
4. Tối đa1200 dòng/10phút thu,≤2Hz, RAM; đổi camera/phiên dừng. Stop rồi Export và Download blank labels khi muốn giữ file. Trường `stop_reason` giữ nguyên lý do kết thúc đầu tiên, kể cả khi panel dọn timer. Không upload tự động. V7 có `Clear study from memory`, dừng và xóa mẫu/token trong recorder RAM; đóng cockpit cũng bỏ buffer. File đã tải do người dùng quản lý theo consent/retention đã thỏa thuận. Phiên phát triển này không xóa file hay dữ liệu biometric.

## Mười điều kiện bắt buộc (V7 mở rộng V6.4)

| Scenario | Thao tác tại chỗ | Nhãn cần quan sát độc lập |
|---|---|---|
| ROAD | Nhìn vùng đường đã đánh dấu khi xe đỗ | ROAD; phone YES/NO tùy thực tế |
| LOOK_PHONE | Nhìn màn hình phone đặt ở vị trí đã ghi trong protocol | PHONE; YES |
| HOLD_PHONE_FORWARD | Cầm phone, mắt vẫn nhìn vùng đường | ROAD; YES |
| DOWN_NO_PHONE | Nhìn xuống, không có phone | OTHER; NO |
| OTHER_OBJECT_NEAR_PHONE | Nhìn vật khác sát phone | OTHER; YES |
| PHONE_OCCLUDES_FACE | Phone che một phần/toàn mặt | PHONE/OTHER/UNKNOWN theo quan sát, không suy từ kịch bản |
| LOW_LIGHT | Lặp ROAD/PHONE/OTHER trong ánh sáng yếu, ghi điều kiện riêng | Theo mục tiêu thật; UNKNOWN nếu không thể quan sát |
| GLASSES | Lặp mục tiêu với kính; không giả nhãn từ việc đeo kính | Theo mục tiêu thật |
| CAMERA_ANGLE_CHANGED | Đổi góc camera, bắt đầu recording/hiệu chuẩn mới | Theo mục tiêu thật; tách context |
| PHONE_POSITION_CHANGED | Di chuyển phone giữa các vị trí đánh dấu; lặp ROAD/PHONE/OTHER | Theo mục tiêu thật; không suy từ vị trí box |

Người quan sát ghi thời điểm chuyển mục tiêu theo đồng hồ `t_ms` tương đối của recording, giữ khoảng chuyển tiếp là UNKNOWN. Có thể dùng bộ đánh dấu vật lý/điểm nhìn và người quan sát thứ hai; đây là target labels, không phải ground truth góc tuyệt đối. Không suy nhãn bằng mũi tên, L2CS, box YOLO hoặc tên scenario. Hai người nên đánh giá độc lập một phần mẫu và báo mức bất đồng; adjudication diễn ra trước mở kết quả test khóa.

CSV tải ra là **nhãn trống**, phải điền các đoạn liên tiếp không chồng lấn:

```csv
recording_token,start_ms,end_ms,target_truth,phone_visible_truth,observer_token
r-00000000000000000000000000000001,0,2000,UNKNOWN,UNKNOWN,o-00000000000000000000000000000009
r-00000000000000000000000000000001,2000,6000,ROAD,YES,o-00000000000000000000000000000009
```

Ví dụ trên chỉ mô tả định dạng, không phải dữ liệu đã thu. `target_truth`: ROAD/PHONE/OTHER/UNKNOWN; visibility: YES/NO/UNKNOWN. Observer token `o-` +32 hex sinh ngẫu nhiên, giữ ổn định; không nhập tên. Đoạn `[start_ms,end_ms)`, timestamp hữu hạn, end≤601000. Nhãn thiếu/chồng lấn/sai recording bị chặn hoặc được báo unlabelled; không được dùng phần chưa gán nhãn như negative.

## Split và chạy evaluator

Trước thu, gán người tham gia vào train/validation/test; mọi phiên/camera/video của cùng người phải ở cùng split. Không random theo frame. Train dành fit candidate; validation chọn protocol/threshold; test khóa đến khi chốt. Manifest chỉ tham chiếu file, không chứa danh tính. Mọi split cần ít nhất một recording; cần thêm số người/phiên và exposure đủ cho khoảng tin cậy, không coi tối thiểu một file là benchmark đủ mạnh.

Ví dụ manifest `study-manifest.json` (ba recording từ **ba người khác nhau**; tên file tùy máy):

```json
{"schema":"dms-phone-evaluation-v1","splits":{
  "train":[{"telemetry":"train.json","labels":"train.csv"}],
  "validation":[{"telemetry":"validation.json","labels":"validation.csv"}],
  "test":[{"telemetry":"test.json","labels":"test.csv"}]
}}
```

```powershell
Set-Location D:\mirofish\dms-master-v3
$py='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
# Đặt bộ có consent trong .runtime/phone-study/, không đưa lên Git.
& $py -B scripts/Evaluate-DmsPhoneStudy.py --manifest .runtime/phone-study/study-manifest.json --output .runtime/phone-study/evaluation-v1.json
```

Output đích phải chưa tồn tại. Missing metadata/consent/labels/leakage trả BLOCKED/exit2. Evaluator kiểm tra participant-disjoint và recording-disjoint, index/time/labels hữu hạn; vẫn cần audit provenance để tránh đổi token cho cùng người. Nó không thể phát hiện near-duplicate ảnh vì không thu ảnh.

Kết quả gồm confusion matrix, phone target precision/recall (UNKNOWN làm giảm recall), coverage/UNKNOWN rate, visibility precision/recall, false-warning runs/giờ exposure negative liên tục, số mẫu thiếu nhãn và từng scenario. Exposure chỉ tính các cặp mẫu liền nhau trong cùng recording và cùng đoạn nhãn negative, cách nhau tối đa 1500 ms. Report giữ số đợt cảnh báo nhầm đã quan sát, đồng thời xuất `rate_eligible_false_phone_warning_runs` cho tử số theo giờ. Đợt chỉ gồm một mẫu rời, cách các mẫu còn lại bởi khoảng trống hoặc ranh giới nhãn, vẫn được đếm riêng. Nếu không có exposure, tỷ lệ theo giờ là `null`. Rate này dùng telemetry2Hz, có thể bỏ lỡ warning ngắn; không thay thế event-level logs/evaluation tương lai. Latency là sample snapshot có thể lặp, benchmark inference riêng dùng script dưới đây.

`synthetic=true` luôn ghi TESTED_WITH_MOCKS; dữ liệu khác chỉ OFFLINE_EVALUATION_REQUIRES_INDEPENDENT_REVIEW. `accuracy_validated=false`, `promotion_allowed=false` ở mọi output: tool không tự cấp release record. Không có warning và UNKNOWN100% không phải detector thành công.

## Phần cần bổ sung trước target adapter

- Ground truth target độc lập, phone visibility và tọa độ/geometry camera theo người/phiên/ánh sáng; các ca negative gần phone là bắt buộc. Scalar study không đủ để đo gaze angular error hay YOLO mAP; nếu cần ảnh có nhãn box/ground truth gaze, phải có protocol/consent/retention riêng.
- Báo coverage, precision/recall kèm khoảng tin cậy theo người/phiên, false warnings/time và duration onset/release. Đăng ký trước tiêu chí/ngưỡng với reviewer; chưa có số tiêu chí được phê duyệt trong V6.4.
- Camera calibration sáu reference chỉ dùng chẩn đoán. Không dùng tia2D chạm box làm ground truth hay `CONFIRMED`. Kiểm tra mắt lệch trong khi đầu thẳng và đầu quay trong khi mắt giữ mục tiêu.
- General eyes-off-road gaze warning cần bộ nhãn/ngữ nghĩa/ngưỡng riêng. Hiện DMS giữ head-distraction/eye-fatigue hiện có; không suy “nhìn phone” từ gaze DOWN hay head pose.

Benchmark cùng checkpoint/preprocessing/FP32:

```powershell
& $py -B scripts/Benchmark-DmsVision.py --output .runtime/phone-study/benchmark-local.json --repeats 24
```

Benchmark chỉ input RGB tổng hợp, không camera, DB hay accuracy. Không download/export ONNX/train/thay checkpoint. Thử webcam thật30–60s sau warm-up với FaceMesh/Hands/phone cùng bật: ghi request/accepted Hz, stale/invalid/errors, inference median/p95, sync gap, CPU/RSS và độ mượt preview. Thử từng module on/off để phân biệt CPU contention; giữ freshness750ms và sync300ms, không nới chỉ để có mũi tên.
