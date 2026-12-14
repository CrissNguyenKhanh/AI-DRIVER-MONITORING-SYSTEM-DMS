# SafeDrive AI — Phone V2 Final Evaluation & Provenance Report (V14)

- **Date:** 2026-12-15
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Scope:** Forensic provenance audit (Stage 1 duplicate detection → authentic 30-epoch Stage 2 recovery from `Phone_V2_Stage2_Verify/`), isolated CPU FP32 ONNX exports (`960×960` reference + `640×640` experimental), PyTorch↔ONNX positive & negative parity, controlled multi-threshold comparison, and promotion gate verdict.

---

## 1. Executive Summary & Provenance Resolution

> [!IMPORTANT]
> **Authentic 30-Epoch Phone V2 Stage 2 Recovered, Exported & Integrated as `INTEGRATED_SHADOW` (`alert_authorized: false`)**
>
> 1. **Initial V13 Forensic Catch:** The earlier contents of `Phone_V2_Stage2/` were byte-identical to 20-epoch Stage 1 (`67494fd8...`, `name=phone_v2_stage1`). SafeDrive AI refused to mislabel them and added a permanent SHA-256 provenance guard in `phone_stage2.py`.
> 2. **V14 Authentic Stage 2 Recovery:** The operator extracted the authentic 30-epoch Kaggle run (`run_name=phone_v2_stage2_20261214_150828`, `epochs=30`, `best.pt` SHA-256 `15af4440...`, best validation `mAP50=65.69%`, `mAP50-95=44.47%` at epoch 27) into `Phone_V2_Stage2_Verify/`. After cryptographic & metadata verification, the verified files were installed into `Phone_V2_Stage2/` (preserving `hard_negatives/`).
> 3. **ONNX Export & Exact Parity:** Exported BOTH **`phone_v2_stage2.onnx` (`960×960`, SHA-256 `7481aca3...`)** and **`.runtime/phone_v2_stage2_640.onnx` (`640×640` experimental, SHA-256 `656733c9...`)** with ONNX Checker PASS and **100% PyTorch↔ONNX parity** — including bit-exact positive box parity (`conf=0.8791`, `0.0 px` diff) on real webcam phone imagery!
> 4. **Promotion Gate Verdict (Strict):** Keep **`phone_yolo.onnx` (V1, 640)** as active default visibility baseline (`DMS_PHONE_MODEL_SELECT=v1_onnx`) and keep **`phone_v2_stage2`** in **`INTEGRATED_SHADOW` / AI Engineering Test Center** (`PHONE_V2_STAGE2_ENABLED=0` default, `alert_authorized: false`) until:
>    - an **independent driver-disjoint positive + hard-negative holdout** confirms `FP <= 5.0%` and recall `>= V1` (the 200 mouse/wallet images were Stage 2 training data and verify training-fit only), AND
>    - CPU P95 latency (`1,239 ms` at 960; `700 ms` at 640 vs `350–400 ms` laptop target) and physical webcam validation are signed off.

---

## 2. Verified Artifact Inventory & SHA-256 Provenance

| Artifact Path (under `DiQuaMuaHaa/ai_artifacts/`) | Size (Bytes) | Optimizer Stripped | Run Name / Epochs | SHA-256 | Provenance Verdict |
|---|---:|:---:|---|---|---|
| `Phone_V2_Stage1/models/best.pt` | `19,200,858` | Yes | `phone_v2_stage1` / 20 ep | `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d` | Verified Stage 1 best (`ultralytics 8.4.236`, blocked from Stage 2) |
| `Phone_V2_Stage1/models/phone_v2_stage1.onnx` | `38,105,128` | — | Stage 1 960 FP32 ONNX | `e90360d5cbb87bf592f33f3182ed9b25529abdb8c6a93928d3008a8907172f03` | Exported Stage 1 ONNX (Shadow / Test Center only) |
| `Phone_V2_Stage2/models/best.pt` | `19,202,330` | Yes | `phone_v2_stage2_20261214_150828` / **30 ep** | **`15af4440dd2cd307fd3e10a6eb5b442b5bb1663574df8d35e3ea78c5744ba5d7`** | **Verified Authentic Stage 2 best** (`ultralytics 8.4.237`, `names={0: 'cell phone'}`) |
| `Phone_V2_Stage2/models/last.pt` | `19,202,330` | Yes | `phone_v2_stage2_20261214_150828` / 30 ep | `349c510f91ae1483c73d363645e90ca729f1c4eec9c56da37a020baef2b55319` | Verified Authentic Stage 2 last |
| `Phone_V2_Stage2/backups/best_latest.pt` | `94,882,147` | No (`has_opt=True`) | `epoch=26` (ep 27), `best_fitness=0.44468` | `248aab032c706d0b029281536157dab69f300a65da5e2b83b025a4649c7fc84c` | Verified Stage 2 full resume checkpoint |
| `Phone_V2_Stage2/models/phone_v2_stage2.onnx` | `38,105,128` | — | Stage 2 **960 Reference** ONNX | **`7481aca36d0071b4e98913fa656b01326ba2b866434f7e91dd6f59a26f89f061`** | **Exported & Parity-Verified (`INTEGRATED_SHADOW`)** |
| `.runtime/phone_v2_stage2_640.onnx` | `37,895,124` | — | Stage 2 **640 Experimental** ONNX | **`656733c950d22e33d2b57fa8d3c632157c66f2b390555151ab180996a0741469`** | **Exported & Parity-Verified (Experimental)** |
| `Phone_V2_Stage2/hard_negatives/train/images/` | 200 JPEGs | — | 100 mouse + 100 wallet | Local only (`.gitignore`) | **Stage 2 training negatives ONLY** (NOT independent holdout) |

---

## 3. Isolated ONNX Export & PyTorch↔ONNX Parity Proof

Exported using `scripts/Export-PhoneYoloOnnx.py` with isolated `.runtime/onnx_pkg` (`onnx==1.17.0 protobuf==4.25.5`, zero mutation to `D:/python` or sibling `.venv`).

| Model | Input Contract | Output Contract | Opset | ONNX Checker | Negative Parity (8 images) | Positive Phone Parity (Full-frame webcam) |
|---|---|---|---|---|---|---|
| **Stage 1 (`960`)** | `images [1,3,960,960]` RGB NCHW `[0..1]` | `output0 [1,5,18900]` (`cell phone`) | 17 | **PASS** | `max_diff=0.00793`, `0/8` box diffs | `conf=0.8434` |
| **Stage 2 (`960` Ref)** | `images [1,3,960,960]` RGB NCHW `[0..1]` | `output0 [1,5,18900]` (`cell phone`) | 17 | **PASS** | `max_diff=0.00470`, `0/8` box diffs (`0` boxes) | **PyTorch `0.8791 [145.5, 335.2, 117.2, 263.8]` == ONNX `0.8791 [145.5, 335.2, 117.2, 263.8]` (`0.0 px` diff)** |
| **Stage 2 (`640` Exp)** | `images [1,3,640,640]` RGB NCHW `[0..1]` | `output0 [1,5,8400]` (`cell phone`) | 17 | **PASS** | `max_diff=0.00304`, `0/8` box diffs (`0` boxes) | `conf=0.8627` |

---

## 4. Model Comparison — Validation Baselines & Controlled 200-Image Evaluation

### 4.1 Kaggle Validation Metrics (Training Artifacts — NOT Independent Test)

| Model | Input | Precision | Recall | mAP50 | mAP50-95 | AP Small | Source |
|---|---:|---:|---:|---:|---:|---:|---|
| `yolo11n.pt` pretrained | 640 | — | — | `49.00%` | `34.59%` | `10.23%` | `Phone_V2_Stage1/reports/baseline_comparison.json` |
| `yolo11s.pt` pretrained | 640 | — | — | `62.42%` | `45.84%` | `18.71%` | `Phone_V2_Stage1/reports/baseline_comparison.json` |
| `yolo11s.pt` pretrained | 960 | — | — | `65.07%` | `47.83%` | `24.44%` | `Phone_V2_Stage1/reports/baseline_comparison.json` |
| **Phone V2 Stage 1** (ep 20) | 960 | `73.50%` | `57.93%` | `62.85%` | `42.58%` | — | `Phone_V2_Stage1/training/results.csv` |
| **Phone V2 Stage 2** (ep 27 best / ep 30 last) | 960 | `72.52%` / `71.58%` | `61.14%` / `62.11%` | **`65.69%`** / `65.48%` | **`44.47%`** / `44.44%` | — | `Phone_V2_Stage2/training/results.csv` (verified local) |

### 4.2 Controlled 200-Image Negative Comparison (CPU ORT, 2 Threads, Same Letterbox + NMS `iou=0.50`)

> [!WARNING]
> **Evaluation Scope Distinction (Non-Negotiable):**
> - For **Phone V1 (`phone_yolo.onnx`)** and **Phone V2 Stage 1**, these 200 images (`100` mouse + `100` wallet) are **unseen negatives**.
> - For **Phone V2 Stage 2**, these 200 images were **included in Stage 2 training**. Stage 2's `0.0%` FP result below confirms **training-set hard-negative fit ONLY** — it does **NOT** prove unseen generalization until an independent holdout is evaluated!
> - **Same-Resolution vs Deployment Comparison:** Compare `V1 (640)` vs `Stage 1 (640)` vs `Stage 2 (640)` for controlled `640×640` comparisons; compare `Stage 1 (960)` vs `Stage 2 (960)` for controlled `960×960` comparisons; compare `V1 (640)` vs `Stage 2 (960)` for deployment-configuration latency/quality trade-offs.

| Model | Role / Resolution | Size (MiB) | Mean Latency (ms) | P95 Latency (ms) | FP @0.40 (Mouse / Wallet) | FP @0.50 (Mouse / Wallet) | FP @0.60 (Mouse / Wallet) | FP @0.70 (Mouse / Wallet) | Dataset Role |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| **`phone_yolo.onnx` (V1)** | Active Baseline (`640`) | `11.60` | **`149.12`** | **`245.30`** | `37.0%` (`36%`/`38%`) | `19.5%` (`7%`/`32%`) | `11.5%` (`2%`/`21%`) | `5.5%` (`2%`/`9%`) | Unseen negatives |
| **`phone_v2_stage1.onnx`** | Stage 1 Ref (`960`) | `36.34` | `1,113.40` | `1,856.25` | `55.5%` (`75%`/`36%`) | `52.5%` (`73%`/`32%`) | `45.0%` (`68%`/`22%`) | `44.0%` (`67%`/`21%`) | Unseen negatives |
| **`phone_v2_stage1_640.onnx`** | Stage 1 Exp (`640`) | `36.14` | `416.92` | `753.36` | `69.5%` (`69%`/`70%`) | `63.5%` (`64%`/`63%`) | `52.0%` (`46%`/`58%`) | `31.0%` (`17%`/`45%`) | Unseen negatives |
| **`phone_v2_stage2.onnx`** | **Stage 2 Ref (`960`)** | `36.34` | `848.09` | `1,239.38` | **`0.0%`** (`0%`/`0%`) | **`0.0%`** (`0%`/`0%`) | **`0.0%`** (`0%`/`0%`) | **`0.0%`** (`0%`/`0%`) | **Training-fit ONLY** |
| **`phone_v2_stage2_640.onnx`** | **Stage 2 Exp (`640`)** | `36.14` | `366.77` | `699.51` | **`0.0%`** (`0%`/`0%`) | **`0.0%`** (`0%`/`0%`) | **`0.0%`** (`0%`/`0%`) | **`0.0%`** (`0%`/`0%`) | **Training-fit ONLY** |

### 4.3 Positive Sanity Check (Real Webcam Phone Photo — Unseen by All Models)

On full-frame laptop webcam photo (`media_1795966933631_464a2112.jpg`, real iPhone held in hand):
- `phone_yolo.onnx` (V1, 640): `1` box, confidence **`0.4705`**
- `phone_v2_stage1.onnx` (960): `1` box, confidence **`0.8434`**
- `phone_v2_stage2.onnx` (960): `1` box, confidence **`0.8791`** (identical to PyTorch `best.pt`: `0.8791`, `0.0 px` diff!)
- `phone_v2_stage2_640.onnx` (640): `1` box, confidence **`0.8627`**

*(Confirms Stage 2 did NOT collapse to empty predictions and retains strong positive phone detection alongside hard-negative suppression.)*

---

## 5. DMS Operating Point & Promotion Gate Verdict

| Gate Criterion (V13/V14) | Phone V1 (`640`) | Phone V2 Stage 2 (`960`) | Phone V2 Stage 2 (`640` Exp) |
|---|---|---|---|
| Provenance & SHA-256 Verified | PASS | **PASS** (`15af4440...` / `7481aca3...`) | **PASS** (`656733c9...`) |
| ONNX Checker & PyTorch Parity | PASS | **PASS** (`0/8` neg + `0.0 px` pos parity) | **PASS** |
| Independent Holdout (`FP <= 5%`, recall `>= V1`) | `PENDING` (5.5% @0.70 on 200 neg) | **`PENDING`** (needs independent holdout!) | **`PENDING`** (needs independent holdout!) |
| Laptop CPU Latency (`P95 <= 350–400 ms` target) | **PASS (`245.3 ms` P95)** | **FAIL on CPU (`1,239.4 ms` P95)** | **BORDERLINE (`366.8 ms` mean / `699.5 ms` P95)** |
| Live Physical Webcam Validation | `PENDING` | **`PENDING`** | **`PENDING`** |
| **Current Deployment Decision** | **Keep Active Visibility Baseline** | **`INTEGRATED_SHADOW` / Test Center** | **Experimental Candidate** |

**Next Steps to Promote Stage 2:**
1. Collect an **independent holdout dataset** (`>= 200` unseen positives + `>= 200` unseen hard negatives — wallets, mice, remotes, glasses cases, bare hands under new lighting/angles — deduplicated via SHA-256 + pHash against Stage 2's 5,481 train images) and keep threshold calibration strictly separate from final holdout scoring.
2. Evaluate with `scripts/Evaluate-PhoneModels.py --dataset-role independent_holdout` across both `640` and `960` variants.
3. For CPU laptop production without GPU, prioritize either validating the `640×640` variant or training a lighter `yolo11n` / `640` Stage 2 variant so P95 latency stays within `<= 350–400 ms`.
