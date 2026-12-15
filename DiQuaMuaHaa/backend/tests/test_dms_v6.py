"""V6 security/integration contracts; no production DB, real face or Telegram."""
import unittest
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch
import numpy as np
from data.api import api
from data.auth import Principal, hash_secret
from data.identity_policy import FaceQualityError, LegacyFaceGeometryAdapter, validate_sample_consistency


class CockpitAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.client = api.app.test_client()
        self.principal = Principal("driver", "driver-a", "session-a")

    def connection(self, rows):
        conn = MagicMock()
        cur = conn.cursor.return_value.__enter__.return_value
        cur.fetchone.side_effect = rows
        cur.rowcount = 1
        return conn, cur

    def challenge(self, **updates):
        return dict(challenge_id="entry-challenge", secret_hash=hash_secret("test-only-entry-token"),
                    driver_id="driver-a", auth_session_hash="session-a", purpose="start_driving_session",
                    status="pending", expires_at=datetime.utcnow() + timedelta(seconds=25), **updates)

    def verify(self, **updates):
        return self.client.post("/api/driving/entry/verify", json={
            "driver_id": "driver-a", "challenge_id": "entry-challenge", "entry_token": "test-only-entry-token",
            "images": ["test-a", "test-b"], **updates})

    def test_new_routes_deny_anonymous(self):
        for path in ("/api/driving/entry/challenge", "/api/driving/entry/verify", "/api/authorization/challenge/demo/cancel"):
            self.assertEqual(self.client.post(path, json={}).status_code, 401)

    def test_admin_fallback_review_is_not_accessible_to_driver(self):
        self.assertEqual(self.client.get("/api/admin/authorization/challenge/demo").status_code, 401)
        with patch.object(api, "_authenticate_request", return_value=self.principal):
            self.assertEqual(self.client.get("/api/admin/authorization/challenge/demo").status_code, 403)
        row = self.challenge()
        conn, _ = self.connection([row])
        with patch.object(api, "_authenticate_request", return_value=Principal("admin", session_id="admin-session")), \
             patch.object(api, "get_mysql_conn", return_value=conn):
            result = self.client.get("/api/admin/authorization/challenge/demo")
        self.assertEqual(result.status_code, 200)
        self.assertNotIn("secret_hash", result.json)
        self.assertNotIn("auth_session_hash", result.json)

    def test_entry_requires_active_existing_profile_and_never_enrolls(self):
        for profile, expected in ((None, 409), ({"enrollment_status": "disabled"}, 409),
                                  ({"enrollment_status": "active"}, 201)):
            conn, cur = self.connection([profile])
            with patch.object(api, "_authenticate_request", return_value=self.principal), \
                 patch.object(api, "get_mysql_conn", return_value=conn), \
                 patch.object(api, "_telegram_send_verification_challenge") as telegram:
                result = self.client.post("/api/driving/entry/challenge", json={"driver_id": "driver-a"})
            self.assertEqual(result.status_code, expected, result.json)
            telegram.assert_not_called()
            self.assertFalse(any("INSERT INTO driver_identity" in c.args[0] for c in cur.execute.call_args_list))

    def test_entry_is_bound_to_app_principal(self):
        with patch.object(api, "_authenticate_request", return_value=self.principal), \
             patch.object(api, "get_mysql_conn") as connect:
            self.assertEqual(self.verify(driver_id="driver-b").status_code, 403)
            self.assertEqual(self.client.post("/api/driving/entry/challenge", json={"driver_id": "driver-b"}).status_code, 403)
            connect.assert_not_called()

    def test_old_wrong_purpose_wrong_session_and_replayed_entry_cannot_verify(self):
        for field, value in (("expires_at", datetime.utcnow() - timedelta(seconds=1)),
                             ("purpose", "identity_replace"), ("auth_session_hash", "other"),
                             ("status", "approved"), ("secret_hash", "wrong")):
            row = self.challenge(); row[field] = value
            conn, _ = self.connection([row])
            with patch.object(api, "_authenticate_request", return_value=self.principal), \
                 patch.object(api, "get_mysql_conn", return_value=conn), \
                 patch.object(api.identity_verify, "__wrapped__") as verify:
                self.assertEqual(self.verify().status_code, 403, field)
            verify.assert_not_called(); conn.commit.assert_not_called()

    def test_client_owner_flag_cannot_mint_a_grant(self):
        conn, cur = self.connection([self.challenge()])
        with patch.object(api, "_authenticate_request", return_value=self.principal), \
             patch.object(api, "get_mysql_conn", return_value=conn), \
             patch.object(api.identity_verify, "__wrapped__", return_value=({"is_owner": False, "has_registered": True}, 200)):
            result = self.verify(is_owner=True)
        self.assertEqual(result.status_code, 409)
        self.assertFalse(any("INSERT INTO dms_authorization_grants" in c.args[0] for c in cur.execute.call_args_list))

    def test_returning_driver_gets_only_session_grant_after_server_match_without_telegram(self):
        conn, cur = self.connection([self.challenge(), self.challenge()])
        with patch.object(api, "_authenticate_request", return_value=self.principal), \
             patch.object(api, "get_mysql_conn", return_value=conn), \
             patch.object(api.identity_verify, "__wrapped__", return_value=({"is_owner": True, "has_registered": True}, 200)), \
             patch.object(api, "_telegram_send_verification_challenge") as telegram:
            result = self.verify()
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(result.json["authorization_scope"], "start_driving_session")
        self.assertEqual(result.json["biometric_assurance"], "UNVALIDATED")
        self.assertEqual(result.json["liveness"], "NOT_VERIFIED")
        self.assertNotIn("owner", result.json)
        telegram.assert_not_called()
        sql = str(cur.execute.call_args_list)
        self.assertIn("INSERT INTO dms_authorization_grants", sql)
        self.assertNotIn("INSERT INTO driver_identity", sql)
        self.assertNotIn("test-only-entry-token", sql)

    def test_cancel_during_inference_wins_over_face_match(self):
        cancelled = self.challenge(); cancelled["status"] = "revoked"
        conn, _ = self.connection([self.challenge(), cancelled])
        with patch.object(api, "_authenticate_request", return_value=self.principal), \
             patch.object(api, "get_mysql_conn", return_value=conn), \
             patch.object(api.identity_verify, "__wrapped__", return_value=({"is_owner": True, "has_registered": True}, 200)):
            self.assertEqual(self.verify().status_code, 409)
        conn.commit.assert_not_called()

    def test_cancel_checks_same_session_even_for_same_driver(self):
        for session, expected in (("other", 403), ("session-a", 200)):
            conn, cur = self.connection([{"driver_id": "driver-a", "auth_session_hash": session}])
            with patch.object(api, "_authenticate_request", return_value=self.principal), \
                 patch.object(api, "get_mysql_conn", return_value=conn):
                result = self.client.post("/api/authorization/challenge/entry-challenge/cancel")
            self.assertEqual(result.status_code, expected)
            if expected == 200:
                self.assertIn("consumed_at IS NULL", str(cur.execute.call_args_list))
            else: conn.commit.assert_not_called()

    def test_session_end_atomically_seals_pending_alert_totals_in_both_dialects(self):
        for postgres in (False, True):
            conn, cur = self.connection([{"id": 4, "driver_id": "driver-a", "ended_at": None}])
            with patch.object(api, "_authenticate_request", return_value=self.principal), \
                 patch.object(api, "get_mysql_conn", return_value=conn), patch.object(api, "POSTGRES_ACTIVE", postgres):
                result = self.client.post("/api/driving/session/end", json={"session_id": 4, "final_counts": {"drowsy": 3, "phone": 2}})
            self.assertEqual(result.status_code, 200, result.json)
            statements = [c.args[0] for c in cur.execute.call_args_list]
            self.assertTrue(any("FOR UPDATE" in sql for sql in statements))
            updates = [sql for sql in statements if "INSERT INTO driving_session_alerts" in sql]
            self.assertEqual(len(updates), 2)
            self.assertTrue(all("GREATEST" in sql for sql in updates))
            conn.commit.assert_called_once()

    def test_recovered_close_uses_original_elapsed_time_for_both_dialects(self):
        started_at = datetime(2026, 11, 28, 12, 0, 0)
        received_at = started_at + timedelta(seconds=20)
        for postgres in (False, True):
            for elapsed_ms, seconds in ((0, 0), (5400, 5), (90_000, 20)):
                row = {"id": 4, "driver_id": "driver-a", "started_at": started_at, "ended_at": None}
                conn, cur = self.connection([row])
                with patch.object(api, "_authenticate_request", return_value=self.principal), \
                     patch.object(api, "get_mysql_conn", return_value=conn), \
                     patch.object(api, "POSTGRES_ACTIVE", postgres), \
                     patch.object(api, "datetime", wraps=datetime) as clock:
                    clock.utcnow.return_value = received_at
                    result = self.client.post("/api/driving/session/end", json={
                        "session_id": 4, "final_counts": {"high_risk": 2}, "elapsed_ms": elapsed_ms,
                    })
                expected = (started_at + timedelta(seconds=seconds)).strftime("%Y-%m-%d %H:%M:%S")
                self.assertEqual(result.status_code, 200, result.json)
                self.assertEqual(result.json["ended_at"], expected)
                closes = [call.args[1] for call in cur.execute.call_args_list
                          if "UPDATE driving_sessions" in call.args[0]]
                self.assertEqual(closes, [(expected, 4)])
                conn.commit.assert_called_once()

    def test_end_rejects_non_integer_or_invalid_elapsed_without_database_writes(self):
        with patch.object(api, "_authenticate_request", return_value=self.principal), \
             patch.object(api, "get_mysql_conn") as connect:
            for elapsed_ms in (True, None, -1, 2.5, "5000", 2**53):
                result = self.client.post("/api/driving/session/end", json={
                    "session_id": 4, "elapsed_ms": elapsed_ms,
                })
                self.assertEqual(result.status_code, 400)
                self.assertEqual(result.json["code"], "invalid_elapsed_ms")
            self.assertEqual(self.client.post("/api/driving/session/end", json=[1]).status_code, 400)
            connect.assert_not_called()

    def test_closed_session_only_acknowledges_existing_counts_and_rejects_new_events(self):
        for body, expected in (({"target_count": 3}, 200), ({"target_count": 4}, 409), ({"delta": 1}, 409)):
            conn, cur = self.connection([{"id": 4, "driver_id": "driver-a", "ended_at": datetime.utcnow()}, {"count": 3}])
            with patch.object(api, "_authenticate_request", return_value=self.principal), \
                 patch.object(api, "get_mysql_conn", return_value=conn):
                result = self.client.post("/api/driving/session/alert", json={"session_id": 4, "alert_type": "drowsy", **body})
            self.assertEqual(result.status_code, expected, result.json)
            self.assertFalse(any("INSERT INTO driving_session_alerts" in c.args[0] for c in cur.execute.call_args_list))

    def test_duplicate_end_is_idempotent_and_cannot_change_sealed_totals(self):
        sealed_time = datetime(2026, 11, 28, 12, 0, 5)
        conn, cur = self.connection([{"id": 4, "driver_id": "driver-a", "ended_at": sealed_time}])
        with patch.object(api, "_authenticate_request", return_value=self.principal), \
             patch.object(api, "get_mysql_conn", return_value=conn):
            result = self.client.post("/api/driving/session/end", json={
                "session_id": 4, "final_counts": {"phone": 99}, "elapsed_ms": 0,
            })
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.json["already_ended"])
        self.assertEqual(result.json["ended_at"], "2026-11-28 12:00:05")
        statements = [call.args[0] for call in cur.execute.call_args_list]
        self.assertFalse(any("INSERT INTO driving_session_alerts" in sql or "UPDATE driving_sessions" in sql
                             for sql in statements))


class IdentityQualityTests(unittest.TestCase):
    def face(self):
        p = np.full((478, 3), [.5, .5, 0], np.float32)
        for i, x, y in [(1,.5,.5),(33,.4,.4),(263,.6,.4),(152,.5,.75),
                         (10,.5,.25),(234,.3,.5),(454,.7,.5)]: p[i,:2] = [x,y]
        return p

    def test_quality_accepts_centered_geometry_without_claiming_liveness(self):
        LegacyFaceGeometryAdapter.inspect_landmarks(self.face().flatten())
        self.assertEqual(LegacyFaceGeometryAdapter.liveness, "NOT_VERIFIED")

    def test_quality_rejects_partial_far_and_turned_geometry(self):
        for i, axis, value in ((1,0,1.1), (454,0,.32), (263,1,.6)):
            face = self.face(); face[i,axis] = value
            with self.assertRaises(FaceQualityError): LegacyFaceGeometryAdapter.inspect_landmarks(face.flatten())

    def test_inconsistent_capture_cannot_be_enrolled(self):
        validate_sample_consistency([[1,0],[1,0]])
        with self.assertRaises(FaceQualityError): validate_sample_consistency([[1,0],[0,1]])
