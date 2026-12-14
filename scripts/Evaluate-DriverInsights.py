"""Offline evaluation contract for V10 diagnostic outputs.

Consumes independent scalar labels and predictions; never opens video, trains,
loads model weights, changes alerts, or treats synthetic fixtures as validation.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

SCHEMA = "driver-insight-evaluation-v1"
PREDICTIONS = {"BASELINE_NORMAL", "ANOMALY_CANDIDATE", "INSUFFICIENT_BASELINE", "UNKNOWN"}
TRUTH = {"BASELINE_NORMAL", "ANOMALY", "UNOBSERVABLE"}
FUTURE = {"FATIGUE_EVENT", "NO_FATIGUE_EVENT", "UNOBSERVABLE"}
REAL_SOURCES = {"independent_real", "recorded_labeled_video", "feature_sequence_dataset"}
SYNTHETIC_SOURCES = {"synthetic_fixture", "explicit_demo_scenario"}


def require(ok, code):
    if not ok:
        raise ValueError(code)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def validate(dataset, *, allow_synthetic=False):
    require(isinstance(dataset, dict) and dataset.get("schema") == SCHEMA, "invalid_schema")
    records = dataset.get("recordings")
    require(isinstance(records, list) and records, "recordings_required")
    groups = {split: {name: set() for name in ("participant", "session", "recording")}
              for split in ("train", "validation", "test")}
    sources = set()
    recording_tokens = set()
    for record in records:
        require(isinstance(record, dict), "invalid_recording")
        tokens = {name: record.get(f"{name}_token") for name in ("participant", "session", "recording")}
        observer = record.get("observer_token")
        require(all(isinstance(value, str) and value for value in (*tokens.values(), observer)),
                "group_and_observer_tokens_required")
        require(observer != tokens["participant"], "independent_observer_required")
        require(record.get("consent") is True, "recording_consent_required")
        source = record.get("source")
        require(source in REAL_SOURCES | SYNTHETIC_SOURCES, "invalid_source")
        require(source not in SYNTHETIC_SOURCES or allow_synthetic, "synthetic_requires_opt_in")
        sources.add(source)
        split = record.get("split")
        require(split in groups, "invalid_split")
        require(tokens["recording"] not in recording_tokens, "duplicate_recording")
        recording_tokens.add(tokens["recording"])
        for name, value in tokens.items():
            groups[split][name].add(value)
        windows = record.get("windows")
        require(isinstance(windows, list) and windows, "windows_required")
        last = -1
        for row in windows:
            require(isinstance(row, dict), "invalid_window")
            start, end = row.get("start_ms"), row.get("end_ms")
            require(number(start) and number(end) and 0 <= start < end and start >= last,
                    "invalid_or_overlapping_window")
            last = end
            require(row.get("truth") in TRUTH and row.get("prediction") in PREDICTIONS,
                    "anomaly_truth_and_prediction_required")
            require(row.get("feature_schema") == "driver-temporal-features-v2" and
                    number(row.get("feature_end_ms")) and start <= row["feature_end_ms"] <= end,
                    "feature_window_or_schema_invalid")
            future = row.get("future_truth")
            if future is not None:
                require(future in FUTURE, "future_truth_invalid")
                future_start, future_end = row.get("future_start_ms"), row.get("future_end_ms")
                require(number(future_start) and number(future_end) and
                        row["feature_end_ms"] <= end <= future_start < future_end,
                        "future_feature_leakage")
    require(len(sources) == 1, "mixed_provenance_requires_separate_evaluation")
    require(any(record["split"] == "test" for record in records), "test_split_required")
    for name in ("participant", "session", "recording"):
        for left, right in (("train", "validation"), ("train", "test"), ("validation", "test")):
            require(not groups[left][name] & groups[right][name], f"{name}_split_leakage")
    return sources


def evaluate(dataset, *, allow_synthetic=False):
    sources = validate(dataset, allow_synthetic=allow_synthetic)
    rows = [row for record in dataset["recordings"] if record["split"] == "test"
            for row in record["windows"]]
    observable = [row for row in rows if row["truth"] != "UNOBSERVABLE"]
    require(observable, "observable_test_windows_required")
    tp = sum(row["truth"] == "ANOMALY" and row["prediction"] == "ANOMALY_CANDIDATE"
             for row in observable)
    fp = sum(row["truth"] == "BASELINE_NORMAL" and row["prediction"] == "ANOMALY_CANDIDATE"
             for row in observable)
    fn = sum(row["truth"] == "ANOMALY" and row["prediction"] != "ANOMALY_CANDIDATE"
             for row in observable)
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / (tp + fn) if tp + fn else None
    f1 = (2 * precision * recall / (precision + recall) if precision + recall else 0.0) \
        if precision is not None and recall is not None else None
    negative_hours = sum((row["end_ms"] - row["start_ms"]) / 3600000
                         for row in observable if row["truth"] == "BASELINE_NORMAL")
    unknown = sum(row["prediction"] in ("UNKNOWN", "INSUFFICIENT_BASELINE") for row in rows)
    false_alert_runs = 0
    for record in dataset["recordings"]:
        if record["split"] != "test":
            continue
        previous_false = False
        previous_end = None
        for row in record["windows"]:
            current_false = row["truth"] == "BASELINE_NORMAL" and \
                row["prediction"] == "ANOMALY_CANDIDATE"
            contiguous = previous_end is not None and row["start_ms"] - previous_end <= 1500
            if current_false and not (previous_false and contiguous):
                false_alert_runs += 1
            previous_false = current_false
            previous_end = row["end_ms"]
    return {"schema": SCHEMA, "source": sorted(sources),
            "validation_status": "SYNTHETIC_FIXTURE_ONLY" if sources <= SYNTHETIC_SOURCES else
            "INDEPENDENT_REAL_LABELS_REPORTED",
            "accuracy_validated": False,  # provenance/labels still require external review
            "promotion_allowed": False,
            "test_windows": len(rows), "observable_windows": len(observable),
            "confusion": {"tp": tp, "fp": fp, "fn": fn,
                          "tn": sum(row["truth"] == "BASELINE_NORMAL" and
                                    row["prediction"] == "BASELINE_NORMAL" for row in observable)},
            "precision": precision, "recall": recall, "f1": f1,
            "unknown_fraction": unknown / len(rows),
            "false_alert_runs": false_alert_runs,
            "false_alert_runs_per_negative_hour": false_alert_runs / negative_hours if negative_hours else None,
            "false_positive_windows_per_negative_hour": fp / negative_hours if negative_hours else None,
            "future_prediction_metrics": None,
            "calibration": None, "runtime_hardware": dataset.get("runtime_hardware"),
            "model_version": dataset.get("model_version", "UNAVAILABLE")}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--allow-synthetic", action="store_true")
    args = parser.parse_args()
    print(json.dumps(evaluate(json.loads(args.dataset.read_text(encoding="utf-8")),
                              allow_synthetic=args.allow_synthetic), indent=2))


if __name__ == "__main__":
    main()
