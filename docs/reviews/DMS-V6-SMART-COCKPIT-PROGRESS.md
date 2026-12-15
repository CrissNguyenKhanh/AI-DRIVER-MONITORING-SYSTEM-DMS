# DMS V6 — Smart Driver Cockpit

Ngày 26/11/2026. Branch `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda`.
Giữ nguyên worktree V5; snapshot riêng tại `.runtime/dms-v6/before`.
Không train/tải model, ghi DB thật, gửi Telegram thật hoặc commit/push trong kiểm thử.

## M0 — flow đã xác minh trước khi sửa

```mermaid
flowchart TD
  A[/test3 hoặc /test5] --> B{Auth session hợp lệ?}
  B -->|Không| C[Driver ID + mã admin cấp]
  C --> B
  B -->|Có| D[/test5: đăng ký / thay mặt]
  D --> E[Telegram challenge → poll → animation → capture → register]
  B -->|Có| F[/test3: bật camera → verify theo streak]
  F --> G[Cả mặt khớp cũng tạo challenge phê duyệt phiên]
  G --> H[Telegram/admin → grant → start session → active]
```

Root causes đã thấy trong code:
- `OwnerVerifyGate` tạo driving challenge ngay cả nhánh `isOwner=true`; verification không cấp grant.
- `face_detect` chỉ chấp nhận delivery `telegram_owner`, từ chối admin fallback backend đã có.
- Register phụ thuộc animation callback; approval/registration/profile-loading có state và async lifecycle riêng.
- Verify polling phụ thuộc context object có thể đổi; camera stop/reset không đại diện một entry transaction.
- Parent chuyển `active` trước khi start session API thành công; unmount chưa đóng phiên đã mở đầy đủ.
- Label owner/engine/security trong UI mạnh hơn bằng chứng FaceMesh geometry thực tế.

## Luồng V6 đã triển khai

```mermaid
flowchart TD
  A[Welcome /test3] --> B{Server app session hợp lệ?}
  B -->|Không| C[Đăng nhập mã admin cấp một lần]
  C --> B
  B -->|Có| D[Ignition demo ON → camera readiness]
  D --> E{Profile server tồn tại?}
  E -->|Không| F[Prepare → authorization owner/admin → capture quality → validate]
  F --> G[Register atomic + one-time grant → reload profile]
  G --> H[Driver ready; không đăng ký lại]
  E -->|Có| H
  H --> I[Fresh camera samples → server verify]
  I -->|Khớp + app session đúng driver| J[Prototype entry grant ngắn hạn → start session]
  J --> K[Monitoring dashboard]
  I -->|Không khớp / chất lượng kém| L[Unverified; vẫn quan sát attention, không có quyền owner]
  L --> M[Retry hoặc explicit owner/admin approval + fresh capture]
  M --> J
  K --> N[Face mất / camera đổi / pause / logout → clear entry + end session]
  N --> D
```

Policy: app authentication và quyền driver được admin cấp là yếu tố xác thực chính;
FaceMesh chỉ là kiểm tra hình học phụ cho phiên monitoring của prototype, không chứng minh liveness,
không cấp owner/admin, không được dùng điều khiển xe thật. Enrollment/replace vẫn cần grant
đúng driver/session/purpose, chưa hết hạn, chưa dùng. Không tự nhận owner bằng mặt đầu tiên.

## Kết quả triển khai M1–M5

Đã triển khai source và hoàn tất kiểm thử tự động bên dưới. Chưa xác nhận hệ thống chạy
end-to-end với camera, DB và Telegram thật. M0 và hai sơ đồ được ghi trước khi sửa code;
source V5 đang dirty được giữ trong snapshot, không lấy HEAD làm baseline thay thế.

| Root cause / vấn đề | Thay đổi đã thực hiện | Bằng chứng |
|---|---|---|
| Mặt khớp vẫn xin Telegram mỗi chuyến | Entry challenge 30 giây, server match rồi cấp grant chỉ mở phiên monitoring | `register_cockpit_routes`, `driver_entry_verify`; backend test returning, browser returning |
| Không có Telegram khiến first enrollment bế tắc | Challenge pending trả `admin_approval_required`; admin xem driver/purpose/expiry rồi approve/reject | `create_identity_enrollment_challenge`, `inspect_authorization_challenge`; auth/admin tests |
| Animation/state rời rạc gây pending và callback cũ | Một `createDriverFlow`, abort/cancel, chặn double click, fresh capture; profile server là nguồn sự thật | 9 test `driverFlow.test.js`, browser setup/reload/cancel |
| Register/replace bị lẫn | Operation riêng; replace phải xác nhận và lấy grant đúng purpose mới; giữ transaction cũ | `identity_register`, auth/grant regression; chưa replace DB thật |
| Camera/session đổi nhưng kết quả cũ còn quyền | Clear entry khi pause/stop/camera disconnect; late session start được đóng; logout cleanup trước revoke token | `useDriverEntry`, engine session effect; browser camera/logout |
| UI báo monitoring trước API start thành công | Lifecycle `MONITORING` cần session ID thực; đang mở phiên là `AUTHORIZED` | `cockpitLifecycle`, Node contract test |
| Session ended vẫn có thể tăng alert | Khóa row, merge `final_counts` bằng GREATEST rồi end trong một transaction; ACK lại count đã có, từ chối tăng mới | `driving_session_end`, `driving_session_alert`; 3 backend seal tests + client pending totals test |
| Layout camera tràn ngang mobile | Giới hạn width/min-width của camera stage | Browser tái hiện và sửa; viewport 390 px không còn horizontal overflow |

Các bước UX đã bỏ: chuyển qua nhiều trang enroll/verify, đăng ký lại mỗi chuyến, approval
mỗi lần geometry match, animation làm điều kiện commit, tự mở fallback khi mặt không khớp.
App session còn hạn được dùng lại; `/test3` và `/test5` dùng cùng wizard/camera.

Các bước bảo vệ giữ lại: app authentication, driver/session/purpose/expiry binding,
one-time grant, server-side verification, explicit enrollment/replace authorization,
Telegram owner binding, authenticated admin fallback, transaction/grant consumption,
không tự lấy mặt đầu tiên làm owner. Cancel revoke grant chưa dùng; cancel trong inference
được recheck trước mint grant. Không có endpoint public/flag client để tự approve.

Frames và verification grants chỉ ở RAM; không đưa vào URL/localStorage/log UI. App bearer
session vẫn theo cơ chế lưu localStorage hiện có; admin token ở RAM của tab. Không bổ sung
cơ chế cookie/session mới trong lần này.

## Kiến trúc và file liên quan

Backend Flask/Socket.IO `app.py` → `data/api/api.py`, dùng MySQL/Postgres abstraction,
auth/grants hiện có; `data/api/cockpit.py` thêm entry/cancel/admin-inspection routes.
Frontend React/Vite: protected route → `SmartDriverCockpit` → engine V5
`DriverMonitorDMS({renderCockpit})` → `CockpitView`. Engine vẫn sở hữu một webcam,
FaceMesh/Hands, attention REST, phone Socket.IO, tracker, audio và alert outbox.
Giữ legacy JSX khi không truyền render prop; chưa tách toàn bộ file engine lớn.

| File (tính từ root repository) | Vai trò V6 |
|---|---|
| `DiQuaMuaHaa/backend/data/api/cockpit.py` | `register_cockpit_routes`: entry challenge/verify, cancel, admin xem metadata |
| `DiQuaMuaHaa/backend/data/identity_policy.py` | `LegacyFaceGeometryAdapter`, `FaceQualityError`, consistency gate |
| `DiQuaMuaHaa/backend/data/api/api.py` | Quality errors, admin fallback enrollment, end/alert seal và đăng ký routes |
| `DiQuaMuaHaa/backend/tests/test_dms_v6.py`, `tests/test_auth.py` | 15 test V6 và cập nhật expected admin fallback thay vì bắt buộc Telegram |
| `DiQuaMuaHaa/frontend/demothuattoanpro/src/cockpit/driverFlow.js`, `capture.js`, `cockpitApi.js` | Transaction state, fresh samples, API contracts |
| `DiQuaMuaHaa/frontend/demothuattoanpro/src/cockpit/SmartDriverCockpit.jsx`, `CockpitView.jsx`, `cockpitState.js`, `cockpit.css` | UI navy, lifecycle/severity, wizard, responsive |
| `DiQuaMuaHaa/frontend/demothuattoanpro/src/App.jsx` | `/test3`, `/test5` nối cockpit |
| `DiQuaMuaHaa/frontend/demothuattoanpro/src/auth/{DmsProtectedRoute,DmsEnrollmentPanel,DmsAdminEnrollment}.jsx` | Kiểm session định kỳ/focus/storage, logout cleanup, admin fallback thật |
| `DiQuaMuaHaa/frontend/demothuattoanpro/src/utils/{authApi,identityEnrollmentApi,drivingSessionApi}.js` | Chặn late auth restore, timeout gồm response body, end có final counts/keepalive |
| `DiQuaMuaHaa/frontend/demothuattoanpro/src/testdata/thucmuctest.jsx`, `src/dms/alertOutbox.js` | Render seam, unverified attention/phone, cleanup phiên, snapshot pending totals |
| `DiQuaMuaHaa/frontend/demothuattoanpro/tests/{driverFlow,cockpitContracts}.test.js`, `tests/e2e/cockpit.smoke.js` | Flow/transport/lifecycle/browser regression |
| `.gitignore` | Ignore artifacts/log browser ở `output/playwright/`; giữ các rule trước đó |

Kiến trúc/rollback: [ARCHITECTURE_TARGET](../audit/ARCHITECTURE_TARGET.md),
[MIGRATION_PLAN](../audit/MIGRATION_PLAN.md). Không đổi schema/migration hoặc dữ liệu danh tính.
Không sửa ADAS trong V6; những file ADAS/training đang dirty thuộc worktree trước đó.

## Kiểm thử thực tế cuối phiên

Baseline V6 đã chạy lại: backend **143 PASS / 1 SKIP** (144 tổng), frontend **121 PASS**.
Kết quả dưới đây là source cuối V6, không dùng số checkpoint trung gian làm kết quả cuối.

| Kiểm tra | Kết quả | Phạm vi |
|---|---|---|
| Backend full unittest | **158 PASS / 1 SKIP**, 159 tổng, exit 0 | Flask/Socket.IO clients, synthetic geometry, mock DB/auth/Telegram; optional ByteTrack ngoài DMS skip |
| Backend V6 mới | **15 PASS**, nằm trong full suite | Grant scope/binding/replay/cancel race, admin access, quality và session seal hai SQL dialect |
| Frontend full Node tests | **135 PASS / 0 FAIL**, exit 0 | Có 9 flow tests và 5 cockpit contract tests mới; camera/graph/network/storage giả lập |
| Lint | **PASS**, 0 errors / 7 warnings, exit 0 | Giảm từ 16 warnings báo cáo V5; còn hooks warnings ở runtime legacy/Medical/map |
| Production build `VITE_API_BASE=/` | **PASS**, exit 0 | Output riêng `.runtime/dms-v6/build`; vẫn có warning chunk >500 kB |
| Production diagnostics marker check | **PASS** | Không tìm thấy marker panel/export debug trong bundle đã build |
| Playwright Chrome headless | **20 kiểm tra PASS, 0 page errors**, exit 0 | Native browser + fake camera; API/Socket.IO/MediaPipe đều mock |
| Protected file hashes | **28/28 không đổi** | `.env`, runtime models, ADAS theo manifest đầu V6 |
| Startup `-CheckOnly` | **FAIL hiện tại**, exit 1 | Python/Node/package check qua; dừng ở DB probe/stderr PowerShell |
| Probe DB riêng `SELECT 1` | **FAIL: connection refused** | `OperationalError`, mã 2003; không ghi DB, không in credentials |
| Camera/WASM/AI/audio/Telegram/DB thật | **NOT VERIFIED** | Không được suy PASS từ mock hoặc build |

Browser kiểm welcome không tự bật camera; returning mở một session không enroll; drowsy/yawn/phone
events đi tới UI; mobile; stop/end/release; setup đợi approval rồi register một lần; refresh reuse
profile; unknown không owner; reject/cancel; fallback được approve nhưng không gắn nhãn face match;
pause; camera disconnect/permission denial/retry; logout end trước revoke; ảnh before đúng V5;
không có page error. Console 409 ở nhánh unknown là response dự kiến, không phải JS crash.

REST/Socket.IO authentication, face replacement/grant consumption và V5 eye/yawn/pose/phone
regressions được chạy trong full suite; đây là contract/synthetic checks. Browser không gọi model
backend thật hoặc Telegram thật. Không có số đo accuracy, FAR/FRR, mAP hoặc FPS camera thật mới.

Logs riêng: `.runtime/dms-v6/{backend-final,frontend-final,lint-final,build-final,preflight-final,browser-final}.log`.
PowerShell từng ngắt test vì stderr warning được coi là lỗi; full backend đã chạy lại qua
native redirection và hoàn thành exit 0. Không che lỗi preflight hiện tại bằng kết quả V5 cũ.

## Model và các phần chưa hoàn thiện

Không train/download/thay model. Runtime artifacts vẫn ở `DiQuaMuaHaa/backend/driver_training/models/`:
`landmark_model.pkl` (sklearn), `hand_model.pkl` (sklearn), `phone_yolo.onnx` (ONNX Runtime).
V5 đã probe load/synthetic inference; V6 giữ hash và regression. MediaPipe browser assets giữ
version V5; E2E V6 thay graph bằng mock. Smoking vẫn disabled/fail-closed.

Identity vẫn `facemesh_geometry_v1`: normalized 1434 chiều + cosine, chưa phải face embedding
chuyên dụng. Có adapter seam, bounds/size/pose/light/blur/sample-consistency rejection; không
thay normalization/threshold/format profile. Không chọn model mới khi chưa có benchmark/license
và dependencies phù hợp được kiểm chứng. Chi tiết: [MODEL_EVALUATION](../audit/MODEL_EVALUATION.md).

- **NOT VERIFIED:** same-person variability, different-person confusion, FAR/FRR, PAD/liveness,
  chống ảnh/video replay. Nonce và frame mới ở client không chứng minh ảnh mới thật ở server.
- Duplicate cùng Driver ID, operation và grant replay có guards/transaction; cross-person duplicate
  giữa nhiều Driver ID chưa triển khai. Không suy cùng người từ cosine cao.
- App hỗ trợ nhiều profile qua tài khoản driver riêng; V6 verify 1:1 theo driver của app session,
  chưa có tự nhận diện 1:N/chọn tài xế bằng mặt. Đổi tài xế cần logout/login đúng quyền;
  browser nhiều profile/người thật chưa kiểm chứng.
- Phiên geometry match được kiểm mặt định kỳ 15 giây; mất mặt kéo dài/camera đổi làm pause.
  Phiên fallback không so lại geometry với chủ hồ sơ để tránh vòng approve, vẫn theo dõi presence.
  Chưa có continuous identity/PAD đảm bảo chống tráo người.
- `landmark_model.pkl` vẫn mismatch sklearn artifact 1.7.2/runtime 1.6.1; chưa tạo môi trường
  tương thích mới hoặc re-export/train. Accuracy phone/eye/yawn/pose trên người thật chưa đo.
- End request có keepalive/timeout, idempotent phía server và gửi pending totals; chưa có durable
  end-request queue khi mất mạng/browser crash. Cần fault-test DB demo, không hứa lịch sử luôn đầy đủ.
- Audio đã yêu cầu resume từ thao tác Start; âm thanh thật/autoplay từng browser chưa kiểm tra.
- Hiện MySQL từ chối kết nối. Preflight gặp stderr exception trước thông báo DB degraded thân thiện;
  không sửa startup script ở V6. `.runtime/dev-processes.json` cũ trỏ tới hai process đã dừng,
  nên launcher cần được dọn PID bookkeeping bằng stop script trước lần start mới.

## Screenshots trước/sau

Đã mở và kiểm tra hình ảnh desktop/mobile. Đây là camera test pattern của Chromium và dữ liệu
mock; chữ “Loaded/Connected”, identity và alerts trong ảnh không chứng minh model/DB thật hoạt động.
Artifacts nằm local ở thư mục được ignore, không chứa mặt người thật.

- [Before V5 desktop](../../output/playwright/dms-v6/before-v5-desktop.png).
- [V6 Welcome desktop](../../output/playwright/dms-v6/after-welcome-desktop.png).
- [V6 Monitoring desktop](../../output/playwright/dms-v6/after-monitoring-desktop.png).
- [V6 mobile 390 px](../../output/playwright/dms-v6/after-monitoring-mobile.png).
- [V6 enrollment chờ approval](../../output/playwright/dms-v6/after-enrollment-pending.png).

## Cách chạy dự án hiện tại

1. Bật MySQL trong XAMPP/service theo cấu hình `.env` hiện có. Không chép `.env.example` đè
   `.env` đang dùng. Kiểm tra DB bằng preflight, không chạy migration theo suy đoán.
2. Tại PowerShell root, stop script xử lý PID bookkeeping cũ; lần kiểm tra này xác nhận hai PID
   được ghi không còn chạy. Script có kiểm tra start time trước khi dừng process.

```powershell
cd D:\mirofish\dms-master-v3
powershell -ExecutionPolicy Bypass -File scripts\Stop-DmsDevelopment.ps1
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -CheckOnly
# Khi DB probe đã PASS:
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1
```

Mở `https://127.0.0.1:5173/test3`; `/test5` là cùng cockpit ở chế độ Driver setup.
Admin: `https://127.0.0.1:5173/dms/admin/enrollment`. Backend `http://127.0.0.1:8000/health`.
Chi tiết dependencies/config/migrations hiện hữu: [RUN_PROJECT](../RUN_PROJECT.md).
Runtime thực tế phiên này: Python 3.10.11, Node 22.16.0, npm 10.9.2; không cài package mới.

### Manual acceptance bắt buộc trên môi trường demo

Các bước sau **chưa được thực thi với người thật/DB thật**:

1. **First-time:** admin đăng nhập bằng bootstrap secret cục bộ, cấp code cho Driver ID.
   Driver nhập ID/code một lần, vào `/test3`, Ignition ON; chọn đăng ký khi chưa có profile.
   Giữ một mặt đủ sáng/thẳng trong guide. Đợi approval; chỉ sau approve mới lấy ba ảnh mới
   và register. Kiểm profile active/Driver registered, rồi verify/open session. Refresh không
   enroll lại; double click không tạo thêm profile. Không đưa secret/code vào URL hoặc ảnh báo cáo.
2. **Admin fallback:** bot chưa cấu hình/binding chưa có thì pending phải ghi admin approval.
   Admin mở tab admin, nhập challenge ID đang hiển thị, xem đúng driver/purpose/expiry rồi
   approve/reject. Driver không thể tự approve từ nút frontend. Chưa approve thì không register/start.
3. **Returning:** app session còn hạn + profile active → Ignition ON → camera/face đủ chất lượng
   → fresh capture/server match → một driving session. Không Telegram/enroll mỗi chuyến. Pause,
   OFF, reload/camera đổi phải bỏ quyền cũ; ON/retry cần kết quả mới.
4. **Unknown:** mặt không khớp phải UNVERIFIED; attention/phone vẫn quan sát nhưng chưa ghi
   alert vào driving session khi chưa có quyền. Retry hoặc chủ động yêu cầu fallback. Approval
   fallback chỉ cấp monitoring, không ghi owner hoặc tự thay face profile.
5. **Telegram:** dùng nút liên kết bot khi cần, gửi command bind cho bot bằng tài khoản chủ xe
   qua kênh tin cậy. Tạo enrollment/replace/fallback challenge; kiểm driver/purpose/countdown.
   Lần lượt thử approve, reject, để hết hạn, cancel; token dùng lại phải bị từ chối. Returning
   face match không tạo request Telegram. Phiên này không gửi tin nhắn thật để thử.
6. **Replace:** Driver setup → Thay khuôn mặt → xác nhận → approval mới purpose replace.
   Từ chối/hết hạn/mạng lỗi trước commit phải giữ profile cũ; approval enroll/start không được
   dùng thay thế mặt. Sau thành công refresh và verify profile version mới.
7. **Lifecycle/AI:** mắt lim dim/nhắm lâu/blink/ngáp/quay đầu/phone tĩnh ở nhiều ánh sáng;
   bật âm thanh, ngắt mạng, camera denied/disconnect/reconnect, logout/session expiry,
   kiểm counts/history trên DB demo. Ghi video có consent và expected labels trước khi báo accuracy.

### Commands kiểm thử tiếp

```powershell
cd D:\mirofish\dms-master-v3\DiQuaMuaHaa\backend
python -B -m unittest discover -s tests -v
cd ..\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build -- --outDir '../../../.runtime/dms-v6/build'
```

Browser script `tests/e2e/cockpit.smoke.js` dùng HTTPS dev V6 ở 5175 và before-snapshot V5 ở
5176, không dùng backend thật. Harness/config/cache CLI đã có local trong `.runtime/dms-v6`
và `.runtime/dms-v5/browser-tools`; snapshot là private, không phải dependency production.
Muốn replay cùng 20 checks, mở hai terminal Vite rồi chạy CLI ở root; cần Chrome/tool execution
được môi trường cho phép như lần chạy đã hoàn thành, không bypass khi bị chặn.

```powershell
# Terminal A, từ root:
npm.cmd --prefix DiQuaMuaHaa/frontend/demothuattoanpro run dev -- --host 127.0.0.1 --port 5175 --strictPort
# Terminal B, từ root:
node DiQuaMuaHaa/frontend/demothuattoanpro/node_modules/vite/bin/vite.js --config .runtime/dms-v6/before-vite.config.mjs
# Terminal C, từ root; CLI dùng cache có sẵn, không tải package/model:
$env:PWTEST_DAEMON_SESSION_DIR="$PWD\.runtime\dms-v6\playwright-daemon"
$pwCli="$PWD\.runtime\dms-v5\browser-tools\node_modules\.bin\playwright-cli.cmd"
& $pwCli -s=dmsv6 open about:blank --config .runtime/dms-v6/playwright.config.json
& $pwCli -s=dmsv6 run-code --filename DiQuaMuaHaa/frontend/demothuattoanpro/tests/e2e/cockpit.smoke.js
& $pwCli -s=dmsv6 close
```

## Skills thực tế đã áp dụng

`dms-safe-refactor` (snapshot/render seam/rollback), `dms-regression` (baseline/final matrix),
`react-best-practices` (stable dependencies, async ownership, derived lifecycle),
`security-best-practices` (Flask/React/frontend auth/session/grants), `playwright` (isolated
browser/fake media/screenshots), `dms-ml-evaluation` (adapter/model evidence và giới hạn benchmark).
Không cài skill mới; `web-design-guidelines` không có trong inventory đã xác minh.

## HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- **Current branch:** `fix/dms-ai-detection-overhaul`, HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`.
  Source V5/V6 và nhiều thay đổi có sẵn chưa commit; giữ worktree, không reset/commit/push tự động.
- **Current architecture:** Flask/Socket.IO + DB abstraction/auth/grants; React protected cockpit
  `/test3`/`/test5` qua render seam dùng lại một engine V5; state/capture/API tách module như bảng file.
- **Actual working features (automated evidence):** returning không enroll/Telegram, protected
  first enrollment/admin fallback, cancel/retry/stale guards, unknown không owner, responsive UI,
  attention/phone events tới UI, cleanup/end/logout, session seal contracts. Bằng chứng mock/synthetic,
  không phải live identity/enrollment/DB/Telegram.
- **Confirmed bugs fixed:** các root causes M0 và bảng M1–M5. **Current confirmed blockers:** DB
  connection refused 2003, stale launcher PID bookkeeping, preflight stderr failure; model mismatch
  sklearn còn tồn tại. Không gộp UNKNOWN/no-data thành safe.
- **Unverified:** camera/WASM thật, positive model accuracy, audio/FPS, cross-person identity/PAD,
  multi-driver browser switching, DB end/alert concurrency thực, Telegram external flow.
- **AI model inventory:** landmark/hand sklearn, phone single-class ONNX, MediaPipe FaceMesh/Hands;
  identity geometry v1 không có embedding/PAD chuyên dụng. Hash model không đổi; smoking disabled.
- **Tests executed:** backend 158 PASS/1 SKIP; frontend 135 PASS; lint 0 errors/7 warnings; build PASS;
  browser 20 checks/0 page errors; protected 28/28; current preflight/DB probe FAIL, lý do như trên.
- **Top 5 priorities, theo thứ tự:**
  1. Bật/xác minh MySQL demo, xử lý PID cũ bằng stop script rồi chạy preflight/start; không migrate nhầm DB.
  2. Chạy first-time/returning/replace/admin/Telegram thật trên dữ liệu demo có consent; fault-test end/alert
     transaction, mất response/mạng/reload; bổ sung durable end handling nếu cần.
  3. Kiểm camera/CDN/WASM/audio thật; thu test cases gán nhãn eye/yawn/pose/phone, đo false alerts và latency.
  4. Tách môi trường sklearn tương thích artifact, kiểm class mapping/dataset evidence; không train/promote
     hoặc chỉnh threshold chỉ vì có false negative chưa tái hiện pipeline.
  5. Benchmark identity đa người; review embedding/PAD candidate license/dependencies, thiết kế version/migration
     có kiểm soát. Không coi FaceMesh/fresh capture/blink là secure biometric.
- **Relevant source files:** bảng file bên trên; xem thêm `data/auth.py`, `data/verification.py`,
  `src/dms/{attentionTransport,faceTracking,phoneTracking}.js`, `tests/test_dms_v5.py` và V5 report.
- **Recommended first debugging step:** chạy `Start-DmsDevelopment.ps1 -CheckOnly` sau khi MySQL được bật.
  Khi DB probe PASS, tái hiện returning driver trên `/test3`, kiểm chuỗi `entry/challenge` → fresh capture
  → `entry/verify` → `session/start`; không sửa threshold trước khi biết bước nào thất bại.
- **Exact commands:** các block chạy/test ở trên. Kiểm thử thật phải được ghi kết quả riêng, không đổi
  nhãn kết quả browser mock thành real integration PASS.
