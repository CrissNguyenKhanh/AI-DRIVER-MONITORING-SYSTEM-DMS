# Chạy dự án DMS trên Windows

Checkpoint mới nhất28/11: [stability follow-up](reviews/DMS-STABILITY-FOLLOWUP-2026-11-28.md). Cockpit/route recovery, frame freshness và startup diagnostics đã kiểm regression; không cần đổi `.env` hoặc cài package cho lượt này. Hai lifecycle cycles và DB SELECT1 đã PASS. Dùng `-NoExternalIntegrations` khi kiểm local để Telegram không polling/gửi tin trong tiến trình. Chỉ bật tích hợp thật khi chủ động kiểm luồng đó. Nếu startup báo identity reason code, giữ log; không tắt PID guards hoặc kill hàng loạt Python/Node.

Follow-up27/11: launcher đã xử lý PATH venv có cả `/` và `\`; không cần đổi cách activate hoặc sửa `.env`. Nếu gặp dòng “exited during startup” trong log cũ dù process còn sống, xem [startup path fix](reviews/DMS-V6.3-STARTUP-PATH-FIX.md). Đã kiểm chứng start/stop hai lần với chính activated/PATH Python3.11.9.

Checkpoint hiện tại: [DMS V6.3](reviews/DMS-V6.3-FINAL-STABILIZATION.md). Ngày 26/11/2026, MySQL read-only và hai chu kỳ start/stop đã PASS trên máy này; webcam, âm thanh nghe được và tích hợp ghi DB/Telegram thật chưa xác minh. XAMPP đã có MySQL chạy sẵn; không cần cài DB khác hoặc sửa `.env` để lặp lại kiểm tra.

Cập nhật: 2026-11-20. Tài liệu này là runbook chuẩn cho repository hiện tại. DMS chính,
Medical API legacy và Integrated Cockpit là ba bề mặt khác nhau; không cần bật Medical API
để chạy DMS.

## 1. Runtime đã kiểm chứng

| Thành phần | Chuẩn repository | Môi trường audit đã chạy |
|---|---|---|
| Python | `3.11.9` trong `backend/.python-version`; mã hỗ trợ 3.10+ | Python 3.10.11 |
| Node.js | nên dùng Node 22 LTS | Node 22.16.0 |
| npm | theo Node/lockfile | npm 10.9.2 |
| Database DMS | MySQL/MariaDB hoặc PostgreSQL | MySQL, health probe PASS |
| Frontend | React 19 + Vite/Rolldown | HTTPS dev server cổng 5173 |

Không dùng Python global cho môi trường lâu dài. Audit phát hiện Python global có package ngoài
dự án xung đột với nhau; virtualenv tách biệt tránh biến các lỗi đó thành lỗi DMS.

## 2. Chuẩn bị source và dependencies

Mở PowerShell tại root repository:

```powershell
cd D:\mirofish\dms-master-v3

py -3.11 -m venv DiQuaMuaHaa\backend\.venv
DiQuaMuaHaa\backend\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r DiQuaMuaHaa\backend\requirements.txt

# Tùy chọn: phone detector ONNX local.
python -m pip install -r DiQuaMuaHaa\backend\requirements-phone.txt

npm --prefix DiQuaMuaHaa\frontend\demothuattoanpro ci
```

`requirements-phone.txt` không bắt buộc khi `DISABLE_PHONE_YOLO=1`. Không cần cài
Ultralytics/PyTorch để dùng artifact `phone_yolo.onnx`. File `.pt` chỉ được phép load khi bật
chính sách trust và cấu hình SHA-256 đúng.

`Start-DmsDevelopment.ps1` ưu tiên `DiQuaMuaHaa/backend/.venv/Scripts/python.exe` nếu có.

Launcher in rõ Python interpreter được chọn; có thể truyền `-PythonPath` để chọn chính xác. Thứ tự: `-PythonPath` → backend `.venv` → `python` từ PATH/venv đang activate. Không tự chuyển Python để né dependency thiếu. Ví dụ môi trường người dùng hiện có:

```powershell
$dmsPython='D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython -CheckOnly
```

Nếu báo thiếu `dotenv`, cài dependency khai báo trong đúng interpreter, không dùng `pip` của Python khác: `& $dmsPython -m pip install "python-dotenv>=1.0,<2"`. Venv3.11.9 này đã được bổ sung python-dotenv1.2.4 và safetensors0.8.0 trong lượt sửa startup; không cần cài lại. Xem [startup repair](reviews/DMS-V6.3-STARTUP-REPAIR.md).
Khi phone detection được bật, preflight cũng kiểm tra `cv2` và `onnxruntime` thay vì để UI
âm thầm hiển thị `NO` khi detector không chạy.

## 3. Cấu hình môi trường

```powershell
if (-not (Test-Path DiQuaMuaHaa\backend\.env)) {
  Copy-Item DiQuaMuaHaa\backend\.env.example DiQuaMuaHaa\backend\.env
}
if (-not (Test-Path DiQuaMuaHaa\frontend\demothuattoanpro\.env.local)) {
  Copy-Item DiQuaMuaHaa\frontend\demothuattoanpro\.env.example DiQuaMuaHaa\frontend\demothuattoanpro\.env.local
}
```

Điền `backend/.env` cục bộ; file này đã được ignore. Không commit token, mật khẩu, bootstrap
secret hay database URL. Script `Start-DmsDevelopment.ps1` đọc `.env` mà không in giá trị.
Từ V6.3, `python app.py` cũng tự đọc `.env` nằm cạnh entrypoint qua `python-dotenv`, ưu tiên biến đã có trong environment tiến trình (`override=False`). Launcher đọc cấu hình cục bộ trước khi chạy; không in giá trị secrets.

Ví dụ MySQL local tối thiểu:

```dotenv
DB_BACKEND=mysql
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_DATABASE=diquamuaha
DMS_ADMIN_BOOTSTRAP_SECRET=<secret-dài-ngẫu-nhiên>
CORS_ALLOWED_ORIGINS=https://127.0.0.1:5173,https://localhost:5173
FRONTEND_URL=https://127.0.0.1:5173
```

PostgreSQL dùng `DB_BACKEND=postgres` và bắt buộc có `DATABASE_URL`. Telegram chỉ hoạt động
khi có cả `TELEGRAM_BOT_TOKEN` và `TELEGRAM_WEBHOOK_SECRET`. Script development tự dùng
`TELEGRAM_UPDATE_MODE=polling` nếu có bot token, nên local/XAMPP không cần ngrok. Polling chỉ
dùng cho một process backend; nếu bot đang có webhook HTTPS thì poller sẽ không khởi động.
Môi trường hosted dùng `TELEGRAM_UPDATE_MODE=webhook` và phải cấu hình webhook HTTPS đúng.

Frontend development nên để `VITE_API_BASE=` và `VITE_MEDICAL_API_BASE=`: Vite proxy DMS
qua `/api`, `/health`, `/socket.io`, và Medical qua `/api-medical`. Production bắt buộc
`VITE_API_BASE` là HTTPS origin hoặc `/` khi reverse proxy same-origin đã được cấu hình.

## 4. Database và migration

Tạo database rỗng bằng tài khoản chỉ có quyền trên database development:

```sql
CREATE DATABASE diquamuaha CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

DMS tạo các bảng base auth/identity/session theo nhu cầu. Hai migration bảo mật được version hóa
tại `backend/migrations/{mysql,postgres}` và phải chạy `V001` trước `V002`. Chỉ chạy trên database
đã backup và đã xác nhận đúng đích:

```powershell
cd DiQuaMuaHaa\backend

# MySQL/MariaDB development
Get-Content -Raw migrations\mysql\V001__verification_grants.up.sql |
  mysql -h 127.0.0.1 -u root -p diquamuaha
Get-Content -Raw migrations\mysql\V002__biometric_enrollment_privacy.up.sql |
  mysql -h 127.0.0.1 -u root -p diquamuaha

# PostgreSQL development
psql $env:DATABASE_URL -f migrations/postgres/V001__verification_grants.up.sql
psql $env:DATABASE_URL -f migrations/postgres/V002__biometric_enrollment_privacy.up.sql
```

Không tự động chạy file `.down.sql`. Rollback có thể xóa audit/grant data và cần phê duyệt riêng.

## 5. Model/runtime assets

| Artifact | Trạng thái trong Git | Runtime |
|---|---|---|
| `landmark_model.pkl` | có | landmark classifier, lazy-load |
| `hand_model.pkl` | có | hand classifier, lazy-load |
| `phone_yolo.onnx` | có | phone detection nếu cài ONNX Runtime |
| `smoking_model.pkl` + `smoking_model.json` | không dùng | landmark-only tạo false positive; runtime fail-closed đến khi có model ảnh đã kiểm chứng |
| `road_yolo.pt` | không có | ADAS object detector `UNAVAILABLE`; lane OpenCV vẫn chạy |
| Medical `simple_image_model.pkl` + `class_names.pkl` | không có | Medical image inference trả 503 fail-closed |

`.pkl` có khả năng thực thi mã khi deserialize. Chỉ dùng artifact đã review/tin cậy. Không đổi tên
model, CSV dataset hay migration để “dọn repo”.

Smoking không thể suy ra đáng tin cậy từ 478 điểm FaceMesh vì chúng không chứa pixel của điếu
thuốc hoặc khói. Không bật lại `DISABLE_SMOKING_DETECT=0` cho artifact landmark; cần train và
đánh giá một detector ảnh trên mouth/hand ROI với tập test tách theo người và phiên quay.

Không chạy script train thẳng vào tên artifact runtime. Landmark training mặc định tạo
`landmark_model.candidate.pkl`, yêu cầu đủ `safe/drowsy/yawning` và manifest subject/session.
Phone training mặc định tạo `phone_yolo.candidate.pt`, yêu cầu train/val/test cùng provenance,
license và subject/session manifest. Chỉ promote sau benchmark độc lập.

## 6. Khởi động khuyến nghị

Mở `/test3` sau khi start, đăng nhập tài khoản hợp lệ rồi bật camera. HAND GESTURE CONTROL và GAZE TRACKING thu gọn mặc định; mở panel để bật/tắt. Hand control và L2CS mặc định tắt; gaze warm-up trước rồi lấy crop mới. Gate750ms giữ nguyên; fps chọn là giới hạn tối đa. Target phone vẫn UNKNOWN nếu chưa có predictor được đánh giá độc lập.

Nút **Bật / thử âm thanh** cần thao tác người dùng; AudioContext RUNNING chưa chứng minh loa thật đã phát. **DEMO VALIDATION** ghi scalar trong RAM khi chủ động Start và xuất JSON cục bộ khi bấm Export; không xuất ảnh/landmarks/identity. Làm theo [webcam acceptance](reviews/DMS-V6.3-WEBCAM-ACCEPTANCE.md) khi ngồi yên.

Từ root repository:

```powershell
# Chỉ kiểm tra phiên bản, package, config và model path; không start/migrate/install.
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -CheckOnly

# Khởi động cách ly Telegram để kiểm tra local; không sửa .env.
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -NoExternalIntegrations

# DMS backend + frontend.
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1

# Thêm Medical API legacy nếu đã cấu hình MEDICAL_DATABASE_URL + JWT_SECRET_KEY.
powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -IncludeMedical
```

Các process chạy ẩn, log và PID ở `.runtime/` (đã ignore):

Launcher đợi backend health có DB available trước khi start frontend. PID cũ tự archive; không cần xóa thủ công. Port8000/5173 đã có process khác thì báo lỗi và giữ nguyên process đó. Stop xác minh PID/start-time/executable; chạy `scripts/Stop-DmsDevelopment.ps1` trước khi restart. `-NoExternalIntegrations` chặn Telegram trong process backend, không thay cấu hình lưu trên đĩa.

- Frontend: `https://127.0.0.1:5173`
- DMS backend: `http://127.0.0.1:8000`
- Medical API tùy chọn: `http://127.0.0.1:5000`
- Health DMS: `http://127.0.0.1:8000/health`
- DB probe: `http://127.0.0.1:8000/api/ping-db`

Chứng chỉ Vite development là self-signed; trình duyệt có thể yêu cầu xác nhận lần đầu.

### Chạy thủ công

```powershell
# Terminal 1, sau khi đã set biến môi trường hoặc activate/import cấu hình riêng.
cd DiQuaMuaHaa\backend
python -B app.py

# Terminal 2, tùy chọn.
cd DiQuaMuaHaa\backend
python -B len.py

# Terminal 3.
cd DiQuaMuaHaa\frontend\demothuattoanpro
npm run dev -- --host 127.0.0.1
```

Trên Windows, DMS dùng Flask-Socket.IO `threading`; Linux/Render dùng Eventlet worker.

## 7. URL và luồng đăng nhập

| URL frontend | Chức năng |
|---|---|
| `/` | landing/register form ngoài DMS |
| `/dms/admin/enrollment` | admin tạo one-time Enrollment Code |
| `/test3` | DMS cockpit/webcam chính, protected |
| `/test4` | hand detection, protected |
| `/test5` | face enrollment/verify, protected |
| `/adas-simulation` | ADAS video-frame visualization, protected |
| `/demo/road-driving` | Integrated Cockpit S01–S20/live bridge/road-video |
| `/login`, `/admin`, `/spam`, `/test1`, `/test2` | Medical legacy surfaces |

Enrollment chuẩn:

1. Admin vào `/dms/admin/enrollment`, nhập `DMS_ADMIN_BOOTSTRAP_SECRET` và lấy admin session
   chỉ nằm trong memory của tab.
2. Admin cấp one-time code cho đúng Driver ID và chuyển code qua kênh tin cậy.
3. Driver vào `/test3`, `/test4`, `/test5` hoặc `/adas-simulation`; protected route gọi
   `/api/auth/me`. Nếu chưa có phiên, driver nhập Driver ID + code.
4. Face enrollment là bước riêng: cần challenge/grant server-approved. `REGISTERED` không đồng
   nghĩa `VERIFIED`.
5. Muốn bind owner Telegram, tạo bind code và nhắn `/bind <code>` cho bot.
6. Bắt đầu driving session cần challenge/grant đúng driver, auth session và purpose; grant chỉ
   dùng một lần.

Không đưa admin secret, bearer token, enrollment code hoặc Telegram token vào URL/Vite variable.

## 8. Tắt dịch vụ

```powershell
powershell -ExecutionPolicy Bypass -File scripts\Stop-DmsDevelopment.ps1
```

Script chỉ dừng PID do start script ghi lại và kiểm tra start time để tránh PID reuse. Nếu chạy
thủ công, dùng `Ctrl+C` trong từng terminal.

## 9. Verification commands

```powershell
cd DiQuaMuaHaa\frontend\demothuattoanpro
node --test tests/*.test.js
npm run lint
$env:VITE_API_BASE='/'; npm run build

cd ..\..\backend
python -B -m unittest discover -s tests -v
python -B -c "import app; print(app.socketio.async_mode)"
```

## 10. Troubleshooting

- `401 /api/auth/me`: bình thường khi chưa enrollment/không có bearer; không phải health failure.
- `/health` trả `503 degraded`: database chưa chạy/sai `DB_BACKEND` hoặc credential. Xem
  `database.available`, không coi model lazy `loaded:false` lúc startup là model hỏng.
- `model_unavailable`: kiểm tra đúng artifact, optional requirements và các cờ disable; không
  thay bằng kết quả “safe” giả.
- `DATABASE_URL is required`: đang chọn PostgreSQL nhưng chưa cấu hình URL.
- Vite HTTPS/cert: mở URL bằng browser và trust cert development; production phải dùng cert thật.
- Camera: chỉ hoạt động trên secure context và sau user gesture; kiểm tra Windows Privacy > Camera.
- Port 5173/8000/5000 bận: tắt instance cũ bằng stop script hoặc đổi cấu hình có chủ đích.
- `pip check` báo package ngoài DMS: tạo virtualenv mới, chỉ cài hai requirements của backend.
- Telegram không callback: kiểm tra webhook HTTPS, header secret, bot token và binding owner.
- Frontend build yêu cầu `VITE_API_BASE`: đặt HTTPS origin hoặc `/`; không dùng HTTP cho production.

## 11. Giới hạn xác minh hiện tại

Audit đã smoke-test process và HTTP shell, nhưng chưa chạy browser E2E, webcam thật, audio,
MediaRecorder, Telegram thật hoặc database production. Xem `PROJECT_STATUS.md` và
`SYSTEM_RUNTIME_FLOW.md` trước khi đưa ra claim production/safety.
