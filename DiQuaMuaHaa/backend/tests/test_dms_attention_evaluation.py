"""Synthetic contract checks for the independent attention evaluator."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest


SCRIPT = Path(__file__).resolve().parents[3] / "scripts/Evaluate-DmsAttention.py"
FIXTURES = Path(__file__).parent / "fixtures"
spec = importlib.util.spec_from_file_location("attention_evaluation", SCRIPT)
evaluator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evaluator)


def fixture():
    telemetry = json.loads((FIXTURES / "dms_attention_telemetry.synthetic.json").read_text(encoding="utf-8"))
    labels = json.loads((FIXTURES / "dms_attention_labels.synthetic.json").read_text(encoding="utf-8"))
    return telemetry, labels


class AttentionEvaluationTests(unittest.TestCase):
    def test_fixture_metrics_latency_coverage_and_false_runs(self):
        telemetry, labels = fixture()
        result = evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        self.assertEqual(result["status"], "SYNTHETIC_FIXTURE_ONLY")
        self.assertFalse(result["accuracy_validated"])
        self.assertFalse(result["promotion_allowed"])
        eye = result["channels"]["eye"]
        self.assertEqual(eye["confusion"], {"tp": 2, "fp": 0, "fn": 1, "tn": 4,
                                           "abstain_positive": 0, "abstain_negative": 1})
        self.assertAlmostEqual(eye["recall_including_abstentions"], 2 / 3)
        self.assertEqual(eye["alert_onset_latency_ms"], [2000])
        self.assertEqual(eye["alert_recovery_latency_ms"], [0])
        self.assertAlmostEqual(eye["coverage"], 7 / 8)
        head = result["channels"]["head"]
        self.assertEqual(head["false_alert_runs"], 1)
        self.assertEqual(head["rate_eligible_false_alert_runs"], 1)
        self.assertEqual(head["negative_exposure_seconds"], 3)
        self.assertEqual(head["false_alert_runs_per_hour"], 1200)

    def test_synthetic_requires_explicit_opt_in(self):
        telemetry, labels = fixture()
        with self.assertRaisesRegex(ValueError, "synthetic_fixture_requires_opt_in"):
            evaluator.evaluate(telemetry, labels)

    def test_person_session_and_recording_leakage_are_rejected(self):
        for field, error in (("person_token", "person_split_leakage"),
                             ("session_token", "session_split_leakage"),
                             ("recording_token", "duplicate_recording")):
            telemetry, labels = fixture()
            telemetry["recordings"][1][field] = telemetry["recordings"][0][field]
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, error):
                evaluator.evaluate(telemetry, labels, allow_synthetic=True)

    def test_missing_consent_labels_and_bad_timestamps_are_rejected(self):
        telemetry, labels = fixture()
        telemetry["recordings"][1]["consent"] = False
        with self.assertRaisesRegex(ValueError, "consent"):
            evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        telemetry, labels = fixture()
        labels["annotations"] = labels["annotations"][:-1]
        with self.assertRaisesRegex(ValueError, "sample_without_independent_label"):
            evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        telemetry, labels = fixture()
        telemetry["recordings"][1]["samples"][1]["t_ms"] = 0
        with self.assertRaisesRegex(ValueError, "sample_times_must_increase"):
            evaluator.evaluate(telemetry, labels, allow_synthetic=True)

    def test_insufficient_truth_classes_and_unobserved_gap(self):
        telemetry, labels = fixture()
        for annotation in labels["annotations"]:
            annotation["yawn_truth"] = "NO"
        with self.assertRaisesRegex(ValueError, "insufficient_yawn_truth_classes"):
            evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        telemetry, labels = fixture()
        telemetry = copy.deepcopy(telemetry)
        telemetry["recordings"][1]["samples"][6]["t_ms"] = 6900
        telemetry["recordings"][1]["samples"][7]["t_ms"] = 7900
        result = evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        self.assertEqual(result["channels"]["head"]["negative_exposure_seconds"], 2)

    def test_recovery_latency_waits_for_alert_to_clear(self):
        telemetry, labels = fixture()
        telemetry["recordings"][1]["samples"][5]["head_state"] = "DISTRACTED"
        result = evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        self.assertEqual(result["channels"]["head"]["alert_recovery_latency_ms"], [])
        telemetry["recordings"][1]["samples"][6]["head_state"] = "FORWARD"
        result = evaluator.evaluate(telemetry, labels, allow_synthetic=True)
        self.assertEqual(result["channels"]["head"]["alert_recovery_latency_ms"], [1000])


if __name__ == "__main__":
    unittest.main()
