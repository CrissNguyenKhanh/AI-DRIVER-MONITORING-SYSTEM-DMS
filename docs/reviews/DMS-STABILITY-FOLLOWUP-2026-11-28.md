# DMS — Stability follow-up 27–28/11/2026

Branch `fix/dms-ai-detection-overhaul`, base HEAD `2fd5dda2fb45ae4693574272cd78bf0406063d86`. Tiếp tục trên worktree dirty; không commit/push/reset. Báo cáo này bổ sung [cockpit restoration](DMS-FULL-COCKPIT-RESTORATION-REPORT.md), không biến automated PASS thành webcam accuracy.

## Những lỗi đã tái hiện và sửa

| Lỗi / bằng chứng trước sửa | Thay đổi | Bằng chứng sau sửa |
|---|---|---|
| App import đồng thời các trang lớn; entry JS trước khoảng 1.677,21 kB | `App.jsx` tải theo route bằng React.lazy. `routing/RoutePage.jsx` có loading/error/reload; giữ DMS/admin guard bên ngoài trang lazy | Entry JS 247.793 bytes; production browser xác nhận login/unauthorized không tải cockpit, cockpit không tải các trang mô phỏng/thống kê không liên quan |
| URL không tồn tại render root rỗng, body không có nội dung | Trang 404 có liên kết quay về cockpit | Production browser xác nhận trang hiện, quay về vẫn cần auth, camera không tự mở; mobile không overflow |
| Video pause nhưng trong cửa sổ đo 800ms vẫn có 6 phone sends và 48 Hands sends; phone box/21 landmarks cũ còn hiện. Fixture khác xác nhận media clock tăng dù presented-frame counter không đổi vẫn bị xử lý lần hai | `faceTracking.js::createVideoFrameGate` ưu tiên `getVideoPlaybackQuality().totalVideoFrames`, fallback media time khi không hỗ trợ/chưa có counter; bind video/source/resolution/context. Gate riêng tại Hands capture xử lý frame boundary qua thời gian await FaceMesh. Phone sender dùng cùng helper; epoch chặn callback từ pump trước | Cùng pause probe sau sửa: 0 phone sends, 0 Hands sends, 0 boxes/0 hand points. Counter/fallback/cross-await cases PASS. Resume có kết quả mới, dùng lại cùng camera. Điện thoại đứng yên trong video đang chạy vẫn hợp lệ |
| Resize xóa canvas gaze nhưng `data-valid=true` còn giữ | `GazeDirectionOverlay.jsx` không reset buffer nếu kích thước không đổi; khi resize thật xóa validity và yêu cầu lượt vẽ mới | Browser xác nhận `valid=false` khi pixel bị xóa và arrow có pixel hợp lệ trở lại sau resize |
| `captureFreshFrames` chấp nhận 3 mẫu với timestamp tương lai +10s | Kiểm tra timestamp finite, không nằm tương lai, video đang chạy và chính video/stream ban đầu | Unit cases: future/NaN/Inf, paused/ended/invalid currentTime và thay video element đều bị từ chối; không gọi encode khi evidence sai. Đây là freshness phía client, không phải PAD/liveness |
| Offline evaluator gộp hai đoạn false-positive cách nhau bởi mất dữ liệu; duplicate sample index vẫn được tính | `Evaluate-DmsAcceptance.py` kiểm indices/time/prediction/annotation; tách annotated windows và false runs khi thiếu mẫu hoặc gap >1.500ms | 6 regression cases PASS; không cộng khoảng mất dữ liệu vào exposure, không tự promote model, precision/recall không đủ mẫu trả null |

Không thay thresholds eye/yawn/phone, weights, preprocessing hoặc quyền owner để đạt các kết quả này. Gaze-to-phone chưa có independently evaluated target adapter nên vẫn UNKNOWN; phone visible/nhìn xuống không đủ tạo cảnh báo điện thoại.

## Kiểm thử

| Kiểm tra | Kết quả đã ghi | Phạm vi |
|---|---|---|
| Backend Python3.11.9 | 190 PASS / 1 SKIP, 191 total, exit0 | Full unittest; thêm 6 evaluator regressions. DB/Telegram business calls mock |
| Frontend Node | 214 PASS, exit0 | Thêm 7 frame/pump cases, 3 capture cases; các test cũ giữ PASS |
| Lint | 0 errors / 2 warnings, exit0 | Hai hook warnings cũ ở `User/khanhku.jsx`, `User/vippoint.jsx` |
| Build `VITE_API_BASE=/` | PASS | Entry 247.793 bytes; Three.js chunk khoảng516kB vẫn có warning. Không phải tổng payload hoặc tốc độ camera |
| Full cockpit browser | 93 PASS, 0 page errors / 0 invalid WebGL operations, gồm lượt cuối sau frame-counter/capture fixes | Chrome fake camera; API/Socket.IO/graphs/tiles/GPS mock, WebGL/audio/Leaflet UI thật. Log/JSON `cockpit-count-final` |
| Production routes | 19 PASS, 0 page errors | Auth pending/missing/authorized, chunks, 404/full-height recovery, intentional chunk failure/reload. API mock, không camera thật. Log/JSON `routes-count-final` |
| Real MediaPipe graph probe | 10 PASS; 13 CDN responses HTTP200, 0 failed requests, 0 page errors | Graph/WASM/WebGL thật trên fake pattern640x480; không face/hand accuracy. Lượt cuối19,0 callbacks/s khi chạy đồng thời QA, không benchmark DMS người thật hoặc phép so sánh performance với lượt trước. Log/JSON `graphs-count-final` |
| DB/preflight | PASS sau bật dịch vụ MySQL hiện có | Read-only SELECT1; không schema/config/biometric/event changes |
| Startup/lifecycle | 19 runtime checks + 5 Python-selector checks PASS; negative preflight PASS; 2 actual start/health/stop cycles PASS | `Get-DmsProcessIdentity` phân biệt metadata tạm chưa đọc được với mismatch. Chỉ chờ metadata có giới hạn; không cấp readiness/ownership khi chưa đủ. Wrong path/recycled PID vẫn bị từ chối |
| Protected assets | 46/46 hashes không đổi khi kiểm tra | `.env`, models, ADAS và các auth modules được bảo vệ |
| Webcam, loa nghe được, GPS/map internet, enrollment/Telegram/history writes thật | NOT VERIFIED | Không có thử thật thay cho mock; chưa independent angular/phone/gesture accuracy |

Lượt backend chạy với environment ép `DMS_DISABLE_EXTERNAL_INTEGRATIONS=1` từng FAIL hai test Telegram giả vì fixture cần thử nhánh integrations enabled. Chạy lại environment chuẩn, `urlopen`/Thread vẫn mock theo test: 190 PASS/1 SKIP. Không sửa assertions hoặc bật Telegram thật để làm test PASS. Build log có lần wrapper PowerShell lỗi vì native stderr, và wrapper Python lỗi console encoding sau build exit0; đã chạy lại log runner UTF-8 và xác nhận exit thực tế.

Đã gặp một lần startup frontend báo mismatch generic trước cập nhật diagnostic; probe node độc lập6/6 lần đọc identity PASS, lần start kế tiếp cũng PASS. **Chưa xác định được nguyên nhân OS cụ thể của lần đầu**; không ghi rằng đã chứng minh là lỗi path hoặc metadata thiếu. Bổ sung reason codes và nhánh chờ metadata được kiểm bằng fixture, sau đó hai lifecycle cycles thật PASS. Stop vẫn chỉ thao tác process đã qua cùng các kiểm tra sở hữu. Snapshot và log lần thất bại được giữ nguyên.

**Runtime bàn giao:** frontend `https://127.0.0.1:5173/test3` và backend `http://127.0.0.1:8000/health` HTTP200, `database_available=true`; anonymous `/api/auth/me` HTTP401. App dùng `-NoExternalIntegrations`, Telegram không polling/gửi tin trong tiến trình. Checkpoint L2CS `-CheckOnly` PASS, không tải/infer lại. Browser và Vite QA5178/5179 được đóng riêng bằng ownership checks; app/MySQL giữ chạy. Reload trang để dùng source cuối.

## Bảo toàn và rollback

- Snapshot trước thay đổi: `.runtime/dms-followup-stability/before/`; startup có snapshot riêng `startup-before/`. Log/probe/JSON chỉ ở ignored `.runtime/dms-followup-stability/`; screenshots ở ignored `output/playwright/dms-completion/`.
- Rollback bằng diff từng file với snapshot, giữ các thay đổi có trước. Không restore toàn worktree hoặc xóa `.git`/models/database.
- Không cài package/skill, train/promote checkpoint, sửa `.env`/ADAS/auth guards, gửi Telegram, enroll/replace hoặc ghi event thật. Browser chỉ tải runtime graph assets pin hiện hữu từ CDN.
- Error boundary yêu cầu reload do React.lazy giữ rejected import; không tự reload vòng lặp. Reload vẫn đi qua server session validation, không xóa token để che lỗi tải.

## Điều kiện còn thiếu để gọi là hoàn thiện thực tế

1. Webcam acceptance trên máy demo: nhắm/lim dim/ngáp, đầu-mắt khác hướng, mirror, 0/1/2 tay, ánh sáng/kính, camera reconnect và audio thật.
2. Dữ liệu độc lập có nhãn cho phone false positives, gesture false actions và gaze angular error; chưa có cơ sở kết luận train lại hay accuracy 100%.
3. Target association cần ground truth/calibration và đánh giá precision/false warnings trước khi bật `GAZE_AT_PHONE_CONFIRMED`.
4. Người dùng chủ động kiểm Telegram approval/enrollment/replace/history trên DB demo, không dùng fake browser làm bằng chứng live.
5. Đo full-pipeline latency median/p95, CPU/RAM, FPS với các module cùng bật. Chia bundle chỉ xác minh giảm entry JS, không chứng minh FPS/latency trên webcam.

## HANDOFF TO CHATGPT — NEXT DEVELOPMENT SESSION

- Kiến trúc: một camera browser, chung FaceMesh/Hands frame pump có frame gate; attention REST, phone Socket.IO, gaze crop REST một in-flight; app pages lazy và giữ auth guard; head/overlays đọc refs.
- Source liên quan: `src/{App.jsx,routing/RoutePage.jsx,routing/RoutePage.css}`, `src/dms/{faceTracking.js,GazeDirectionOverlay.jsx}`, `src/cockpit/capture.js`, `src/testdata/thucmuctest.jsx`, `scripts/Evaluate-DmsAcceptance.py`.
- Startup: `scripts/DmsRuntime.ps1::{Get-DmsProcessIdentity,Get-DmsOwnedProcess,Wait-DmsReady}`, `scripts/tests/Test-DmsRuntime.ps1`; retain PID/start-time/executable checks, timeout khi identity chưa đọc được.
- Tests mới/mở rộng: `tests/{faceTracking,driverFlow}.test.js`, `tests/e2e/{routeLoading,cockpit.completion}.smoke.js`, `backend/tests/test_acceptance_evaluation.py`.
- Không gọi dự án 100% hoàn tất hoặc không có lỗi chỉ từ automated PASS. L2CS target qualification, webcam accuracy và live external integrations vẫn cần bằng chứng riêng.

### Lệnh kiểm tra

```powershell
Set-Location D:\mirofish\dms-master-v3
$dmsPython='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly -NoExternalIntegrations -PythonPath $dmsPython
# Khởi động sau khi MySQL/preflight sẵn sàng:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -PythonPath $dmsPython
```

Mở `https://127.0.0.1:5173/test3`, reload source mới, đăng nhập tài khoản hiện hữu. Telegram tắt trong tiến trình `-NoExternalIntegrations`; chỉ restart không có switch này khi chủ động kiểm tích hợp thật.
