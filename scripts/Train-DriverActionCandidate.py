"""Offline action-candidate comparison; never loads into the DMS runtime.

Input must contain consented, independently labeled real windows with disjoint
participant/session/recording groups across train, validation and test.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import time
from pathlib import Path


SCHEMA = "driver-action-evaluation-v1"
FEATURE_SCHEMA = "driver-action-features-v2"
LABELS = ("PHONE_NEAR_HAND", "PHONE_IN_HAND", "PHONE_NEAR_EAR", "HAND_NEAR_FACE",
          "INTERACTING_WITH_CONTROLS", "NO_RECOGNIZED_ACTION")
NUMERIC = ("handCount", "phoneConfidence", "wristX", "wristY",
           "wristMotionPerSecond", "phoneMotionPerSecond", "relativeMotionPerSecond",
           "headYaw", "headPitch", "headRoll", "syncGapMs")
BOOLEAN = ("phoneVisible", "handNearPhone", "phoneGripCandidate",
           "opposingFingertips", "gripMotionConsistent", "phoneNearFace",
           "faceReferenceAvailable", "controlEvent")
GAZE = ("FORWARD", "DOWN", "CAMERA_LEFT", "CAMERA_RIGHT", "UP", "UNKNOWN")


def require(condition: bool, code: str) -> None:
    if not condition:
        raise ValueError(code)


def vector(features: dict) -> tuple[list[float], list[str]]:
    require(isinstance(features, dict) and features.get("schema") == FEATURE_SCHEMA,
            "invalid_action_feature_schema")
    values, names = [], []
    for field in NUMERIC:
        value = features.get(field)
        require(value is None or type(value) in (int, float) and math.isfinite(value),
                f"invalid_{field}")
        values.extend((float(value) if value is not None else 0.0, float(value is None)))
        names.extend((field, f"{field}_missing"))
    for field in BOOLEAN:
        value = features.get(field)
        require(type(value) is bool, f"invalid_{field}")
        values.append(float(value)); names.append(field)
    require(features.get("gazeDirection") in GAZE, "invalid_gaze_direction")
    for direction in GAZE:
        values.append(float(features["gazeDirection"] == direction))
        names.append(f"gaze_{direction}")
    require(features.get("visibility") == "OBSERVED" and
            features.get("occlusion") == "NOT_ASSESSED", "unsupported_visibility_state")
    return values, names


def prepare(dataset: dict) -> dict[str, list[dict]]:
    require(isinstance(dataset, dict) and dataset.get("schema") == SCHEMA,
            "invalid_action_evaluation_schema")
    recordings = dataset.get("recordings")
    require(isinstance(recordings, list) and recordings, "recordings_required")
    grouped = {split: [] for split in ("train", "validation", "test")}
    ownership = {field: {} for field in ("participant_token", "session_token", "recording_token")}
    seen_recordings = set()
    for recording in recordings:
        require(isinstance(recording, dict), "invalid_recording")
        require(recording.get("source") == "independent_real", "independent_real_data_required")
        require(recording.get("consent") is True, "consent_required")
        split = recording.get("split")
        require(split in grouped, "invalid_split")
        require(recording.get("recording_token") not in seen_recordings,
                "duplicate_recording")
        seen_recordings.add(recording.get("recording_token"))
        for field in ownership:
            token = recording.get(field)
            require(isinstance(token, str) and token, f"{field}_required")
            previous = ownership[field].get(token)
            require(previous is None or previous == split, f"{field}_split_leakage")
            ownership[field][token] = split
        require(recording.get("observer_token") != recording["participant_token"] and
                isinstance(recording.get("observer_token"), str) and
                recording["observer_token"], "independent_observer_required")
        windows = recording.get("windows")
        require(isinstance(windows, list) and windows, "windows_required")
        last_end = -1
        for window in windows:
            require(isinstance(window, dict), "invalid_window")
            start, end = window.get("start_ms"), window.get("end_ms")
            require(type(start) in (int, float) and type(end) in (int, float) and
                    math.isfinite(start) and math.isfinite(end) and
                    0 <= start < end and start >= last_end, "invalid_or_overlapping_window")
            last_end = end
            require(window.get("truth") in LABELS or window.get("truth") == "UNOBSERVABLE",
                    "independent_action_truth_required")
            vector(window.get("features"))
            if window["truth"] != "UNOBSERVABLE":
                grouped[split].append(window)
    for split, windows in grouped.items():
        require(len({row["recording_token"] for row in recordings if row["split"] == split}) >= 2,
                f"insufficient_{split}_recordings")
        require(all(any(row["truth"] == label for row in windows) for label in LABELS),
                f"insufficient_{split}_truth_classes")
    return grouped


def train(dataset: dict) -> dict:
    grouped = prepare(dataset)
    try:
        import sklearn
        from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
        from sklearn.metrics import classification_report, confusion_matrix
    except ImportError as error:
        raise RuntimeError("scikit_learn_required_for_offline_training") from error
    x_train = [vector(row["features"])[0] for row in grouped["train"]]
    y_train = [row["truth"] for row in grouped["train"]]
    models = {
        "RandomForestClassifier": RandomForestClassifier(
            n_estimators=200, max_depth=8, min_samples_leaf=2,
            class_weight="balanced_subsample", random_state=42, n_jobs=1),
        "HistGradientBoostingClassifier": HistGradientBoostingClassifier(
            max_iter=200, max_leaf_nodes=15, min_samples_leaf=10, random_state=42),
    }
    comparisons = {}
    for name, model in models.items():
        model.fit(x_train, y_train)
        comparisons[name] = {}
        for split in ("validation", "test"):
            rows = grouped[split]
            x = [vector(row["features"])[0] for row in rows]
            truth = [row["truth"] for row in rows]
            started = time.perf_counter()
            predicted = model.predict(x)
            latency_ms = (time.perf_counter() - started) * 1000 / len(rows)
            comparisons[name][split] = {
                "windows": len(rows), "cpu_batch_inference_ms_per_window": latency_ms,
                "by_action": classification_report(truth, predicted, labels=LABELS,
                                                   output_dict=True, zero_division=0),
                "confusion_matrix": confusion_matrix(truth, predicted, labels=LABELS).tolist(),
                "label_order": LABELS,
            }
    winner = max(comparisons, key=lambda name: comparisons[name]["validation"]["by_action"]
                 ["macro avg"]["f1-score"])
    return {"schema": "driver-action-candidate-report-v1",
            "status": "OFFLINE_CANDIDATE_NOT_PROMOTED", "promotion_allowed": False,
            "provenance": {"dataset_sha256": hashlib.sha256(json.dumps(dataset, sort_keys=True,
                separators=(",", ":")).encode()).hexdigest(),
                "sklearn_version": sklearn.__version__, "random_seed": 42},
            "selected_by_validation_macro_f1": winner, "comparisons": comparisons,
            "limitation": "Candidate action is not an attention or risk decision; holdout and hardware review pending."}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    args = parser.parse_args()
    print(json.dumps(train(json.loads(args.dataset.read_text(encoding="utf-8"))),
                     indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
