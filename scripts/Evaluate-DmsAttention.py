"""Evaluate aligned DMS telemetry against independent video interval labels.

Read-only and offline. Synthetic fixtures require an explicit flag and never
produce an accuracy validation or a model promotion decision.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path


CHANNELS = ("eye", "yawn", "head")
TRUTH = {"eye": {"OPEN", "PARTIAL", "CLOSED", "UNOBSERVABLE"},
         "yawn": {"YES", "NO", "UNOBSERVABLE"},
         "head": {"AWAY", "FORWARD", "UNOBSERVABLE"}}
PREDICTIONS = {"eye": {"OPEN", "PARTIAL", "CLOSED", "UNKNOWN"},
               "yawn": {"YAWNING", "MOUTH_OPEN", "CLOSED", "COOLDOWN", "UNKNOWN"},
               "head": {"DISTRACTED", "SHORT_GLANCE", "FORWARD", "UNKNOWN"}}
POSITIVE = {"eye": "CLOSED", "yawn": "YES", "head": "AWAY"}
POSITIVE_PREDICTION = {"eye": "CLOSED", "yawn": "YAWNING", "head": "DISTRACTED"}
MAX_SAMPLE_GAP_MS = 1500


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def number(value: object) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def _validate(telemetry: dict, labels: dict, allow_synthetic: bool) -> list[tuple[dict, list[tuple[dict, dict]]]]:
    require(isinstance(telemetry, dict) and isinstance(labels, dict), "schema_objects_required")
    require(telemetry.get("schema") == "dms-attention-telemetry-v1", "unsupported_telemetry_schema")
    require(labels.get("schema") == "dms-attention-labels-v1", "unsupported_labels_schema")
    recordings = telemetry.get("recordings")
    annotations = labels.get("annotations")
    require(isinstance(recordings, list) and recordings, "recordings_required")
    require(isinstance(annotations, list) and annotations, "independent_annotations_required")
    labels_by_recording: dict[str, list[dict]] = {}
    for interval in annotations:
        require(isinstance(interval, dict), "invalid_annotation")
        token = interval.get("recording_token")
        require(isinstance(token, str) and token, "invalid_label_recording")
        require(isinstance(interval.get("observer_token"), str) and interval["observer_token"],
                "independent_observer_required")
        start, end = interval.get("start_ms"), interval.get("end_ms")
        require(number(start) and number(end) and 0 <= start < end, "invalid_label_interval")
        for channel in CHANNELS:
            require(interval.get(f"{channel}_truth") in TRUTH[channel], f"invalid_{channel}_truth")
        labels_by_recording.setdefault(token, []).append(interval)

    seen_recordings: set[str] = set()
    groups: dict[str, dict[str, set[str]]] = {"train": {"person": set(), "session": set()},
                                               "test": {"person": set(), "session": set()}}
    aligned = []
    has_test = False
    for recording in recordings:
        require(isinstance(recording, dict), "invalid_recording")
        token = recording.get("recording_token")
        person, session = recording.get("person_token"), recording.get("session_token")
        split, source = recording.get("split"), recording.get("source")
        require(all(isinstance(value, str) and value for value in (token, person, session)),
                "group_tokens_required")
        require(token not in seen_recordings, "duplicate_recording")
        seen_recordings.add(token)
        require(split in groups, "invalid_split")
        require(source in {"independent_real", "synthetic_fixture"}, "invalid_source")
        require(recording.get("consent") is True, "recording_consent_required")
        if source == "synthetic_fixture":
            require(allow_synthetic, "synthetic_fixture_requires_opt_in")
        groups[split]["person"].add(person)
        groups[split]["session"].add(session)
        intervals = sorted(labels_by_recording.get(token, []), key=lambda row: row["start_ms"])
        require(intervals, "recording_labels_required")
        require(all(interval["observer_token"] != person for interval in intervals),
                "observer_must_be_independent_of_subject")
        require(all(a["end_ms"] <= b["start_ms"] for a, b in zip(intervals, intervals[1:])),
                "overlapping_labels")
        samples = recording.get("samples")
        require(isinstance(samples, list) and samples, "samples_required")
        previous_time = -1.0
        matched = []
        for sample in samples:
            require(isinstance(sample, dict), "invalid_sample")
            timestamp = sample.get("t_ms")
            require(number(timestamp) and timestamp > previous_time and timestamp >= 0,
                    "sample_times_must_increase")
            previous_time = timestamp
            for channel in CHANNELS:
                require(sample.get(f"{channel}_state") in PREDICTIONS[channel],
                        f"invalid_{channel}_state")
            require(type(sample.get("eye_alert")) is bool, "eye_alert_boolean_required")
            require(not sample["eye_alert"] or sample["eye_state"] == "CLOSED",
                    "eye_alert_requires_current_closed_state")
            label = next((row for row in intervals if row["start_ms"] <= timestamp < row["end_ms"]), None)
            require(label is not None, "sample_without_independent_label")
            matched.append((sample, label))
        if split == "test":
            has_test = True
            aligned.append((recording, matched))
    require(set(labels_by_recording) == seen_recordings, "orphan_label_recording")
    require(has_test, "test_recording_required")
    for group in ("person", "session"):
        require(not (groups["train"][group] & groups["test"][group]), f"{group}_split_leakage")
    return aligned


def _metrics(rows: list[tuple[dict, list[tuple[dict, dict]]]], channel: str) -> dict:
    counts = {"tp": 0, "fp": 0, "fn": 0, "tn": 0,
              "abstain_positive": 0, "abstain_negative": 0}
    unknown = 0
    labeled = 0
    false_runs = 0
    rate_eligible_false_runs = 0
    negative_exposure_ms = 0.0
    onset_latencies = []
    recovery_latencies = []
    missed_onsets = 0
    for _, pairs in rows:
        previous = None
        previous_false = False
        last_rate_run = 0
        for sample, label in pairs:
            truth = label[f"{channel}_truth"]
            predicted = sample[f"{channel}_state"]
            if predicted == "UNKNOWN":
                unknown += 1
            if truth == "UNOBSERVABLE":
                previous = None
                previous_false = False
                continue
            labeled += 1
            positive = truth == POSITIVE[channel]
            alert = sample["eye_alert"] if channel == "eye" else predicted == POSITIVE_PREDICTION[channel]
            abstain = predicted == "UNKNOWN"
            if abstain:
                counts["abstain_positive" if positive else "abstain_negative"] += 1
            else:
                counts["tp" if positive and predicted == POSITIVE_PREDICTION[channel]
                       else "fn" if positive else "fp" if predicted == POSITIVE_PREDICTION[channel]
                       else "tn"] += 1
            contiguous_negative = (previous is not None and not positive
                                   and previous[1] is label
                                   and not previous[2]
                                   and 0 < sample["t_ms"] - previous[0]["t_ms"] <= MAX_SAMPLE_GAP_MS)
            is_false = alert and not positive
            if is_false and not (contiguous_negative and previous_false):
                false_runs += 1
            if contiguous_negative:
                negative_exposure_ms += sample["t_ms"] - previous[0]["t_ms"]
                if (is_false or previous_false) and last_rate_run != false_runs:
                    rate_eligible_false_runs += 1
                    last_rate_run = false_runs
            previous = (sample, label, positive)
            previous_false = is_false

        # Event latency uses independent interval boundaries. A metric is
        # emitted only when a nearby sample observes the boundary; a long gap
        # cannot be mistaken for a fast onset or recovery.
        events = []
        for _, label in pairs:
            if label not in events and label[f"{channel}_truth"] == POSITIVE[channel]:
                events.append(label)
        for event in events:
            inside = [sample for sample, label in pairs if label is event]
            if not inside or inside[0]["t_ms"] - event["start_ms"] > MAX_SAMPLE_GAP_MS:
                continue
            alert_samples = [sample for sample in inside if
                             (sample["eye_alert"] if channel == "eye"
                              else sample[f"{channel}_state"] == POSITIVE_PREDICTION[channel])]
            if not alert_samples:
                missed_onsets += 1
                continue
            onset_latencies.append(alert_samples[0]["t_ms"] - event["start_ms"])
            after = [(sample, label) for sample, label in pairs
                     if event["end_ms"] <= sample["t_ms"] <= event["end_ms"] + MAX_SAMPLE_GAP_MS
                     and label[f"{channel}_truth"] not in {"UNOBSERVABLE", POSITIVE[channel]}]
            for sample, _ in after:
                if sample[f"{channel}_state"] != "UNKNOWN" and not (
                    sample["eye_alert"] if channel == "eye"
                    else sample[f"{channel}_state"] == POSITIVE_PREDICTION[channel]
                ):
                    recovery_latencies.append(sample["t_ms"] - event["end_ms"])
                    break

    tp, fp, fn, ap = (counts[key] for key in ("tp", "fp", "fn", "abstain_positive"))
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / (tp + fn + ap) if tp + fn + ap else None
    f1 = 2 * precision * recall / (precision + recall) if precision is not None and recall is not None and precision + recall else None
    return {"confusion": counts, "precision": precision, "recall_including_abstentions": recall,
            "f1_including_abstentions": f1, "labeled_samples": labeled,
            "coverage": (labeled - counts["abstain_positive"] - counts["abstain_negative"]) / labeled if labeled else None,
            "unknown_rate_all_samples": unknown / sum(len(pairs) for _, pairs in rows),
            "alert_onset_latency_ms": onset_latencies,
            "alert_recovery_latency_ms": recovery_latencies,
            "missed_alert_onsets": missed_onsets,
            "false_alert_runs": false_runs,
            "rate_eligible_false_alert_runs": rate_eligible_false_runs,
            "negative_exposure_seconds": negative_exposure_ms / 1000,
            "false_alert_runs_per_hour": rate_eligible_false_runs * 3600000 / negative_exposure_ms if negative_exposure_ms else None}


def evaluate(telemetry: dict, labels: dict, *, allow_synthetic: bool = False) -> dict:
    rows = _validate(telemetry, labels, allow_synthetic)
    source = {recording["source"] for recording, _ in rows}
    require(len(source) == 1, "mixed_test_sources")
    for channel in CHANNELS:
        truths = {label[f"{channel}_truth"] for _, pairs in rows for _, label in pairs}
        require(POSITIVE[channel] in truths and
                any(value not in {POSITIVE[channel], "UNOBSERVABLE"} for value in truths),
                f"insufficient_{channel}_truth_classes")
    return {"status": "SYNTHETIC_FIXTURE_ONLY" if "synthetic_fixture" in source
            else "COMPUTED_FROM_INDEPENDENT_LABELS",
            "accuracy_validated": False, "promotion_allowed": False,
            "recordings": len(rows), "channels": {channel: _metrics(rows, channel) for channel in CHANNELS}}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--telemetry", required=True, type=Path)
    parser.add_argument("--labels", required=True, type=Path)
    parser.add_argument("--allow-synthetic-fixture", action="store_true")
    args = parser.parse_args()
    try:
        telemetry = json.loads(args.telemetry.read_text(encoding="utf-8-sig"))
        labels = json.loads(args.labels.read_text(encoding="utf-8-sig"))
        result = evaluate(telemetry, labels, allow_synthetic=args.allow_synthetic_fixture)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        parser.error(str(error))
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
