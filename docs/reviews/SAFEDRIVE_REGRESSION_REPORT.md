# SafeDrive AI — Regression, Quality Gates & Cleanup Report

**Date:** 2026-12-14 (Asia/Bangkok)
**Branch:** `feat/safedrive-ai-v9-evidence`

---

## 1. Automated Verification Matrix

| Check | Command | Baseline (Before) | Final (After V11) | Status |
| --- | --- | --- | --- | --- |
| Backend unit & API suite | `python -B -m unittest discover -s tests -q` | 256 (255 PASS, 1 SKIP) | **275 (274 PASS, 1 SKIP, 0 FAIL)** | **PASS** |
| Frontend unit & contract suite | `node --test tests/*.test.js` | 306 PASS | **308 PASS (0 FAIL)** | **PASS** |
| Frontend ESLint | `npm.cmd run lint` | 0 errors (2 prior warnings) | **0 errors (2 prior `src/User/` warnings)** | **PASS** |
| Frontend production build | `$env:VITE_API_BASE='/'; npm.cmd run build` | PASS | **PASS (2.99s)** | **PASS** |
| L2CS ONNX vs PyTorch parity | Direct tensor forward comparison | Unverified (`false`) | **PASS (`max diff 4.77e-6`, `out0=yaw`, `out1=pitch`)** | **PASS** |
| Phone V1 Hard-Negative FP eval | `scripts/Evaluate-PhoneModels.py` (200 images) | Unmeasured | **Measured: 74/200 FP (37.0%: mouse 36%, wallet 38%)** | **PASS (Baseline recorded)** |
| Browser E2E (unmocked dist) | Built-in Browser Agent @ `1440×900` & `1366×768` | Pending | **PASS (`/test3` gate, `/dms/admin/enrollment`, `/demo/road-driving`; 0 console errors, 0 horizontal overflow)** | **PASS (Non-webcam routes)** |
| Startup `-CheckOnly` | `Start-DmsDevelopment.ps1 -NoExternalIntegrations -CheckOnly` | Exit 1 (MySQL 2003) | Exit 1 at MySQL probe (`code 2003` — local DB service stopped) | **BLOCKED (Local DB service stopped)** |
| Live Webcam / Audio / Telegram | Physical hardware + live DB | NOT VERIFIED | **LIVE WEBCAM TEST: PENDING** | **PENDING** |

---

## 2. AI-Specific Edge-Case Coverage (`test_safedrive_v11_platform.py` & `safedriveV11.test.js`)

All required AI edge cases from Spec 006 / Phase 15 are covered by automated assertions:
- Missing model artifact → `MISSING` (no crash)
- Invalid Stage 2 metadata / unsupported `.pt` format → `PhoneStage2ContractError`
- SHA-256 hash mismatch (Registry & Gaze ONNX) → `ERROR` / `checkpoint_hash_mismatch`
- Invalid tensor shape & NaN output in L2CS logit decoding → `RuntimeError("invalid_output")`
- Model timeout & slow worker staleness → `TIMEOUT` / `dropped_stale`
- Missing landmarks & malformed hand shapes/NaN → `UNKNOWN` (no `assert` crash)
- Stale gaze & future timestamps → `STALE` / `INVALID`
- Wrong output angle mapping verification → proven `gaze_logits_0 = yaw`, `gaze_logits_1 = pitch`
- Phone false positives (low confidence + 200 real wallet/mouse images) → rejected / measured
- Long eye closure, normal blink, prolonged yawn after speaking baseline drift, repeated yawns, head nodding & tilt → PASS
- Hand gesture hold, release-required, cooldown, multiple hands, lost hand, stale timestamp, context guard, active safety-alert dismissal guard → PASS
- Session transition & old-session result discard in `AsyncInferencePipeline` → PASS

---

## 3. Safe Refactor & Cleanup Audit (Phase 14)

### Refactored / Eliminated Duplication
1. **Removed duplicate `DriverHead3D` WebGL mount** from `CockpitView.jsx` (cut WebGL context count in half when Inspection Tools are open).
2. **Removed duplicate camera overlay controls strip** from `CockpitView.jsx`.
3. **Unified L2CS-Net ONNX + safetensors** inside single `backend/data/gaze/service.py` (no duplicate gaze pipeline).
4. **Fixed 3 HUD state-mapping bugs** in `InCabinHudPanels.jsx` (`mouthState === "YAWNING"`, `attention.attention_state`, `SHORT_GLANCE`/UNKNOWN bar).
5. **Fixed MAR baseline drift masking prolonged yawns** in `backend/data/dms/mouth_metrics.py` (`max_baseline_mar = 0.22`).

### Preserved / Deferred Cleanup Candidates (Not Deleted to Protect Compatibility & Existing Work)
- `DiQuaMuaHaa/frontend/demothuattoanpro/src/cockpit/{EyeStateValidationPanel.jsx,eyeValidation.js,eyeValidation.css}`: Unused draft files from an earlier session; kept untouched per safe-refactor rules.
- `DiQuaMuaHaa/ai_artifacts/models/yawning_v1.onnx`: Byte-identical duplicate of `ai_artifacts/yawning/models/yawning_v1.onnx`; preserved per non-destructive artifact rule.
- `health.json` at repository root: Pre-existing untracked runtime dump; kept untouched outside Git.
- Legacy routes (`/login`, `/admin`, `/spam`, `/test1`, `/test2`, `/test4`, `/verifypro`) and `thucmuctest.jsx` legacy overlays: Preserved for route/test compatibility.
