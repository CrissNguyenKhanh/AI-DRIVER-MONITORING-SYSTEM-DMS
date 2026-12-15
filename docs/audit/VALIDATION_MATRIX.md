# DMS — validation matrix

## Stable checkpoint packaging — 2026-12-15

| Check | Result | Evidence boundary |
| --- | --- | --- |
| Backend full regression | 295 total: 294 PASS, 1 SKIP | Automated synthetic/in-process checks; private log `.runtime/checkpoint-backend.log`. |
| Frontend full regression | 334/334 PASS | Node contract tests; private log `.runtime/checkpoint-frontend.log`. |
| ESLint / Vite production build | 0 errors, 2 existing warnings / PASS with `VITE_API_BASE=/` | Static and bundle checks only; private logs `.runtime/checkpoint-lint.log` and `.runtime/checkpoint-build.log`. |
| Startup preflight | PASS with `-NoExternalIntegrations -CheckOnly` | Read-only MySQL probe; no migration, server start, Telegram polling, or message. |
| Unpushed history and working-tree screen | 31 commits, 104 blobs, 17 candidate files; no sensitive-content or new model-binary finding | Heuristic scan plus manual classification of three `api.py` function-call assignments. Ignored local models/data were not staged. |
| GitHub branch synchronization | PASS after normal fast-forward push; local, tracking, and `git ls-remote` HEAD matched | Target `feat/safedrive-ai-v9-evidence`; final documentation closure receives the same check. No merge or force push. |
| Real webcam, independent model quality, external integrations | NOT VERIFIED in this checkpoint | Historical live-webcam results remain in earlier reports; this task only packages current code. |

## V14 live webcam repair audit — 2026-12-15

| Check | Result | Evidence boundary |
| --- | --- | --- |
| Initial branch/worktree state | CLEAN at `b1657f0`; active worktree identified | No reset, merge, model mutation or unrelated file change. |
| Frontend baseline / after focused fixes | 316 / 317 PASS; focused Hand/Phone/contracts 26 PASS | Node synthetic/mock contracts. Hand label alias regression added; no real classifier gesture captured. |
| FaceMesh decoded-frame gate regression | FAIL before / PASS after `4cc252d`; final frontend 318/318 PASS | Controlled same-`currentTime`, increasing-`totalVideoFrames` sample now produces two fresh face observations. This demonstrates the code defect and repair, not that the operator's browser exhibits that clock behavior. |
| Backend baseline / final | 288 total, 287 PASS and 1 optional SKIP on both runs | In-process/synthetic tests; no real webcam quality metric. Private logs in ignored `.runtime/v14-audit/`. |
| Backend after FaceMesh change | 288 total, 287 PASS and 1 optional SKIP | No backend behavior changed; repeated full suite after camera-gate fix. |
| Lint / production build | 0 errors, 2 existing hook warnings / PASS | Build does not prove camera, WebGL or model accuracy. |
| Startup preflight | PASS twice with `-NoExternalIntegrations -CheckOnly`; read-only MySQL probe PASS | App and camera were not started; no migration or external message. |
| Final lint / build / startup preflight after camera-gate change | PASS / PASS / PASS | Lint retains 2 existing hook warnings; read-only MySQL probe PASS. Physical webcam and browser remain NOT VERIFIED. |
| Hand alias dwell, Phone confirmed-state wiring, UNKNOWN fallback | Code trace and focused/full frontend tests PASS | Physical Hand panel and persistent phone false-positive rate NOT VERIFIED. |
| Camera framing and responsive cockpit | `cover !important` corrected to `contain`; hidden body overflow removed | Static CSS source inspection; browser visual smoke NOT VERIFIED. `playwright-cli` was not locally available and desktop browser control failed at Windows sandbox initialization. |
| Driver Status UNKNOWN, Eye/Yawn, Gaze and 3D Head on real webcam | **NOT VERIFIED** | No consented authenticated stationary camera run, observation trace, WebGL frame, independent labels or CPU/FPS profile. UNKNOWN is never rewritten to NORMAL. |
| Telegram, enrollment, production database writes, physical driving | **NOT VERIFIED / NOT RUN** | Outside unattended regression; auth/grant/ownership policy unchanged. |

See [V14 issues](ISSUES_PRIORITIZED.md), [runtime trace](ARCHITECTURE_CURRENT.md), and [inventory](INVENTORY.md). Phone-only ONNX false positives and real Eye/Yawn accuracy require independently labeled recordings before threshold, model, or alert-policy changes.

## Yawning V1 shadow integration — 13/12/2026

| Check | Result | Evidence boundary |
| --- | --- | --- |
| Eight supplied files SHA-256, metadata/report counts, ONNX checker and CPU forward | PASS | Ninth declared file `blaze_face_short_range.tflite` MISSING; no actual ROI runtime. |
| Backend focused / full | Yawning 9 PASS; full 256 total (255 PASS, 1 optional SKIP) | Synthetic images/geometry and mocked auth/ROI where noted; no detection accuracy. |
| Frontend full / lint / build | 306 PASS / exit 0 with 2 prior warnings / PASS | Node tests and production bundle, no browser/webcam. |
| Shadow fallback, stale/multiple-face/occlusion, candidate event dedup | PASS in unit/in-process route tests | MAR production signals unchanged; no real false-alert measurement. |
| Local Windows ONNX crop latency | mean 3.897, P50 3.460, P95 6.568 ms for 100 calls after 10 warmups | Generated crop, Python 3.10.11/ORT 1.23.2; not full pipeline or concurrent CPU/RAM/FPS. |
| Startup `-NoExternalIntegrations -CheckOnly` | **FAILED** at read-only MySQL probe, OperationalError 2003 | Existing service unavailable. No DB/config write or external message. |
| Real BlazeFace ROI, stationary webcam, independent new-driver quality | **NOT VERIFIED / BLOCKED** | Exact detector asset/hash, consented operator and independent labels required. |

See [integration report](../../YAWNING_V1_INTEGRATION_REPORT.md). Private output: ignored `.runtime/yawning-v1/`. Eye State model bytes remain unchanged; both CNNs remain OFF by default. No production-ready claim.

## Model-first sequencing decision — 12/12/2026

Overall webcam/system testing is deferred until the selected AI components are ready. This scheduling change does not convert pending evidence to PASS. Eye State V1 webcam validation and EAR/CNN Hybrid AI validation remain **PENDING**; production readiness is **NO**. Existing automated results below are historical checkpoint results. [Registry proposal](../ai/AI_MODEL_REGISTRY_PROPOSAL.md) records the five-component triage and future artifact gates.

After restoring the interrupted runtime draft, current automated regression was repeated: backend 247 total (246 PASS/1 SKIP), frontend 304 PASS, lint and build PASS, development `-NoExternalIntegrations -CheckOnly` PASS. No camera or full-system runtime acceptance was performed.

## Eye State V1 integration — 12/12/2026

| Check | Result | Evidence boundary |
| --- | --- | --- |
| Five artifacts, ONNX hash/graph contract, real CPU forward | PASS | Local files; generated RGB image, not eye accuracy. |
| Backend full / frontend full | 247 total, 246 PASS/1 optional SKIP; 304 PASS | Synthetic/mock/in-process, no real webcam. |
| Lint / production build / startup preflight | PASS / PASS / PASS | Two existing unrelated hook warnings, existing chunk warning; preflight read-only DB. |
| Candidate hybrid fallback and alert isolation | 36 focused backend PASS | CNN diagnostic never mutates EAR/PERCLOS decision. |
| Actual ONNX through authenticated attention route | PASS | Generated JPEG; auth and baseline attention mocked, legacy alert state unchanged. |
| Local per-eye inference | mean 1.687 ms, P50 1.406 ms, P95 3.382 ms | 100 generated-crop CPU calls, no FaceMesh/full-pipeline/concurrency. |
| Stationary webcam, glasses/light/pose/occlusion and full laptop profile | **NOT VERIFIED / PENDING** | Requires physical operator and consent; viewer prepared but camera unopened. |
| Independent new-driver accuracy, EAR-only comparison, false-alert rate | **BLOCKED** | No reviewed group-disjoint labeled cohort/provenance. |

See [full report](../../EYE_STATE_V1_INTEGRATION_REPORT.md); private command output is ignored under `.runtime/eye-state-v1/`.


## Ghép Windows và Cloud · 29/11/2026

- **IMPLEMENTED.** Đối chiếu ZIP Windows `2fd5dda` với nội dung mốc Cloud `f2feb8c`. Giữ phần đăng nhập, đồng bộ đóng phiên và báo cáo Cloud. Ghép scheduler L2CS, bảng khả năng trình duyệt và vị trí Debug AI sau footer từ Windows. Trang cá nhân chỉ có mã tham chiếu ảnh trong ZIP, nên giữ phiên bản Cloud hiện tại.
- **TESTED WITH MOCKS.** Chromium kiểm tra chế độ adaptive/fixed, phản hồi chậm hơn 750 ms chuyển sang DEGRADED và xóa mũi tên cũ, vị trí Debug AI, xem khả năng trình duyệt và dừng camera. Smoke đồng bộ đóng phiên qua lỗi mạng, tải lại và mất ACK giữ đúng tổng cảnh báo.
- Smoke cockpit đầy đủ đã đi qua camera, overlay, khôi phục WebGL và nhận diện điểm bàn tay. Lượt chạy dừng ở bước chờ cử chỉ mở menu, nên chưa xác nhận cả luồng cockpit.
- Frontend **247 PASS**. Backend **206 PASS / 1 SKIP**. Build PASS. Lint 0 lỗi, còn 2 cảnh báo hooks có sẵn. Bản vá được thử với nội dung ZIP trên checkout CRLF. Chưa kiểm trên máy Windows thật, webcam hoặc độ chính xác model trong lượt ghép.

## Hoàn thiện đăng nhập đến báo cáo

- **IMPLEMENTED.** Đăng nhập responsive, lỗi theo trường, phục hồi khi có mạng và thông báo rõ kết quả thu hồi phiên. Phiên lái lọc theo mã hoặc ngày giờ thiết bị, có thẻ mobile, thời lượng và chi tiết theo loại cảnh báo. Báo cáo dùng chung bộ lọc. CSV UTC, bản in theo bộ lọc.
- **TESTED WITH MOCKS.** Chromium với camera/MediaPipe/API giả lập chạy đăng nhập, báo lỗi quyền, nhận grant, cảnh báo, ẩn hình, đóng offline, tải lại, mất ACK và xác nhận. Chi tiết đang mở cập nhật cùng danh sách. Kiểm thử form và báo cáo responsive, khôi phục khi nối mạng, giao diện dữ liệu cũ sau refresh lỗi, CSV và PDF. Bản PDF 100 phiên có 5 trang và giữ đủ dòng.
- **LOCAL INTEGRATION.** `app.py` khởi động bình thường, HTTP health/DB PASS và báo cáo vô danh trả 401. Chromium đăng nhập bằng mã do API thật cấp, đọc chi tiết và đăng xuất trên MariaDB 11.4.14 cách ly. Flask với cùng DB fixture kiểm tra grant dùng một lần, quyền tài xế, thời lượng lúc dừng, replay đóng phiên, tổng cảnh báo và truy vấn báo cáo theo lô.
- Frontend **242 PASS**. Backend **206 PASS / 1 SKIP** ByteTrack tùy chọn. Build PASS. Lint 0 lỗi, 2 cảnh báo hooks có sẵn. Build vẫn có cảnh báo kích thước chunk Three.js.
- Windows, webcam thật, nhận diện sinh trắc thật, Telegram và độ chính xác model chưa được kiểm chứng ở lượt này. Ảnh QA và PDF tổng hợp ở `output/playwright/product-completion/`.

## Cockpit giám sát · cập nhật giao diện

- **IMPLEMENTED.** Camera và hành động chính ở cùng thẻ. Trạng thái chờ, xác minh, đang theo dõi, tạm dừng và mất dữ liệu dễ phân biệt. Mobile có menu Thêm và hiển thị cảnh báo quan trọng trong khung camera. Các màn hình báo cáo/cài đặt dùng chung video và giữ nút dừng.
- **TESTED WITH MOCKS.** Chromium/Playwright kiểm tra 320, 390, 768, 950, 1024 và 1440 px. Đã kích hoạt bằng bàn phím, thử lỗi quyền camera, xác minh tài xế, cảnh báo và xác nhận đã đọc, ẩn hình, đổi trang trong phiên, in báo cáo, lỗi health và retry. Đăng xuất chốt phiên trước khi thu hồi token. Smoke đóng phiên trên mobile qua tải lại và retry, trả đúng tổng `high_risk`. Ảnh kiểm tra nằm trong `output/playwright/cockpit-refresh/`.
- Frontend 238 PASS. Backend 205 PASS / 1 SKIP ByteTrack tùy chọn. Build PASS. Lint 0 lỗi, còn 2 cảnh báo hooks có sẵn. Build còn cảnh báo chunk Three.js trên 500 kB.
- Chưa kiểm chứng bằng webcam thật, máy Windows hoặc ghi DB thật. Nguồn cảnh báo trong kiểm thử trình duyệt là API và camera giả lập.

## A02 — Phục hồi đóng phiên

- **IMPLEMENTED.** Khi dừng, yêu cầu chốt phiên được lưu trước khi gửi. Thử lại giữ nguyên thời lượng và tổng cảnh báo. Cockpit hiển thị trạng thái đồng bộ và lịch sử tải lại sau xác nhận.
- **TESTED WITH MOCKS.** Chromium/Playwright trên camera, MediaPipe và API giả lập kiểm tra API 503, nút đồng bộ tay, tải lại trang, mất phản hồi sau khi máy chủ giả lập đã lưu, không nhân đôi cảnh báo `high_risk` và giữ bộ lọc lịch sử. Một lượt kiểm tra bổ sung thử sự kiện `pagehide` và nội dung CSV. Kiểm thử Flask dùng mock transaction MySQL/PostgreSQL cho close cũ/mới, sai kiểu, chặn thời gian vượt giới hạn và gửi lại sau khi đã đóng.
- Frontend **238 PASS**. Backend **205 PASS / 1 SKIP** (ByteTrack tùy chọn). Test training guard giờ tạo CSV tổng hợp tạm thời để kiểm tra thiếu nhãn `safe` trên bản clone sạch. Build thành công, lint 0 lỗi và 2 cảnh báo hooks có sẵn. Build vẫn báo chunk Three.js trên 500 kB.
- **Chưa kiểm chứng trên Windows, webcam thật hoặc ghi DB thật.** Trường hợp trình duyệt bị kết thúc trước khi ghi yêu cầu đóng cần lease/heartbeat phía máy chủ. [Kịch bản](../product/DMS-V7-TEST-PLAN.md) · [Lộ trình](../product/DMS-V7-ROADMAP.md).

## A01 — Cảnh báo kết hợp theo phiên

- Frontend 232 PASS, production build PASS, lint 0 lỗi và 2 cảnh báo hooks có sẵn. Chromium với camera/API giả lập xác nhận phiên được cấp grant, mất phản hồi, target_count `[1,1,2]`, gián đoạn UNKNOWN, `final_counts.high_risk=2`, lịch sử/chi tiết/CSV đều khớp tổng 2.
- Backend V7 5 PASS. Backend full 202 PASS, 1 SKIP, 1 ERROR do thiếu `driver_training/collect/data/landmarks.csv` trong clean clone. Database ghi thực, webcam thật và Windows chưa được kiểm chứng ở lượt A01.

## Giao diện cockpit — 28/11/2026

- Launcher và route `/test3` giữ hợp đồng hiện có. Giao diện ưu tiên điều khiển camera, trạng thái quan sát, tiến độ xác minh và lỗi có thể thử lại. Công cụ kỹ thuật dùng mục mở rộng.
- Chromium desktop 1440 px và mobile 390 px với API/FaceMesh/Hands giả lập: đăng nhập, một nút bật camera, camera chỉ bật sau thao tác, từ chối rồi thử lại với stream video giả, dừng và giải phóng stream, health 503 và phục hồi, chuyển mode, mở công cụ/hiệu chuẩn và nhận cùng video element đều PASS. Đã xem ảnh chụp bố cục desktop/mobile.
- Frontend 230 PASS, production build PASS. Lint 0 lỗi, còn 2 cảnh báo hooks baseline ở các trang legacy. Webcam, MySQL và approval thật trên Windows chưa chạy trong phiên này.

## Tiếp nối Phone Study trên Codex Cloud — 28/11/2026

| Kiểm tra | Kết quả |
|---|---|
| Regression tập trung | Frontend 4 PASS, evaluator backend 7 PASS. |
| Backend full | 202 PASS, 1 SKIP, 1 ERROR. Test training guard cần `driver_training/collect/data/landmarks.csv`, file bị ignore và vắng trong clone GitHub. |
| Frontend full và build | 230 PASS, build PASS. ESLint sạch trên file JS thay đổi. Lint toàn repo còn 1 lỗi `Icon` tại `CockpitView.jsx` và 2 cảnh báo hooks trên code baseline. |
| Chromium | Component thật với camera runtime mock. Consent, context stop, export JSON, UNKNOWN và Clear PASS. Protected route được kiểm tra với phiên vô danh. |
| Khởi động / DB | Vite 200, Flask attention vô danh 401. MySQL localhost mã 2003 và health 503. Windows PowerShell preflight chưa chạy trên Linux cloud. |
| Model | L2CS/phone CPU forward thật trên input tổng hợp PASS. Xem [benchmark](MODEL_EVALUATION.md). |
| Dữ liệu thực | Chưa xác minh webcam, Telegram, biometric enrollment, business DB writes hoặc accuracy. |

## V7 — mới nhất 28/11/2026

[V7 quality report](../reviews/DMS-V7-FINAL-QUALITY-REPORT.md): **backend201PASS/1SKIP** (202total), **frontend229PASS**, **cockpit126PASS/0pageerrors/0invalidGL**, production routes19PASS, print-style5PASS, mobile settings2PASS. Alert contract đủ9 loại và `high_risk` route PASS. Real graph10PASS/13CDN200 trên fake pattern640×480; không webcam accuracy. Lint0errors/2warnings cũ, buildPASS/Three chunk warning còn. Runtime19/Python selection5/negativepreflight1PASS, owned stop/start thật, MySQLread-onlyPASS, frontend/backend200, visionanonymous401, hashCheckOnlyPASS, protected46/46unchanged. Npm full audit0 sau vá prod/dev; Python scanner NOT TESTED.

Actual L2CS/phone benchmarks và hand Flask200/400 trên input tổng hợp PASS; hand sklearn train1.6.1/runtime1.7.2 VERSION_MISMATCH. Phone target live positive **BLOCKED** vì chưa evaluated predictor/labels; **REAL WEBCAM VERIFIED/ACCURACY VALIDATED chưa có**. Product workspace/modes/reports/privacy/catalog đã triển khai; legacy localization, native print/PDF pagination, server data rights/retention/event timeline, cold-offline và business DB writes/Telegram/live biometric chưa được xác minh. App để chạy5173/8000 NoExternalIntegrations; QA processes/Chrome cách ly được đóng sau test.

## V6.4 — mới nhất 28/11/2026

[Phone Attention & product roadmap](../reviews/DMS-V6.4-PHONE-ATTENTION-PRODUCT-ROADMAP.md): backend**196PASS/1SKIP**197total;frontend**222PASS**;cockpit**99PASS/0pageerrors/0invalidGL**;production routes**19PASS**;study desktop/mobile/context-stopPASS. Real pinned MediaPipe/WASM**10PASS/13CDN200/0failedrequests** trên fake camera. Lint0errors/2warnings cũ,buildPASS,Three chunk warning còn. Runtime19/Python selector5/negativepreflightPASS;real startup/frontend200/backend200/MySQLread-onlyPASS,visionanonymous401;protected46/46unchanged,gaze hashPASS.

L2CS benchmark actualweights/numericalcomparison +8Flaskroutes PASS trên crop tổng hợp; không accuracy. Synthetic grouped evaluator CLI PASS/missing-dataBLOCKEDexit2. **REAL WEBCAM VERIFIED và ACCURACY VALIDATED chưa có**;phone-target live BLOCKED vì thiếu evaluated predictor/labels. Không business DB writes/Telegram/enrollment trong QA;app để chạyNoExternalIntegrations. Chi tiết metric/limits/commands ở báo cáo, protocol riêng tránh gán scenario thành truth.

## Latest — 28/11/2026

[Stability follow-up](../reviews/DMS-STABILITY-FOLLOWUP-2026-11-28.md) thay các số cũ bên dưới: **backend190PASS/1SKIP, frontend214PASS, cockpit93PASS/0pageerrors/0invalidGL, production route19PASS/0pageerrors**. Frame-freeze probe trước:6phone/48hand sends khi pause trong800ms; sau:0/0, overlay hết hạn. Presented-frame counter/fallback và Hands capture qua FaceMesh await có unit/browser regression. Gaze resize/pixels và future timestamp capture regressionsPASS. Real pinned MediaPipe/WASM10checksPASS/13CDNHTTP200/0failed requests trên fake camera; không accuracy.

Lint0errors/2warnings cũ,buildPASS; entry JS247,79kB (cũ1.677,21kB), Three.js chunk warning còn. Runtime19checks/Python selector5checks/negativepreflightPASS; hai actual start/health/stop cyclesPASS, DBread-onlyPASS sau bật MySQL hiện có. Generic frontend identity mismatch gặp một lần trước cập nhật diagnostic; nguyên nhân OS chưa được chứng minh. Metadata thiếu nay chờ bounded, wrong PID/path vẫn bị từ chối.46/46protected files không đổi. Webcam, âm thanh nghe được, live approval/biometric/history writes và accuracy vẫn NOT VERIFIED.

Cập nhật 27/11/2026, branch `fix/dms-ai-detection-overhaul`.
Chi tiết hiện tại: [DMS full cockpit restoration](../reviews/DMS-FULL-COCKPIT-RESTORATION-REPORT.md).

## V6.3.x — cockpit restoration

Lượt hoàn thiện tiếp27/11: **backend184PASS/1SKIP;frontend204PASS;browser86PASS/0pageerrors/0invalidGLoperations**. Thêm local audio/map/call UI và GPU loss/recovery, pixel assertions cho head sau resize; tiles/GPS/API/graphs vẫn mock trong86checks. Probe riêng3WebGL recoverycycles+unmount/pixels16checksPASS. Real pinned MediaPipe CDN/WASM negative probe10checksPASS/13responses200/0failedrequests trên fake camera640x480, không webcam accuracy. Lint0errors/2warnings ở User cũ,buildPASS;DB/preflightPASS;negativepreflightPASS;12runtime+5selectorchecksPASS;gaze hashCheckOnlyPASS. Snapshot86,46/46protectedfileskhôngđổi. App5173/8000HTTP200,DBavailable;browserQA/5179đãdọn. Thông tin này thay các con số lượt trước trong bảng dưới.

| Phạm vi | Kết quả cuối |
|---|---|
| Backend trên venv3.11.9 |184PASS/1SKIP,185total,exit0|
| Frontend unit |199PASS,exit0|
| Lint/build |0errors/5warnings;buildPASS,bundle warning còn|
| Browser/WebGL/canvas |70checksPASS/0pageerrors;camera/API/MediaPipe/Socket.IO mock|
| Local retained artifacts |Hand route200;phone exact class0 metadata + blank-frame inference187,01ms/0boxes;L2CS12routesPASS,median261,21/p95326,13ms,crop tổng hợp|
| Startup/database |MySQL local bật lại;SELECT1/preflightPASS;2actualNoExternalIntegrations lifecyclecyclesPASS;12runtime+5Python-selectorchecksPASS|
| Preservation |46/46protectedfileskhôngđổi;noinstall/training/checkpointdownload/commit/push|
| Webcam/accuracy |NOT VERIFIED;không live Telegram/enrollment/historywrite;gaze target predictor chưa đủ điều kiện,giữUNKNOWN|

App giữ chạy trên5173/8000 cho manual acceptance,externalintegrations disabled. BrowserQA/Vite5179 đã dọn. Các kết quả cũ bên dưới là lịch sử phiên trước.

## V6.3 — kết quả phiên trước

Follow-up27/11: **12runtime checks+5Python-selector checks PASS**, negative preflight PASS; **2actual activated/PATH venv3.11.9 lifecycle cycles PASS** sau sửa mixed-separator ownership false-negative. Không truyền PythonPath trong lifecycle để bao phủ đúng cách người dùng chạy. Không chạy lại toàn bộ AI/UI tests cho thay đổi launcher này. [Chi tiết](../reviews/DMS-V6.3-STARTUP-PATH-FIX.md).

Startup follow-up trên **venv3.11.9 thực tế của người dùng**: backend179PASS/1SKIP; interpreter selection4PASS, missing-dotenv preflight negativePASS, ownership9PASS; NonInteractive lifecycle2cyclesPASS; gaze12real-weight/synthetic-routePASS (median324,16ms,p95392,02ms). Startup HTTP200/DBavailable sau cài đúng hai dependency thiếu. Kết quả3.10 bên dưới là lịch sử môi trường khác; xem [startup repair](../reviews/DMS-V6.3-STARTUP-REPAIR.md).

Bổ sung venv người dùng Python3.11.9: sửa missing-dotenv/preflight/stop prompts; backend179PASS/1SKIP,2lifecyclecycles NonInteractive PASS,4interpreter selection checks+negative dependency fixture PASS. Hai leaf dependencies đã cài đúng venv;31protected hashes không đổi. [Startup repair](../reviews/DMS-V6.3-STARTUP-REPAIR.md).

Bổ sung: real pinned MediaPipe CDN/WASM/WebGL probe **10checksPASS/0pageerrors**,13resourcesHTTP200, không failed request. Camera640x480 là Chromium fake pattern; auth/API/Socket.IO mock; không face/hand accuracy. Không gộp10check này với54mockchecks thành bằng chứng webcam thật. Xem [continuation](../reviews/DMS-V6.3-CONTINUATION-VALIDATION.md).

- Backend: 179 PASS / 1 SKIP (180 total); frontend: 189 PASS. Lint: 0 errors / 5 legacy warnings; production build PASS, còn bundle >500kB.
- Browser: 54 kiểm tra PASS / 0 page errors; camera Chromium giả, API/Socket.IO/MediaPipe mock; có canvas pixels, calibration, enrollment/reconnect và scalar export.
- MySQL read-only SELECT1 và preflight PASS; backend/frontend HTTP200, anonymous auth401; hai chu kỳ start/health/stop thực tế PASS. Runtime ownership: 9 kiểm tra PASS.
- L2CS checkpoint thật: warm-up + 12 Flask request tổng hợp PASS, median446,67ms/p95504,91ms, 0/12 quá750ms. Hand thật route200; phone ONNX thật load/forward PASS trên ảnh hằng. Không là accuracy.
- Webcam thật, loa thật, Telegram/enrollment/history writes thật và target-association accuracy: NOT VERIFIED.
- Protected hashes31/31 không đổi; không sửa `.env`, model cũ, ADAS hoặc auth/identity modules trong V6.3. Snapshot/log riêng `.runtime/dms-v6.3/`.

## Kết quả cuối V6.2 (26/11/2026)

Chi tiết hiện tại: [V6.2 gaze/hand handoff](../reviews/DMS-V6.2-GAZE-HAND-INTELLIGENCE.md). Các mục V6.1 phía dưới là lịch sử.

| Kiểm tra | Kết quả | Giới hạn |
|---|---|---|
| Backend full unittest | **172 PASS / 1 SKIP**, 173 total, exit0 | Mock/synthetic/in-process; optional ByteTrack skip |
| Frontend full Node tests | **180 PASS**, exit0 | Thêm hand/calibration/gaze/projection/fusion/transport; chưa accuracy webcam |
| Lint / build | **PASS**, 0errors/7warnings; chunk >500kB | Warnings cũ; chưa đánh giá performance full pipeline |
| Chrome Playwright | **47 PASS / 0 page errors** | Actual hand/face/gaze canvas pixels; fake camera, graph/API/Socket.IO mock |
| L2CS real model | **PASS** hash, strict load, 6 CPU forward, Flask route200 | Constant RGB crop và auth mock; warm median485,47ms, không accuracy |
| Hand real model | **PASS** load, 63 features, Flask route200 | Synthetic vector; năm labels đúng mapping, không false-action benchmark |
| Model fetch check-only | **PASS** | Checkpoint95,8MB trong ignored cache; research-use terms riêng, không redistribute |
| Preflight + MySQL SELECT1 | **FAIL** kết nối, OperationalError2003 | Xác nhận ngoài sandbox; không thay `.env` hoặc DB; V6.1 PASS không đại diện hiện tại |
| Protected hashes | **31/31 không đổi** | `.env`, old models, ADAS, auth/identity/verification; API AST chỉ hand parser/loader và vision registration |
| Gaze-to-phone live | **UNKNOWN / chưa qualified target adapter** | Calibration sáu bước là reference, không phát confirmed phone warning |
| Webcam/WASM/audio/identity/Telegram/history live | **NOT VERIFIED** | Không enroll/gửi Telegram/ghi DB thật trong test |

Private evidence `.runtime/dms-v6.2/`, screenshots `output/playwright/dms-v6.2/`; không dùng số FPS mock trong ảnh làm benchmark thật.

## Kết quả cuối V6.1

| Kiểm tra | Kết quả | Giới hạn |
|---|---|---|
| Backend full unittest | **160 PASS / 1 SKIP**, 161 tổng, exit 0 | Synthetic/mock/in-process; ByteTrack optional ngoài DMS skip |
| Frontend full Node tests | **160 PASS / 0 FAIL**, exit 0 | Gồm TC01–12 phone attention, overlay/gaze/468/privacy; positive gaze target dùng fixture, không live |
| Lint / production build | **PASS**, lint 0 errors/7 warnings | Build còn chunk >500 kB; debug markers bị loại khỏi bundle |
| Chrome Playwright | **31 kiểm tra PASS / 0 page errors**, exit 0 | Actual canvas pixels/resize/mirror; camera/MediaPipe/API/Socket.IO mock |
| Preflight + MySQL SELECT 1 | **PASS**, exit 0 | Chỉ đọc, không start/migrate/install; trạng thái DB đã đổi so phiên V6 |
| Protected hashes | **31/31 không đổi** | `.env`, models/ADAS, identity/auth modules; AST ADAS route không đổi |
| Phone object visibility | Pipeline và regression giữ nguyên | Không còn trực tiếp kích hoạt phone warning/audio/bridge/history |
| Gaze-to-phone live | **NOT VERIFIED / không có target adapter live** | Phone + nhìn xuống không được thành CONFIRMED; state machine positive chỉ synthetic |
| Webcam/WASM/audio/accuracy/FPS thật | **NOT VERIFIED** | Không dùng fake graph FPS để báo performance MediaPipe |
| Telegram/enrollment/history DB writes thật | **NOT VERIFIED** | Không gửi tin nhắn hoặc ghi biometric/events trong phiên |

Logs riêng `.runtime/dms-v6.1/`; screenshots ignored ở `output/playwright/dms-v6.1/`.
Hạn chế FaceMesh identity/PAD và sklearn mismatch từ V5/V6 vẫn tồn tại.

## Kết quả cuối V6

| Kiểm tra đã thực thi | Kết quả | Giới hạn |
|---|---|---|
| Backend unittest discover full | 159 tổng: **158 PASS / 1 SKIP**, exit 0 | Synthetic/mock/in-process; optional ByteTrack ngoài DMS skip |
| Frontend Node tests full | **135 PASS / 0 FAIL**, exit 0 | Bao gồm 9 flow + 5 cockpit contract tests mới |
| Frontend lint | **0 errors / 7 warnings**, exit 0 | Còn hooks warnings legacy/Medical/map |
| Production build `VITE_API_BASE=/` | **PASS**, exit 0 | Bundle >500 kB; output riêng `.runtime/dms-v6/build` |
| Production diagnostics marker check | **PASS** | Static bundle check, không phải browser production test |
| Playwright Chrome | **20 kiểm tra PASS / 0 page errors**, exit 0 | Isolated fake camera; API/Socket.IO/MediaPipe mock; không real inference |
| Protected manifest V6 | **28/28 không đổi** | `.env`, runtime artifacts, ADAS theo baseline V6 |
| Startup `-CheckOnly` | **FAIL**, exit 1 | Dừng ở DB probe/stderr PowerShell; không start/migrate/install |
| DB `SELECT 1` riêng | **FAIL**, connection refused 2003 | Không ghi dữ liệu; V5 trước đây PASS không áp dụng cho trạng thái hiện tại |
| End session / final alert seal | Contract tests **PASS** cho MySQL/Postgres | Chưa concurrency/fault-test DB thật; chưa có durable end queue khi browser crash |
| Identity quality/entry/grants | Synthetic/mock **PASS** | Geometry v1 chưa benchmark identity/PAD; client freshness không chống replay ảnh ở server |
| Model compatibility | Landmark VERSION_MISMATCH 1.7.2 / 1.6.1 còn tồn tại | Không thay weights/packages; xem `MODEL_EVALUATION.md` |
| Webcam/WASM/audio/FPS/accuracy thật | **NOT VERIFIED** | Browser mock không xác nhận các mục này |
| Enrollment/Telegram/history DB thật | **NOT VERIFIED** | Không ghi biometric/DB hoặc gửi Telegram thật trong phiên |

Evidence riêng `.runtime/dms-v6/`; screenshots `output/playwright/dms-v6/` (ignored).
Không có kết quả live integration mới để nâng mức đảm bảo sinh trắc hoặc an toàn xe thật.

## Lịch sử V5

Giữ nguyên kết quả phiên trước để đối chiếu; chi tiết:
[DMS V5 checkpoint](../reviews/DMS-V5-AI-FIX-PROGRESS.md).

| Kiểm tra đã thực thi | Kết quả cuối | Giới hạn |
|---|---|---|
| Backend unittest discover full | 144 tổng: 143 PASS / 1 SKIP; exit 0 | Mock/synthetic/in-process API; optional ByteTrack skip ngoài DMS |
| Frontend Node tests full | 121 PASS / 0 FAIL; exit 0 | Không phải browser/WebGL/webcam thật |
| Frontend lint | 0 errors / 16 warnings; exit 0 | Còn cảnh báo hooks |
| Frontend production build `VITE_API_BASE=/` | PASS; exit 0 | Chunk lớn hơn 500 kB |
| Production diagnostics markers | Không có marker panel/export trong bundle | Static artifact check |
| Development script `-CheckOnly` | PASS; MySQL read-only probe PASS | Không start service/migrate/install |
| Model load + inference | sklearn/ONNX/FaceMesh synthetic PASS | Không phải accuracy/recall/FAR/FRR |
| Model compatibility | Landmark VERSION_MISMATCH 1.7.2 / 1.6.1 | Load được không chứng minh tương thích thống kê |
| Protected manifest | 19/19 file không đổi | `.env`, runtime artifacts, ADAS trong baseline V5 |
| Browser smoke Playwright | BLOCKED bởi automatic approval review: usage limit | Chưa có kết quả browser PASS |
| Webcam thật/audio/real FPS | NOT VERIFIED | Cần người dùng chạy manual acceptance |
| Identity/enrollment/Telegram/replace thật | NOT VERIFIED | Không gửi thông báo hoặc ghi biometric/DB trong phiên |
| Outbox SQL MySQL/Postgres | Contract test PASS | Chưa fault-test ghi DB demo thật |
| ADAS runtime | Ngoài phạm vi sửa V5 | Chỉ chạy suite có sẵn; không khẳng định accuracy ADAS |

Evidence riêng ở `.runtime/dms-v5/`: baseline/final logs, model-probe JSON,
protected hashes và source snapshots. Không đăng private logs hoặc secrets.
Các test thất bại do fixture trong quá trình phát triển đã được sửa và chạy lại;
kết quả cuối ở bảng là của source cuối phiên, không dùng kết quả cũ thay kiểm thử mới.

## V9 focused checkpoint (2026-12-11)

Phone/Gaze Node tests: 28/28 PASS (synthetic/unit). ADAS Python tests: 16/16 PASS (unit/in-process with synthetic loader). Full backend unittest: 207 PASS / 1 SKIP (208 total). Full frontend Node suite: 249/249 PASS. Frontend lint: exit 0, two unrelated existing hook warnings. Frontend build with `VITE_API_BASE=/`: exit 0, >500 kB Three.js chunk warning. `git diff --check`: exit 0. Browser, real webcam, ADAS real-weight inference, identity/PAD, dataset accuracy, and live remote SHA: NOT VERIFIED in this checkpoint. See `docs/ai/CURRENT_HANDOFF.md`.

After the PERCLOS missing-endpoint correction, python -B -m unittest tests.test_dms_attention -v: 22/22 PASS. The earlier full backend result predates this focused edit; no repeated full suite was needed for the isolated timing seam.

## V9 Milestone 2 targeted verification (2026-12-11)

| Check executed | Result | Limit |
| --- | --- | --- |
| `python -B -m unittest tests.test_dms_attention tests.test_dms_attention_evaluation -q` | 34/34 PASS | Synthetic geometry, timing and independent-label evaluator contract only. |
| `python -B -m unittest discover -s tests -p test_dms_v5.py -q` | 19/19 PASS | Existing V5 eye/yawn/pose compatibility; updated occluded-yawn rearm expectation. |
| `python -B -m unittest discover -s tests -q` | 221 total: 220 PASS / 1 SKIP | Backend integration checkpoint; medical fail-closed log is from an expected negative test. No live DB/Telegram/webcam evidence. |
| `python -B scripts/Evaluate-DmsAttention.py ... --allow-synthetic-fixture` | Exit 0; `SYNTHETIC_FIXTURE_ONLY` | Numeric fixture values are tool checks, not model accuracy. |
| Real labeled video, webcam, audio, CPU latency | **NOT VERIFIED** | `REAL_DATA_VALIDATION_BLOCKED`; no consented independent holdout or stationary webcam test. |

## V9 exam-ready intelligence sprint (2026-12-11)

| Check executed | Result | Limit |
| --- | --- | --- |
| `node --test tests/driverStateFusion.test.js` | 6/6 PASS | Synthetic state, coverage, context, phone/hand diagnostics and recovery only. |
| `python -B -m unittest tests.test_driver_state_evaluation -v` | 4/4 PASS | Synthetic schema, independent-group guards and evaluator calculations; no real labels. |
| `python -B -m unittest discover -s tests -q` | 228 total: 227 PASS / 1 optional SKIP | Backend integration, including eye baseline quality; no live capture. |
| `node --test tests/*.test.js` | 267/267 PASS | Frontend integration mocks/unit, not a browser or real webcam. |
| `npm.cmd run lint`; `VITE_API_BASE=/ npm.cmd run build` | PASS; two existing unrelated hook warnings and a >500 kB chunk warning | Build is not inference accuracy. |
| `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | PASS; read-only MySQL probe PASS | No service startup, DB write, Telegram send or hardware capture. |
| Real labeled driver-state/phone-target evaluation, model training and Windows webcam profile | **BLOCKED / NOT VERIFIED** | No consented independent participant/recording holdout or user-operated camera acceptance. |

## V9.5 Driver Copilot checkpoint (2026-12-12)

| Check executed | Result | Limit |
| --- | --- | --- |
| `node --test tests/*.test.js` | 282/282 PASS | Synthetic/module tests, including action false triggers, stream reset, invalid timestamps, calibration, gaze zones, Scenario Lab, lifecycle dedup and model health. No real video. |
| `python -B -m unittest discover -s tests -v` | 231 total: 230 PASS / 1 optional SKIP | Offline evaluator/action trainer guards and existing backend contracts; no real training. |
| `npm.cmd run lint` | Exit 0; two pre-existing unrelated React Hook warnings | No new lint errors. |
| `VITE_API_BASE=/ npm.cmd run build` | PASS; existing >500 kB Three.js chunk warning | Source compiles; visual browser/webcam behavior not tested. |
| `git diff --check` | Exit 0 | Existing line-ending conversion warnings only. |
| Real action/state model training, webcam, CPU/RAM/FPS, independent accuracy | **BLOCKED / NOT VERIFIED** | No consented independent real train/validation/test corpus or user-operated hardware capture. |

## V10 continuation checkpoint (2026-12-12)

| Check executed | Result | Limit |
| --- | --- | --- |
| `node --test tests/driverInsights.test.js tests/personalBaseline.test.js tests/driverStateFusion.test.js` | 13/13 PASS | Scalar quality, anomaly/trend and state contracts, synthetic only. |
| `node --test tests/scenarioLab.test.js tests/driverInsights.test.js` | 11/11 PASS | Sixteen fixtures, supplied labels, isolated warning and replay timing; no real inference. |
| `python -B -m unittest discover -s tests -p test_driver_insight_evaluation.py -v` | 3/3 PASS | Synthetic opt-in, grouped split and future-feature leakage guards. |
| `node --test tests/*.test.js` | 288/288 PASS | Frontend unit/mock integration, not browser or real webcam. |
| `python -B -m unittest discover -s tests -q` | 234 total: 233 PASS / 1 optional SKIP | Backend integration; expected negative-test medical warning/error appears in output. No live DB/Telegram/webcam. |
| `npm.cmd run lint`; `VITE_API_BASE=/ npm.cmd run build` | Lint exit 0, two existing unrelated hook warnings; build PASS, existing >500 kB Three.js warning | Compilation and lint do not establish detection accuracy or hardware latency. |
| Real independent metrics, future fatigue prediction, Windows webcam/CPU/RAM/FPS | **NOT VERIFIED / BLOCKED** | No consented real labels or user-operated stationary hardware session. |

Continuation after evaluator/continuity hardening (2026-12-12): insight evaluator 6/6 PASS; Scenario/insight 12/12 PASS; Model Health 1/1 PASS; full frontend 289/289 PASS; full backend 237 total (236 PASS, 1 optional SKIP); lint exit 0 with the same two unrelated hook warnings; frontend build PASS with the same >500 kB Three.js warning. The backend medical fail-closed negative test emits an expected error log. No webcam, real dataset or hardware benchmark was run.
