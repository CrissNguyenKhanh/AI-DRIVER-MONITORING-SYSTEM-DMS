# DMS V6.3 — Bổ sung kiểm chứng sau giải phóng ổ đĩa

Ngày26/11/2026, branch `fix/dms-ai-detection-overhaul`. Tiếp nối báo cáo [V6.3](DMS-V6.3-FINAL-STABILIZATION.md); không audit lại hoặc coi kết quả mock là webcam thật.

## Đã xác minh mới

Runtime cuối lượt: MySQL3306/backend8000/frontend5173 đang chạy để người dùng thử. Backend health DBavailable, frontend `/test3` HTTP200; launcher quản lý PID tại `.runtime/dev-processes.json`. Telegram bị tắt bởi process flag. Browser probe đã đóng, Vite test5179 đã dừng theo PID/start-time/cwd; không dừng MySQL hoặc ứng dụng chính. Lint mới0errors/5warnings,exit0;31/31protected hashes không đổi. Evidence thêm: `.runtime/dms-v6.3-continuation/{live-ready.json,lint.log,cleanup.json}`.

- ỔC đầu lượt còn3.999.735.808bytes trống, ổD khoảng11GB; Windows112 không còn chặn công cụ. Không xóa file người dùng/source/model/DB.
- `tests/e2e/cockpit.mediapipe.smoke.js`: **10checksPASS**,0pageerrors,0failedRequests. Dùng Chrome headless cách ly, xác minh cờ fake media qua CDP trước khi bật stream. Không được chạy probe với webcam vật lý.
- MediaPipe FaceMesh0.4.1633559619 và Hands0.4.1675469240 là graph thật, không mock constructors/onResults/WASM.13resource responsesHTTP200 từ URL pin hiện hữu: JS/binarypb/data/SIMD WASM và hand_landmark_lite.tflite. Đây là tải runtime assets bình thường của browser; không install package hoặc tải/thay checkpoint L2CS/old model files trong repo.
- Một camera giả640x480, không tự bật trước thao tác; real graph callbacks, no-face không vẽ điểm giả, không mở session/ghi enrollment; hand control mặc định OFF; OFF giải phóng stream.
- Một cửa sổ3s hiển thị Hands27,3results/s trên pattern không người. Không phải tốc độ khi tracking tay/mặt người hoặc toàn bộ DMS. Không có angular error/gesture accuracy/phone recall mới.
- API/auth/Socket.IO trong probe vẫn mock và chặn các route ngoài danh sách; **sessionStarts=0,identityWrites=0**. Không DB/Telegram thật trong browser probe.

Evidence private: `.runtime/dms-v6.3-continuation/{real-graph-browser.log,real-graph-result.json}`. Screenshot đã kiểm tra ở `output/playwright/dms-v6.3-mediapipe/real-graphs-fake-pattern.png`; artifacts ignored. Lần đầu CDP từ chối đọc command line vì thiếu enable-automation; đã thêm flag trong cấu hình test và chạy lại trước khi mở fake stream, không bỏ guard.

## Trạng thái kế thừa và phần còn thiếu

Backend179PASS/1SKIP, frontend189PASS, browser54mockchecks, lint0errors/5warnings, buildPASS và lifecycle2cycles là kết quả lượt V6.3 trước. Bổ sung10graphchecks chứng minh CDN/WASM khởi tạo/thực thi trên máy này, chưa chứng minh landmark tracking trên người thật.

Real webcam, loa thật, independent accuracy/ground truth, Telegram/enrollment/history writes vẫn **NOT VERIFIED**. Phone target adapter vẫn unqualified/UNKNOWN. Không train hoặc sửa threshold/model để tạo demo positive.

## Bước người dùng thực hiện

Mở `https://127.0.0.1:5173/test3`, đăng nhập tài khoản hiện có, bật camera. Chờ FaceMesh, quan sát điểm bám mặt; mở HAND/Gaze panels khi cần, gaze chờ Warm-up READY. Đi theo [manual acceptance](DMS-V6.3-WEBCAM-ACCEPTANCE.md), ngồi yên. Nút Bật/thử âm thanh cần click và nghe trực tiếp. DEMO VALIDATION chỉ ghi/xuất scalar khi người dùng chủ động chọn.

Ứng dụng chuẩn bị cho kiểm tra local dùng `-NoExternalIntegrations`: Telegram bị chặn trong process, không sửa `.env`. Khi muốn kiểm tra Telegram, người dùng dừng/start bình thường theo runbook và tự tạo approval trên DB demo có quyền.

```powershell
Set-Location D:\mirofish\dms-master-v3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -CheckOnly
# Chỉ start khi chưa có ứng dụng chạy:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations
# Dừng an toàn:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

Không thay `.env`, ADAS, auth/enrollment/grants, model cũ hoặc dữ liệu DB; không commit/push. Skills tái sử dụng: dms-safe-refactor, dms-regression và Playwright CLI có sẵn; không cài thêm skill.
