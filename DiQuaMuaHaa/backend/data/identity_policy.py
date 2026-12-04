"""Versioned identity seam; geometry is not a validated identity/PAD model.

A future embedding adapter must use a separate profile version plus explicit migration,
license/dependency review and independent FAR/FRR/PAD evaluation. Never overwrite v1 vectors.
"""
import numpy as np


class FaceQualityError(ValueError):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class LegacyFaceGeometryAdapter:
    method = "facemesh_geometry_v1"
    assurance = "UNVALIDATED"
    liveness = "NOT_VERIFIED"

    @staticmethod
    def inspect_landmarks(vector):
        points = np.asarray(vector, dtype=np.float32)
        if points.size != 1434 or not np.isfinite(points).all():
            raise FaceQualityError("face_landmarks_invalid")
        points = points.reshape(478, 3)
        selected = points[[1, 33, 263, 152, 10, 234, 454], :2]
        if np.any(selected < .02) or np.any(selected > .98):
            raise FaceQualityError("face_out_of_frame")
        width = abs(float(points[454, 0] - points[234, 0]))
        height = abs(float(points[152, 1] - points[10, 1]))
        if width < .12 or height < .16:
            raise FaceQualityError("face_too_far")
        if width > .85 or height > .9:
            raise FaceQualityError("face_too_close")
        eye_span = abs(float(points[263, 0] - points[33, 0]))
        if eye_span < .06:
            raise FaceQualityError("face_alignment_required")
        roll = abs(float(points[263, 1] - points[33, 1])) / eye_span
        nose_offset = abs(float(points[1, 0] - (points[33, 0] + points[263, 0]) / 2)) / eye_span
        if roll > .3 or nose_offset > .4:
            raise FaceQualityError("face_alignment_required")


def validate_sample_consistency(embeddings):
    """Reject mixed/unstable capture; this is not cross-person duplicate detection."""
    samples = np.asarray(embeddings, dtype=np.float32)
    if samples.ndim != 2 or not np.isfinite(samples).all():
        raise FaceQualityError("face_samples_invalid")
    norms = np.linalg.norm(samples, axis=1)
    if np.any(norms <= 1e-8):
        raise FaceQualityError("face_samples_invalid")
    normalized = samples / norms[:, None]
    if float(np.min(normalized @ normalized.T)) < .98:
        raise FaceQualityError("face_samples_inconsistent")
