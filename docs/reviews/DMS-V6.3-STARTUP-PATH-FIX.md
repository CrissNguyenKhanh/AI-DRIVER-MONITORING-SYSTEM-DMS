# DMS V6.3 — Sửa báo thoát giả do đường dẫn venv

Ngày27/11/2026, branch `fix/dms-ai-detection-overhaul`. Follow-up sau [startup dependency repair](DMS-V6.3-STARTUP-REPAIR.md); không cài thêm package hoặc đổi Python trong lượt này.

## Nguyên nhân xác nhận trực tiếp

Người dùng chạy start bình thường trong venv3.11.9, preflight/DB PASS nhưng nhận `dms-backend exited during startup`. Error/output logs trống ở thời điểm kiểm tra đầu. Backend thực tế vẫn sống và giữ port8000.

PATH từ venv trả executable chứa cả `/` và `\`, ví dụ `.venv/Scripts\python.exe`, trong khi `Get-Process.Path` dùng backslash. `Get-DmsOwnedProcess` trước sửa so sánh chuỗi chưa chuẩn hóa: cùng PID/start-time/executable nhưng đường dẫn khác dấu phân cách bị trả null. `Wait-DmsReady` hiểu null là process đã thoát; catch cleanup cũng không nhận diện được backend do cùng lỗi. Đây là lỗi launcher, không phải MySQL/model/Python startup crash mới.

Read-only reproduction trên process thực: `process_alive=true`, `canonical_path_accepted=true`, `mixed_separator_path_accepted=false`. Hai process Python được xác minh là launcher/server DMS bằng exe,cwd,args,PID/start-time; đã lưu metadata private rồi dừng server còn sót, wrapper tự thoát. Không kill theo tên hàng loạt hoặc dừng process khác.

## Thay đổi

- `scripts/DmsRuntime.ps1::ConvertTo-DmsExecutablePath`: chuẩn hóa separators và full path Windows.
- `Resolve-DmsPython`: mọi nhánh explicit/backend-local/PATH trả canonical path. PATH vẫn chọn interpreter đầu tiên, không chuyển sang Python global để né lỗi.
- `Get-DmsOwnedProcess`: so canonical paths, ordinal ignore-case phù hợp Windows. Vẫn bắt buộc PID/start-time/process-name và executable đúng; executable khác hoặc PID tái sử dụng vẫn bị từ chối.
- `Wait-DmsReady`: phân biệt process thật sự không còn với process còn sống nhưng không xác minh được ownership, tránh thông báo thoát giả.
- Regression bổ sung trong `scripts/tests/Test-DmsRuntime.ps1` và `Test-DmsPythonSelection.ps1`.

Snapshot source/docs trước sửa tại `.runtime/dms-v6.3-path-repair/before`. Không sửa `.env`, model/ADAS/auth/identity hoặc database.

## Kiểm chứng lượt này

| Kiểm tra | Kết quả |
|---|---|
| Runtime identity/archive unit | **12PASS**, gồm mixed separators/dot segments/case, executable mismatch, reused PID và diagnostic identity/exit |
| Python selection | **5PASS**, gồm PATH mixed separators được canonical hóa |
| Missing-dotenv preflight negative | **PASS**, dependency absence vẫn bị chặn trước start |
| Actual activated/PATH start/health/stop/restart | **2cyclesPASS**, Python3.11.9, không truyền PythonPath; nguồn Get-Command thật có mixed separators; backendDBhealth và frontend listener PASS, không listener sót sau stop |

Test actual dùng `-NoExternalIntegrations`, chỉ SELECT1/health, không gửi Telegram hoặc DB writes. Các tests Python179PASS/1SKIP/frontend189PASS và gaze12probe của lượt trước là kết quả lịch sử; lượt này chỉ đổi launcher/PS nên không nhận đã chạy lại toàn bộ AI/UI regression. Webcam/accuracy/live enrollment/history vẫn NOT VERIFIED.

Evidence private: `.runtime/dms-v6.3-path-repair/{orphans-before.json,orphan-cleanup.json,activated-lifecycle.log,activated-lifecycle.json}`. Không công khai credentials/biometric/log auth. Chỉ các process thử được dừng; MySQL của người dùng giữ nguyên.

## Chạy tiếp

Sau kiểm thử, ứng dụng đã dừng để người dùng chạy bình thường theo cấu hình Telegram hiện hữu. Trong terminal đã activate venv của người dùng:

```powershell
Set-Location D:\mirofish\dms-master-v3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1
```

Mở `https://127.0.0.1:5173/test3`. Không cần cài lại dependency hoặc sửa `.env`. Nếu cần khóa interpreter rõ ràng, vẫn hỗ trợ `-PythonPath` trỏ đến venv3.11.9 đã có.

Không xóa PID bằng tay; startup/stop dùng metadata đã chuẩn hóa. Khi debug một crash mới phải đọc error log và phân biệt process-exit/identity-mismatch, không chỉ dựa vào dòng Preflight passed.
