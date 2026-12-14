# SafeDrive AI — Phone V2 Final Evaluation & Provenance Report (V13)

- **Date:** 2026-12-15
- **Workspace:** `D:/mirofish/dms-master-v3/`
- **Branch:** `feat/safedrive-ai-v9-evidence`
- **Scope:** Forensic artifact verification, isolated CPU FP32 ONNX export & PyTorch↔ONNX parity, multi-threshold hard-negative comparison, and independent holdout / Stage 2 promotion gate protocol.

---

## 1. Executive Summary & Critical Forensic Finding

> [!WARNING]
> **CRITICAL PROVENANCE FINDING — `Phone_V2_Stage2/` CONTAINS AN EXACT DUPLICATE OF `Phone_V2_Stage1`**
>
> Forensic inspection of every checkpoint, backup, config, and training report unpacked into `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/` (timestamp `2026-12-14 23:57`) proved that **100% of the model weights and training metadata are byte-for-byte identical to `Phone_V2_Stage1`** (20 epochs, `run_name=phone_v2_stage1`, `mAP50=0.62851`, `mAP50-95=0.42577`). The reported 30-epoch Stage 2 checkpoint (`mAP50=65.6%`, `5481` train images with `200` hard negatives) is **not present** in `D:/mirofish/dms-master-v3/`.
>
> **Engineering Decision (Non-Negotiable):**
> 1. SafeDrive AI **refused to mislabel Stage 1 as `phone_v2_stage2.onnx`**.
> 2. A cryptographic provenance guard (`KNOWN_STAGE1_CHECKPOINT_SHA256`, `KNOWN_STAGE1_ONNX_SHA256`) was added to `DiQuaMuaHaa/backend/data/dms/phone_stage2.py` so Stage 1 artifacts can **never** impersonate Stage 2.
> 3. The verified **Phone V2 Stage 1** YOLO11s checkpoint was cleanly exported to FP32 ONNX (`phone_v2_stage1.onnx`, 960×960 reference + 640×640 laptop comparison), parity-verified against PyTorch, integrated into `CentralModelRegistry` & AI Engineering Test Center as **`INTEGRATED_SHADOW`**, and benchmarked directly against baseline `phone_yolo.onnx`.
> 4. **Phone V2 Stage 2** remains truthfully **`MISSING`** (`BLOCKED_STAGE1_DUPLICATE_IN_DIR`) until the true 30-epoch Stage 2 `best.pt` is extracted and exported via `scripts/Export-PhoneYoloOnnx.py`.

---

## 2. Forensic Artifact Inventory & SHA-256 Proof

| Artifact Path (under `DiQuaMuaHaa/ai_artifacts/`) | Size (Bytes) | Optimizer Stripped | Epoch / Run Name | SHA-256 | Provenance Verdict |
|---|---:|:---:|---|---|---|
| `Phone_V2_Stage1/models/best.pt` | `19,200,858` | Yes (`has_optimizer=False`) | Epoch 20 / `phone_v2_stage1` | `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d` | **Verified Stage 1 best** (`ultralytics 8.4.236`, `2026-12-14T08:10:43Z`, `names={0: 'cell phone'}`) |
| `Phone_V2_Stage1/models/last.pt` | `19,200,858` | Yes (`has_optimizer=False`) | Epoch 20 / `phone_v2_stage1` | `8115e582a4834488152023f9206bdae85f2b0693488179d6b41fc93328449f0b` | Verified Stage 1 last |
| `Phone_V2_Stage1/backups/best_latest.pt` | `94,881,059` | No (`has_optimizer=True`) | `epoch=19`, `best_fitness=0.42577` | `151146834abe48114f6c2b1e34ce959dd8a546e81ad93ec4b1757e4dcadbd62f` | Verified Stage 1 full resume checkpoint |
| `Phone_V2_Stage2/models/best.pt` | `19,200,858` | Yes | Epoch 20 / `phone_v2_stage1` | `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d` | **STAGE 1 DUPLICATE — BLOCKED** |
| `Phone_V2_Stage2/models/last.pt` | `19,200,858` | Yes | Epoch 20 / `phone_v2_stage1` | `8115e582a4834488152023f9206bdae85f2b0693488179d6b41fc93328449f0b` | **STAGE 1 DUPLICATE — BLOCKED** |
| `Phone_V2_Stage2/backups/best_latest.pt` | `94,881,059` | No | `epoch=19`, `best_fitness=0.42577` | `151146834abe48114f6c2b1e34ce959dd8a546e81ad93ec4b1757e4dcadbd62f` | **STAGE 1 DUPLICATE — BLOCKED** |
| `Phone_V2_Stage2/reports/training_config_v2.json` | `336` | — | `"stage": 1, "epochs": 20` | Identical to Stage 1 | **STAGE 1 DUPLICATE** |
| `Phone_V2_Stage2/SafeDrive_Phone_V2_Stage2_Input.zip` | `33,927,299` | — | 402 entries (`hard_negatives/` + `stage1_best.pt`) | Local Kaggle upload archive | **INPUT ARCHIVE ONLY (not 30-ep output)** |
| `Phone_V2_Stage2/SafeDrive_Phone_V2_Stage2_Kaggle.zip` | `33,927,581` | — | 401 entries (`hard_negatives/` + `stage1_best.pt`) | Local Kaggle upload archive | **INPUT ARCHIVE ONLY (not 30-ep output)** |
| `Phone_V2_Stage2/hard_negatives/train/images/` | 200 JPEGs | — | 100 mouse + 100 wallet (`labels/` empty) | Present | **Stage 2 training negatives ONLY** (not independent holdout) |

*(V14 workspace ZIP scan across `D:/mirofish/` confirmed `SafeDrive_Phone_V2_Stage2_Final.zip` (205.68 MiB) is not present locally; provenance guard remains active and `phone_v2_stage2` stays `MISSING` / `BLOCKED_STAGE1_DUPLICATE_IN_DIR`.)*

---

## 3. Isolated ONNX Export & PyTorch↔ONNX Parity Verification

Exported using `scripts/Export-PhoneYoloOnnx.py` in an isolated dependency overlay (`.runtime/onnx_pkg` with `onnx==1.17.0 protobuf==4.25.5`, zero mutation to `D:/python` or sibling `.venv`).

| Exported Model | Path | Size (Bytes) | Input Contract | Output Contract | Opset | ONNX Checker | PyTorch↔ONNX Parity (8 Real Images) | SHA-256 |
|---|---|---:|---|---|---|---|---|---|
| **Phone V2 Stage 1 (960 Reference)** | `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/phone_v2_stage1.onnx` | `38,105,128` (36.34 MiB) | `images [1, 3, 960, 960]` float32 RGB NCHW `[0..1]` letterbox pad `114` | `output0 [1, 5, 18900]` float32 (`{0: "cell phone"}`) | 17 | **PASS** | `mean_abs_diff ≈ 2.7e-5`, `max_abs_diff = 0.00793`, **0/8 box-count diffs** | `e90360d5cbb87bf592f33f3182ed9b25529abdb8c6a93928d3008a8907172f03` |
| **Phone V2 Stage 1 (640 Laptop Comparison)** | `.runtime/phone_v2_stage1_640.onnx` | `37,895,124` (36.14 MiB) | `images [1, 3, 640, 640]` float32 RGB NCHW `[0..1]` letterbox pad `114` | `output0 [1, 5, 8400]` float32 (`{0: "cell phone"}`) | 17 | **PASS** | **0/8 box-count diffs** | `dc2c83bbfb4e482f0124d62f88fcb436a1308805d62b228a9873779a2dd4e4b7` |

- Contract manifest written: `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage1/models/metadata.json` (aligned to `PHONE_STAGE2_MANIFEST_SCHEMA`, `promotion_gate: "TECHNICAL_VALIDATED"`, `alert_authorized: false`).
- Letterbox inverse coordinate recovery verified in `PhoneStage2Adapter._letterbox()` and `PhoneStage2Adapter.infer_bgr()` (un-pads `dw, dh`, divides by `scale`, normalizes to `[0, 1]` frame coordinates, runs `cv2.dnn.NMSBoxes`).

---

## 4. Model Comparison — Validation Baselines & Live Hard-Negative Benchmark

### 4.1 Kaggle Validation Metrics (Reported From Training Artifacts — NOT Independent Test)

| Model | Input | Precision | Recall | mAP50 | mAP50-95 | AP Small | Source / Status |
|---|---:|---:|---:|---:|---:|---:|---|
| `yolo11n.pt` pretrained | 640 | — | — | `49.00%` | `34.59%` | `10.23%` | `Phone_V2_Stage1/reports/baseline_comparison.json` |
| `yolo11s.pt` pretrained | 640 | — | — | `62.42%` | `45.84%` | `18.71%` | `Phone_V2_Stage1/reports/baseline_comparison.json` |
| `yolo11s.pt` pretrained | 960 | — | — | `65.07%` | `47.83%` | `24.44%` | `Phone_V2_Stage1/reports/baseline_comparison.json` |
| **Phone V2 Stage 1** (20 ep) | 960 | `73.50%` | `57.93%` | `62.85%` | `42.58%` | — | `Phone_V2_Stage1/training/results.csv` (epoch 20; verified local checkpoint) |
| **Phone V2 Stage 2** (30 ep) | 960 | `72.1%*` | `61.5%*` | `65.6%*` | `44.4%*` | — | **UNVERIFIED — checkpoint missing from local workspace** (`*` user-reported training val) |

### 4.2 Direct Controlled Hard-Negative Benchmark (200 Unseen Negative Images for V1 & Stage 1)

**Dataset:** `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/hard_negatives/train/images/` — **200 real negative images** (`100` computer mouse, `100` wallet, zero phones).
- **Validity scope:** Neither `phone_yolo.onnx` (V1) nor `phone_v2_stage1.onnx` (Stage 1) saw these 200 images during training, so this is a **valid unseen negative FP comparison** between V1 and Stage 1.
- **Stage 2 caveat:** Because these 200 images were used inside Stage 2 training, once true Stage 2 arrives, running Stage 2 on these 200 images checks **training-set fit only** — **never generalization**.
- **Runtime:** ONNX Runtime `CPUExecutionProvider`, 2 intra-op threads, identical letterbox + NMS (`iou=0.50`) evaluator (`.runtime/v13_phone_model_comparison.json`).

| Model | Size (MiB) | Input | Mean Latency (ms) | P95 Latency (ms) | FP Rate @0.40 (Mouse / Wallet) | FP Rate @0.50 (Mouse / Wallet) | FP Rate @0.60 (Mouse / Wallet) | FP Rate @0.70 (Mouse / Wallet) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **`phone_yolo.onnx` (Baseline V1)** | `11.60` | 640 | **`149.12`** | **`245.30`** | `37.0%` (`36%` / `38%`) | **`19.5%`** (`7%` / `32%`) | **`11.5%`** (`2%` / `21%`) | **`5.5%`** (`2%` / `9%`) |
| **`phone_v2_stage1.onnx` (960 Ref)** | `36.34` | 960 | `1,113.40` | `1,856.25` | `55.5%` (`75%` / `36%`) | `52.5%` (`73%` / `32%`) | `45.0%` (`68%` / `22%`) | `44.0%` (`67%` / `21%`) |
| **`phone_v2_stage1_640.onnx` (640)** | `36.14` | 640 | `416.92` | `753.36` | `69.5%` (`69%` / `70%`) | `63.5%` (`64%` / `63%`) | `52.0%` (`46%` / `58%`) | `31.0%` (`17%` / `45%`) |

*(All `fp_per_image` values matched `fp_rate` identically because at most 1 box survived NMS per negative image across all 3 models.)*

### 4.3 Critical Quantitative Takeaways

1. **Stage 1 MUST NOT replace Baseline V1:**
   - On computer mice, Stage 1 (960) produces **67%–75% false positives** even at `conf=0.70` (versus **2%** for Baseline V1 at `conf=0.60–0.70`!).
   - On wallets, Stage 1 (960) produces **21%–36% false positives** (versus **9%** for V1 at `conf=0.70`).
   - At `conf=0.70`, Stage 1 (960) has **8× higher false-positive rate (`44.0%` vs `5.5%`)** AND **7.5× slower CPU latency (`1,113 ms` vs `149 ms`, P95 `1,856 ms` vs `245 ms`)**!
2. **Why Stage 1 fails on mice/wallets:** Fine-tuning single-class `cell phone` without negative distractors caused Stage 1 to fire with high confidence (`>0.70`) on hand-sized dark rectangular/rounded objects (especially computer mice). This quantitatively validates why hard-negative mining (Stage 2) was necessary.
3. **Downscaling a 960-trained model to 640 (`phone_v2_stage1_640.onnx`):** Cuts latency by **2.67×** (`417 ms` vs `1,113 ms`), and lowers high-threshold mouse FP (`17%` vs `67%` at `0.70`), but doubles wallet FP (`45%` vs `21%` at `0.70`). Therefore any 640 runtime candidate for Stage 2 must be **explicitly re-evaluated on both positive recall AND independent negatives** before adoption.

---

## 5. DMS Operating Point Recommendation

| Context | Active Recommendation | Operating Threshold | Rationale |
|---|---|---|---|
| **Current Default DMS Visibility Pipeline** | Keep **`phone_yolo.onnx` (V1, 640)** as active baseline (`DMS_PHONE_MODEL_SELECT=v1_onnx`) | `conf >= 0.55–0.60` + temporal confirmation + `PhoneGazeHandIntelligence` (shadow) | Lowest CPU latency (`149 ms`), lowest unseen mouse/wallet FP (`11.5%` at `0.60`, `5.5%` at `0.70`), already integrated with visibility-only safety policy. |
| **Phone V2 Stage 1 (`phone_v2_stage1.onnx`)** | Keep **`INTEGRATED_SHADOW` / Test Center ONLY** (`PHONE_V2_STAGE1_ENABLED=0` default, `alert_authorized=false`) | Diagnostic inspection only | High FP on mice (`67–75%`) and heavy CPU cost (`1.11 s` mean at 960) disqualify it from active alerting. |
| **Phone V2 Stage 2 (`phone_v2_stage2.onnx`)** | **`MISSING` (`BLOCKED_STAGE1_DUPLICATE_IN_DIR`)** until authentic 30-epoch checkpoint is placed & evaluated | Promote only after meeting Section 6 gates | Must prove BOTH dramatic negative FP drop on **independent** mice/wallets/remotes/hands AND acceptable positive phone recall + viable CPU latency. |

---

## 6. Independent Holdout Protocol & One-Command Stage 2 Integration

Because the workspace currently has **no independent labeled holdout test set** (the 200 mouse/wallet images are Stage 2 training data, and the 214 Kaggle test images are not present locally), follow this exact non-fabricated protocol once true Stage 2 is downloaded:

### Step A — Place Authentic Stage 2 Checkpoint & Export ONNX
1. Verify on Kaggle that your Stage 2 download is the **30-epoch run** (check `training/args.yaml` shows `epochs: 30` and SHA-256 of `best.pt` is **NOT** `67494fd89a2a7a48810b6513dfc4137b57ff2001e5d80dff557bec59e550f58d`).
2. Extract to `DiQuaMuaHaa/ai_artifacts/Phone_V2_Stage2/`.
3. Export & parity-check in one command (uses isolated `.runtime/onnx_pkg`):
   ```powershell
   & "D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe" scripts/Export-PhoneYoloOnnx.py `
     --pt "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\best.pt" `
     --out "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\phone_v2_stage2.onnx" `
     --meta "DiQuaMuaHaa\ai_artifacts\Phone_V2_Stage2\models\metadata.json" `
     --stage 2 --imgsz 960 --extra-sys-path ".runtime\onnx_pkg"
   ```
4. Set `PHONE_V2_STAGE2_ENABLED=1` and `PHONE_V2_STAGE2_SHA256=<exported_sha256>` in `DiQuaMuaHaa/backend/.env` to enable shadow evaluation in the AI Engineering Test Center.

### Step B — Independent Holdout Collection & Deduplication Rules
Collect an **independent holdout set** (`>= 200` positive phone images + `>= 200` hard-negative images across **new** drivers/lighting/cameras):
- **Positives (required subgroups):** hand-held looking down, phone near ear, small/distant phone, partially occluded phone, phone idle on mount/table.
- **Independent hard negatives (required subgroups):** wallet (new lighting/angles), computer mouse, TV/AC remote, dark rectangular objects (glasses case, power bank, notebook), bare raised hands, empty cabin frames.
- **Deduplication gate:** Compute SHA-256 + perceptual hash (pHash/dHash, Hamming distance <= 6) against ALL 5,481 Stage 2 train images and 720 val images; reject any near-duplicate before scoring.

### Step C — Mandatory Promotion Gates Before Official Alert Authority
1. `ARTIFACT_AVAILABLE`: Valid `phone_v2_stage2.onnx` + `metadata.json` with SHA-256 != Stage 1 (`67494fd8...` / `e90360d5...`).
2. `TECHNICAL_VALIDATED`: ONNX checker PASS + PyTorch↔ONNX box parity PASS + `classes == ["cell phone"]`.
3. `OFFLINE_EVALUATED`: Independent holdout **FP rate <= 5.0%** on unseen mice/wallets/remotes/hands AND positive recall **>= V1 baseline** at the chosen operating threshold, with documented latency/FPS budget (`< 350–400 ms` P95 target for >= 2.5 Hz async laptop operation, or explicit 640-trained model).
4. `LIVE_VALIDATED`: Live laptop webcam validation checklist (`docs/ai/AI_LIVE_VALIDATION_CHECKLIST.md`) signed off across all 10 Phone + Gaze + Hand scenarios.
5. `APPROVED_FOR_ACTIVATION`: Explicit operator sign-off; until then, `alert_authorized` MUST remain `false`.
