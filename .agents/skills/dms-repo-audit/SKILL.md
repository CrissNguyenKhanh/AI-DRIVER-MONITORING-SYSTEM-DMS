---
name: dms-repo-audit
description: "Audit this DMS repository, Git worktrees, runtime flows and assets before cross-cutting maintenance or cleanup. Use for repository-wide evidence gathering, not ordinary isolated edits."
---

Audit the current working files, not just HEAD. Consult root `AGENTS.md` and `docs/RUN_PROJECT.md`; historical audit results must be rechecked before reuse.

- Identify repository ownership with `git worktree list --porcelain`, status, HEAD/upstream and `git cherry` patch equivalence. A clean sibling is not disposable until ignored assets, junctions and process usage are checked.
- Inventory actual disk content without traversing reparse points. Separate source, configured runtime, training CLI, candidates/rollback, local data and reproducible outputs. The original sibling owns common Git metadata.
- Trace webcam capture → landmark/image preprocessing → inference/attention → REST/Socket.IO → displayed state/alerts → session persistence. For each break record concrete symbol/path and reproduction, priority, scope and next validation.
- Map imports, routes and CLI/documented entrypoints before calling code dead. Re-exports, lazy imports, deployment-only packages and disabled DMS development features are not automatically unused.
- Record baseline command/exit/results and redact secrets/biometrics. Update `docs/audit/INVENTORY.md`, `ARCHITECTURE_CURRENT.md` and `ISSUES_PRIORITIZED.md`; distinguish facts, assumptions and unavailable environments.
