# ADAS V4 progress

Updated: 2026-11-25 (Asia/Bangkok). Branch: `fix/dms-ai-detection-overhaul`.
HEAD: `2fd5dda2fb45ae4693574272cd78bf0406063d86`. No commit/push performed.

## Phase 0–1: inventory and baseline

- Existing DMS skills, Playwright and security-best-practices verified; no reinstallation.
- Installed project-scoped `react-best-practices` from `vercel-labs/agent-skills`
  at `5a37a6329fbad3666c3207392a6a7c0110e92efb`; `hf-cli` and
  `huggingface-best` from `huggingface/skills` at `c158db6f839c65fe3234f0baa743f5e2c8d4ec13`.
  Reviewed metadata/instructions before installation. No third-party scripts executed.
  These skills are available for automatic discovery on the next turn; instructions are
  read directly in this session. Dataset/trainer/design skills not needed for this scope.
- Applied: dms-repo-audit, dms-safe-refactor, dms-vision-debug; progressively load
  dms-ml-evaluation, dms-regression, hf-cli, huggingface-best, React, security and Playwright.
- Existing local edits preserved; snapshots and binary diff in ignored `.runtime/adas-v4/`.
- Backend baseline: **114 tests PASS** (`python -B -m unittest discover -s tests -v`).
- Frontend baseline: **100 tests PASS** (`node --test tests/*.test.js`).
- P1: road pipeline caches boxes without IDs/timestamps; shared temporal state across clients.
- P1: missing object model currently permits LOW risk with visible lanes.
- P1: `road_yolo.pt` present (6,549,796 bytes); Ultralytics 8.2.0 + torch 2.10
  fails restricted loading. ByteTrack dependency `lap` missing; installed `lapx==0.5.11`
  only in `.runtime/adas-v4/python-deps`, leaving global Python unchanged.
- No road model downloaded or trained. Only existing hand demo video found; no verified
  road-video validation set. Real perception accuracy: **NOT VERIFIED**.

## Phase 2: tracking implemented

- Added bounded ByteTrack history, IDs/new/lost state, timestamp expiry and reset on
  source/session change, backward seek, large source gap and long idle.
- REST stream identity is bound to the authenticated principal. One active temporal
  stream is resident; interleaving clients resets state rather than sharing histories.
- Fixed old YOLO loading using explicit known graph classes with PyTorch's restricted
  loader. Existing `road_yolo.pt` loads and runs CPU inference on a blank frame.
  SHA-256: `f59b3d833e2ff32e194b5bb8e08d211dc7c5bdf144b90d2c8412c47ccfc83b36`.
- Targeted ADAS: **25 tests PASS**, including real ByteTrack synthetic boxes,
  occlusion/recovery/expiry/reset, metadata validation and ownership binding.
- Files: `data/adas/{config,obstacle_detector,pipeline,tracking}.py`,
  `data/api/api.py`, `tests/test_adas_v4.py` (all under backend).

## Current phase: 3–4 — depth and motion

- Original requested metric VKITTI Small: Apache-2.0, 24.8M parameters, raw `.pth`
  99,221,808 bytes; requires original repository implementation.
- Selected official Transformers conversion by the same `depth-anything` organization:
  `Depth-Anything-V2-Metric-Outdoor-Small-hf`, revision
  `fd2c22027eaf20374204f14099b8341e1925ad39`, 24,785,089 parameters,
  99,173,660-byte safetensors. Same outdoor metric family; no benchmark claim.
- Download destination: `backend/driver_training/models/depth_outdoor_small` (ignored).
  CPU-only torch 2.10, 17.1 GB RAM, Transformers 4.57.3 already installed.
- Implemented local-only safetensors loader, map/heatmap, spatial quality heuristic,
  per-track smoothing and relative trend. Depth is opt-in; meters/TTC remain null.

Next exact command (root):
`$env:PYTHONPATH = "$PWD/.runtime/adas-v4/python-deps"; Set-Location DiQuaMuaHaa/backend; python -B -m unittest discover -s tests -p 'test_adas*.py' -v`

Pending: tracking, depth adapter/checkpoint, lane improvements, risk/dashboard, final regression.
Manual requirements: independently annotated road videos; camera calibration with measured
distance/error evaluation. Until available, meters/TTC remain UNKNOWN/UNCALIBRATED.
