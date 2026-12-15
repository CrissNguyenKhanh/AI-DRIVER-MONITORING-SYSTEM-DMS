"""Synthetic contract checks; no driver-state accuracy claim."""
import importlib.util
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[3]


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


evaluator = load("driver_evaluation", "Evaluate-DriverState.py")
trainer = load("driver_trainer", "Train-DriverStateCandidate.py")


def features(eye=1.0, head=1.0):
    values = {name: None for name in evaluator.NUMERIC_FEATURES}
    values.update({name: "UNKNOWN" for name in evaluator.CATEGORICAL_FEATURES})
    values["phoneVisible"] = None
    values["handActive"] = None
    values["gazeValid"] = False
    coverage = {channel: {"observedMs": 0, "fraction": 0.0}
                for channel in evaluator.CHANNELS}
    coverage["eye"] = {"observedMs": int(eye * 1000), "fraction": eye}
    coverage["head"] = {"observedMs": int(head * 1000), "fraction": head}
    availability = {channel: "READY" for channel in evaluator.MODEL_CHANNELS}
    temporal = {name: {"durationMs": duration,
                       "coverage": {channel: {"observedMs": 0, "fraction": 0.0}
                                    for channel in evaluator.CHANNELS},
                       "earMean": None, "marMean": None, "headYawMean": None,
                       "phoneVisibleSamples": 0, "gazeTransitions": 0}
                for name, duration in (("short", 2000), ("medium", 10000), ("long", 30000))}
    return {"schema": evaluator.FEATURE_SCHEMA,
            "window": {"startMs": 0, "endMs": 5000, "durationMs": 5000},
            "values": values, "coverage": coverage,
            "modelAvailability": availability, "temporalWindows": temporal}


def dataset():
    return {"schema": evaluator.EVALUATION_SCHEMA, "recordings": [
        {"recording_token": f"recording-{split}", "participant_token": f"person-{split}",
         "session_token": f"session-{split}", "observer_token": "independent-reviewer",
         "source": "synthetic_fixture", "consent": True, "split": split,
         "windows": [
             {"start_ms": 0, "end_ms": 1000, "truth": "ATTENTIVE", "prediction": "UNKNOWN",
              "features": features()},
             {"start_ms": 1000, "end_ms": 2000, "truth": "FATIGUE_EVIDENCE",
              "prediction": "FATIGUE_EVIDENCE", "features": features()},
             {"start_ms": 2000, "end_ms": 3000, "truth": "ATTENTIVE",
              "prediction": "ATTENTIVE", "features": features()},
         ]}
        for split in ("train", "test")]}


class DriverStateEvaluationTests(unittest.TestCase):
    def test_synthetic_metrics_are_not_validated(self):
        result = evaluator.evaluate(dataset(), allow_synthetic=True)
        self.assertEqual(result["status"], "SYNTHETIC_FIXTURE_ONLY")
        self.assertFalse(result["accuracy_validated"])
        self.assertFalse(result["promotion_allowed"])
        self.assertEqual(result["baseline"]["coverage"], 2 / 3)
        self.assertEqual(result["baseline"]["onset_latency_ms"], [0])
        self.assertEqual(result["baseline"]["recovery_latency_ms"], [0])
        self.assertEqual(result["baseline"]["confusion_matrix"]["FATIGUE_EVIDENCE"]["FATIGUE_EVIDENCE"], 1)

    def test_synthetic_requires_opt_in_and_cannot_train(self):
        with self.assertRaisesRegex(ValueError, "synthetic_fixture_requires_opt_in"):
            evaluator.evaluate(dataset())
        with self.assertRaisesRegex(ValueError, "synthetic_fixture_requires_opt_in"):
            trainer.prepare(dataset())

    def test_group_leakage_and_consent_rejected(self):
        for field, reason in (("participant_token", "participant_split_leakage"),
                              ("session_token", "session_split_leakage")):
            item = dataset()
            item["recordings"][1][field] = item["recordings"][0][field]
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, reason):
                evaluator.evaluate(item, allow_synthetic=True)
        item = dataset()
        item["recordings"][1]["consent"] = False
        with self.assertRaisesRegex(ValueError, "recording_consent_required"):
            evaluator.evaluate(item, allow_synthetic=True)

    def test_invalid_features_and_overlapping_windows_rejected(self):
        item = dataset()
        item["recordings"][1]["windows"][0]["features"]["values"]["ear"] = float("nan")
        with self.assertRaisesRegex(ValueError, "invalid_feature_ear"):
            evaluator.evaluate(item, allow_synthetic=True)
        item = dataset()
        item["recordings"][1]["windows"][1]["start_ms"] = 500
        with self.assertRaisesRegex(ValueError, "invalid_or_overlapping_window"):
            evaluator.evaluate(item, allow_synthetic=True)


if __name__ == "__main__":
    unittest.main()
