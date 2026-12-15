"""Offline grouped evaluation of independently labeled driver-state feature windows.

Synthetic data is regression evidence only. This script never opens video,
loads model weights, writes biometric data, or promotes a candidate.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path


STATES = ("ATTENTIVE", "FATIGUE_EVIDENCE", "DISTRACTION_EVIDENCE", "MULTIPLE_SIGNALS")
PREDICTIONS = set(STATES) | {"UNKNOWN"}
TRUTH = set(STATES) | {"UNOBSERVABLE"}
FEATURE_SCHEMA = "driver-temporal-features-v2"
EVALUATION_SCHEMA = "driver-state-evaluation-v1"
NUMERIC_FEATURES = (
    "ear", "earMean", "perclos", "perclosCoverage", "blinkCountLastMinute",
    "blinkLastDurationSeconds", "eyeClosedDurationSeconds", "partialEyeClosureDurationSeconds",
    "mar", "marMean", "yawnDurationSeconds", "headYaw", "headPitch", "headRoll",
    "headDistractionDurationSeconds", "gazeYaw",
    "gazePitch", "phoneConfidence",
)
CATEGORICAL_FEATURES = {
    "eyeState": ("OPEN", "PARTIAL", "CLOSED"),
    "eyeCalibrationQuality": ("READY", "COLLECTING", "INVALID_VARIANCE", "INVALID_DRIFT_RECALIBRATE"),
    "mouthState": ("CLOSED", "MOUTH_OPEN", "YAWNING", "COOLDOWN"),
    "headDirection": ("FORWARD", "LEFT", "RIGHT", "UP", "DOWN"),
    "gazeDirection": ("FORWARD", "DOWN", "CAMERA_LEFT", "CAMERA_RIGHT", "UP"),
    "phoneVisible": (True, False), "handActive": (True, False),
    "gazeValid": (True, False),
}
CHANNELS = ("eye", "mouth", "head", "phone", "gaze", "hand")
MODEL_CHANNELS = ("faceMesh", "attention", "phone", "gaze", "hand")


def require(condition: bool, code: str) -> None:
    if not condition:
        raise ValueError(code)


def number(value: object) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def feature_vector(features: dict) -> tuple[list[float], list[str]]:
    require(isinstance(features, dict) and features.get("schema") == FEATURE_SCHEMA,
            "invalid_feature_schema")
    values, coverage, availability = (features.get("values"), features.get("coverage"),
                                      features.get("modelAvailability"))
    require(isinstance(values, dict) and isinstance(coverage, dict) and
            isinstance(availability, dict), "feature_fields_required")
    window = features.get("window")
    require(isinstance(window, dict) and number(window.get("startMs")) and
            number(window.get("endMs")) and number(window.get("durationMs")) and
            0 < window["durationMs"] <= 120000 and
            abs(window["endMs"] - window["startMs"] - window["durationMs"]) < 1e-6,
            "invalid_feature_window")
    vector, names = [], []
    for name in NUMERIC_FEATURES:
        require(name in values and (values[name] is None or number(values[name])),
                f"invalid_feature_{name}")
        vector.extend((float(values[name]) if number(values[name]) else 0.0,
                       1.0 if values[name] is None else 0.0))
        names.extend((name, f"{name}_missing"))
    for name, options in CATEGORICAL_FEATURES.items():
        if name in ("phoneVisible", "handActive", "gazeValid"):
            require(values.get(name) is None or type(values[name]) is bool,
                    f"invalid_feature_{name}")
        require(name in values and (values[name] is None or values[name] == "UNKNOWN" or
                                    values[name] in options), f"invalid_feature_{name}")
        for option in options:
            vector.append(float(values[name] == option))
            names.append(f"{name}_{option}")
        vector.append(float(values[name] is None or values[name] == "UNKNOWN"))
        names.append(f"{name}_missing")
    for channel in CHANNELS:
        row = coverage.get(channel)
        require(isinstance(row, dict) and number(row.get("observedMs")) and
                number(row.get("fraction")) and 0 <= row["fraction"] <= 1 and
                0 <= row["observedMs"] <= window["durationMs"], f"invalid_coverage_{channel}")
        vector.append(float(row["fraction"]))
        names.append(f"{channel}_coverage")
    for channel in MODEL_CHANNELS:
        status = availability.get(channel)
        require(status in ("READY", "UNAVAILABLE", "EXPERIMENTAL_REFERENCE"),
                f"invalid_model_availability_{channel}")
        vector.append(float(status == "READY" or status == "EXPERIMENTAL_REFERENCE"))
        names.append(f"{channel}_model_available")
    temporal = features.get("temporalWindows")
    require(isinstance(temporal, dict), "temporal_windows_required")
    for period, duration in (("short", 2000), ("medium", 10000), ("long", 30000)):
        item = temporal.get(period)
        require(isinstance(item, dict) and item.get("durationMs") == duration and
                isinstance(item.get("coverage"), dict), f"invalid_{period}_window")
        for channel in CHANNELS:
            row = item["coverage"].get(channel)
            require(isinstance(row, dict) and number(row.get("fraction")) and
                    number(row.get("observedMs")) and 0 <= row["fraction"] <= 1 and
                    0 <= row["observedMs"] <= duration, f"invalid_{period}_{channel}_coverage")
            vector.append(float(row["fraction"]))
            names.append(f"{period}_{channel}_coverage")
        for field in ("earMean", "marMean", "headYawMean", "phoneVisibleSamples", "gazeTransitions"):
            value = item.get(field)
            require(value is None or number(value), f"invalid_{period}_{field}")
            vector.extend((float(value) if number(value) else 0.0, float(value is None)))
            names.extend((f"{period}_{field}", f"{period}_{field}_missing"))
    return vector, names


def validate(dataset: dict, *, allow_synthetic: bool = False) -> list[dict]:
    require(isinstance(dataset, dict) and dataset.get("schema") == EVALUATION_SCHEMA,
            "invalid_evaluation_schema")
    recordings = dataset.get("recordings")
    require(isinstance(recordings, list) and recordings, "recordings_required")
    seen = set()
    groups = {split: {"participant": set(), "session": set(), "recording": set()}
              for split in ("train", "validation", "test")}
    normalized = []
    for recording in recordings:
        require(isinstance(recording, dict), "invalid_recording")
        token = recording.get("recording_token")
        participant = recording.get("participant_token")
        session = recording.get("session_token")
        observer = recording.get("observer_token")
        require(all(isinstance(item, str) and item for item in
                    (token, participant, session, observer)), "group_and_observer_tokens_required")
        require(token not in seen, "duplicate_recording")
        seen.add(token)
        require(observer != participant, "independent_observer_required")
        require(recording.get("consent") is True, "recording_consent_required")
        source = recording.get("source")
        require(source in ("independent_real", "synthetic_fixture"), "invalid_source")
        require(source != "synthetic_fixture" or allow_synthetic,
                "synthetic_fixture_requires_opt_in")
        split = recording.get("split")
        require(split in groups, "invalid_split")
        groups[split]["participant"].add(participant)
        groups[split]["session"].add(session)
        groups[split]["recording"].add(token)
        windows = recording.get("windows")
        require(isinstance(windows, list) and windows, "windows_required")
        previous_end = -1
        checked = []
        for window in windows:
            require(isinstance(window, dict), "invalid_window")
            start, end = window.get("start_ms"), window.get("end_ms")
            require(number(start) and number(end) and 0 <= start < end and
                    start >= previous_end, "invalid_or_overlapping_window")
            previous_end = end
            require(window.get("truth") in TRUTH, "independent_truth_required")
            require(window.get("prediction") in PREDICTIONS, "prediction_required")
            feature_vector(window.get("features"))
            checked.append(window)
        normalized.append({"split": split, "source": source, "windows": checked,
                           "recording_token": token})
    require(all(any(row["split"] == split for row in normalized) for split in ("train", "test")),
            "train_and_test_required")
    for field in ("participant", "session", "recording"):
        for left, right in (("train", "test"), ("train", "validation"),
                            ("validation", "test")):
            require(not (groups[left][field] & groups[right][field]),
                    f"{field}_split_leakage")
    return normalized


def score_rows(recordings: list[dict], *, prediction_key: str = "prediction",
               split: str = "test") -> dict:
    require(split in ("validation", "test"), "invalid_scoring_split")
    rows = [window for recording in recordings if recording["split"] == split
            for window in recording["windows"] if window["truth"] != "UNOBSERVABLE"]
    require(rows, "observable_test_windows_required")
    known = sum(window[prediction_key] != "UNKNOWN" for window in rows)
    confusion = {truth: {guess: sum(row["truth"] == truth and row[prediction_key] == guess
                                    for row in rows) for guess in PREDICTIONS}
                 for truth in STATES}
    by_state = {}
    for state in STATES:
        tp = sum(row["truth"] == state and row[prediction_key] == state for row in rows)
        fp = sum(row["truth"] != state and row[prediction_key] == state for row in rows)
        fn = sum(row["truth"] == state and row[prediction_key] != state for row in rows)
        precision = tp / (tp + fp) if tp + fp else None
        recall = tp / (tp + fn) if tp + fn else None
        f1 = (2 * precision * recall / (precision + recall)
              if precision is not None and recall is not None and precision + recall else
              0.0 if tp + fn else None)
        by_state[state] = {"support": tp + fn, "tp": tp, "fp": fp, "fn": fn,
                           "precision": precision, "recall": recall, "f1": f1}
    observed_states = [item["f1"] for item in by_state.values() if item["support"] and item["f1"] is not None]
    false_alert_runs = 0
    negative_seconds = 0.0
    onset_ms, recovery_ms = [], []
    for recording in recordings:
        if recording["split"] != split:
            continue
        previous_false = False
        previous = None
        event_start = None
        event_truth = None
        event_recorded = False
        for window in recording["windows"]:
            if window["truth"] == "UNOBSERVABLE":
                previous = None; previous_false = False; event_start = None; event_truth = None
                continue
            pred = window[prediction_key]
            if previous and window["start_ms"] - previous["end_ms"] > 1500:
                previous = None; previous_false = False; event_start = None; event_truth = None
            is_false = window["truth"] == "ATTENTIVE" and pred not in ("ATTENTIVE", "UNKNOWN")
            if is_false and not previous_false:
                false_alert_runs += 1
            previous_false = is_false
            if window["truth"] == "ATTENTIVE":
                negative_seconds += (window["end_ms"] - window["start_ms"]) / 1000
            if window["truth"] != event_truth:
                prior = previous["truth"] if previous else None
                event_truth = window["truth"]
                event_start = window["start_ms"] if (event_truth in STATES[1:] or
                    event_truth == "ATTENTIVE" and prior in STATES[1:]) else None
                event_recorded = False
            if event_start is not None and not event_recorded and pred == event_truth:
                if event_truth == "ATTENTIVE":
                    recovery_ms.append(window["start_ms"] - event_start)
                else:
                    onset_ms.append(window["start_ms"] - event_start)
                event_recorded = True
            previous = window
    return {"evaluated_split": split, "test_windows": len(rows), "coverage": known / len(rows),
            "confusion_matrix": confusion,
            "unknown_windows": len(rows) - known, "by_state": by_state,
            "macro_f1_observed_classes": sum(observed_states) / len(observed_states) if observed_states else None,
            "false_alert_runs": false_alert_runs,
            "negative_exposure_seconds": negative_seconds,
            "false_alert_runs_per_hour": false_alert_runs * 3600 / negative_seconds if negative_seconds else None,
            "onset_latency_ms": onset_ms, "recovery_latency_ms": recovery_ms,
            "latency_note": "Boundary resolution is one labeled window; 0 means first window, not instantaneous detection."}


def evaluate(dataset: dict, *, allow_synthetic: bool = False) -> dict:
    recordings = validate(dataset, allow_synthetic=allow_synthetic)
    synthetic = any(row["source"] == "synthetic_fixture" for row in recordings)
    return {"schema": "driver-state-evaluation-report-v1",
            "status": "SYNTHETIC_FIXTURE_ONLY" if synthetic else "REAL_HOLDOUT_SUBMITTED_UNREVIEWED",
            "accuracy_validated": False, "promotion_allowed": False,
            "note": "Review consent, labels, protocol and metrics before any validation or promotion.",
            "baseline": score_rows(recordings)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--allow-synthetic", action="store_true")
    args = parser.parse_args()
    result = evaluate(json.loads(args.dataset.read_text(encoding="utf-8")),
                      allow_synthetic=args.allow_synthetic)
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
