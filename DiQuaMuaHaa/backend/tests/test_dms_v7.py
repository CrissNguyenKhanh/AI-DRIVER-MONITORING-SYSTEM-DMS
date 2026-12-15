"""Read-only report routes must not run DDL; mocks only, no live database."""
import unittest
from unittest.mock import MagicMock,patch
from data.api import api
from data.auth import Principal


class ReadOnlyHistoryTests(unittest.TestCase):
    def setUp(self):
        self.conn=MagicMock();self.cur=self.conn.cursor.return_value.__enter__.return_value
        self.client=api.app.test_client()

    def test_list_and_detail_do_not_create_or_migrate_tables(self):
        self.cur.fetchall.return_value=[]
        self.cur.fetchone.return_value=dict(id=1,driver_id='driver-a',label=None,started_at=None,ended_at=None)
        with patch.object(api,'_authenticate_request',return_value=Principal('driver','driver-a')),patch.object(api,'get_mysql_conn',return_value=self.conn),patch.object(api,'_ensure_driving_session_tables',side_effect=AssertionError('no DDL in GET')):
            self.assertEqual(self.client.get('/api/driving/sessions?driver_id=driver-a').status_code,200)
            self.assertEqual(self.client.get('/api/driving/session/1').status_code,200)
        self.assertTrue(all(call.args[0].strip().upper().startswith('SELECT') for call in self.cur.execute.call_args_list))
        self.conn.commit.assert_not_called()

    def test_history_rejects_cross_driver_list_and_detail_without_exposing_alerts(self):
        with patch.object(api,'_authenticate_request',return_value=Principal('driver','driver-a')),patch.object(api,'get_mysql_conn',return_value=self.conn):
            self.assertEqual(self.client.get('/api/driving/sessions?driver_id=other').status_code,403)
            self.cur.fetchone.return_value=dict(id=1,driver_id='other')
            self.assertEqual(self.client.get('/api/driving/session/1').status_code,403)
            self.cur.fetchall.assert_not_called()

    def test_history_batches_only_the_returned_session_ids(self):
        rows = [
            dict(id=9, driver_id="driver-a", started_at=None, ended_at=None),
            dict(id=5, driver_id="driver-a", started_at=None, ended_at=None),
            dict(id=2, driver_id="driver-a", started_at=None, ended_at=None),
        ]
        self.cur.fetchall.side_effect = [rows, [
            dict(session_id=5, alert_type="drowsy", count=3),
            dict(session_id=9, alert_type="high_risk", count=2),
            dict(session_id=9, alert_type="yawning", count=1),
        ]]
        with patch.object(api, "_authenticate_request", return_value=Principal("driver", "driver-a")), patch.object(
            api, "get_mysql_conn", return_value=self.conn
        ):
            response = self.client.get("/api/driving/sessions?limit=3")
        self.assertEqual(response.status_code, 200, response.json)
        sessions = response.json["sessions"]
        self.assertEqual([row["session_id"] for row in sessions], [9, 5, 2])
        self.assertEqual([row["alerts"] for row in sessions], [
            {"high_risk": 2, "yawning": 1}, {"drowsy": 3}, {},
        ])
        reads = self.cur.execute.call_args_list
        self.assertEqual(len(reads), 2)
        self.assertEqual(reads[0].args[1], ("driver-a", 3))
        self.assertIn("WHERE session_id IN (%s, %s, %s)", reads[1].args[0])
        self.assertEqual(reads[1].args[1], (9, 5, 2))
        self.conn.commit.assert_not_called()

    def test_real_authentication_path_on_history_get_is_select_only(self):
        from datetime import datetime,timedelta
        self.cur.fetchone.return_value=dict(driver_id='driver-a',role='driver',expires_at=datetime.utcnow()+timedelta(hours=1),revoked_at=None)
        self.cur.fetchall.return_value=[]
        with patch.object(api,'get_mysql_conn',return_value=self.conn),patch.object(api,'ensure_auth_tables',side_effect=AssertionError('auth validation must not create tables')),patch.object(api,'_ensure_driving_session_tables',side_effect=AssertionError('history must not create tables')):
            response=self.client.get('/api/driving/sessions',headers={'Authorization':'Bearer synthetic-unit-token'})
            self.assertEqual(response.status_code,200)
        self.assertTrue(all(call.args[0].strip().upper().startswith('SELECT') for call in self.cur.execute.call_args_list))
        self.conn.commit.assert_not_called()

    def test_alert_contract_includes_cockpit_high_risk_and_all_reported_types(self):
        self.assertEqual(
            api.DRIVING_ALERT_TYPES,
            frozenset({
                'phone', 'smoking', 'drowsy', 'yawning', 'distraction',
                'high_risk', 'identity_lock', 'landmark_risk', 'other',
            }),
        )

    def test_cockpit_high_risk_alert_reaches_the_persistence_route(self):
        self.cur.fetchone.side_effect=[
            dict(id=7,driver_id='driver-a',ended_at=None),
            dict(count=1),
        ]
        with patch.object(api,'_authenticate_request',return_value=Principal('driver','driver-a')),patch.object(api,'get_mysql_conn',return_value=self.conn),patch.object(api,'POSTGRES_ACTIVE',False):
            response=self.client.post('/api/driving/session/alert',json={
                'session_id':7,'alert_type':'high_risk','target_count':1,
            })
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(response.json['alert_type'],'high_risk')
        self.assertEqual(response.json['count'],1)
        self.conn.commit.assert_called_once()
