"""Phone transport semantics, using in-process clients; no external side effects."""
import unittest
from data.api import api


class PhoneVisibilityContractTests(unittest.TestCase):
    def test_detector_cannot_claim_gaze_or_distraction_for_any_visibility_result(self):
        for status, available in (("PHONE_DETECTED", True), ("NO_PHONE", True),
                                  ("LOW_CONFIDENCE", True), ("MODEL_UNAVAILABLE", False)):
            result = api._phone_result_payload(status=status, available=available,
                boxes=[{"label": "phone", "prob": .99}], frame_id=7, stream_id="test-stream")
            self.assertEqual(result["observation_kind"], "PHONE_VISIBILITY_ONLY")
            self.assertEqual(result["gaze_to_phone"], "UNKNOWN")
            self.assertIs(result["phone_distraction_warning"], False)
            self.assertEqual(result["frame_id"], 7)
            self.assertEqual(result["stream_id"], "test-stream")

    def test_phone_rest_still_requires_server_authentication(self):
        client = api.app.test_client()
        self.assertEqual(client.post("/api/phone/detect_from_frame", json={"image": "test"}).status_code, 401)
