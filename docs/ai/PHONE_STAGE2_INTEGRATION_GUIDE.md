# SafeDrive AI — Phone V2 Stage 2 Integration Guide

Phone V2 Stage 2 is currently training on Kaggle starting from `Phone_V2_Stage1/models/best.pt` with 200 additional hard-negative images (`mouse`, `wallet`, etc.). The repository is **100% ready** for zero-friction shadow drop-in once Kaggle finishes exporting the ONNX model.

---

## 1. Required Export Artifacts

Place the exported ONNX artifact and reviewed manifest into `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/`:

1. `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx` (FP32 ONNX, single class `0: phone`, opset 17).
2. `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/metadata.json` conforming to `PHONE_STAGE2_MANIFEST_SCHEMA` (`backend/data/dms/phone_stage2.py`):

```json
{
  "name": "SafeDrive Phone V2 Stage 2",
  "version": "2.0.0",
  "stage": 2,
  "architecture": "yolo11s",
  "format": "ONNX",
  "input": { "name": "images", "imgsz": 960, "dtype": "float32", "color": "RGB" },
  "output": { "classes": ["phone"] },
  "onnx_sha256": "<64-hex-sha256-of-phone_v2_stage2.onnx>",
  "evaluation": {
    "hard_negatives_evaluated": true,
    "holdout_fp_rate": null,
    "holdout_map50": null
  },
  "validation": {
    "driver_independent_verified": false,
    "webcam_verified": false,
    "production_ready": false
  }
}
```

## 2. Compute SHA-256 & Run Side-by-Side Hard Negative Evaluation

```powershell
# 1. Compute SHA-256
(Get-FileHash DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx -Algorithm SHA256).Hash.ToLower()

# 2. Evaluate V1 Baseline vs Stage 2 on the SAME holdout/hard-negative set
$py = 'D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
& $py scripts/Evaluate-PhoneModels.py --model DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx --negatives-dir <HOLDOUT_NEGATIVES_DIR> --conf 0.40
& $py scripts/Evaluate-PhoneModels.py --model DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/models/phone_v2_stage2.onnx --negatives-dir <HOLDOUT_NEGATIVES_DIR> --conf 0.40
```

> **Important:** Evaluate Stage 2 on an **independent holdout** of wallets, remotes, mice, power banks, bottles, hands near face, and phone-free cabin scenes — NOT solely on the 200 training hard negatives (where V1 baseline scored **37.0% FP**).

## 3. Enable Shadow Mode (Opt-In)

Set in `DiQuaMuaHaa/backend/.env` (never commit `.env`):

```dotenv
PHONE_V2_STAGE2_ENABLED=1
PHONE_V2_STAGE2_SHA256=<reviewed-64-hex-sha256>
DMS_PHONE_MODEL_SELECT=v2_stage2
```

Verify in Engineering Mode → **Central AI Model Registry** (`GET /api/dms/models/registry`) that `phone_v2_stage2` reports `load_status: SHADOW` and `phone_selection.selected: v2_stage2`.

## 4. Promotion & Rollback Criteria

- **Promote to Active Visibility Detector ONLY IF:**
  - Holdout phone recall does not regress vs `phone_yolo.onnx`.
  - Independent hard-negative FP rate improves substantially over V1's 37.0% baseline (target `< 5%` on holdout wallets/mice/remotes).
  - Laptop CPU P95 latency stays within async phone budget (`<= 200 ms`).
  - Stationary webcam validation passes without flickering false boxes.
- **Instant Rollback:** Set `PHONE_V2_STAGE2_ENABLED=0` and `DMS_PHONE_MODEL_SELECT=v1_onnx`, then restart backend. `phone_yolo.onnx` resumes immediately.
