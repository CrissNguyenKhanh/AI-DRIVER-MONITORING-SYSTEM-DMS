# DMS — bằng chứng model và giới hạn

## Recursive artifact and detector provenance audit — 13/12/2026

The [full 14-file inventory](AI_ARTIFACT_AUDIT_2026-12-13.md) records size/SHA-256 for both models, checkpoints, metadata and evaluations. Both current ONNX files passed checker and CPU forward on generated tensors. The exact training BlazeFace detector and its hash/source remain absent; two identical MediaPipe package assets are only unverified candidates. No checkpoint was deserialized or real webcam/independent subject evaluation performed. The read-only MySQL preflight now passes with XAMPP running, reversing the earlier availability failure without changing configuration.


## Yawning Classification V1 intake — 13/12/2026

The local ONNX hash, graph contract and genuine CPU forward on synthetic input passed. The supplied offline confusion matrix `[[160,3],[1,182]]` totals 346 and gives 342/346 accuracy; its 1,447-entry preprocessing manifest matches 882/219/346 split counts and has disjoint pHash group IDs (175/49/58, reported threshold 4). This is **not** evidence of person/session/recording independence or real webcam accuracy. Subject independence, consent/license/provenance, PyTorch agreement, speech/smile/singing/eating false-event rates and calibrated confidence remain unverified. The exact BlazeFace asset named in metadata is absent, so live face ROI inference is unavailable. The training checkpoint was not deserialized. Local Windows ORT crop-only latency on 100 generated RGB calls after 10 warmups: mean 3.897 ms, P50 3.460 ms, P95 6.568 ms; no full-pipeline or concurrent-resource profile. [Full report](../../YAWNING_V1_INTEGRATION_REPORT.md).

## Model-first intake plan — 12/12/2026

The owner deferred overall webcam/system validation. Current-source triage and a versioned registry proposal are in [AI_MODEL_REGISTRY_PROPOSAL.md](../ai/AI_MODEL_REGISTRY_PROPOSAL.md). No new cohort, independent quality score, model training or promotion is available from this strategy update. Yawning and head pose remain algorithm-first; existing phone ONNX and L2CS are reuse-first; hand retains pretrained landmarks with a legacy classifier requiring trust/compatibility review. Eye State V1 webcam and hybrid validation remain PENDING and the CNN flags remain OFF.

## Eye State V1 candidate — 12/12/2026

Five supplied files are inventoried in [the integration report](../../EYE_STATE_V1_INTEGRATION_REPORT.md). The ONNX file SHA-256 matches metadata; ONNX checker and one actual ONNX Runtime CPU forward on a generated image passed. Local synthetic-crop inference (10 warmups, 100 calls) measured mean 1.687 ms, P50 1.406 ms, P95 3.382 ms; this excludes FaceMesh, crop/transport, concurrent models and full-pipeline latency. The supplied test report gives 217/218 correct on an offline test set, but subject/session independence, license/consent and PyTorch/ONNX agreement lack independent evidence here. No checkpoint was deserialized, no training or promotion performed. Real webcam, matched labeled EAR-only/CNN+EAR comparison, false-alert rate and live CPU/RAM/FPS: **NOT VERIFIED**. Both runtime flags remain OFF by default.


## Tiếp nối Phone Study trên Codex Cloud — 28/11/2026

Benchmark CPU với L2CS safetensors đúng revision/hash và Phone ONNX trong repo. Python 3.11.18, PyTorch 2.15.0+cpu, ONNX Runtime 1.19.2, một thread inference. Mỗi nhánh chạy 12 forward trên input RGB tổng hợp.

| Model | Median | P95 |
|---|---:|---:|
| L2CS FP32 baseline | 234,44 ms | 282,53 ms |
| L2CS FP32 fused | 212,43 ms | 247,03 ms |
| Phone ONNX | 71,67 ms | 84,14 ms |

Đối chiếu sáu input cho sai khác góc tối đa 0,00159°, logits 3,18e-5 và thành phần vector 2,67e-5, trong tolerance của script. Số đo chỉ áp dụng cho forward trên máy cloud và input tổng hợp. Webcam, angular error, box precision/recall, target accuracy và độ trễ toàn pipeline chưa đo.

Evaluator báo riêng số đợt false warning quan sát được và số đợt có exposure hợp lệ. Xem [study protocol](DMS-PHONE-STUDY-PROTOCOL.md). Dữ liệu người thật gán nhãn độc lập và predictor đã đánh giá vẫn là điều kiện để xét bật cảnh báo nhìn điện thoại.

## V7 — mới nhất 28/11/2026

[Quality report](../reviews/DMS-V7-FINAL-QUALITY-REPORT.md) ghi benchmark thật V7: cùng FP32 checkpoint, 24 forwards mỗi nhánh baseline/fused, median399,53/328,53ms và p95706,28/491,51ms; phone24forwards median142,58/p95231,74ms. Max angle delta0,00234985°, không đổi weights. Resource sampler đúng process: peakRSS747,2MiB gồm **hai model copies/imports/ONNX**, không full DMS; launcher RSS ban đầu bị loại. Python3.11.9/torch2.14.0+cpu/ORT1.19.2, CPU4threads, GPU N/A.

Hand artifact thật Flask200 trên vector tổng hợp63, bool invalid400; **VERSION_MISMATCH train sklearn1.6.1/runtime1.7.2**, không suy accuracy từ inference thành công. Landmark legacy không reprobe V7 và không là loop classifier cockpit. Pinned graph JS/WASM thật10checks PASS trên fake pattern640×480, không người thật. Study/evaluator có10scenario (thêm phone position), clear RAM; target vẫn UNKNOWN khi thiếu evaluated predictor. Chưa có labels/accuracy/webcam mới, không train/download/promote. Giữ dữ liệu V6.4 dưới đây như lịch sử.

## V6.4 — 28/11/2026

[Báo cáo V6.4](../reviews/DMS-V6.4-PHONE-ATTENTION-PRODUCT-ROADMAP.md) và [study protocol](DMS-PHONE-STUDY-PROTOCOL.md) là bằng chứng mới nhất. Python3.11.9/torch2.14.0+cpu/ORT1.19.2; giữ nguyên artifacts. Hai benchmark alternating FP32 Conv–BN folding:12vòng baseline/fused median300,76/282,98ms;24vòng444,69/356,34ms,p95800/546,25ms. Sáu RGB patterns: max logit delta4,24385e-5,góc0,00234985°,vector3,94876e-5. Strict load/hash PASS; Flask8/8routes thật trên crop tổng hợp,confidence null,targetUNKNOWN,median408,72ms. Không suy accuracy/FPS webcam từ các số này.

Phone ONNX24forward median174,49/p95236,25ms trên pattern tổng hợp, không recall/mAP thực tế. Camera signs/target mapping/false positives chưa có independent labels mới. Collector v2 consent + pseudonyms/scalars/RAM-only/blank observer labels và evaluator person/recording-disjoint đã triển khai. Synthetic CLI9test rows UNKNOWN100%,accuracy_validated=false,promotion_allowed=false; đây là kiểm tool, không kết quả detector người thật. Chưa train/download/export/promote, không sửa thresholds hay artifacts. Model warm tail và max-gap500ms vẫn giới hạn continuity; giữ warning phone fail-closed.

## V6.3.x — phone class audit và retained artifacts (27/11/2026)

Artifact ONNX thật: input float `[1,3,640,640]`, output `[1,5,8400]`, metadata `{0:'phone'}`. Pipeline blank RGB hằng qua BGR→RGB/letterbox/normalize/NMS thật:187,01ms,0boxes (không recall/precision). Đã thay substring check thành exact class-zero mapping và chặn multiclass/headphones/schema sai; không chỉnh threshold hoặc weights. Chưa có ảnh vật thể false-positive mà người dùng phản ánh; không kết luận lỗi model cụ thể đã hết.

Hand63 artifact thật qua Flask route200 trên vector tổng hợp, năm labels giữ nguyên; sklearn runtime1.7.2 so với training1.6.1 báo VERSION_MISMATCH trong probe phiên này. Đây là giới hạn compatibility, không phải benchmark accuracy hay bằng chứng cần train ngay. Target predictor vẫn thiếu independent labeled evaluation nên không promote gaze-to-phone confirmation.

## V6.3 — xác minh hiện tại

L2CS giữ checkpoint/preprocessing FP32/448px/hash V6.2. CPU4threads + channels_last được chọn sau benchmark1/2/4threads và layout: 12 route thật trên crop RGB tổng hợp median446,67ms, p95504,91ms; 0/12 quá750ms sau warm-up4565,84ms. Đây là mẫu nhỏ trên máy hiện tại, auth mock, không TCP/webcam/accuracy hoặc performance chạy đồng thời tất cả module. Gate750ms không đổi; CPU tăng khi tăng threads, có thể giảm qua process environment khi cần ưu tiên camera.

Hand63 thật load và route200; phone ONNX thật input1x3x640x640/output1x5x8400, preprocess/forward237,68ms trên một ảnh hằng, chưa đánh giá recall. Landmark classifier cũ không chạy trong cockpit, chưa probe mới; hạn chế compatibility lịch sử giữ nguyên. Không train/tải/promote/overwrite artifact.

Target seam `src/dms/targetAssociation.js` chưa có predictor/evaluation record độc lập; runtime UNKNOWN. [Protocol webcam/ground truth](../reviews/DMS-V6.3-WEBCAM-ACCEPTANCE.md) và scalar exporter + offline evaluator đã có. Chưa có dữ liệu GT, precision/recall/angular error/false actions thật đều NOT AVAILABLE; fixture và xác suất model không thay thế metric độc lập.

## V6.2 — pretrained gaze và hand classifier (26/11/2026)

- L2CS-Net ResNet50, Py-Feat converted safetensors, revision `241076966f03b197773ce75d23adc60299473ccd`, 95.773.960 bytes, SHA256 `75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`. Cache `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors` ignored. Code MIT, Gaze360 pretrained research conditions riêng; provenance/license links ở `backend/data/gaze/NOTICE.md`.
- Hash/strict load/6 CPU forward và local Flask route với weights thật PASS. Warm median485,47ms; route cold/busy931,82ms. Crop RGB hằng chỉ chứng minh execution. Gaze angular error, target precision, head/eye dissociation, webcam full-pipeline FPS/CPU/RAM **chưa đo**; model không cung cấp confidence calibrated.
- Hand sklearn cũ, 63 wrist-relative/max-abs features, labels map/music/no_sign/open/phonecall: local real route200, compatibility LOADED không warning trong probe. Không thay/train artifact; probability của vector giả không phải accuracy. False actions/người/phiên chưa đo.
- FaceMesh/Hands browser graph và phone ONNX không đổi; UI mock regression PASS không chứng minh CDN/WASM hoặc webcam accuracy. Landmark sklearn mismatch trong lịch sử dưới đây chưa được giải quyết; vòng classifier mặt toàn frame không chạy trong cockpit V6.2.
- Calibration sáu hướng chỉ `REFERENCE_ONLY_UNVALIDATED`; fusion không cấp phone target evidence. Cần benchmark độc lập theo người/phiên/camera, có ground truth và false warnings/time, trước khi nối adapter vào gate2,5s. Chưa đủ cơ sở yêu cầu train lại.
- Không có training mới, package install, overwrite/promote model, migration biometric hay quyền redistribute checkpoint mới được suy đoán. Xem [handoff V6.2](../reviews/DMS-V6.2-GAZE-HAND-INTELLIGENCE.md).

## Lịch sử V6

Cập nhật 26/11/2026. Không train, tải hay thay artifact trong V6. Manifest riêng xác nhận 28/28 file bảo vệ không đổi, gồm `.env`, runtime models và ADAS.

| Thành phần | Artifact/implementation | Bằng chứng | Chưa đo |
|---|---|---|---|
| Identity | `data/identity_policy.py`, `api.py`: normalized FaceMesh geometry 1434 chiều + cosine | V6 quality/consistency và auth contracts PASS bằng dữ liệu synthetic/mock; giữ profile v1 | Same/different-person distributions, FAR/FRR, replay/PAD, cross-person duplicate |
| Landmark classifier | `driver_training/models/landmark_model.pkl`, sklearn | V5 probe load/synthetic inference PASS; hash giữ nguyên trong V6 | Accuracy độc lập; mismatch artifact 1.7.2/runtime 1.6.1 chưa giải quyết |
| Hand classifier | `driver_training/models/hand_model.pkl`, sklearn | V5 probe load/synthetic inference PASS; hash giữ nguyên | Accuracy/false positives trên người thật |
| Phone | `driver_training/models/phone_yolo.onnx`, ONNX Runtime | V5 probe input `[1,3,640,640]`, output `[1,5,8400]`; V6 giữ pipeline/tracker, regression PASS | Positive recall, precision/mAP, latency/FPS webcam thật |
| FaceMesh/Hands | Browser MediaPipe assets pin version trong V5 | Browser V6 thay graph bằng mock để test UI/lifecycle | CDN/WASM thật, tracking performance/browser compatibility |
| Smoking | Detector landmark cũ không có bằng chứng thị giác phù hợp | Vẫn fail-closed/disabled | Không thể suy accuracy từ landmarks; chưa có model ảnh được đánh giá |

Đây không phải benchmark mới. Chi tiết probe/dataset trước đó: [báo cáo V5](../reviews/DMS-V5-AI-FIX-PROGRESS.md). Dataset landmark đã ghi nhận 471 mẫu `drowsy/yawning`, thiếu `safe` cho mục tiêu training ba lớp; không dùng bộ này để tự báo accuracy identity. Chưa có tập identity nhiều người với consent/provenance và split theo người/phiên đủ để lựa chọn hoặc promote embedding/PAD.

Quality gate V6 kiểm ánh sáng/blur toàn ảnh, bounds/kích thước/pose hình học và consistency giữa các mẫu. Các ngưỡng là heuristics cần đánh giá; cosine cao không chứng minh cùng danh tính, frame mới không chứng minh liveness. Đăng ký trùng cùng Driver ID và grant replay được bảo vệ bằng transaction hiện có; chống đăng ký cùng người dưới Driver ID khác chưa triển khai.

Bước đánh giá tiếp theo: thu tập có consent, tách người/phiên/video độc lập, giữ test set khóa; đo geometry baseline trước, sau đó mới so sánh candidate embedding có license/dependency phù hợp và PAD riêng. Không có dữ liệu thì giữ metric `NOT VERIFIED`, không train bằng random frame split.

## V6.1 gaze-to-phone

Giữ nguyên tất cả artifacts; manifest V6.1 31/31 file bảo vệ không đổi. YOLO ONNX chỉ tìm object phone, không có gaze labels. Relative iris geometry từ 478 points sau calibration chưa xác định phone target; 468 points trả gaze UNKNOWN. No new model/training/download.

Phone attention positive tests chỉ xác minh thời gian/binding/reset/cooldown bằng synthetic target adapter. Live không có adapter được benchmark; vì vậy phone visible/looking down không được tự thành warning. 31 browser checks dùng fake graph/API/camera và vẽ canvas thật, không đo accuracy gaze.

Hai candidate, license code, published latency/hardware và bước evaluation nằm trong [V6.1 report](../reviews/DMS-V6.1-AI-VISION-FIX-PROGRESS.md). Chưa có latency/precision/recall/FPS webcam thật hoặc dữ liệu đủ để promote model. Cần target labels theo head/phone/driver và thời gian; tách người/phiên, đo false phone warnings mỗi giờ, calibration failures/UNKNOWN rate, target precision/recall và end-to-end latency trước khi tích hợp.

## V9 checkpoint (2026-12-11)

Artifact byte presence and SHA-256 are recorded in `docs/ai/MODEL_REGISTRY.md`. The V9 Phone Study adds synchronized normalized box/origin scalars but has no independent target labels or promoted predictor; target accuracy remains BLOCKED. ADAS `.pt` trust-gate tests use synthetic bytes and an injected loader, not real model inference. No current precision, recall, FAR/FRR, mAP, webcam FPS, or latency benchmark was obtained.

PERCLOS V9 follow-up (2026-12-11): mark_missing() no longer assigns the previous eye state to an interval with an unobserved endpoint. Synthetic attention tests 22/22 PASS; real fatigue sensitivity, false alerts, and recovery latency remain NOT VERIFIED.

## V9 Milestone 2 — attention evaluation readiness (2026-12-11)

PERCLOS now requires both observed seconds and at least 50% observed coverage of the effective window (configurable `DMS_PERCLOS_MIN_COVERAGE`; a conservative availability gate, not a measured optimum). Missing eyes remain neither open nor closed; sparse closed intervals after a long camera gap cannot yield meaningful `HIGH_PERCLOS`. Confirmed yawns interrupted by missing mouth/face require an observed close before a new yawn alert can arm. Synthetic tests establish these timing contracts, not real fatigue sensitivity.

The offline evaluator and independent-label schema are in [ATTENTION_EVALUATION_SCHEMA.md](../ai/ATTENTION_EVALUATION_SCHEMA.md). It reports eye-closure, yawn, and head-distraction confusion/precision/recall/F1; UNKNOWN coverage; observed alert onset/recovery latency; and false-alert runs per labeled negative hour. Synthetic fixture output is explicitly `SYNTHETIC_FIXTURE_ONLY`, with `accuracy_validated=false` and `promotion_allowed=false`. **REAL_DATA_VALIDATION_BLOCKED**: no consented, adjudicated, person/session-disjoint video labels were supplied, so real precision/recall/F1, false-alert rates, PERCLOS calibration and webcam latency remain unavailable.

| Possible upgrade | Required input/output and evidence before candidate | Decision |
| --- | --- | --- |
| Eye-state CNN | Consented eye crops with independently labeled OPEN/PARTIAL/CLOSED/UNOBSERVABLE across glasses, light and pose; grouped holdout, confusion/coverage and Windows CPU latency against EAR. | No candidate; current landmark failure rate is unmeasured. |
| Lightweight temporal classifier | Timestamped EAR/MAR/pose quality with missing-data masks; outputs event states and UNKNOWN. Compare onset/recovery and false-alert rate to current logic on identical grouped videos. | No candidate; deterministic timing defects were addressed first. |
| Landmark MLP | Versioned feature contract and balanced independently labeled classes; grouped holdout plus compatibility and latency checks. | Legacy artifact remains separate; existing data do not justify promotion. |
| Learned multi-signal attention | Independent simultaneous-event labels, calibrated outputs, abstention behavior, group-disjoint comparison and end-to-end latency. | No candidate; current labels and acceptance gate are absent. |

## V9 exam-ready intelligence sprint (2026-12-11)

The new client-side feature engine aggregates backend EAR/PERCLOS/blink/MAR/head outputs with fresh context-bound phone, L2CS gaze and hand scalars. Its transparent `DriverStateFusion` gives source-coded states and abstains on missing coverage. It does not replace backend safety alerts. The backend EAR tracker now rejects unstable calibration and sustained high-side baseline drift, exposing quality and withholding invalid eye exposure from PERCLOS. These are implementation and synthetic-regression results, not measured detection accuracy.

`scripts/Evaluate-DriverState.py` and `scripts/Train-DriverStateCandidate.py` define grouped, consented independent evaluation and an offline Temporal Random Forest candidate. [Driver state contract](../ai/DRIVER_STATE_CONTRACT.md) specifies the feature/label schema and demo. Synthetic evaluator tests 4/4 and frontend fusion tests 6/6 passed; no real dataset was supplied, so **real precision/recall/F1, false-alert rate, feature importance, global-versus-personalized comparison and candidate artifact remain NOT VERIFIED/BLOCKED**. The scripts report `accuracy_validated=false` and `promotion_allowed=false`; no candidate can affect runtime alerts.

## V10 diagnostic evaluation checkpoint (2026-12-12)

`driverInsights.js` adds a robust session-reference anomaly candidate, observation-quality fields and an observed PERCLOS trend. These are deterministic rules, not a trained One-Class SVM, fatigue forecast or validated event decision. The offline `scripts/Evaluate-DriverInsights.py` accepts scalar windows with independent anomaly truth, explicit consent/source/observer tokens and participant/session/recording-disjoint groups. It separates recorded labeled video, feature sequences, synthetic fixtures and explicit demo scenarios; mixed sources cannot share one metric. Synthetic/demo rows require `--allow-synthetic`; evaluator-contract tests passed 6/6 and its report keeps `accuracy_validated=false`, `promotion_allowed=false`. The evaluator rejects future feature timestamps crossing the decision window and leaves `future_prediction_metrics`/calibration null. It reports both false-positive windows and contiguous false-alert runs per labeled negative hour; neither is a real alert rate until independently labeled real observations are reviewed.

No real V10 dataset, independent action/anomaly/fatigue labels, model version, runtime hardware profile or trusted new artifact was supplied. Consequently real precision/recall/F1, false alerts per hour, fatigue lead time, calibration, webcam latency/FPS/CPU/RAM and comparative model performance are **NOT VERIFIED**. Scenario Lab 2.0 has 16 explicitly synthetic cases and replay-only processing time; neither is real model inference or accuracy. V10 did not train, download, deserialize or promote any candidate. Before evaluating a future-fatigue predictor, predefine a horizon, place every feature cutoff before its labeled future interval, use disjoint participants/sessions/recordings and compare to the unchanged rule baseline on the same holdout.
