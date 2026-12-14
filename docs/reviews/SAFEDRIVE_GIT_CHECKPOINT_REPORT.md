# SafeDrive AI — Git Checkpoint, Commit Management & Artifact Provenance Report (V14)

- **Date:** 2026-12-15
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Local Branch:** `feat/safedrive-ai-v9-evidence`
- **Remote (`origin`):** `https://github.com/CrissNguyenKhanh/AI-DRIVER-MONITORING-SYSTEM-DMS.git`
- **Previous HEAD SHA (Before V11–V14 Checkpoint):** `dd3abe7` (`fix(dms): exclude missing-eye intervals from PERCLOS`)
- **Code & Evaluation HEAD SHA (Prior to Final Report Update Commit):** `90248e4` (`docs(phone): record authentic Stage 2 ONNX export, parity, and evaluation results`)
- **Remote Push / Merge Status:** **LOCAL ONLY — NOT PUSHED, NOT MERGED** (awaiting explicit operator approval).

---

## 1. Why GitHub Did Not Show `feat/safedrive-ai-v9-evidence`

Running `git ls-remote --heads origin` confirmed:
- `origin` points to the expected repository (`https://github.com/CrissNguyenKhanh/AI-DRIVER-MONITORING-SYSTEM-DMS.git`).
- `origin/main` is at `3069424fb7a1a7d5912cf32fbe7698b52adf7d5c` (`docs(dms): record post-merge simulation verification (#13)`).
- `origin/fix/dms-ai-detection-overhaul` is at `52d866644c4378dbc042d70cdaa50a393f959686`.
- `refs/heads/feat/safedrive-ai-v9-evidence` does **not** exist on `origin` yet because it is a purely local branch built on top of `52d8666` + `7a01776` + `dd3abe7` and now `25` new local V11–V14 commits (including the final checkpoint update commit).

---

## 2. Local Commit History (Logical Conventional Commits Since `dd3abe7`)

All V11–V14 changes were split into clean, dependency-ordered Conventional Commits (zero `git add .`, zero force-push, zero history rewrite, zero forged author/dates). Every commit passed `git diff --cached --check` and an automated sensitive/binary blocklist check before committing:

| # | Commit SHA | Date | Files | Conventional Commit Message |
|---:|---|---|---:|---|
| 1 | `9f2588d` | 2026-12-15 | 1 | `chore(git): exclude local AI binaries, hard negatives, and temp outputs` |
| 2 | `7d04a24` | 2026-12-15 | 9 | `docs(spec): add Spec 006 platform upgrade specification and baseline audit` |
| 3 | `f2f467c` | 2026-12-15 | 21 | `feat(ai): add central AI model registry and artifact metadata manifests` |
| 4 | `dc4f3bf` | 2026-12-15 | 1 | `feat(ai): add bounded latest-frame asynchronous inference pipeline` |
| 5 | `7336d80` | 2026-12-15 | 5 | `feat(dms): add eye state CNN shadow module and eye metrics refinements` |
| 6 | `c32a453` | 2026-12-15 | 3 | `feat(yawning): integrate yawning CNN shadow module with BlazeFace ROI recovery` |
| 7 | `26b45d6` | 2026-12-15 | 1 | `feat(gaze): unify L2CS-Net ONNX and safetensors gaze estimation service` |
| 8 | `e110e71` | 2026-12-15 | 9 | `feat(dms): add head tilt/nodding detection and explainable hybrid risk fusion` |
| 9 | `4ad8bbc` | 2026-12-15 | 4 | `feat(phone): add phone-gaze-hand shadow intelligence and Stage 2 provenance guard` |
| 10 | `9cf9a16` | 2026-12-15 | 1 | `feat(gesture): add MediaPipe hand gesture V1 state machine and safety guards` |
| 11 | `99187b2` | 2026-12-15 | 7 | `feat(api): wire model registry, async workers, test center, and server-side hand context` |
| 12 | `1d5661b` | 2026-12-15 | 1 | `chore(git): ignore experimental non-production gesture reference source` |
| 13 | `7ee9a27` | 2026-12-15 | 29 | `feat(dms-frontend): add temporal fusion, shadow capture, and evaluation scripts` |
| 14 | `8e91083` | 2026-12-15 | 6 | `feat(gesture-ui): restore virtual hand screen with server-verified demo context` |
| 15 | `2aeaf89` | 2026-12-15 | 5 | `feat(cockpit): restore 3D driver head, granular overlays, and isolated calibration wizard` |
| 16 | `23ac96d` | 2026-12-15 | 16 | `feat(ui): add AI engineering test center, cockpit diagnostics, and road layout fixes` |
| 17 | `d3bbd3f` | 2026-12-15 | 20 | `test(frontend): expand V11-V13 DMS, overlay, calibration, and gesture regression suites` |
| 18 | `3469fa7` | 2026-12-15 | 29 | `docs(release): add V11-V13 benchmarks, model evaluations, and integration reports` |
| 19 | `7ef7637` | 2026-12-15 | 4 | `feat(ai): add live AI test mode, uniform probe reason codes, and real config thresholds` |
| 20 | `d223258` | 2026-12-15 | 2 | `fix(gesture-ui): label virtual hand Maps, Music, and Phone controls as simulated Demo` |
| 21 | `9288893` | 2026-12-15 | 1 | `docs(ai): update V14 live validation checklist with recovered BlazeFace, 12 drowsiness and 10 phone scenarios` |
| 22 | `1a9bcab` | 2026-12-15 | 4 | `docs(release): publish V14 stabilization report and update README, tasks, and Phone V2 ZIP audit` |
| 23 | `a30b718` | 2026-12-15 | 1 | `docs(git): publish V14 Git checkpoint, commit history, and artifact audit report` |
| 24 | `8ff9f3d` | 2026-12-15 | 12 | `feat(phone): integrate authentic 30-epoch Phone V2 Stage 2 ONNX shadow inference` |
| 25 | `90248e4` | 2026-12-15 | 6 | `docs(phone): record authentic Stage 2 ONNX export, parity, and evaluation results` |
| 26 | *(Final commit)* | 2026-12-15 | 1 | `docs(git): update Git checkpoint report with authentic Stage 2 commits` *(this update)* |

---

## 3. Verification & Test Evidence

| Check | Result | Command |
|---|---|---|
| **Backend Unit & Integration** | **PASS (`288` run: `287 PASS`, `0 FAIL`, `1 SKIP`, `19.21s`)** | `D:\python\python.exe -m unittest discover -s tests -q` |
| **Frontend Tests** | **PASS (`316 PASS`, `0 FAIL`, `4.58s`)** | `node --test tests/*.test.js` |
| **Frontend ESLint** | **PASS (`0` errors, `2` pre-existing warnings in legacy `src/User/`)** | `npm run lint` |
| **Frontend Production Build** | **PASS (`5.70s`, `2,416` modules)** | `$env:VITE_API_BASE="/"; npm run build` |
| **MySQL & Startup Preflight** | **PASS (exit `0`, MySQL read-only probe PASS)** | `powershell -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` |
| **Git Patch Hygiene** | **PASS (exit `0` on every commit)** | `git diff --cached --check` |
| **3-Resolution Browser Layout** | **PASS (`1366×768`, `1440×900`, `1920×1080`, `0` overflow, `0` clipping)** | Live Flask `:8000` + `:4175` |
| **Physical Webcam / Auth E2E** | **PENDING (hardware & real login required)** | Tracked in `docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md` |

---

## 4. Sensitive File & Large Artifact Audit

### 4.1 Sensitive File Audit (Zero Leaks)
- **Staged / New Commits (`9f2588d..HEAD`):** **0** `.env` / `.env.local`, **0** Telegram tokens, **0** DB passwords, **0** private keys, **0** biometric face images/embeddings, **0** personal webcam photos (`hard_negatives/`), **0** temporary diagnostics (`health.json`, `output/`, `.runtime/`).
- **Previously Tracked Files (`git ls-files`):** **0** credentials, `.env`, or biometric images tracked. (`src/design-system/tokens.css` is CSS design tokens only.)

### 4.2 Excluded Local Artifacts (Preserved Safely on Disk, Ignored by `.gitignore`)
Every local model binary, training checkpoint, ZIP archive, and personal hard-negative dataset remains intact on local disk (`D:/mirofish/dms-master-v3/`) and is cleanly excluded from Git:
- `DiQuaMuaHaa/ai_artifacts/gaze/checkpoints/L2CSNet_gaze360.pkl` (`95.8 MB`) & `gaze/models/gaze_v1.onnx` (`95.4 MB`)
- `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/phone_v2_stage1.onnx` (`38.1 MB`), `best.pt` (`19.2 MB`), `last.pt` (`19.2 MB`), `backups/*.pt` (`94.9 MB × 2`), training batch images
- `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx` (`38.1 MB`), `best.pt` (`19.2 MB`), `last.pt` (`19.2 MB`), `backups/*.pt` (`94.9 MB × 2`), `SafeDrive_Phone_V2_Stage2_Input.zip` (`33.9 MB`), `SafeDrive_Phone_V2_Stage2_Kaggle.zip` (`33.9 MB`), `hard_negatives/train/images/*.jpg` (`200` personal images), `Phone_V2_Stage2_Verify/` (local extraction staging folder)
- `DiQuaMuaHaa/ai_artifacts/hand_gesture/models/gesture_recognizer.task` (`8.37 MB`) & `reference_source/gesture_engine.py`
- `DiQuaMuaHaa/ai_artifacts/models/eye_state_v1.onnx` (`6.09 MB`), `yawning/models/yawning_v1.onnx` (`6.09 MB`), `yawning/models/blaze_face_short_range.tflite` (`229 KB`), `checkpoints/*.pth`
- `.runtime/` (including `.runtime/onnx_pkg/`, `.runtime/phone_v2_stage1_640.onnx`, benchmark JSONs), `health.json`, `output/`

### 4.3 Large File Audit (New vs Pre-Existing Historical Files)
- **New Files Committed in V11–V14:** **0 files > 200 KB** (largest newly committed artifacts are text source code, manifests, and markdown reports).
- **Pre-Existing Historical Tracked Files > 5 MB (Already in Remote History — NOT Rewritten):**
  - `DiQuaMuaHaa/backend/driver_training/collect/data/smoking_landmarks_binary.csv` (`32.19 MB`)
  - `DiQuaMuaHaa/backend/driver_training/collect/data/smoking_landmarks.csv` (`16.12 MB`)
  - `DiQuaMuaHaa/backend/driver_training/collect/data/landmarks.csv` (`12.88 MB`)
  - `DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx` (`11.60 MB`)
  - `DiQuaMuaHaa/backend/driver_training/models/landmark_model.pkl` (`6.15 MB`)
  - *(Advisory: Do not rewrite shared history without team agreement; keep new large binaries out of Git unless Git LFS or release storage is explicitly adopted.)*

---

## 5. Uncommitted Changes Remaining

- **`git status --short`:** **Clean working tree (`0` modified or untracked eligible files remaining after committing this report).**

---

## 6. Phone Stage 2 Provenance Status

- **Resolved & Verified (Authentic 30-Epoch Stage 2):** Operator extracted the authentic Kaggle run (`run_name=phone_v2_stage2_20261214_150828`, `epochs=30`, `mAP50=65.69%`, `mAP50-95=44.47%`) into `Phone_V2_Stage2_Verify/`; verified checkpoint (`best.pt` SHA-256 `15af4440dd2cd307fd3e10a6eb5b442b5bb1663574df8d35e3ea78c5744ba5d7`) was installed into `Phone_V2_Stage2/` (preserving `hard_negatives/`).
- **Exported & Parity-Verified ONNX:** `phone_v2_stage2.onnx` (`960×960`, SHA-256 `7481aca3...`, mean `848.1 ms` / P95 `1,239.4 ms`) and `.runtime/phone_v2_stage2_640.onnx` (`640×640` experimental, SHA-256 `656733c9...`, mean `366.8 ms` / P95 `699.5 ms`) — `0/8` negative box diffs + `0.0 px` bit-exact positive phone parity (`0.8791` conf) vs PyTorch, `0.0%` training-fit FP on 200 mouse/wallet training images.
- **Provenance Guard Retained & Status:** Stage 1 duplicate guard (`67494fd8...`) remains active in `phone_stage2.py` and tests. Stage 2 is integrated as **`INTEGRATED_SHADOW`** (`PHONE_V2_STAGE2_ENABLED=0`, `alert_authorized: false`) pending independent holdout + CPU latency (`<=350–400 ms` P95) + physical webcam validation.

---

## 7. Remote Synchronization Status & Recommended Push Command

- **Ahead / Behind vs `origin/main` (`3069424`):** **`46` commits ahead, `0` behind** (including this final checkpoint update commit).
- **Ahead / Behind vs `origin/fix/dms-ai-detection-overhaul` (`52d8666`):** **`28` commits ahead, `0` behind** (including this final checkpoint update commit).
- **Remote branch `origin/feat/safedrive-ai-v9-evidence`:** Does not exist yet (safe first push without force-push).

### Recommended Safe Push Command (Run Manually After Your Review)

```powershell
cd D:\mirofish\dms-master-v3
git status --short
git log --oneline -25
git push -u origin feat/safedrive-ai-v9-evidence
```

### Suggested Pull Request Draft (Do NOT Auto-Merge Into `main`)

- **Title:** `feat(dms): SafeDrive AI V11-V14 platform upgrade, shadow AI integration, live test mode & stability hardening`
- **Base:** `main` ← **Compare:** `feat/safedrive-ai-v9-evidence`
- **Summary:**
  - Adds Central AI Model Registry (`14` models, 6-stage promotion gates), Bounded Async Inference Pipeline (verified with 600s 6-model concurrent replay soak, `0` errors), Explainable Hybrid Risk Fusion, Unified L2CS-Net Gaze ONNX/safetensors service, Eye State V1 & Yawning V1 (with recovered official MediaPipe Tasks BlazeFace ROI), Phone+Gaze+Hand 10-scenario shadow intelligence, Phone Stage 1 ONNX shadow integration + Stage 2 provenance guard, Server-verified Virtual Hand Screen with `(Demo)` labels, 3D Driver Head, Isolated Calibration Wizard (`driverId`+`sessionId`), and Live AI Engineering Test Mode (`RAW WEBCAM STORAGE: OFF`, `alert_authorized: false`).
  - Verified: `288` backend tests (`287 PASS`, `1 SKIP`), `316` frontend tests PASS, ESLint `0` errors, Vite build PASS, MySQL preflight PASS, 3-resolution browser layout PASS (`1366×768`, `1440×900`, `1920×1080`).
  - Explicitly holds all shadow ML models at `alert_authorized: false` pending operator physical webcam sign-off (`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`) and authentic 30-epoch Phone V2 Stage 2 independent holdout evaluation.

---

## 8. Known Limitations

1. Local model binaries (`.onnx`, `.task`, `.tflite`, `.safetensors`) must be provisioned locally via each model's manifest/provisioning instructions after cloning on a fresh machine (kept out of Git by policy).
2. Physical laptop webcam validation, authenticated cockpit E2E, and authentic 30-epoch Phone V2 Stage 2 evaluation remain `PENDING`.
3. `feat/safedrive-ai-v9-evidence` has **not** been pushed to GitHub or merged into `main`.
