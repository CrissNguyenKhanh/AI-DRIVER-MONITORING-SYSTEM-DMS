---
name: dms-safe-refactor
description: "Incrementally extract or consolidate DMS runtime responsibilities while preserving routes, imports, state contracts and existing work. Use for architectural refactoring, not cosmetic rearrangement."
---

Read `AGENTS.md`, the affected runtime flow and existing tests. Prefer a focused, independently testable seam with a real maintenance or correctness benefit.

- Snapshot touched working files before edits, including pre-existing local changes; keep backup values private under ignored `.runtime/`.
- State the behavior to preserve and the defect to change. Keep compatibility entrypoints when extracting logic; preserve model/config paths and REST/Socket.IO payloads unless a deliberate migration is covered in both clients and tests.
- Keep preprocessing/inference, attention, identity authorization, integration I/O and training separate. Reuse one serializer/decision source across transports instead of duplicating business rules.
- Preserve unknown/unavailable semantics and session ownership. Do not turn missing data into safe output.
- Run affected regressions after each extraction before stacking another. If regression occurs, revert only this step from the snapshot, never reset the user's working tree.
- Record the extraction and rollback in `docs/audit/ARCHITECTURE_TARGET.md` and `MIGRATION_PLAN.md`. Follow root deletion/confirmation rules for protected assets.
