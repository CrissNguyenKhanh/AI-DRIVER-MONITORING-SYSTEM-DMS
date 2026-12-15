"""
train_landmarks.py

Train mô hình phân loại trạng thái mặt (drowsy / yawning / safe / angry / stressed)
từ file landmark CSV được tạo bởi `collect/collect_landmarks.py`.

Yêu cầu:
    pip install -r backend/requirements.txt

CSV format:
    label, x1, y1, z1, x2, y2, z2, ..., x478, y478, z478

Cách dùng (từ thư mục backend):
    cd backend
    python -m driver_training.train.train_landmarks

Mặc định chỉ tạo candidate tại:
    backend/driver_training/models/landmark_model.candidate.pkl

Training bắt buộc có landmarks_manifest.csv với subject_id/session_id để
train/validation/test không chứa các frame gần nhau của cùng phiên.

File .pkl chứa một dict:
    {
        "model": sklearn Pipeline (StandardScaler + MLPClassifier),
        "label_to_idx": {label: int},
    }
"""

from __future__ import annotations

import argparse
import csv
import hashlib
from pathlib import Path
from typing import Any, Dict, Tuple

import joblib
import numpy as np
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import GroupShuffleSplit
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

try:
    from .read_landmarks import CSV_PATH as DEFAULT_CSV_PATH, load_landmark_csv
except ImportError:
    from read_landmarks import CSV_PATH as DEFAULT_CSV_PATH, load_landmark_csv


ROOT_DIR = Path(__file__).resolve().parent.parent
PRODUCTION_MODEL_PATH = ROOT_DIR / "models" / "landmark_model.pkl"
DEFAULT_MODEL_PATH = ROOT_DIR / "models" / "landmark_model.candidate.pkl"
DEFAULT_GROUPS_PATH = ROOT_DIR / "collect" / "data" / "landmarks_manifest.csv"
REQUIRED_LABELS = frozenset({"safe", "drowsy", "yawning"})


def load_group_manifest(path: Path, expected_rows: int) -> np.ndarray:
    """Load one subject/session group per CSV row to prevent frame leakage."""

    if not path.is_file():
        raise ValueError(
            f"Missing group manifest: {path}. Expected columns subject_id and "
            "session_id with one row per landmark CSV sample. Random frame splits "
            "are intentionally disabled because adjacent webcam frames leak."
        )
    groups: list[str] = []
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        required = {"subject_id", "session_id"}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError("Group manifest must contain subject_id and session_id")
        for row in reader:
            subject = (row.get("subject_id") or "").strip()
            session = (row.get("session_id") or "").strip()
            if not subject or not session:
                raise ValueError("Group manifest contains an empty subject/session")
            groups.append(f"{subject}/{session}")
    if len(groups) != expected_rows:
        raise ValueError(
            f"Group manifest rows ({len(groups)}) do not match samples ({expected_rows})"
        )
    if len(set(groups)) < 3:
        raise ValueError("At least 3 independent subject/session groups are required")
    return np.asarray(groups)


def grouped_train_val_test_split(
    X: np.ndarray,
    y: np.ndarray,
    groups: np.ndarray,
    *,
    holdout_size: float,
    random_state: int,
) -> tuple[np.ndarray, ...]:
    """Create deterministic 70/15/15-ish group-exclusive partitions."""

    outer = GroupShuffleSplit(
        n_splits=1, test_size=holdout_size, random_state=random_state
    )
    train_idx, holdout_idx = next(outer.split(X, y, groups))
    holdout_groups = groups[holdout_idx]
    if len(set(holdout_groups)) < 2:
        raise ValueError("Holdout needs at least 2 groups for validation and test")
    inner = GroupShuffleSplit(n_splits=1, test_size=0.5, random_state=random_state)
    val_rel, test_rel = next(
        inner.split(X[holdout_idx], y[holdout_idx], holdout_groups)
    )
    val_idx = holdout_idx[val_rel]
    test_idx = holdout_idx[test_rel]
    expected_classes = set(np.unique(y))
    for name, indices in (("train", train_idx), ("validation", val_idx), ("test", test_idx)):
        missing = expected_classes - set(np.unique(y[indices]))
        if missing:
            raise ValueError(
                f"{name} split is missing class ids {sorted(missing)}; collect more "
                "independent subjects/sessions for every class"
            )
    return train_idx, val_idx, test_idx


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_model(random_state: int = 42) -> Pipeline:
    """
    Tạo sklearn Pipeline:
        StandardScaler -> MLPClassifier
    """
    clf = MLPClassifier(
        hidden_layer_sizes=(256, 128),
        activation="relu",
        solver="adam",
        alpha=1e-4,
        batch_size=64,
        learning_rate_init=1e-3,
        max_iter=200,
        random_state=random_state,
        verbose=False,
    )

    pipe = Pipeline(
        steps=[
            ("scaler", StandardScaler()),
            ("clf", clf),
        ]
    )
    return pipe


def train_landmark_model(
    csv_path: Path | str = DEFAULT_CSV_PATH,
    model_path: Path | str = DEFAULT_MODEL_PATH,
    groups_path: Path | str = DEFAULT_GROUPS_PATH,
    holdout_size: float = 0.3,
    random_state: int = 42,
    allow_production_output: bool = False,
) -> Tuple[Pipeline, Dict[str, int]]:
    """
    Train model landmark từ CSV và lưu ra file .pkl.

    Trả về:
        model (Pipeline), label_to_idx (dict)
    """
    csv_path = Path(csv_path)
    model_path = Path(model_path)
    groups_path = Path(groups_path)
    if (
        model_path.resolve() == PRODUCTION_MODEL_PATH.resolve()
        and not allow_production_output
    ):
        raise ValueError(
            "Refusing to overwrite the runtime model. Train a candidate, benchmark "
            "it on an independent test set, then promote it explicitly."
        )
    model_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"🔎 Đọc dữ liệu landmarks từ: {csv_path}")
    # Không gộp yawning vào drowsy nữa → giữ nguyên mọi class (safe, drowsy, yawning, ...)
    X, y, label_to_idx = load_landmark_csv(csv_path, merge_yawning_into_drowsy=False)

    print(f"   - Số mẫu      : {X.shape[0]}")
    print(f"   - Số feature   : {X.shape[1]}")
    print(f"   - Số class     : {len(label_to_idx)} ({list(label_to_idx.keys())})")

    if X.shape[0] < 50:
        print("⚠ Dữ liệu quá ít (< 50 mẫu). Nên thu thêm trước khi train.")

    missing_labels = REQUIRED_LABELS - set(label_to_idx)
    if missing_labels:
        raise ValueError(
            "Dataset cannot produce the requested DMS candidate; missing labels: "
            f"{sorted(missing_labels)}"
        )

    groups = load_group_manifest(groups_path, X.shape[0])
    train_idx, val_idx, test_idx = grouped_train_val_test_split(
        X,
        y,
        groups,
        holdout_size=holdout_size,
        random_state=random_state,
    )
    X_train, y_train = X[train_idx], y[train_idx]
    X_val, y_val = X[val_idx], y[val_idx]
    X_test, y_test = X[test_idx], y[test_idx]

    # Oversample the training partition only. Oversampling before splitting leaks
    # duplicate frames into validation/test and inflates metrics.
    idx_to_label = {v: k for k, v in label_to_idx.items()}
    counts = {idx: int((y_train == idx).sum()) for idx in idx_to_label.keys()}
    max_count = max(counts.values())

    print("📈 Phân bố trước khi oversample:")
    for idx, c in sorted(counts.items()):
        print(f"   - {idx_to_label[idx]:<10}: {c}")

    rng = np.random.RandomState(random_state)
    X_list = [X_train]
    y_list = [y_train]

    for idx, c in counts.items():
        if c == 0:
            continue
        if c < max_count:
            need = max_count - c
            src_indices = np.where(y_train == idx)[0]
            extra_idx = rng.choice(src_indices, size=int(need), replace=True)
            X_list.append(X_train[extra_idx])
            y_list.append(y_train[extra_idx])
            print(
                f"   Oversample {idx_to_label[idx]}: +{len(extra_idx)} mẫu "
                f"→ {c + len(extra_idx)} (cân bằng với class lớn nhất)"
            )

    if len(X_list) > 1:
        X_train = np.vstack(X_list)
        y_train = np.concatenate(y_list)
        print(f"   Tổng train sau oversample: {len(y_train)} mẫu")

    print(
        f"📊 Train: {X_train.shape[0]} | Val: {X_val.shape[0]} | "
        f"Test: {X_test.shape[0]} samples (group-exclusive)"
    )

    model = build_model(random_state=random_state)

    print("🚀 Bắt đầu train model (MLP)...")
    model.fit(X_train, y_train)
    print("✅ Train xong.")

    target_names = [
        key for key, _ in sorted(label_to_idx.items(), key=lambda item: item[1])
    ]
    evaluation: dict[str, Any] = {}
    for split_name, split_X, split_y in (
        ("validation", X_val, y_val),
        ("test", X_test, y_test),
    ):
        prediction = model.predict(split_X)
        report = classification_report(
            split_y,
            prediction,
            target_names=target_names,
            digits=3,
            output_dict=True,
            zero_division=0,
        )
        matrix = confusion_matrix(split_y, prediction).tolist()
        evaluation[split_name] = {"report": report, "confusion_matrix": matrix}
        print(f"\n=== {split_name.upper()} REPORT ===")
        print(
            classification_report(
                split_y,
                prediction,
                target_names=target_names,
                digits=3,
                zero_division=0,
            )
        )
        print("Confusion matrix:")
        print(np.asarray(matrix))

    # Lưu model + mapping
    artifact: Dict[str, Any] = {
        "model": model,
        "label_to_idx": label_to_idx,
        "metadata": {
            "artifact_status": "candidate",
            "random_state": random_state,
            "dataset_sha256": _sha256(csv_path),
            "group_manifest_sha256": _sha256(groups_path),
            "split": "subject_session_grouped",
            "evaluation": evaluation,
        },
    }
    joblib.dump(artifact, model_path)
    print(f"\n💾 Đã lưu model vào: {model_path}")

    return model, label_to_idx


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train landmark classifier từ CSV.")
    parser.add_argument(
        "--csv-path",
        type=str,
        default=str(DEFAULT_CSV_PATH),
        help="Đường dẫn tới file landmarks.csv",
    )
    parser.add_argument(
        "--output",
        type=str,
        default=str(DEFAULT_MODEL_PATH),
        help="Đường dẫn candidate .pkl; mặc định không ghi đè model runtime",
    )
    parser.add_argument(
        "--groups",
        type=str,
        default=str(DEFAULT_GROUPS_PATH),
        help="CSV subject_id,session_id có một hàng cho mỗi mẫu landmark",
    )
    parser.add_argument(
        "--holdout-size",
        type=float,
        default=0.3,
        help="Tỷ lệ group dành cho validation + test (default: 0.3)",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="random_state cho train/test split và model",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    train_landmark_model(
        csv_path=args.csv_path,
        model_path=args.output,
        groups_path=args.groups,
        holdout_size=args.holdout_size,
        random_state=args.seed,
    )


if __name__ == "__main__":
    main()

