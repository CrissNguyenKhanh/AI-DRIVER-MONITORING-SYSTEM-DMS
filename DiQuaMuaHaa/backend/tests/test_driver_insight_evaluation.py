"""Contract checks for the V10 offline diagnostic evaluator, using synthetic rows only."""
import importlib.util
from copy import deepcopy
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "Evaluate-DriverInsights.py"
SPEC = importlib.util.spec_from_file_location("driver_insights_evaluator", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def dataset():
    def record(split, token):
        return {"split": split, "recording_token": token,
                "participant_token": f"participant-{token}", "session_token": f"session-{token}",
                "observer_token": "independent-observer", "consent": True,
                "source": "synthetic_fixture", "windows": [
                    {"start_ms": 0, "end_ms": 1000, "feature_end_ms": 1000,
                     "feature_schema": "driver-temporal-features-v2",
                     "truth": "BASELINE_NORMAL", "prediction": "BASELINE_NORMAL"},
                    {"start_ms": 1000, "end_ms": 2000, "feature_end_ms": 2000,
                     "feature_schema": "driver-temporal-features-v2", "truth": "ANOMALY",
                     "prediction": "ANOMALY_CANDIDATE", "future_truth": "FATIGUE_EVENT",
                     "future_start_ms": 3000, "future_end_ms": 4000}]}
    return {"schema": "driver-insight-evaluation-v1",
            "recordings": [record("train", "a"), record("test", "b")]}


class DriverInsightEvaluationTests(unittest.TestCase):
    def test_synthetic_report_is_not_validated_or_promotable(self):
        report = MODULE.evaluate(dataset(), allow_synthetic=True)
        self.assertEqual(report["validation_status"], "SYNTHETIC_FIXTURE_ONLY")
        self.assertFalse(report["accuracy_validated"])
        self.assertFalse(report["promotion_allowed"])
        self.assertEqual(report["confusion"]["tp"], 1)
        self.assertIsNone(report["future_prediction_metrics"])

    def test_synthetic_needs_explicit_opt_in_and_groups_must_be_disjoint(self):
        with self.assertRaisesRegex(ValueError, "synthetic_requires_opt_in"):
            MODULE.evaluate(dataset())
        rows = dataset()
        rows["recordings"][1]["participant_token"] = rows["recordings"][0]["participant_token"]
        with self.assertRaisesRegex(ValueError, "participant_split_leakage"):
            MODULE.evaluate(rows, allow_synthetic=True)

    def test_future_features_cannot_leak_into_prediction(self):
        rows = dataset()
        rows["recordings"][1]["windows"][1]["feature_end_ms"] = 3500
        with self.assertRaisesRegex(ValueError, "feature_window_or_schema_invalid"):
            MODULE.evaluate(rows, allow_synthetic=True)

    def test_same_participant_within_one_split_is_allowed_but_recording_cannot_repeat(self):
        rows = dataset()
        extra = deepcopy(rows["recordings"][0])
        extra["recording_token"] = "c"
        extra["session_token"] = "session-c"
        rows["recordings"].append(extra)
        self.assertEqual(MODULE.evaluate(rows, allow_synthetic=True)["test_windows"], 2)
        extra["recording_token"] = "a"
        with self.assertRaisesRegex(ValueError, "duplicate_recording"):
            MODULE.evaluate(rows, allow_synthetic=True)

    def test_synthetic_and_real_sources_cannot_share_a_metric(self):
        rows = dataset()
        rows["recordings"][0]["source"] = "feature_sequence_dataset"
        with self.assertRaisesRegex(ValueError, "mixed_provenance"):
            MODULE.evaluate(rows, allow_synthetic=True)

    def test_false_alert_run_counts_contiguous_windows_once(self):
        rows = dataset()
        test = rows["recordings"][1]["windows"]
        test[0]["prediction"] = "ANOMALY_CANDIDATE"
        test[1] = {"start_ms": 1000, "end_ms": 2000, "feature_end_ms": 2000,
                   "feature_schema": "driver-temporal-features-v2", "truth": "BASELINE_NORMAL",
                   "prediction": "ANOMALY_CANDIDATE"}
        report = MODULE.evaluate(rows, allow_synthetic=True)
        self.assertEqual(report["confusion"]["fp"], 2)
        self.assertEqual(report["false_alert_runs"], 1)
        self.assertFalse(report["accuracy_validated"])


if __name__ == "__main__":
    unittest.main()
