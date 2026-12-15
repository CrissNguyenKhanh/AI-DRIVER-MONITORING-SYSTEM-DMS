"""Guarded offline multi-object detector training. Never imported by the DMS runtime.

Manifest: driver-object-dataset-v1 with independently annotated, consented,
participant/session/recording-disjoint train, validation and test frames.
Only --train loads a locally reviewed base .pt; no weights are downloaded.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
from collections import Counter
from pathlib import Path


SCHEMA = "driver-object-dataset-v1"
CLASSES = ("PHONE", "CUP_OR_BOTTLE", "FOOD", "OTHER_OBJECT")
SPLITS = ("train", "validation", "test")


def require(condition: bool, code: str) -> None:
    if not condition:
        raise ValueError(code)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def validate(dataset: dict, image_root: Path | None = None) -> dict:
    require(isinstance(dataset, dict) and dataset.get("schema") == SCHEMA, "invalid_dataset_schema")
    require(dataset.get("license_reviewed") is True, "license_review_required")
    recordings = dataset.get("recordings")
    require(isinstance(recordings, list) and recordings, "recordings_required")
    owners = {field: {} for field in ("participant_token", "session_token", "recording_token")}
    counts = {split: Counter() for split in SPLITS}
    recording_counts = Counter()
    images = set()
    root = image_root.resolve() if image_root is not None else None
    for recording in recordings:
        require(isinstance(recording, dict), "invalid_recording")
        require(recording.get("source") == "independent_real" and recording.get("consent") is True,
                "independent_consent_required")
        split = recording.get("split")
        require(split in SPLITS, "invalid_split")
        participant = recording.get("participant_token")
        observer = recording.get("observer_token")
        require(isinstance(observer, str) and observer and observer != participant,
                "independent_observer_required")
        for field, mapping in owners.items():
            token = recording.get(field)
            require(isinstance(token, str) and token, f"{field}_required")
            require(token not in mapping if field == "recording_token" else
                    token not in mapping or mapping[token] == split, f"{field}_split_leakage")
            mapping[token] = split
        frames = recording.get("frames")
        require(isinstance(frames, list) and frames, "frames_required")
        recording_counts[split] += 1
        for frame in frames:
            require(isinstance(frame, dict), "invalid_frame")
            image = frame.get("image")
            require(isinstance(image, str) and image and image not in images and
                    Path(image).suffix.lower() in (".jpg", ".jpeg", ".png"), "invalid_or_duplicate_image")
            relative = Path(image)
            require(not relative.is_absolute() and ".." not in relative.parts, "image_path_escape")
            if root is not None:
                resolved = (root / relative).resolve()
                require(resolved.is_relative_to(root) and resolved.is_file(), "image_missing_or_outside_root")
            images.add(image)
            boxes = frame.get("boxes")
            require(isinstance(boxes, list), "boxes_required")
            counts[split]["frames"] += 1
            for box in boxes:
                require(isinstance(box, dict) and box.get("class") in CLASSES,
                        "invalid_object_class")
                coords = [box.get(field) for field in ("x1", "y1", "x2", "y2")]
                require(all(type(value) in (int, float) and math.isfinite(value) and
                            0 <= value <= 1 for value in coords) and
                        coords[0] < coords[2] and coords[1] < coords[3], "invalid_object_box")
                counts[split][box["class"]] += 1
    for split in SPLITS:
        require(recording_counts[split] >= 2, f"insufficient_{split}_recordings")
        require(all(counts[split][name] > 0 for name in CLASSES),
                f"insufficient_{split}_class_coverage")
    return {"schema": "driver-object-dataset-validation-v1", "status": "DATASET_CONTRACT_PASSED",
            "promotionAllowed": False, "recordings": dict(recording_counts),
            "counts": {split: dict(counts[split]) for split in SPLITS}}


def prepare_yolo(dataset: dict, root: Path, output: Path) -> Path:
    for split in SPLITS:
        (output / "images" / split).mkdir(parents=True)
        (output / "labels" / split).mkdir(parents=True)
    for recording in dataset["recordings"]:
        split = recording["split"]
        for frame in recording["frames"]:
            source = root / frame["image"]
            name = hashlib.sha256(frame["image"].encode()).hexdigest()[:24]
            target = output / "images" / split / f"{name}{source.suffix.lower()}"
            shutil.copyfile(source, target)
            lines = []
            for box in frame["boxes"]:
                x1, y1, x2, y2 = (box[key] for key in ("x1", "y1", "x2", "y2"))
                lines.append(f"{CLASSES.index(box['class'])} {(x1+x2)/2:.8f} {(y1+y2)/2:.8f} "
                             f"{x2-x1:.8f} {y2-y1:.8f}")
            (output / "labels" / split / f"{name}.txt").write_text("\n".join(lines), encoding="utf-8")
    yaml = output / "dataset.yaml"
    yaml.write_text(f"path: {output.as_posix()}\ntrain: images/train\nval: images/validation\n"
                    "test: images/test\nnames:\n" +
                    "".join(f"  {index}: {name}\n" for index, name in enumerate(CLASSES)), encoding="utf-8")
    return yaml


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--image-root", type=Path, required=True)
    parser.add_argument("--train", action="store_true")
    parser.add_argument("--base-model", type=Path)
    parser.add_argument("--base-sha256")
    parser.add_argument("--base-license-reviewed", action="store_true")
    parser.add_argument("--epochs", type=int, default=30)
    args = parser.parse_args()
    dataset = json.loads(args.manifest.read_text(encoding="utf-8"))
    report = validate(dataset, args.image_root)
    if not args.train:
        print(json.dumps(report, indent=2))
        return
    require(args.base_license_reviewed and args.base_model is not None and
            args.base_model.is_file() and args.base_model.suffix == ".pt" and
            isinstance(args.base_sha256, str) and len(args.base_sha256) == 64 and
            sha256(args.base_model) == args.base_sha256.lower(), "trusted_local_base_model_required")
    require(1 <= args.epochs <= 200, "invalid_epochs")
    output = Path(__file__).resolve().parents[1] / ".runtime" / "models" / "candidates" / "multi-object-v1"
    require(not output.exists(), "candidate_output_already_exists")
    try:
        from ultralytics import YOLO
    except ImportError as error:
        raise RuntimeError("ultralytics_required_for_explicit_offline_training") from error
    output.mkdir(parents=True)
    yaml = prepare_yolo(dataset, args.image_root.resolve(), output)
    model = YOLO(str(args.base_model.resolve()))
    model.train(data=str(yaml), epochs=args.epochs, imgsz=640, project=str(output), name="train",
                exist_ok=False)
    best = output / "train" / "weights" / "best.pt"
    require(best.is_file(), "trained_candidate_missing")
    trained = YOLO(str(best))
    metrics = trained.val(data=str(yaml), split="test", project=str(output), name="test",
                          exist_ok=False)
    onnx = Path(trained.export(format="onnx", opset=12, simplify=False))
    result = {**report, "status": "OFFLINE_CANDIDATE_NOT_PROMOTED", "promotionAllowed": False,
              "baseSha256": args.base_sha256.lower(), "candidateOnnx": str(onnx),
              "candidateSha256": sha256(onnx), "testMetrics": metrics.results_dict}
    (output / "candidate-report.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
