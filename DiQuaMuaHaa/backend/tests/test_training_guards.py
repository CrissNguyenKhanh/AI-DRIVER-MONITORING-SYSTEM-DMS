"""Training safety regressions; these tests never download weights or train models."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from driver_training.train import train_landmarks, train_phone_yolo, train_smoking


class LandmarkTrainingGuardTests(unittest.TestCase):
    def test_runtime_artifact_cannot_be_overwritten_by_default(self):
        with self.assertRaisesRegex(ValueError, "Refusing to overwrite"):
            train_landmarks.train_landmark_model(
                csv_path="does-not-need-to-exist.csv",
                model_path=train_landmarks.PRODUCTION_MODEL_PATH,
            )

    def test_landmark_training_requires_the_safe_class(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            csv_path = root / "landmarks.csv"
            # Synthetic rows exercise the CSV reader and the label guard on a clean checkout.
            features = ",".join(["0"] * (478 * 3))
            csv_path.write_text(f"drowsy,{features}\nyawning,{features}\n", encoding="utf-8")
            candidate = root / "candidate.pkl"
            with self.assertRaisesRegex(ValueError, "missing labels.*safe"):
                train_landmarks.train_landmark_model(
                    csv_path=csv_path,
                    model_path=candidate,
                    groups_path=root / "missing-manifest.csv",
                )
            self.assertFalse(candidate.exists())

    def test_random_frame_split_is_not_a_fallback(self):
        with self.assertRaisesRegex(ValueError, "Missing group manifest"):
            train_landmarks.load_group_manifest(Path("missing.csv"), 10)


class PhoneTrainingGuardTests(unittest.TestCase):
    def test_dataset_requires_provenance_and_group_manifest(self):
        with TemporaryDirectory() as directory:
            dataset = Path(directory)
            with self.assertRaisesRegex(ValueError, "dataset_manifest.csv"):
                train_phone_yolo.validate_phone_dataset(dataset)

    def test_runtime_weights_cannot_be_overwritten(self):
        with TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "Refusing to overwrite"):
                train_phone_yolo.train_phone_yolo(
                    dataset_dir=directory,
                    model_out=train_phone_yolo.PRODUCTION_MODEL_OUT,
                )


class SmokingTrainingGuardTests(unittest.TestCase):
    def test_default_run_requires_explicit_research_acknowledgement(self):
        with TemporaryDirectory() as directory:
            candidate = Path(directory) / "candidate.pkl"
            with self.assertRaisesRegex(ValueError, "research-only"):
                train_smoking.train_smoking_model(
                    csv_path=Path(directory) / "missing.csv",
                    model_path=candidate,
                )
            self.assertFalse(candidate.exists())

    def test_landmark_research_cannot_overwrite_runtime_artifact(self):
        with self.assertRaisesRegex(ValueError, "Refusing to overwrite"):
            train_smoking.train_smoking_model(
                csv_path="does-not-need-to-exist.csv",
                model_path=train_smoking.PRODUCTION_MODEL_PATH,
                allow_landmark_research=True,
            )

    def test_random_frame_split_is_not_a_smoking_fallback(self):
        with TemporaryDirectory() as directory:
            csv_path = Path(directory) / "smoking.csv"
            row = ["0"] * train_smoking.EXPECTED_FEATURES
            csv_path.write_text(
                "smoking," + ",".join(row) + "\n"
                "no_smoking," + ",".join(row) + "\n",
                encoding="utf-8",
            )
            candidate = Path(directory) / "candidate.pkl"
            with self.assertRaisesRegex(ValueError, "Missing group manifest"):
                train_smoking.train_smoking_model(
                    csv_path=csv_path,
                    model_path=candidate,
                    groups_path=Path(directory) / "missing-groups.csv",
                    allow_landmark_research=True,
                )
            self.assertFalse(candidate.exists())


if __name__ == "__main__":
    unittest.main()
