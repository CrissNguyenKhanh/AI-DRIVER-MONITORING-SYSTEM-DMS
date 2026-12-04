# DMS V6.3 — Sửa startup trên venv Python3.11.9

Ngày26/11/2026, branch `fix/dms-ai-detection-overhaul`. Giữ worktree dirty, không commit/push/reset.

## Lỗi và nguyên nhân đã xác nhận

Người dùng activate `D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv`, dùng Python3.11.9. Launcher không có backend-local venv nên dùng interpreter này từ PATH. `.runtime/dms-backend.err.log` xác nhận `app.py` import `dotenv` thất bại: `ModuleNotFoundError: No module named 'dotenv'`. DB read-only đã PASS; lỗi không phải credentials/MySQL.

V6.3 thêm `python-dotenv` vào entrypoint và requirements nhưng preflight chưa kiểm tra package này. Kiểm thử trước trên Python3.10.11 đã có package không bao phủ venv người dùng. Đây là thiếu sót preflight, không phải bằng chứng Python3.11 không tương thích.

## Đã sửa

- Thêm kiểm tra `dotenv` trước khi in Preflight passed hoặc start backend. Khi thiếu, dừng sớm và in lệnh cài với đúng interpreter, không in secrets.
- `Resolve-DmsPython` và `-PythonPath`: explicit path → backend-local venv → activated/PATH Python. In rõ executable; path explicit không tồn tại thì lỗi, không âm thầm đổi Python.
- Cài đúng venv người dùng **python-dotenv1.2.4** và **safetensors0.8.0** theo requirements hiện hữu. Pip dùng PyPI chính thức, wheel-only/no-deps; không nâng torch/torchvision/package khác, không train hoặc tải checkpoint. Venv hiện có torch2.14.0+cpu/torchvision0.29.0+cpu; CUDA false.
- Stop và startup-failure cleanup dùng Force/Confirmfalse **sau khi** xác minh PID/start-time/executable/service; không bỏ ownership gate hoặc kill theo tên chung. Giải quyết prompt Y/N mà người dùng gặp. Hành vi confirmation của Stop-Process tham chiếu [Microsoft Learn](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/stop-process).
- Snapshot source trước sửa tại `.runtime/dms-v6.3-startup-repair/before`; `.env`,31protected files, old models/ADAS/auth/identity giữ nguyên.

## Kiểm chứng mới

| Kiểm tra | Kết quả |
|---|---|
| Python3.11.9 backend full regression | **179PASS/1SKIP**,180total,exit0; mock/in-process, không DB writes/Telegram |
| Missing-dotenv fixture | **PASS**: child process giả lập dependency thiếu, exit1/actionable message; không Preflight passed/startup success; không uninstall package |
| Interpreter selection | **4PASS**: explicit/local/PATH priority và invalid explicit không fallback |
| PID/ownership/archive regression | **9PASS** giữ nguyên |
| Actual startup/health/stop/restart trên venv3.11.9 | **2cyclesPASS**,PowerShell NonInteractive; không cần Y/N, không còn listener sau stop; Telegram disabled, DB SELECT1 only |
| L2CS weights thật trên venv3.11.9 | Warm-up3402,57ms,12Flask routes tổng hợp PASS; median324,16ms/p95392,02ms,0/12 quá750ms,CPU4threads |
| Dependency imports | dotenv/safetensors/torch/torchvision PASS |
| Protected hashes | **31/31 không đổi** |

Gaze probe dùng auth mock/RGB crop tổng hợp, không TCP/webcam/accuracy. Không so tốc độ Python3.11 với3.10 như một benchmark kiểm soát vì khác thư viện và tải máy. Webcam/loa/approval/enrollment/history writes thật vẫn NOT VERIFIED; phone target giữ UNKNOWN.

Evidence private: `.runtime/dms-v6.3-startup-repair/{backend-py311-result.json,preflight-negative-result.json,lifecycle-result.json,gaze-warm-route-probe.json,preservation.json,pip.log}`. Regression có thể chạy lại qua `scripts/tests/{Test-DmsPythonSelection,Test-DmsPreflight,Test-DmsLifecycle}.ps1`; lifecycle không dừng ứng dụng người dùng đang chạy.

## Lệnh chạy

Runtime cuối lượt đã start thành công với explicit venv3.11.9, `-NoExternalIntegrations`: backend healthHTTP200/DBavailable, frontend `/test3`HTTP200. Giữ process chạy cho người dùng; Telegram tạm disabled trong process kiểm thử. Evidence `.runtime/dms-v6.3-startup-repair/live-ready.json` và `.runtime/dev-processes.json`; không start thêm một bản khi các port đang dùng.

```powershell
Set-Location D:\mirofish\dms-master-v3
$dmsPython='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython -CheckOnly
# Start khi chưa có ứng dụng chạy:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython
# Stop trước khi restart:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-DmsDevelopment.ps1
```

Trong venv hiện tại đã activate đúng, lệnh start cũ không có PythonPath vẫn dùng Python3.11.9. `-NoExternalIntegrations` dùng cho local tests để không gửi Telegram/nhận approval tự động; start bình thường theo config có thể bật polling. Không thay `.env` để sửa lỗi này.

Mở `https://127.0.0.1:5173/test3`; health `http://127.0.0.1:8000/health`. Nếu còn startup fail, đọc private error log trước; không cài lại toàn bộ dependencies hoặc tải model để đoán nguyên nhân.
