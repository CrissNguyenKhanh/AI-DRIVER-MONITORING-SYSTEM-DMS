"""Prototype driver entry, using existing purpose/session-bound grants and schema."""
from datetime import datetime, timedelta
import hmac
from flask import g, jsonify, request


def register_cockpit_routes(api):
    @api.app.get("/api/admin/authorization/challenge/<challenge_id>")
    @api.require_auth(admin=True)
    def inspect_authorization_challenge(challenge_id):
        conn = api.get_mysql_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT challenge_id, driver_id, purpose, status, expires_at "
                            "FROM dms_verification_challenges WHERE challenge_id = %s", (challenge_id,))
                row = cur.fetchone()
            if not row:
                return jsonify(code="challenge_not_found"), 404
            return jsonify(challenge_id=row["challenge_id"], driver_id=row["driver_id"], purpose=row["purpose"],
                           status=row["status"], expires_at=api._session_dt_iso(row["expires_at"]))
        finally:
            conn.close()

    @api.app.post("/api/driving/entry/challenge")
    @api.require_auth()
    def driver_entry_challenge():
        principal = g.auth_principal
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify(code="invalid_request"), 400
        if (principal.role != "driver" or not principal.session_id or
                body.get("driver_id") != principal.driver_id):
            return jsonify(code="driver_mismatch"), 403
        challenge_id, token = api.generate_secret()[:32], api.generate_secret()
        now = datetime.utcnow()
        expiry = api._utc_string(now + timedelta(seconds=30))
        conn = api.get_mysql_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT enrollment_status FROM driver_identity WHERE driver_id = %s", (principal.driver_id,))
                profile = cur.fetchone()
                if not profile or profile.get("enrollment_status") != "active":
                    return jsonify(code="active_profile_required"), 409
                cur.execute("""INSERT INTO dms_verification_challenges
                    (challenge_id, secret_hash, driver_id, auth_session_hash, purpose,
                     status, requested_at, expires_at, decided_at, decided_by_type, decided_by_id,
                     telegram_chat_id, telegram_user_id, telegram_message_id)
                    VALUES (%s,%s,%s,%s,%s,'pending',%s,%s,NULL,NULL,NULL,NULL,NULL,NULL)""",
                    (challenge_id, api.hash_secret(token), principal.driver_id, principal.session_id,
                     api.START_DRIVING_SESSION, api._utc_string(now), expiry))
            conn.commit()
            return jsonify(challenge_id=challenge_id, verification_token=token, expires_at=expiry,
                           purpose=api.START_DRIVING_SESSION, status="pending", delivery="camera_verification"), 201
        except Exception:
            conn.rollback()
            return api._api_error()
        finally:
            conn.close()

    @api.app.post("/api/driving/entry/verify")
    @api.require_auth()
    def driver_entry_verify():
        principal = g.auth_principal
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify(code="invalid_request"), 400
        challenge_id, token = body.get("challenge_id"), body.get("entry_token")
        if (principal.role != "driver" or not principal.session_id or body.get("driver_id") != principal.driver_id):
            return jsonify(code="driver_mismatch"), 403
        if (not isinstance(challenge_id, str) or not 8 <= len(challenge_id) <= 64 or
                not isinstance(token, str) or not 1 <= len(token) <= 512):
            return jsonify(code="entry_challenge_required"), 400
        images = api._extract_images_from_payload(body)
        if not 2 <= len(images) <= 4:
            return jsonify(code="entry_samples_required"), 400
        conn = api.get_mysql_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM dms_verification_challenges WHERE challenge_id = %s", (challenge_id,))
                row = cur.fetchone()
            valid = (row and row.get("driver_id") == principal.driver_id and
                     row.get("auth_session_hash") == principal.session_id and
                     row.get("purpose") == api.START_DRIVING_SESSION and row.get("status") == "pending" and
                     hmac.compare_digest(str(row.get("secret_hash") or ""), api.hash_secret(token)) and
                     not api.challenge_expired(row))
            if not valid:
                return jsonify(code="entry_challenge_invalid"), 403
        finally:
            conn.close()
        # Invoke the same server verification contract; client is_owner flags are never trusted.
        verified = api.app.make_response(api.identity_verify.__wrapped__())
        evidence = verified.get_json(silent=True) or {}
        if verified.status_code != 200:
            return verified
        if not evidence.get("is_owner") or not evidence.get("has_registered"):
            return jsonify(code="face_not_recognized", recognized=False,
                           biometric_assurance="UNVALIDATED", liveness="NOT_VERIFIED"), 409
        conn = api.get_mysql_conn()
        try:
            with conn.cursor() as cur:
                # Lock/decide again after inference: cancellation, expiry or replay wins.
                ok, code, _ = api._decide_verification_challenge(
                    cur, challenge_id=challenge_id, decision="approve", actor_type="driver_face_check",
                    actor_id=principal.session_id)
                if not ok:
                    if code == "challenge_expired": conn.commit()
                    else: conn.rollback()
                    return jsonify(code=code), 409
            conn.commit()
            return jsonify(recognized=True, verification_grant=token,
                           driver_id=principal.driver_id, registered_name=evidence.get("registered_name"),
                           expires_at=row["expires_at"], verification_method="facemesh_geometry_v1",
                           biometric_assurance="UNVALIDATED", liveness="NOT_VERIFIED",
                           authorization_scope=api.START_DRIVING_SESSION)
        except Exception:
            conn.rollback()
            return api._api_error()
        finally:
            conn.close()

    @api.app.post("/api/authorization/challenge/<challenge_id>/cancel")
    @api.require_auth()
    def cancel_own_challenge(challenge_id):
        principal = g.auth_principal
        conn = api.get_mysql_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT driver_id, auth_session_hash FROM dms_verification_challenges "
                            "WHERE challenge_id = %s FOR UPDATE", (challenge_id,))
                row = cur.fetchone()
                if (not row or not principal.session_id or row.get("auth_session_hash") != principal.session_id or
                        (not principal.is_admin and row.get("driver_id") != principal.driver_id)):
                    return jsonify(code="challenge_session_mismatch"), 403
                now = api._utc_string()
                cur.execute("UPDATE dms_verification_challenges SET status = 'revoked', decided_at = %s "
                            "WHERE challenge_id = %s AND status IN ('pending','approved')", (now, challenge_id))
                cur.execute("UPDATE dms_authorization_grants SET revoked_at = %s WHERE challenge_id = %s "
                            "AND consumed_at IS NULL AND revoked_at IS NULL", (now, challenge_id))
            conn.commit()
            return jsonify(status="revoked")
        except Exception:
            conn.rollback()
            return api._api_error()
        finally:
            conn.close()
