# SafeDrive AI artifact and local startup audit — 2026-12-13

Scope: current worktree `D:/mirofish/dms-master-v3`, read-only model/runtime inspection. File sizes and SHA-256 below were measured from local bytes. No checkpoint was deserialized, model trained, detector copied, CNN flag enabled, database changed, or webcam opened. Existing dirty work was preserved.

## Complete recursive `DiQuaMuaHaa/ai_artifacts/` inventory

The directory contains **14 regular files** and no reparse points. Paths are relative to `DiQuaMuaHaa/ai_artifacts/`. There is no separate manifest file: the Yawning preprocessing report contains a 1,447-entry manifest. Eye State has no sample/split manifest in this directory.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `checkpoints/best_model_v1.pth` | 6,215,347 | `acbbf6cce9b93edb61c30dbba96c957885ba04b790fb2945557784083817e2fe` |
| `evaluations/test_report.json` | 693 | `fd8f5c9f7c7f1e7b4fc8d2f0078dd382924b8a80e222f186533cd3a6ab147122` |
| `evaluations/training_history.json` | 1,702 | `74da221653b5e4f7eb43feaef01cb4a091ca084fcf4f5ee42b67366f34f68d12` |
| `models/eye_state_v1.onnx` | 6,089,253 | `94c1465f5e25268e9b7d9d648b76fd7521543069b4aea133c5fe66339aa537b9` |
| `models/metadata.json` | 1,453 | `6345036dff9cefe4d8dde26c6744539b3e1100edaf2bc473031f7d6abfd74978` |
| `models/yawning_v1.onnx` | 6,089,255 | `ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6` |
| `yawning/checkpoints/best_model_v1.pth` | 6,215,539 | `3dc54d17a2dd35b1d1f617b5b5cbca195591494bca57eaa49fca50671a514` |
| `yawning/evaluations/confusion_matrix.png` | 36,429 | `b2d213665fe7eda9a0f7b4901049d78b27ed388a31d74f59df68bf8c835d19a5` |
| `yawning/evaluations/preprocessing_report.json` (embedded manifest) | 391,310 | `e010bd9d9c2c73927b56d53d07fe1b4f197f06a9aeb8c92649b1422083f96122` |
| `yawning/evaluations/test_report.json` | 579 | `fb73cefaf6c2a934ab24acd8d6fe578a776d8313d1153ddd71b63ae7ffa5f0b99` |
| `yawning/evaluations/training_curves.png` | 91,425 | `b864a67e17fc1ada66389c291d1da1a3951ef80c7b59a87ca9c9115098f03464` |
| `yawning/evaluations/training_history.json` | 2,262 | `5e3005e503d74943df5bc4e69617bafbbb65871c732a56d4c8dcd5337ea4fc69` |
| `yawning/models/metadata.json` | 2,173 | `e8f99fbe83474803299fc88e6ca81cdb52b0e132367bdf0bee041adcc91e8a7d` |
| `yawning/models/yawning_v1.onnx` | 6,089,255 | `ff7d357509e476906db763705f70c66c54ea672d3aaeaa023d1d7aeadf6772e6` |

The two `yawning_v1.onnx` copies have identical size and SHA-256. This is byte identity, not a reason to relocate or delete either copy. The SHA-256 embedded in each model's metadata matches its ONNX file. The remaining inventory hashes have no independent signed/supplied hash manifest against which to verify provenance.

## Completeness and technical checks

- **Eye State V1:** The five declared files are present: ONNX, metadata, checkpoint, test report, training history. The ONNX checker and actual ONNX Runtime CPU forward on a generated tensor passed in this audit (`image` 1×3×96×96 to `logits` 1×2). The supplied 217/218 offline test result is not an independently verified driver/session holdout. No standalone dataset manifest, consent/license provenance, or real webcam validation was found. Eye State remains an optional OFF diagnostic; EAR/PERCLOS owns alerts.
- **Yawning V1:** Eight of the nine files declared in the supplied intake are present in `yawning/`. The missing ninth is `models/blaze_face_short_range.tflite`; metadata also requires this file. The ONNX checker and actual ONNX Runtime CPU forward on a generated tensor passed (`image` 1×3×224×224 to `logits` 1×2). The preprocessing report records 1,448 originals, 1,447 valid crops, one failure and an embedded 1,447-entry manifest; it says `subject_independent_verified=false`. The supplied 342/346 offline result is not webcam or new-driver evidence. Live yawning ROI remains `UNAVAILABLE`, and MAR alone owns yawning alerts.

## Detector provenance and recovery

An exact filename search across the active worktree, adjacent DMS repository and examined user cache found **no** `blaze_face_short_range.tflite` and **no training notebook (`*.ipynb`)**. Local JSON reports/metadata name “MediaPipe BlazeFace Short Range” and specify confidence 0.5, 20% box margin, image-bound clipping, multiple-face rejection, RGB 224×224 aspect-preserving LANCZOS with black padding and ImageNet normalization. They do **not** identify the training asset's download URL, package/version, SHA-256, or exact training script. The Yawning metadata labels its benchmark hardware **Kaggle CPU**; Eye State metadata labels **Colab CPU**. The training detector's exact byte provenance therefore cannot be established from these files.

Two locally installed MediaPipe packages contain `modules/face_detection/face_detection_short_range.tflite`: version 0.10.21 under `D:/python` and version 0.10.9 in the adjacent DMS virtualenv. Both local files are 229,714 bytes with SHA-256 `bbff11cebd1eb27a1e004cae0b0e63ec8c551cbf34a4451148b4908b8db3eca8`. The previous integration smoke test initialized the MediaPipe Tasks detector with the latter file on a generated blank image. Its name and successful initialization **do not establish** byte identity with the absent training asset or crop parity. Neither copy was installed into `ai_artifacts/`.

Preferred recovery: obtain the original training notebook/script and detector file from the actual Colab/Kaggle run output or storage, with package/version, origin URL and a trusted SHA-256. Verify the file's hash and MediaPipe Tasks load contract; place the reviewed bytes at `ai_artifacts/yawning/models/blaze_face_short_range.tflite` and configure the matching `YAWNING_CNN_DETECTOR_SHA256` only for controlled shadow validation. Compare face boxes and final model input crops against saved training preprocessing on consented/frozen samples, including no-face/multiple-face cases, then repeat independent grouped evaluation. If the original asset is unrecoverable, the local MediaPipe file is only a **replacement candidate** requiring this parity and quality evaluation; do not claim it was the training detector or enable CNN alert authority.

## MySQL 2003 and webcam startup

The prior integration preflight failed at the read-only MySQL probe with OperationalError 2003. At this audit, XAMPP `mysqld` was running (observed process start 2026-12-13 16:35:33 local), listening on 3306, and a fresh `Start-DmsDevelopment.ps1 -PythonPath <existing project venv> -NoExternalIntegrations -CheckOnly` **passed**, including read-only `SELECT 1`. The existing backend `.env` is present with database configuration names set; its loopback/default-port settings match the current listener. No values or credentials are included here. The former failure is consistent with transient MySQL unavailability; the exact historical reason cannot be proven without service logs. No `.env` edit or database migration is indicated by the current result.

For a stationary, consented local webcam session, ensure MySQL is running in the existing XAMPP control panel, then from the current worktree run:

```powershell
$dmsPython = 'D:\mirofish\AI-DRIVER-MONITORING-SYSTEM-DMS\.venv\Scripts\python.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython -NoExternalIntegrations -CheckOnly
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Start-DmsDevelopment.ps1 -PythonPath $dmsPython -NoExternalIntegrations
```

Open `https://127.0.0.1:5173/test3` in a browser, use the existing authorized login and session flow, grant camera permission, and follow `docs/reviews/DMS-V6.3-WEBCAM-ACCEPTANCE.md`. The launcher starts backend 8000 and frontend 5173 only after preflight; `-NoExternalIntegrations` suppresses Telegram. Stop only launcher-owned processes with `scripts/Stop-DmsDevelopment.ps1`. Browser/webcam, physical alert accuracy, and simultaneous performance remain **NOT VERIFIED** in this audit. Keep Eye State and Yawning CNN flags OFF; missing Yawning detector remains a separate blocker even though general app startup now passes.

Validation scope: directory hash inventory, metadata/report aggregate inspection, local filename/notebook/cache search, ONNX checker and CPU forward for both models, process/port inspection and read-only launcher preflight. No full regression suite was rerun because no runtime/architecture code changed.
