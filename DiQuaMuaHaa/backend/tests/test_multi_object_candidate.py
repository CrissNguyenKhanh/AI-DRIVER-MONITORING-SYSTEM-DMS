"""Multi-object dataset contract checks; does not train or load model weights."""
import importlib.util
from pathlib import Path
import unittest


SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "Train-MultiObjectCandidate.py"
spec = importlib.util.spec_from_file_location("multi_object_candidate", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def dataset():
    boxes = [{"class": name, "x1": .1, "y1": .2, "x2": .3, "y2": .4}
             for name in module.CLASSES]
    return {"schema": module.SCHEMA, "license_reviewed": True, "recordings": [
        {"source": "independent_real", "consent": True, "split": split,
         "participant_token": f"participant-{split}-{index}",
         "session_token": f"session-{split}-{index}",
         "recording_token": f"recording-{split}-{index}",
         "observer_token": "independent-reviewer",
         "frames": [{"image": f"{split}/{index}.jpg", "boxes": boxes}]}
        for split in module.SPLITS for index in (0, 1)]}


class MultiObjectCandidateTests(unittest.TestCase):
    def test_valid_grouped_contract_only(self):
        report = module.validate(dataset())
        self.assertEqual(report["status"], "DATASET_CONTRACT_PASSED")
        self.assertFalse(report["promotionAllowed"])

    def test_synthetic_and_leakage_rejected(self):
        item = dataset(); item["recordings"][0]["source"] = "synthetic_fixture"
        with self.assertRaisesRegex(ValueError, "independent_consent_required"):
            module.validate(item)
        item = dataset()
        item["recordings"][2]["participant_token"] = item["recordings"][0]["participant_token"]
        with self.assertRaisesRegex(ValueError, "participant_token_split_leakage"):
            module.validate(item)

    def test_invalid_box_and_path_rejected(self):
        item = dataset(); item["recordings"][0]["frames"][0]["boxes"][0]["x2"] = .05
        with self.assertRaisesRegex(ValueError, "invalid_object_box"):
            module.validate(item)
        item = dataset(); item["recordings"][0]["frames"][0]["image"] = "../escape.jpg"
        with self.assertRaisesRegex(ValueError, "image_path_escape"):
            module.validate(item)


if __name__ == "__main__":
    unittest.main()
