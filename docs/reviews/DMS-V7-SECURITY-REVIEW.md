# DMS V7 — Security review có giới hạn

28/11/2026. Scope: seams V7, auth/ownership/report GET, gaze/model boundary, browser exports và npm dependency graph. Không penetration test, không đánh giá toàn bộ app y tế/ADAS, không xem secrets, không kiểm chứng deployment/public Internet. Chưa phát hiện exploit critical qua phạm vi kiểm tra này; điều đó không chứng minh không có lỗ hổng.

## Đã sửa và kiểm thử

| ID | Mức / finding | Thay đổi / evidence |
|---|---|---|
| SEC-01 | Dependency advisories: production5 (4high/1moderate), sau đó dev15 | Cập nhật có giới hạn trong semver hiện hữu, đã đọc dry-run, `--ignore-scripts`, không `--force`. Router7.10.0→7.18.7; Socket.IO client4.8.3→4.8.4, engine client6.6.4→6.6.8, parser4.2.5→4.2.7, ws8.18.3→8.21.3; vá toolchain và picomatch4.0.7. **npm audit full cuối0 advisory**, ngày kiểm tra này. Đây không phải chứng minh không có vulnerability chưa được registry biết. Bản sao package files trước sửa trong private runtime |
| SEC-02 | GET report/auth validation từng có thể khởi tạo schema | `api.py:296` `_authenticate_request` dùng ensure_schema=False; `:4389`/`:4465` report chỉ SELECT. TestV7 đi qua auth thật với DB mock, cấm DDL/commit; cross-driver list/detail403. Schema issuance/session-start giữ đường riêng |
| SEC-03 | Report export dễ rò nhãn tự do/identity hoặc suy số0 sai | `sessionReport.js::normalizeSession/sessionsCsv/csvCell` whitelist counters/times/session-number; loại driver ID/free labels/ảnh, formula escaping; invalid dates/null counts không tạo số liệu. Browser tải CSV thật trên fixture; thời gian/sự kiện vẫn nhạy cảm, không gọi export là anonymized |

## Medium — cần hardening trước triển khai public

**SEC-04 — Bearer trong localStorage.** `src/utils/authApi.js:1–48` giữ token và driver key trong storage; JS chạy cùng origin có thể đọc nếu có XSS/supply-chain compromise. Chưa chứng minh XSS cụ thể trong scope này. `api.py:162` TTL mặc định168h, chưa đánh giá setting thực tế vì không đọc/in secrets. Không đổi auth scheme trong V7 để tránh phá enrollment/session contracts. Bước sau: reviewed short-lived token/refresh hoặc HttpOnly-cookie + CSRF migration, revoke/rotation/compatibility tests. UI privacy công bố legacy storage và logout revocation.

**SEC-05 — CDN graph trust và CSP.** `src/testdata/thucmuctest.jsx:1865` loadScript và `:1894`/`:1962` graph scripts từ bases pin; dynamic scripts không có integrity. `vite.config.js` không khai báo production CSP; reverse proxy/headers ngoài repository chưa kiểm tra. CDN compromise có thể đưa JS cùng origin vào trang có camera/token. Bước sau: reviewed/license-compliant local asset packaging hoặc integrity đầy đủ cho loader/WASM chain; CSP report-only→enforce sau compatibility tests. Không bật policy cứng chưa test khiến camera/WASM hỏng.

**SEC-06 — Retention/data rights chưa hoàn chỉnh.** `src/cockpit/V7Workspace.jsx::PrivacyWorkspace` chỉ chuẩn bị checklist yêu cầu, không gửi/xóa server data. Retention, DB encryption-at-rest, operator access và audit operational chưa được xác minh. Study scalar có opt-in/bounds/clear RAM; downloaded files do người dùng quản lý. Cần owner-approved retention/export/deletion workflow trên DB demo + legal review theo thị trường trước production. Không ghi chữ “đã xóa” khi mới chuẩn bị yêu cầu.

## Defense-in-depth / chưa đánh giá đầy đủ

- Auth-required inference/grants/owner separation và Socket.IO session validation giữ nguyên, regression PASS. `data/security.py::cors_origins` explicit origins/no wildcard; không coi CORS là cơ chế auth. Không thêm cookie auth nên chưa tạo CSRF token flow mới; migration cookie tương lai phải có CSRF review.
- `data/gaze/service.py:30` bounded JPEG/PNG32–512, hash-pinned safetensors/strict load, eval/inference_mode; `:184` nonblocking inference lock + rate_limited guard. Không remote pickle/code mới. Pickle hand cũ chỉ load local trusted protected artifact; version mismatch vẫn cần evaluation, không load file người dùng đưa.
- Không thấy app-level auth/entry rate limiter trong routes đã xem; challenge expiry/one-use không thay thế brute-force quotas. Độ phơi nhiễm/public proxy rate limits **NOT VERIFIED**; thiết kế quota/lockout/backoff trước public deployment, không khẳng định exploit từ sự thiếu cấu hình local.
- App payload global25MiB; gaze crop có giới hạn riêng. Không có upload mới trong V7; legacy upload ngoài scope chưa pen-test.
- Npm audit đã chạy cả prod/dev; Python vulnerability scanner `pip_audit` không có trong venv, **NOT TESTED**, không cài thêm. Không suy “toàn bộ dependency an toàn” từ npm0.
- Enrollment/PAD/identity FAR/FRR chưa benchmark. Fallback approval cấp quyền app, không được gắn nhãn biometric verification đã đạt chuẩn.

## Verification / handoff

Backend199PASS/1SKIP,frontend229PASS; auth/ownership/malformed input tests, exports/modes/revocation ordering E2E. Live DB chỉ read-only preflight/health, không business writes hoặc Telegram. Private logs/backups/browser artifacts ignored; protected46/46 giữ nguyên gồm secrets/models/ADAS/auth modules. Đọc [quality report](DMS-V7-FINAL-QUALITY-REPORT.md) và [test plan](../product/DMS-V7-TEST-PLAN.md) để phân biệt mock với live.

Các finding Medium là scoped code review/risk, không phải tuyên bố đã pentest hoặc compliance. Không đổi secret/token/DB thật để “fix” báo cáo.
