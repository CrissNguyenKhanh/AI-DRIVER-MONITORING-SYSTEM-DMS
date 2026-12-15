"""Train a non-deployable FaceMesh smoking research candidate.

FaceMesh coordinates contain facial geometry, but they do not contain the
cigarette, smoke, or hand/object pixels needed for trustworthy smoking
detection. This module is retained only to reproduce the historical landmark
experiment. It deliberately cannot write the runtime artifact.

Research runs require all of the following:

* ``--allow-landmark-research`` to acknowledge the input limitation;
* both ``smoking`` and ``no_smoking`` labels;
* a subject/session manifest so adjacent frames never cross data splits;
* a candidate output path distinct from ``models/smoking_model.pkl``.

The live DMS must remain fail-closed until a separately reviewed image/object
detector is trained and evaluated on independent people and sessions.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

try:
    from .train_landmarks import grouped_train_val_test_split, load_group_manifest
except ImportError:
    from train_landmarks import grouped_train_val_test_split, load_group_manifest


ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_CSV_PATH = ROOT_DIR / "collect" / "data" / "smoking_landmarks_binary.csv"
DEFAULT_GROUPS_PATH = (
    ROOT_DIR / "collect" / "data" / "smoking_landmarks_manifest.csv"
)
PRODUCTION_MODEL_PATH = ROOT_DIR / "models" / "smoking_model.pkl"
DEFAULT_MODEL_PATH = (
    ROOT_DIR / "models" / "smoking_landmarks_research.candidate.pkl"
)
REQUIRED_LABELS = frozenset({"no_smoking", "smoking"})
EXPECTED_FEATURES = 478 * 3


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_smoking_csv(
    csv_path: Path | str = DEFAULT_CSV_PATH,
) -> Tuple[np.ndarray, np.ndarray, Dict[str, int]]:
    """Load a fixed-width landmark CSV without silently accepting bad rows."""

    csv_path = Path(csv_path)
    if not csv_path.is_file():
        raise FileNotFoundError(f"Smoking CSV not found: {csv_path}")

    labels: List[str] = []
    features: List[List[float]] = []
    with csv_path.open("r", newline="", encoding="utf-8") as handle:
        for row_number, row in enumerate(csv.reader(handle), start=1):
            if not row:
                continue
            label = row[0].strip()
            if not label:
                raise ValueError(f"Empty label at CSV row {row_number}")
            if len(row) != EXPECTED_FEATURES + 1:
                raise ValueError(
                    f"CSV row {row_number} has {len(row) - 1} features; "
                    f"expected {EXPECTED_FEATURES}"
                )
            try:
                vector = [float(value) for value in row[1:]]
            except ValueError as error:
                raise ValueError(
                    f"Non-numeric feature at CSV row {row_number}"
                ) from error
            if not np.isfinite(vector).all():
                raise ValueError(f"Non-finite feature at CSV row {row_number}")
            labels.append(label)
            features.append(vector)

    if not features:
        raise ValueError(f"Smoking CSV contains no samples: {csv_path}")

    unique_labels = sorted(set(labels))
    label_to_idx = {label: index for index, label in enumerate(unique_labels)}
    X = np.asarray(features, dtype=np.float32)
    y = np.asarray([label_to_idx[label] for label in labels], dtype=np.int64)
    return X, y, label_to_idx


def build_model(random_state: int = 42) -> Pipeline:
    """Build the historical landmark MLP for reproducibility only."""

    return Pipeline(
        steps=[
            ("scaler", StandardScaler()),
            (
                "clf",
                MLPClassifier(
                    hidden_layer_sizes=(128, 64),
                    activation="relu",
                    solver="adam",
                    alpha=1e-4,
                    batch_size=64,
                    learning_rate_init=1e-3,
                    max_iter=200,
                    random_state=random_state,
                    verbose=False,
                ),
            ),
        ]
    )


def train_smoking_model(
    csv_path: Path | str = DEFAULT_CSV_PATH,
    model_path: Path | str = DEFAULT_MODEL_PATH,
    groups_path: Path | str = DEFAULT_GROUPS_PATH,
    holdout_size: float = 0.3,
    random_state: int = 42,
    *,
    allow_landmark_research: bool = False,
) -> Tuple[Pipeline, Dict[str, int]]:
    """Train an explicitly non-deployable, group-split research candidate."""

    csv_path = Path(csv_path)
    model_path = Path(model_path)
    groups_path = Path(groups_path)

    if model_path.resolve() == PRODUCTION_MODEL_PATH.resolve():
        raise ValueError(
            "Refusing to overwrite the runtime smoking model with a FaceMesh "
            "artifact; train and evaluate a visual detector instead."
        )
    if not allow_landmark_research:
        raise ValueError(
            "Landmark-only smoking training is research-only because FaceMesh "
            "cannot see cigarettes or smoke. Re-run with "
            "--allow-landmark-research only to reproduce the experiment."
        )
    if not 0.1 <= holdout_size <= 0.5:
        raise ValueError("holdout_size must be between 0.1 and 0.5")

    X, y, label_to_idx = load_smoking_csv(csv_path)
    missing_labels = REQUIRED_LABELS - set(label_to_idx)
    unexpected_labels = set(label_to_idx) - REQUIRED_LABELS
    if missing_labels or unexpected_labels:
        raise ValueError(
            "Smoking research dataset must contain exactly smoking and "
            f"no_smoking; missing={sorted(missing_labels)}, "
            f"unexpected={sorted(unexpected_labels)}"
        )

    groups = load_group_manifest(groups_path, X.shape[0])
    train_idx, val_idx, test_idx = grouped_train_val_test_split(
        X,
        y,
        groups,
        holdout_size=holdout_size,
        random_state=random_state,
    )

    model = build_model(random_state=random_state)
    model.fit(X[train_idx], y[train_idx])

    class_names = [
        name for name, _index in sorted(label_to_idx.items(), key=lambda item: item[1])
    ]
    evaluation: Dict[str, Any] = {}
    for split_name, indices in (("validation", val_idx), ("test", test_idx)):
        predictions = model.predict(X[indices])
        evaluation[split_name] = {
            "report": classification_report(
                y[indices],
                predictions,
                target_names=class_names,
                output_dict=True,
                zero_division=0,
            ),
            "confusion_matrix": confusion_matrix(
                y[indices], predictions
            ).tolist(),
        }

    artifact: Dict[str, Any] = {
        "model": model,
        "label_to_idx": label_to_idx,
        "metadata": {
            "schema_version": 1,
            "artifact_status": "research_only",
            "deployable": False,
            "runtime_compatible": False,
            "input_type": "face_mesh_landmarks",
            "limitation": "input_contains_no_cigarette_or_smoke_pixels",
            "vec_len": int(X.shape[1]),
            "random_state": random_state,
            "split": "subject_session_grouped",
            "dataset_sha256": _sha256(csv_path),
            "group_manifest_sha256": _sha256(groups_path),
            "evaluation": evaluation,
        },
    }

    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, model_path)
    manifest = {
        **artifact["metadata"],
        "model_sha256": _sha256(model_path),
        "classes": class_names,
        "sample_count": int(X.shape[0]),
    }
    model_path.with_suffix(".json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return model, label_to_idx


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Reproduce the non-deployable FaceMesh smoking experiment. "
            "This does not train the live smoking detector."
        )
    )
    parser.add_argument("--csv-path", default=str(DEFAULT_CSV_PATH))
    parser.add_argument("--groups", default=str(DEFAULT_GROUPS_PATH))
    parser.add_argument("--output", default=str(DEFAULT_MODEL_PATH))
    parser.add_argument("--holdout-size", type=float, default=0.3)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--allow-landmark-research",
        action="store_true",
        help="Acknowledge that the candidate is research-only and non-deployable.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    train_smoking_model(
        csv_path=args.csv_path,
        model_path=args.output,
        groups_path=args.groups,
        holdout_size=args.holdout_size,
        random_state=args.seed,
        allow_landmark_research=args.allow_landmark_research,
    )


if __name__ == "__main__":
    main()
