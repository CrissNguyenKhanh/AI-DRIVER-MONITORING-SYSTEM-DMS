# DMS V6 — compatibility và rollback

## Ghép scheduler L2CS từ Windows · 29/11/2026

Giữ API, phiên bản model và cấu hình hiện có. Tắt **Adaptive deadline guard** để dùng lại tốc độ cố định đã chọn. Nếu cần hoàn nguyên source của lượt ghép, đối chiếu với bản lưu `.runtime/local-sync-20261129/before` và chỉ hoàn nguyên phần thuộc lượt này. Bản vá Windows lấy nội dung ZIP ngày 29/11 làm đầu vào.

## Luồng đăng nhập và báo cáo

Phát hành bằng build frontend và cập nhật backend. API báo cáo và schema hiện hành tương thích. Rollback theo diff của lượt này với snapshot `.runtime/product-completion/before`, giữ các sửa đổi trước về camera, đồng bộ phiên và Phone Study. Dữ liệu MariaDB dùng trong QA nằm ở container riêng với schema `dms_fixture`.

## Cockpit giám sát

Triển khai bằng build frontend. Phần trình bày dùng các route, quyền camera, hợp đồng xác minh và hàng đợi đóng phiên đang có. Nếu cần quay lại, so sánh các file frontend với snapshot `.runtime/cockpit-refresh/before` và hoàn nguyên diff của lượt này. Giữ lại các sửa đổi về đồng bộ phiên và Phone Study đã có trước snapshot.

## A02 — Triển khai và rollback

`elapsed_ms` là trường cộng thêm ở `POST /api/driving/session/end`. Backend mới tiếp tục nhận request theo contract cũ. Nếu cập nhật dần, triển khai backend trước frontend để phiên chờ mạng giữ đúng thời lượng. DB dùng `started_at` và `ended_at` hiện có. Snapshot chờ được version theo prefix `dms_session_close_v1:` và ràng buộc driver/API.

Rollback phần A02 theo diffs hoặc snapshot trong `.runtime/session-recovery/before`. Giữ snapshot chưa đồng bộ để phiên bản hỗ trợ có thể thử lại. Kiểm tra một phiên mở, một phiên chờ, một phiên đã đóng sau rollback. Việc cấp quyền khôi phục vẫn do server quyết định.

## A01 — Tương thích và rollback

A01 dùng các route và loại alert mà backend hiện có hỗ trợ. Không có schema migration. Đường đọc report giữ import cũ qua re-export. Rollback phần A01 bằng snapshot trong `.runtime/session-alert-reporting/before`; nếu repo có sửa sau snapshot, chỉ hoàn nguyên diff thuộc A01. Giữ các tổng high_risk đã lưu hợp lệ trong database. Bản frontend trước A01 vẫn đọc được loại này trong report.

## V6.4 — 28/11/2026

Snapshot117 file liên quan tại `.runtime/dms-v6.4/before`,46 protected hashes unchanged. Không schema/data migration, không đổi `.env`/model files/ADAS/identity guards. Phone history mới chỉ là bounded RAM metadata cùng camera/context; reset/freshness/gap giữ nguyên. REST/Socket.IO vẫn tương thích, gaze status thêm `bn_fused`; calibration state thêm bản sao reference diagnostics. Returning/enrollment/session/history/overlays/virtual controls giữ nguyên trong99browser checks.

Rollback theo diff từng file trước V6.4, không copy cả snapshot lên dirty tree. CPU BN folding có process option `DMS_GAZE_FUSE_BN=0` rồi restart; L2CS có thể tắt UI. Không thay checkpoint để rollback compute. Study export v2 độc lập acceptance-v1, không upload hay migration biometric; evaluator không auto-promote. [Handoff V6.4](../reviews/DMS-V6.4-PHONE-ATTENTION-PRODUCT-ROADMAP.md).

## Follow-up — 28/11/2026

Snapshots source/docs ở `.runtime/dms-followup-stability/before/`, runtime helper/test scripts ở `startup-before/`; giữ pre-existing dirty changes. Route paths/props/auth/API contracts giữ nguyên; thêm fallback cho URL không tồn tại. Frame gate/capture/evaluator không cần data hoặc schema migration. `Get-DmsOwnedProcess` giữ entrypoint tương thích; diagnostics tách reason codes, metadata chưa đủ không được cấp ownership. Rollback theo từng diff với snapshot, không copy đè toàn repository hoặc bỏ PID guards. Không đổi `.env`, protected models/ADAS/auth modules. [Kết quả](../reviews/DMS-STABILITY-FOLLOWUP-2026-11-28.md).

## V6.3.x — cockpit restoration

Lượt hoàn thiện tiếp: snapshot86 files tại `.runtime/dms-cockpit-completion/before`; rollback từng diff nếu cần. `OtoLiveMapPanel` thêm optional props `embedded=false`, `locateOnOpen=true`; legacy callers giữ hành vi cũ, cockpit chọn embedded/không autoGPS. Quick-app state/audio/call chỉ có trong session và control hiện hành; không schema/model migration. Có thể tắt Virtual controls/3D/L2CS độc lập.

Snapshot90 file trước sửa ở `.runtime/dms-cockpit-restoration/before`; manifest46 protected files. Khôi phục từng diff so với snapshot, giữ các thay đổi dirty có trước phiên. Không restore toàn worktree, reset Git hoặc thay weights/.env. Có thể tắt Virtual controls, 3D head, L2CS/Hands độc lập trên UI. REST/Socket/auth/enrollment/schema giữ hợp đồng hiện tại; history dùng endpoint cũ.

## V6.3 — source-only stabilization

Follow-up27/11 snapshot tại `.runtime/dms-v6.3-path-repair/before`: canonicalize Windows executable paths và diagnostic process identity, không dependency/config/schema/model migration. Rollback chỉ diff phần source này; không reset worktree hoặc khôi phục toàn bộ checkpoint đè thay đổi khác.

Startup repair sau đó: snapshot scripts/runbook trước sửa ở `.runtime/dms-v6.3-startup-repair/before`; thêm hai leaf packages vào venv3.11.9 người dùng đang dùng (python-dotenv1.2.4,safetensors0.8.0), không upgrade torch/torchvision hoặc thay model. Đây là dependency install bổ sung, không SQL/biometric migration.31protected hashes vẫn không đổi; không rollback bằng cách reset hoặc xóa venv dùng chung. Source selector/preflight/stop có thể diff từng phần với snapshot.

Snapshot đầu phiên ở `.runtime/dms-v6.3/before`;31protected hashes không đổi. Không SQL migration, ghi DB, training/download/promote model, đổi `.env` hoặc commit/push. DB local đang sẵn sàng, đã read-only SELECT1 và hai lifecycle cycles. Gaze4threads/channels_last là cấu hình thực thi, không chuyển đổi checkpoint; dependency python-dotenv đã có, chỉ khai báo requirements.

Rollback phải snapshot phần người dùng sửa sau phiên, diff từng phần với V6.3/before, không chép toàn bộ đè dirty worktree hoặc reset. Có thể tắt gaze/hand control trong UI; giảm threads bằng environment tiến trình trên máy tải cao. Bản source cũ mất watchdog/health recovery/PID ownership mới; rollback không phải giải pháp làm target phone thành CONFIRMED. Không rollback DB/model/enrollment vì các dữ liệu đó không được đổi.

Cập nhật 26/11/2026. Đây là thay đổi source, không phải migration dữ liệu.

## Đã thực hiện

1. Chụp source worktree V5 đang dirty vào `.runtime/dms-v6/before` trước khi sửa; không dùng Git HEAD làm bản V5 vì HEAD chưa chứa toàn bộ công việc trước đó.
2. Thêm cockpit routes/state/capture và identity adapter; giữ schema, model paths, embedding v1, purpose/grant consumption và REST/Socket.IO V5.
3. Chuyển `/test3`, `/test5` sang cùng cockpit; giữ entrypoint `DriverMonitorDMS` và legacy JSX khi không truyền render prop.
4. Thêm optional `final_counts` vào API end-session; caller cũ bỏ field này vẫn hợp lệ. Không trộn delta legacy với target counts trong một session có nhiều writer.
5. Kiểm thử backend/frontend/browser giả lập, production build và protected hashes. Kết quả/giới hạn trong [validation matrix](VALIDATION_MATRIX.md).

## Chưa thực hiện

Không chạy SQL migration, chuyển đổi biometric records, train/download/promote model hoặc ghi DB thật. Nếu môi trường chưa áp dụng migrations bảo mật hiện hữu, cần xác minh đích DB và backup theo `docs/RUN_PROJECT.md`; không chạy tự động trong audit/test.

## Rollback có kiểm soát

Trước rollback, snapshot cả source V6 hiện tại và những sửa đổi mới của người dùng. So sánh từng file với `.runtime/dms-v6/before`, chỉ khôi phục phần V6 cần rollback; không `git reset`, không chép toàn bộ snapshot đè worktree. Route/UI có thể quay về V5 từ snapshot trong khi model/DB giữ nguyên. Các file module V6 mới có thể để nguyên khi chưa được import; không cần xóa dữ liệu hay hạ migration.

Nếu sau này dùng embedding chuyên dụng: review license/dependencies, tạo version profile riêng, benchmark FAR/FRR/PAD theo người/phiên độc lập, cho phép migration được phê duyệt và rollback. Không diễn giải vector FaceMesh cũ như vector model mới.

## V6.1 compatibility / rollback

Snapshot source V6 trước sửa ở `.runtime/dms-v6.1/before`; không dùng Git HEAD đè worktree đang dirty. Không migration dữ liệu hoặc thay artifact. Phone detector payload thêm các field visibility-only/gaze UNKNOWN/warning false, giữ fields và auth cũ. Phone counts lịch sử/outbox không được xóa hay sửa lại để làm demo.

Nếu rollback source: snapshot những thay đổi mới trước, diff từng file với snapshot V6.1 rồi chỉ hoàn tác phần V6.1 được chọn. Module mới có thể để nguyên nếu không import; không cần xóa biometric/model/DB hay hạ migration. Lưu ý rollback về timer cũ sẽ phục hồi lỗi phone-visible tự cảnh báo, nên không triển khai lại như một chính sách gaze hợp lệ. Trước gắn target adapter thật phải có license/dependency review và independent target-association benchmark, không bật fixture vào runtime.

## V6.2 compatibility / rollback

Không schema/data/biometric migration; model cũ và `.env` giữ nguyên. Gaze mới optional, cache safetensors ignored không commit/phân phối; máy khác dùng script pinned fetch sau khi kiểm tra điều kiện nghiên cứu. `requirements-gaze.txt` chỉ dùng trong venv khi máy đó thiếu dependency; không cài global hoặc tự tải ở startup.

Rollback hẹp: tắt L2CS và hand control bằng UI, hoặc đặt `DMS_GAZE_ENABLED=0` cho tiến trình backend. Snapshot source V6.1 trước V6.2 nằm `.runtime/dms-v6.2/before` (161 files), protected manifest31files. Trước restore phải snapshot các thay đổi mới của người dùng rồi diff/chỉ hoàn tác phần V6.2; không reset worktree hoặc chép đè nguyên thư mục. Không cần xóa checkpoint hay dữ liệu. Nếu rollback hand REST pipeline cũ sẽ tái tạo backend Hands graph; tránh giới thiệu lại duplicate inference.

Live acceptance còn cần MySQL demo kết nối được (hiện2003), rồi webcam/audio/identity/Telegram/history. Không bỏ auth/grants hoặc ép gaze target CONFIRMED để demo khi chưa có adapter benchmark.

## V9 compatibility and rollback (2026-12-11)

No DB/schema/model artifact migration. Phone Study v2 has optional scalar fields; existing evaluator ignores extra keys. ADAS `.pt` loading now requires `ALLOW_TRUSTED_LOCAL_PT_MODELS=1` and a reviewed matching `ADAS_OBJECT_MODEL_SHA256`; an unconfigured installation reports unavailable object detection and `UNCERTAIN` risk. Review provenance/license before enabling. Pre-edit source copies are in ignored `.runtime/v9-phone-geometry-snapshot/` and `.runtime/v9-adas-trust-snapshot/`. Roll back only selected V9 hunks after diffing current files; preserve unrelated changes and do not reset the worktree.

M2 adds `perclos_coverage` to the existing attention response, with no removed fields or schema/DB migration. The conservative availability gate can suppress PERCLOS alerts after sparse observations; revert only the coverage hunk after independent review if real sensitivity/false-alert evidence requires a change. Yawn rearm now requires an observed close after an occluded confirmed event; a new camera epoch still uses explicit analyzer reset. Focused pre-edit copies are in ignored `.runtime/v9-m2-backup/`; snapshot any later work before comparing or reverting selected hunks. The offline evaluator and fixtures do not alter runtime artifacts.

The V9 intelligence sprint adds only frontend scalar state props, a compact technical explanation panel and backend `eye_calibration_quality`; no DB, identity profile or model artifact migration. Rollback can remove the `driverIntelligence` wiring/panel while preserving the existing attention and phone alert paths. If eye calibration quality needs adjustment after real evaluation, review and change only the tracker/invalid-PERCLOS hunk with its tests. Snapshot current dirty files before any rollback; do not reset or overwrite prior M2/P0 work. Offline candidate scripts have no runtime import or production promotion path.

V9.5 feature/state schemas advance to `driver-temporal-features-v2` and `driver-state-fusion-v2` (`MULTIPLE_SIGNALS` replaces the earlier multiple-risk label). External offline feature exports using v1 must be regenerated or explicitly migrated before evaluation. No REST/Socket.IO or DB payload changed. Candidate action/gaze/personal/model-health and Scenario Lab are additive technical-panel props. Pre-edit copies of touched frontend/evaluator/trainer files are in ignored `.runtime/v95-backup/`; compare individual hunks and preserve later edits before any rollback. Removing the V9.5 imports/panel wiring leaves the original backend attention and phone alert paths intact. No model artifact was replaced.

V10 adds `driverIntelligence.insights` and Scenario Lab schema v2 only inside the frontend technical adapter. No REST/Socket.IO, DB, biometric profile or model artifact migration is required. Touched dirty source copies are under ignored `.runtime/v10-backup/`. For a narrow rollback, first snapshot current work, compare those copies file by file, then remove only V10 tracker imports/wiring, Scenario Lab v2 fields or technical markup as needed. Keep V9.5 fusion, camera and production alert code intact; do not reset or clean the working tree. The offline V10 evaluator is separate and can remain unused without runtime effect.

V10.5 changes only local frontend candidate schemas and technical adapters. Action candidate/feature v2 renames the emitted proximity label to `PHONE_NEAR_HAND` while keeping the `HAND_NEAR_PHONE` code alias; any external v1 action export needs an explicit conversion before use with the v2 offline trainer. No REST/Socket.IO, DB, biometric profile, production alert or installed weight migration occurs. Pre-edit dirty source copies are under ignored `.runtime/v105-pre-action/`. A narrow rollback removes V10.5 imports/panels and restores only selected action/sequence/gaze/insight hunks after comparing with that snapshot; preserve later edits and existing V9/V10 camera/alert behavior. The opt-in research manifest is local RAM until user export and has no automatic persistence or training path.
