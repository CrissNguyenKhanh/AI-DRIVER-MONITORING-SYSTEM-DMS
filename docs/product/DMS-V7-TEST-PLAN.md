# DMS V7 — Test plan

## Phân loại

IMPLEMENTED = có code; TESTED WITH MOCKS = fixture/synthetic; REAL WEBCAM VERIFIED = đã thử người thật có consent; ACCURACY VALIDATED = holdout có nhãn/protocol/review; BLOCKED = thiếu điều kiện. Không nâng mức từ build/E2E fake camera.

## Automated / local integration

Từ PowerShell:

```powershell
Set-Location D:\mirofish\dms-master-v3
$py='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly -NoExternalIntegrations -PythonPath $py
Set-Location DiQuaMuaHaa\backend
& $py -B -m unittest discover -s tests -v
Set-Location ..\frontend\demothuattoanpro
node --test tests/*.test.js
npm.cmd run lint
$env:VITE_API_BASE='/'
npm.cmd run build
npm.cmd audit --omit=dev
Set-Location D:\mirofish\dms-master-v3
& $py -B scripts/Benchmark-DmsVision.py --output .runtime/dms-v7/benchmark-repeat.json --repeats 24
```

Không chạy entrypoint trong unit tests. Có ByteTrack skip optional ngoài DMS. Benchmark phải dùng output mới; input tổng hợp không đo accuracy. Browser CLI fixtures trong `frontend/.../tests/e2e`: cockpit.completion (Vite QA5179), routeLoading (production preview5178). Camera/API/Socket.IO/MediaPipe mocked; probe graph thật riêng vẫn dùng fake pattern. Không chạy browser fixtures vào tài khoản/server thật.

Browser replay trên máy hiện tại, CLI/config đã có trong ignored runtime. Chạy hai lệnh server sau trong hai terminal QA riêng, cùng thư mục frontend (không thay server5173):

```powershell
# Terminal QA1
npm.cmd run dev -- --host 127.0.0.1 --port 5179 --strictPort
# Terminal QA2, sau production build
npm.cmd run preview -- --host 127.0.0.1 --port 5178 --strictPort
# Terminal QA3
Set-Location D:\mirofish\dms-master-v3
$pw='.runtime/dms-v5/browser-tools/node_modules/.bin/playwright-cli.cmd'
& $pw -s=dmsv7 open --config=.runtime/dms-cockpit-completion/playwright.config.json
& $pw -s=dmsv7 run-code --filename=DiQuaMuaHaa/frontend/demothuattoanpro/tests/e2e/cockpit.completion.smoke.js
& $pw -s=dmsv7 close
& $pw -s=dmsv7routes open --config=.runtime/dms-cockpit-completion/playwright.config.json
& $pw -s=dmsv7routes run-code --filename=DiQuaMuaHaa/frontend/demothuattoanpro/tests/e2e/routeLoading.smoke.js
& $pw -s=dmsv7routes close
```

Thử luồng hiện tại từ đăng nhập đến hồi phục đóng phiên trên Vite QA 5179. Mở browser session QA mới để bắt đầu từ màn đăng nhập:

```powershell
& $pw -s=dmsv7 run-code --filename=DiQuaMuaHaa/frontend/demothuattoanpro/tests/e2e/sessionRecovery.smoke.js
```

Fixture đăng nhập bằng mã mẫu, mở phiên bằng camera giả, hiển thị cảnh báo mobile rồi đưa API đóng phiên về 503. Sau khi tải lại, mở chi tiết phiên qua bộ lọc `#17`. Mô phỏng mất phản hồi sau commit, gửi lại và kiểm tra danh sách lẫn chi tiết cùng đổi sang đã đóng. Kết quả cần có `confirmed: true`. Các fixture cockpit cũ dùng tên nút của giao diện các phiên bản trước.

CLI có thể exit0 nhưng in `### Error`; chỉ PASS khi có `### Result` và đủ assertions, không chỉ đọc exit code. Máy khác thiếu private CLI/config cần chuẩn bị Playwright/fake camera riêng theo skill đã cài; không tự giả định artifacts ignored đi cùng Git. Dừng hai terminal QA bằng Ctrl+C sau test. Không đóng browser/Node khác của người dùng.

Coverage bắt buộc: timestamp/stale/future/context; 468/478 landmarks/contain/cover/mirror; mắt lim dim/nhắm lâu/blink/frame gap; yawn duration/talk negatives; pose solvePnP/reprojection/neutral; phone preprocessing/class0/boxes/NMS/status; L2CS warm-up/no queue/sync; hand two-hand/debounce/hold/pinch; auth REST/socket/ownership/expiry/replay; session idempotency; SELECT-only report GET; mode/privacy/navigation/low-resource; CSV privacy/invalid date/missing counts; scalar consent/clear; local voice/mute/release.

## Manual webcam acceptance — chưa thực hiện trong V7

Thử trên xe **đỗ**, DB demo/owner hợp lệ, người tham gia consent. Không bỏ approval hay enroll tự động. Ghi máy/camera/độ phân giải/ánh sáng/kính, module bật, context và phần mềm; không đưa ảnh/biometric/token vào Git.

| Nhóm | Positive / negative / recovery | Kết quả cần thu |
|---|---|---|
| Face/camera | 0/1/nhiều mặt, occlusion,468/478, permission deny, resize/mirror, unplug/reconnect, video freeze | trạng thái/reason, không cached NORMAL, không stream trùng |
| Eye/yawn | blink thường, nhắm lâu, lim dim, mắt mở dưới kính/thiếu sáng; ngáp so nói/cười; frame drop | labels độc lập, onset/release delay, false alerts/phút, coverage theo người |
| Pose/road | neutral/left/right/up/down/roll, mắt lệch khi đầu thẳng và ngược lại | dấu/mirror/reprojection, angle error nếu có ground truth; không gán head-away thành phone |
| Phone/gaze | mười scenario trong protocol, nhiều phone, vật gần phone, đổi vị trí/camera; tắt model/mất request | YOLO precision/recall với box labels; target precision/recall/UNKNOWN/false-warning exposure với target labels; âm thanh phone không phát khi UNKNOWN |
| Hands/HUD/3D | 0/1/2tay, gesture cũ, trái/phải/xoay/giữ/stale, pinch/hover; driving/privacy/đổi mode; WebGL loss | false actions/phút, một action/mỗi hold, không menu ngoài Demo/đỗ; head không dùng làm AI |
| Product/auth | returning/unknown/enroll/replace/expiry/replay/owner-admin; pause/end/logout/network; reports sở hữu | session/grant/DB history đúng, không duplicate event; Telegram chỉ khi chủ động được phép |
| Audio/accessibility | bật permission, volume/mute/ack, voice VI/EN/KO local thiếu/có, keyboard/130%/reduced motion | nghe âm thanh thật, source release dừng, focus/readability/không clipping |
| Performance | warm30–60s, face/hand/phone/gaze đồng thời và tắt lần lượt | actual preview/graph/accepted Hz, inference/HTTP p50/p95, stale/sync/CPU/RSS; không dùng mock FPS |

## Dữ liệu và release

Participant-disjoint, recording-disjoint train/validation/test; locked holdout theo camera/ánh sáng. Nhãn observer độc lập, adjudication trước xem test; scenario không phải truth. Không train/promote nếu chưa xác định bottleneck preprocessing/calibration/model. Thiếu labels→BLOCKED, không bịa recall/mAP/angular error. Quyền weights L2CS/Gaze360 phải được xem riêng trước commercial/redistribution.
