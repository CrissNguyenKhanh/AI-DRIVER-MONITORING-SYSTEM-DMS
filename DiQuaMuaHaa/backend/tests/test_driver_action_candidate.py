"""Action trainer contract checks; no real data or model training."""
import importlib.util
from pathlib import Path
import unittest


SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "Train-DriverActionCandidate.py"
spec = importlib.util.spec_from_file_location("driver_action_candidate", SCRIPT)
trainer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trainer)


def features():
    item = {"schema": trainer.FEATURE_SCHEMA, "gazeDirection": "UNKNOWN",
            "visibility": "OBSERVED", "occlusion": "NOT_ASSESSED"}
    item.update({field: None for field in trainer.NUMERIC})
    item.update({field: False for field in trainer.BOOLEAN})
    return item


def dataset():
    return {"schema": trainer.SCHEMA, "recordings": [
        {"recording_token": f"recording-{split}-{index}",
         "participant_token": f"participant-{split}-{index}",
         "session_token": f"session-{split}-{index}",
         "observer_token": "independent-observer", "source": "synthetic_fixture",
         "consent": True, "split": split,
         "windows": [{"start_ms": ordinal * 1000, "end_ms": (ordinal + 1) * 1000,
                      "truth": label, "features": features()}
                     for ordinal, label in enumerate(trainer.LABELS)]}
        for split in ("train", "validation", "test") for index in (0, 1)]}


class ActionCandidateContractTests(unittest.TestCase):
    def test_synthetic_cannot_train(self):
        with self.assertRaisesRegex(ValueError, "independent_real_data_required"):
            trainer.prepare(dataset())

    def test_invalid_features_rejected(self):
        for field, value in (("wristX", float("nan")), ("phoneVisible", "yes"),
                             ("visibility", "OCCLUDED")):
            with self.subTest(field=field):
                item = features(); item[field] = value
                with self.assertRaises(ValueError):
                    trainer.vector(item)

    def test_group_leakage_and_duplicate_recording_rejected(self):
        item = dataset()
        for row in item["recordings"]:
            row["source"] = "independent_real"
        item["recordings"][2]["participant_token"] = item["recordings"][0]["participant_token"]
        with self.assertRaisesRegex(ValueError, "participant_token_split_leakage"):
            trainer.prepare(item)
        item = dataset()
        for row in item["recordings"]:
            row["source"] = "independent_real"
        item["recordings"][1]["recording_token"] = item["recordings"][0]["recording_token"]
        with self.assertRaisesRegex(ValueError, "duplicate_recording"):
            trainer.prepare(item)


if __name__ == "__main__":
    unittest.main()
