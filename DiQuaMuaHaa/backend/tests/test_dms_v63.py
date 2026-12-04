"""Stabilization regressions, no external integrations or real database writes."""
import os
import unittest
from unittest.mock import MagicMock, patch
from data.api import api
from data.api import vision
from data.auth import Principal
from data.gaze.service import GazeEstimationService


class RuntimeStabilizationTests(unittest.TestCase):
    def test_warmup_single_worker_and_forward_ready_before_capture(self):
        service=GazeEstimationService(enabled=True)
        with patch('data.gaze.service.threading.Thread') as thread:
            self.assertTrue(service.prepare()['preparing'])
            self.assertTrue(service.prepare()['preparing'])
            thread.assert_called_once()
        service.model=MagicMock(return_value=[MagicMock(shape=(1,90)),MagicMock(shape=(1,90))])
        service.torch=MagicMock()
        service.torch.isfinite.return_value.all.return_value=True
        service.transform=MagicMock()
        service.tensor_layout='test-layout'
        with patch.object(service,'_load') as loader:
            service._prepare_worker()
            loader.assert_not_called()
        self.assertTrue(service.status()['ready'])
        self.assertFalse(service.status()['preparing'])
        self.assertIsNotNone(service.warmup_ms)
        service.model.assert_called_once()
        with patch('data.gaze.service.threading.Thread') as thread:
            service.prepare();thread.assert_not_called()

    def test_offline_evaluation_needs_real_annotations_and_never_promotes(self):
        import importlib.util
        from pathlib import Path
        path=Path(__file__).resolve().parents[3]/'scripts/Evaluate-DmsAcceptance.py'
        spec=importlib.util.spec_from_file_location('dms_acceptance_eval',path)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        rows=[{'sample_index':i,'t_ms':i*500,'warning':value} for i,value in enumerate([True,True,False,False])]
        self.assertEqual(module.evaluate(rows,{})['status'],'NOT_AVAILABLE')
        result=module.evaluate(rows,{0:True,1:False,2:True,3:False})
        self.assertEqual(result['sample_precision'],.5);self.assertEqual(result['sample_recall'],.5)
        self.assertEqual(result['qualification'],'NOT_PROMOTED');self.assertIsNone(result['gaze_angular_error'])
        sparse=module.evaluate([{'sample_index':0,'t_ms':0,'warning':True},
            {'sample_index':20,'t_ms':10000,'warning':False}],{0:False,20:False})
        self.assertEqual(sparse['annotated_duration_minutes'],0)
        self.assertIsNone(sparse['false_warning_onsets_per_minute'])

    def test_warmup_requires_matching_authenticated_driver_and_has_no_crop(self):
        client=api.app.test_client()
        self.assertEqual(client.post('/api/gaze/prepare',json={}).status_code,401)
        with patch.object(api,'_authenticate_request',return_value=Principal('driver','driver-a')), \
             patch.object(vision.gaze_service,'prepare',return_value={'ready':False,'preparing':True}) as warm:
            self.assertEqual(client.post('/api/gaze/prepare',json={'driver_id':'driver-b'}).status_code,403)
            self.assertEqual(client.post('/api/gaze/prepare',json={'driver_id':'driver-a'}).json,{'ready':False,'preparing':True})
            warm.assert_called_once_with(retry=False)

    def test_failed_warmup_is_explicit_and_disabled_prepare_does_not_start_thread(self):
        service=GazeEstimationService(path='missing.safetensors',enabled=False)
        with patch('data.gaze.service.threading.Thread') as thread:
            result=service.prepare();self.assertFalse(result['ready']);thread.assert_not_called()
        service.enabled=True
        service._prepare_worker()
        self.assertEqual(service.status()['reason'],'checkpoint_missing')
        self.assertFalse(service.ready);self.assertFalse(service.preparing)

    def test_external_integration_suppression_never_calls_telegram(self):
        with patch.dict(os.environ, {'DMS_DISABLE_EXTERNAL_INTEGRATIONS':'1'}), \
             patch.object(api.urlrequest,'urlopen') as outgoing:
            self.assertFalse(api.start_telegram_update_receiver())
            with self.assertRaisesRegex(RuntimeError, 'disabled'):
                api._telegram_call('sendMessage',{'chat_id':'test','text':'test'})
            outgoing.assert_not_called()

    def test_db_health_logging_never_prints_connection_exception_or_secret(self):
        with patch.object(api,'get_mysql_conn',side_effect=RuntimeError('private-password-canary')), \
             self.assertLogs(api.app.logger,level='WARNING') as log:
            self.assertFalse(api._database_available())
        self.assertNotIn('private-password-canary',str(log.output))
        self.assertIn('RuntimeError',str(log.output))

    def test_health_identifies_dms_and_degrades_when_database_fails(self):
        with patch.object(api,'_database_available',return_value=False):
            response=api.app.test_client().get('/health')
        self.assertEqual(response.status_code,503)
        self.assertEqual(response.json['service'],'dms')
        self.assertEqual(response.json['status'],'degraded')
        self.assertFalse(response.json['database']['available'])
