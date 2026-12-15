# SafeDrive AI — Central AI Model Registry Specification & Guide

**Implementation:** `DiQuaMuaHaa/backend/data/dms/model_registry.py`
**Authenticated Endpoint:** `GET /api/dms/models/registry`
**Health Summary:** `GET /health` (`model_registry_summary` field, additive & backward-compatible)
**Engineering UI:** `DiQuaMuaHaa/frontend/demothuattoanpro/src/cockpit/ModelRegistryPanel.jsx`

---

## 1. Architecture Principles

1. **Manifest vs. Live Telemetry Separation:** Immutable `ModelDescriptor` records define static contracts (model ID, version, relative path, pinned SHA-256, I/O contracts, feature flags, promotion gate, fallback strategy). Mutable runtime telemetry (`load_status`, `warmup_status`, `health`, rolling `mean_latency_ms` / `p95_latency_ms`, `error_count`, `last_inference_time_ms`) lives strictly in memory and never mutates manifests.
2. **Zero Hardcoded Personal Paths:** All `artifact_path` and `metadata_path` entries are relative to repository root and checked for directory-traversal containment before disk access.
3. **Fail-Closed Verification:** Missing files transition to `MISSING`; SHA-256 mismatches transition to `ERROR` and increment `error_count`; repeated runtime errors (`>= 3` consecutive) transition health to `DEGRADED`. No missing or corrupt model ever crashes the Flask process.
4. **No Per-Frame Loading:** Process-wide singleton `get_model_registry()` coordinates lazy model initialization and prevents duplicate instances.

## 2. Runtime States (8 States)

| State | Meaning |
| --- | --- |
| `MISSING` | Configured artifact file does not exist on disk. |
| `DISABLED` | Feature flag is OFF (default for unvalidated shadow models). |
| `LOADING` | Model weights or warmup worker are currently initializing. |
| `READY` | Loaded, contract-verified, and active (e.g., `head_pose_pnp_v1`). |
| `SHADOW` | Loaded/enabled for diagnostic observation only; zero alert authority. |
| `DEGRADED` | Runtime experienced repeated errors (`>= 3` consecutive); fallback active. |
| `ERROR` | Contract violation, SHA-256 mismatch, or unrecoverable load failure. |
| `UNVERIFIED` | Artifact present on disk (e.g., Stage 1 `.pt` or legacy `.pkl`) but not authorized/verified for runtime activation. |

## 3. Six-Stage Promotion Gates

`CentralModelRegistry.can_activate_for_alerts(model_id)` enforces:

1. `ARTIFACT_AVAILABLE` — Bytes present on disk (never sufficient to load or alert).
2. `TECHNICAL_VALIDATED` — ONNX checker, tensor shape/dtype contract, SHA-256 pin, and synthetic CPU forward pass.
3. `INTEGRATED_SHADOW` — Wired behind an OFF-by-default flag with fail-closed `UNKNOWN`/`UNAVAILABLE` fallback and zero alert authority.
4. `OFFLINE_EVALUATED` — Independently evaluated on person/session/recording-disjoint labeled data against current baseline.
5. `LIVE_VALIDATED` — Verified on stationary consented laptop webcam across full concurrent pipeline (FPS, latency, RAM, false alerts).
6. `APPROVED_FOR_ACTIVATION` — Explicit owner promotion record + rollback artifact; only models at stage 6 with `authoritative_for_alerts=True` and `load_status=="READY"` may emit official alerts.

## 4. Registered Models (14 Total)

See [AI_MODEL_INVENTORY.md](AI_MODEL_INVENTORY.md) for byte sizes, verified SHA-256 digests, feature flags, and fallback strategies for all 14 registered models.
