# DMS repository instructions

At the beginning of each new task, read docs/ai/CURRENT_HANDOFF.md first, then docs/ai/PROJECT_MEMORY.md only when needed. Read source files relevant to the current task, not the entire repository. At the end of each completed milestone, update CURRENT_HANDOFF.md and NEXT_TASKS.md. Preserve other agents' work and do not repeat completed audits.

The active development worktree is `D:\mirofish\dms-master-v3`. Read `docs/RUN_PROJECT.md` for setup and `docs/audit/VALIDATION_MATRIX.md` for current verification limits. The original sibling repository owns the common `.git`; do not move or remove it as workspace cleanup.

## Scope and preservation

- Start by reading Git status/worktrees and preserve existing uncommitted changes. Never reset, discard, commit, push, or merge unrelated work.
- Make incremental changes with a concrete input-to-output reproduction and regression checks. Avoid relocating files only for appearance.
- Before deleting worktrees, unique/uncommitted source, `.env`, models, datasets, databases, or biometric records: create and verify a local backup/manifest and obtain specific user confirmation. Reproducible caches may be cleaned after checking active processes and restore instructions; complete a successful dry-run first.
- Keep local secrets, face images/embeddings, bearer tokens, runtime logs, private backups and browser auth artifacts out of Git and public reports. Report configuration names/presence, never values.

## Runtime boundaries

- Backend entrypoint: `DiQuaMuaHaa/backend/app.py`; Flask/Socket.IO contracts live under `backend/data/api`. Browser source: `DiQuaMuaHaa/frontend/demothuattoanpro`.
- Real webcam DMS, road-video perception, and Three.js simulation are separate domains. Simulation cannot authorize a driving session or claim physical vehicle control.
- Authentication/enrollment, identity registration, verification, Telegram approval and driving-session ownership are distinct states. Never bypass admin enrollment, grant consumption, subject/session binding, consent or ownership to simplify UI.
- A missing/failed model or stale/missing observation is `UNAVAILABLE`/`UNKNOWN`, never synthetic `NORMAL` or `NO PHONE`. Preserve fail-closed contracts in REST and Socket.IO.
- Trace camera lifecycle, frame/landmark timing, preprocessing, class mapping, temporal state and frontend alert consumption before changing thresholds. Static phones remain detectable; ordinary blinks must not become drowsiness.
- Training is offline. Candidate output must not overwrite production artifacts; require provenance, subject/session splits, independent evaluation and explicit promotion/rollback. Do not deserialize untrusted pickle/PT models or enable a disabled detector merely because an artifact exists.

## Skills and validation

Repository workflows are in `.agents/skills`: `dms-repo-audit`, `dms-safe-refactor`, `dms-vision-debug`, `dms-ml-evaluation`, `dms-regression`. Load the matching skill for the requested work. Official `playwright`, `security-best-practices`, and `security-threat-model` are installed in the current user's Codex skills directory; check availability in future sessions. Use `gh-fix-ci` only for confirmed failing GitHub Actions.

- Run relevant regression after each architecture change. Full baseline/final checks: backend `python -B -m unittest discover -s tests -v`; frontend `node --test tests/*.test.js`, `npm.cmd run lint`, and `VITE_API_BASE=/` with `npm.cmd run build`; PowerShell `scripts/Start-DmsDevelopment.ps1 -CheckOnly`.
- Browser artifacts belong in `output/playwright/` (ignored); private baseline and backups in `.runtime/` (ignored). Never send real Telegram messages, enroll faces, modify production DBs or run destructive migrations as an unattended test.
- Separate automated synthetic/mock checks, local integration, real webcam and external integration results. Use `NOT VERIFIED` for tests not executed; build success is not proof of detection accuracy.
- Inspect every dry-run result before deletion, verify resolved paths stay within the intended target, and use official Git worktree commands. Do not follow junctions into shared dependencies when removing a worktree.
