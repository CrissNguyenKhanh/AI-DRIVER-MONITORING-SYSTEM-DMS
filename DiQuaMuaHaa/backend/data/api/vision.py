"""Optional gaze endpoint; app auth, driver binding and no client-supplied permissions."""
import math
from flask import g, jsonify, request
from data.gaze.service import GazeEstimationService, decode_crop

gaze_service = GazeEstimationService()


def register_vision_routes(api):
    @api.app.post('/api/gaze/prepare')
    @api.require_auth()
    def prepare_gaze():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or g.auth_principal.role != 'driver' or data.get('driver_id') != g.auth_principal.driver_id:
            return jsonify(code='driver_mismatch'), 403
        if not isinstance(data.get('retry', False), bool):
            return jsonify(code='invalid_retry'), 400
        return jsonify(gaze_service.prepare(retry=data.get('retry') is True))

    @api.app.get("/api/vision/status")
    @api.require_auth()
    def vision_status():
        return jsonify(gaze=gaze_service.status(), hand={"vector_length": api.hand_vec_len,
                       "loaded": api.hand_model is not None})

    @api.app.post("/api/gaze/estimate")
    @api.require_auth()
    def estimate_gaze():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify(code="invalid_request"), 400
        principal = g.auth_principal
        if principal.role != "driver" or data.get("driver_id") != principal.driver_id:
            return jsonify(code="driver_mismatch"), 403
        frame_id, stream_id, timestamp = data.get("frame_id"), data.get("stream_id"), data.get("timestamp_ms")
        if (isinstance(frame_id, bool) or not isinstance(frame_id, int) or not 1 <= frame_id <= 2**53 - 1
                or not isinstance(stream_id, str) or not 8 <= len(stream_id) <= 96
                or isinstance(timestamp, bool) or not isinstance(timestamp, (int, float))
                or not math.isfinite(timestamp) or timestamp < 0):
            return jsonify(code="invalid_frame_context"), 400
        if isinstance(data.get("face_count"), bool) or data.get("face_count") != 1:
            return jsonify(valid=False, status="GAZE_UNKNOWN", reason="one_face_required", gaze_vector=None,
                           yaw=None, pitch=None, confidence=None, frame_id=frame_id, stream_id=stream_id,timestamp_ms=timestamp), 200
        try:
            crop = decode_crop(data.get("image"))
        except ValueError:
            return jsonify(code="invalid_face_crop"), 400
        result = gaze_service.infer(crop)
        return jsonify(**result, frame_id=frame_id, stream_id=stream_id, timestamp_ms=timestamp)
