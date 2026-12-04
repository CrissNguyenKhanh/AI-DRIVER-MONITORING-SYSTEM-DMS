"""V6.2 local contract tests; synthetic RGB/landmarks and auth mocks, no DB writes."""
import base64
import io
import math
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from PIL import Image
from data.api import api, vision
from data.auth import Principal
from data.gaze.service import GazeEstimationService, build_transform, decode_crop, gaze_vector, unknown


def image_data(mode="RGB", size=(64, 64)):
    buffer = io.BytesIO()
    Image.new(mode, size, 100).save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


class GazeServiceTests(unittest.TestCase):
    def test_vectors_have_documented_camera_sign_and_unit_length(self):
        for yaw, pitch, expected in ((0, 0, (0, 0, -1)), (math.pi/2, 0, (-1, 0, 0)),
                                      (-math.pi/2, 0, (1, 0, 0)), (0, math.pi/2, (0, -1, 0))):
            vector = gaze_vector(yaw, pitch)
            for a, b in zip(vector, expected):
                self.assertAlmostEqual(a, b)
            self.assertAlmostEqual(sum(v*v for v in vector), 1)

    def test_crop_decode_rgb_and_bounded_dimensions(self):
        self.assertEqual(decode_crop(image_data("L")).mode, "RGB")
        for raw in ("bad!", image_data(size=(10, 10)), image_data(size=(600, 600)), "x"*400001):
            with self.assertRaises(ValueError):
                decode_crop(raw)

    def test_unavailable_disabled_busy_and_rate_limit_clear_vector(self):
        service = GazeEstimationService(path="missing.safetensors", enabled=False)
        self.assertEqual(service.infer(None), unknown("disabled"))
        service.enabled = True
        self.assertEqual(service.infer(None)["reason"], "checkpoint_missing")
        service.lock.acquire()
        self.assertEqual(service.infer(None)["reason"], "inference_busy")
        service.lock.release()
        service.last_inference = math.inf
        self.assertEqual(service.infer(None)["reason"], "rate_limited")
        self.assertIsNone(service.infer(None)["gaze_vector"])

    def test_checkpoint_must_be_pinned_safetensors_before_any_deserialization(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/"candidate.safetensors"
            path.write_bytes(b"not a model")
            service = GazeEstimationService(path=path, expected_hash="wrong")
            self.assertEqual(service.infer(None)["reason"], "checkpoint_hash_mismatch")
            self.assertIsNone(service.model)

    def test_preprocessing_is_rgb_imagenet_and_448(self):
        import torch
        result = build_transform()(Image.new("RGB", (64,64), (255,0,0)))
        self.assertEqual(tuple(result.shape), (3,448,448))
        self.assertTrue(torch.isfinite(result).all())
        self.assertAlmostEqual(float(result[0,0,0]), (1-.485)/.229, places=5)


class VisionRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = api.app.test_client()
        self.payload = dict(driver_id="driver-a",frame_id=1,stream_id="camera-001",timestamp_ms=100,
                            face_count=1,image=image_data())

    def post(self, **updates):
        return self.client.post("/api/gaze/estimate",json={**self.payload,**updates})

    def test_new_routes_require_auth_and_driver_match(self):
        self.assertEqual(self.post().status_code, 401)
        self.assertEqual(self.client.get("/api/vision/status").status_code, 401)
        for principal in (Principal("driver","driver-b"),Principal("admin")):
            with patch.object(api,"_authenticate_request",return_value=principal), patch.object(vision.gaze_service,"infer") as infer:
                self.assertEqual(self.post().status_code,403)
                infer.assert_not_called()

    def test_invalid_context_rejected_before_inference(self):
        cases = [dict(frame_id=True),dict(frame_id=0),dict(frame_id=1.2),dict(stream_id="x"),
                 dict(timestamp_ms=float("nan")),dict(timestamp_ms=-1),dict(timestamp_ms=True)]
        with patch.object(api,"_authenticate_request",return_value=Principal("driver","driver-a")), patch.object(vision.gaze_service,"infer") as infer:
            for case in cases:
                self.assertEqual(self.post(**case).status_code,400,case)
            infer.assert_not_called()

    def test_missing_multiple_or_bool_faces_are_unknown_without_inference(self):
        with patch.object(api,"_authenticate_request",return_value=Principal("driver","driver-a")), patch.object(vision.gaze_service,"infer") as infer:
            for count in (0,2,True,None):
                response=self.post(face_count=count)
                self.assertEqual(response.status_code,200)
                self.assertFalse(response.json["valid"])
                self.assertIsNone(response.json["gaze_vector"])
            infer.assert_not_called()

    def test_echo_context_and_never_grant_session_or_store_crop(self):
        with patch.object(api,"_authenticate_request",return_value=Principal("driver","driver-a")), \
             patch.object(vision.gaze_service,"infer",return_value=unknown("disabled")), \
             patch.object(api,"get_mysql_conn") as database:
            response=self.post(is_owner=True,verification_grant="client-forged")
            self.assertEqual(response.status_code,200)
            for key in ("frame_id","stream_id","timestamp_ms"):
                self.assertEqual(response.json[key],self.payload[key])
            self.assertNotIn("verification_grant",response.json)
            self.assertNotIn("image",response.json)
            database.assert_not_called()

    def test_malformed_crop_rejected(self):
        with patch.object(api,"_authenticate_request",return_value=Principal("driver","driver-a")):
            self.assertEqual(self.post(image="bad!").status_code,400)

    def test_hand_vectors_reject_nonfinite_wrong_shape_bool_and_unbounded(self):
        for values in ([0]*62,[float("nan")]*63,[float("inf")]*63,[True]*63,[3]*63,None):
            with self.assertRaises(ValueError):
                api._parse_hand_landmarks({"landmarks":values})
        self.assertEqual(api._parse_hand_landmarks({"landmarks":[0]*63}),[0.0]*63)

    def test_browser_hand_classifier_does_not_initialize_second_mediapipe_graph(self):
        from unittest.mock import MagicMock
        model = MagicMock()
        model.predict.return_value = [0]
        model.predict_proba.return_value = [[.95,.05]]
        with patch.object(api,"_authenticate_request",return_value=Principal("driver","driver-a")), \
             patch.object(api,"DISABLE_HAND_DETECT",False),patch.object(api,"hand_model",model), \
             patch.object(api,"hand_idx_to_label",{0:"open",1:"no_sign"}),patch.object(api,"hand_vec_len",63), \
             patch.object(api,"_ensure_models_loaded") as legacy,patch.object(api,"_ensure_face_mesh_loaded") as face:
            response = self.client.post("/api/hand/predict",json={"landmarks":[0]*63})
            self.assertEqual(response.status_code,200)
            self.assertEqual(response.json["label"],"open")
            legacy.assert_not_called()
            face.assert_not_called()
