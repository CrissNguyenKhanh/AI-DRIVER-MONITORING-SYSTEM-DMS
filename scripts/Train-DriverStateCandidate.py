"""Compare offline Random Forest and histogram boosting on consented grouped labels.

No runtime loading or safety alert promotion occurs. Artifacts, when export is
available, are written only to the ignored .runtime/models/candidates folder.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import time
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
EVALUATOR = Path(__file__).with_name("Evaluate-DriverState.py")
spec = importlib.util.spec_from_file_location("driver_state_evaluation", EVALUATOR)
evaluation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evaluation)
OUTPUT_DIR = ROOT / ".runtime" / "models" / "candidates"


def prepare(dataset: dict) -> list[dict]:
    recordings = evaluation.validate(dataset, allow_synthetic=False)
    evaluation.require(all(row["source"] == "independent_real" for row in recordings),
                       "independent_real_data_required")
    evaluation.require(any(row["split"] == "validation" for row in recordings),
                       "independent_validation_split_required")
    for split in ("train", "validation", "test"):
        groups = [row for row in recordings if row["split"] == split]
        evaluation.require(len({row["recording_token"] for row in groups}) >= 2,
                           f"insufficient_{split}_recordings")
        counts = {state: sum(window["truth"] == state for row in groups
                             for window in row["windows"]) for state in evaluation.STATES}
        evaluation.require(all(counts.values()), f"insufficient_{split}_truth_classes")
    return recordings


def train(dataset: dict, *, export: bool = False) -> dict:
    recordings = prepare(dataset)
    try:
        import sklearn
        from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
        from sklearn.inspection import permutation_importance
    except ImportError as error:
        raise RuntimeError("scikit_learn_required_for_offline_training") from error
    train_rows = [window for row in recordings if row["split"] == "train"
                  for window in row["windows"] if window["truth"] != "UNOBSERVABLE"]
    x_train = [evaluation.feature_vector(row["features"])[0] for row in train_rows]
    y_train = [row["truth"] for row in train_rows]
    names = evaluation.feature_vector(train_rows[0]["features"])[1]
    baseline = evaluation.score_rows(recordings)
    models = {
        "RandomForestClassifier": RandomForestClassifier(
            n_estimators=200, max_depth=8, min_samples_leaf=2,
            class_weight="balanced_subsample", random_state=42, n_jobs=1),
        "HistGradientBoostingClassifier": HistGradientBoostingClassifier(
            max_iter=200, max_leaf_nodes=15, min_samples_leaf=10, random_state=42),
    }
    candidates = {}
    for algorithm, model in models.items():
        model.fit(x_train, y_train)
        scores = {}
        for split in ("validation", "test"):
            rows = [window for row in recordings if row["split"] == split
                    for window in row["windows"] if window["truth"] != "UNOBSERVABLE"]
            vectors = [evaluation.feature_vector(row["features"])[0] for row in rows]
            started = time.perf_counter()
            guesses = model.predict(vectors)
            inference_ms = (time.perf_counter() - started) * 1000 / len(rows)
            index = 0
            for recording in recordings:
                if recording["split"] != split:
                    continue
                for window in recording["windows"]:
                    if window["truth"] == "UNOBSERVABLE":
                        window["candidate_prediction"] = "UNKNOWN"
                        continue
                    coverage = window["features"]["coverage"]
                    predicted = str(guesses[index]); index += 1
                    window["candidate_prediction"] = predicted if max(
                        coverage["eye"]["fraction"], coverage["head"]["fraction"]) >= 0.2 else "UNKNOWN"
            scores[split] = evaluation.score_rows(recordings,
                prediction_key="candidate_prediction", split=split)
            scores[split]["cpu_batch_inference_ms_per_window"] = inference_ms
        test_rows = [window for row in recordings if row["split"] == "test"
                     for window in row["windows"] if window["truth"] != "UNOBSERVABLE"]
        x_test = [evaluation.feature_vector(row["features"])[0] for row in test_rows]
        y_test = [row["truth"] for row in test_rows]
        importance = permutation_importance(model, x_test, y_test, n_repeats=5,
                                            random_state=42, n_jobs=1)
        ranked = sorted(zip(names, importance.importances_mean),
                        key=lambda item: item[1], reverse=True)
        candidates[algorithm] = {"validation": scores["validation"], "test": scores["test"],
            "feature_importance": [{"feature": name, "permutation_importance": float(value)}
                                   for name, value in ranked[:15]]}
    selected = max(candidates, key=lambda name: candidates[name]["validation"][
        "macro_f1_observed_classes"] or -1)
    result = {
        "schema": "driver-state-candidate-report-v2", "status": "OFFLINE_CANDIDATE_NOT_PROMOTED",
        "accuracy_validated": False, "promotion_allowed": False,
        "provenance": {"feature_schema": evaluation.FEATURE_SCHEMA,
                       "dataset_sha256": hashlib.sha256(json.dumps(dataset, sort_keys=True,
                           separators=(",", ":")).encode("utf-8")).hexdigest(),
                       "sklearn_version": sklearn.__version__, "random_seed": 42},
        "training": {"algorithms": list(models), "train_windows": len(train_rows),
                     "train_recordings": sum(row["split"] == "train" for row in recordings),
                     "validation_recordings": sum(row["split"] == "validation" for row in recordings),
                     "test_recordings": sum(row["split"] == "test" for row in recordings)},
        "baseline": baseline, "candidates": candidates,
        "selected_by_validation_macro_f1": selected,
        "importance_limit": "Correlated features and this holdout can change importance rankings; no causal claim.",
        "artifact": "NOT_EXPORTED",
    }
    if export:
        try:
            import numpy as np
            from skl2onnx import to_onnx
        except ImportError as error:
            raise RuntimeError("numpy_and_skl2onnx_required_for_onnx_export") from error
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        evaluation.require(selected == "RandomForestClassifier", "onnx_export_rf_only")
        model = models[selected]
        target = OUTPUT_DIR / "driver_state_rf_candidate.onnx"
        evaluation.require(not target.exists(), "candidate_artifact_already_exists")
        onnx = to_onnx(model, np.asarray(x_train[:1], dtype=np.float32),
                       options={id(model): {"zipmap": False}})
        raw = onnx.SerializeToString()
        with target.open("xb") as output:
            output.write(raw)
        result["artifact"] = str(target.relative_to(ROOT))
        result["artifact_sha256"] = hashlib.sha256(raw).hexdigest()
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--export-onnx", action="store_true")
    args = parser.parse_args()
    result = train(json.loads(args.dataset.read_text(encoding="utf-8")), export=args.export_onnx)
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
