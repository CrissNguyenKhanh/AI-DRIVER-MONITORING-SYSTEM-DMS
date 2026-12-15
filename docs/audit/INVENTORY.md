# DMS working-tree inventory — V14 focused audit, 2026-12-15

This inventory covers the live webcam path in the current worktree, not every repository asset. Root directories checked without traversing reparse points: `.agents`, `.runtime`, `DiQuaMuaHaa`, `docs`, `output`, `scripts`, `specs`. `.runtime` and `output` are private/ignored working outputs; no content from them is published here.

| Category | Current location and role |
| --- | --- |
| Backend runtime | `DiQuaMuaHaa/backend/app.py`; API/Socket.IO in `backend/data/api`; attention, eye, mouth, head and phone processing in `backend/data/dms`. |
| Frontend webcam runtime | `DiQuaMuaHaa/frontend/demothuattoanpro/src/testdata/thucmuctest.jsx`; capture/session owner in `src/utils/cameraSession.js`; request, FaceMesh, Hand, Phone and gaze adapters in `src/dms`. |
| Product interface | `src/cockpit/CockpitView.jsx`, `InCabinHudPanels.jsx`, Hand and gaze panels, `cockpit.css` and `v7.css`. |
| Offline training | `DiQuaMuaHaa/backend/driver_training` and root `scripts/Train-*.py`; none run in V14. |
| Model bytes and candidates | Existing inventory and hashes: [model registry](../ai/MODEL_REGISTRY.md) and [artifact audit](AI_ARTIFACT_AUDIT_2026-12-13.md). No model bytes loaded for this audit, replaced, or promoted. |
| Local data and logs | Config, database, image/biometric data and private regression logs stay local. V14 command output: ignored `.runtime/v14-audit/`. No private values copied into this report. |

Git ownership: original sibling `D:/mirofish/AI-DRIVER-MONITORING-SYSTEM-DMS` owns shared metadata; active worktree is `D:/mirofish/dms-master-v3` on `feat/safedrive-ai-v9-evidence`. Initial status was clean at `b1657f0`. `git cherry -v origin/main HEAD` reported 47 lines after the first V14 Hand commit; this is a patch-count observation, not a request to merge or delete a worktree.
