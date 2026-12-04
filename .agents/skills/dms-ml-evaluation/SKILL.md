---
name: dms-ml-evaluation
description: "Audit DMS model artifacts and datasets, design leakage-resistant evaluation and produce candidates only when evidence supports retraining. Use for model quality/evaluation work, not routine inference edits."
---

Read root `AGENTS.md` and training guards. Inventory configured paths, hashes, expected input/labels, load status and runtime/candidate/archive role before any training.

- Inspect labels/counts, provenance/license/consent metadata, exact/near duplicate samples and availability of subject/session identifiers. Never display biometric samples or identities in public reports.
- Split by independent person/session/video; do not fall back to random frame splits when group metadata is missing. Record blockers rather than claiming a benchmark.
- First separate implementation/transport/temporal failures from model error. Synthetic predict and blank frames establish execution, not accuracy or real false-alert rates.
- If retraining is warranted and prerequisites exist, write new candidate paths. Compare with current models on the same independent test set: precision/recall/F1/confusion matrix, false alerts per time, latency and YOLO mAP as applicable.
- Never overwrite/promote production weights without reviewed evidence and rollback; do not download arbitrary checkpoints or deserialize untrusted models.
- Record measured results and unavailable metrics in `docs/audit/MODEL_EVALUATION.md`. Missing dataset/GPU/checkpoint does not prevent completing code/contracts/tests.
