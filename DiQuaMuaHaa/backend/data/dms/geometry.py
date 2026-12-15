"""Coordinate conversion shared by image-space EAR and MAR measurements."""
from __future__ import annotations

from typing import Mapping

from .eye_metrics import Point3D


def pixel_metric_points(
    points: Mapping[int, Point3D], width: int, height: int
) -> dict[int, Point3D]:
    """Undo independent FaceMesh X/Y normalization before measuring distances.

    Ratios cancel a uniform scale, not different horizontal/vertical scales.
    Keep the original normalized points for solvePnP and transport.
    """
    if width <= 0 or height <= 0:
        raise ValueError("frame dimensions must be positive")
    return {index: (x * width, y * height, z)
            for index, (x, y, z) in points.items()}
