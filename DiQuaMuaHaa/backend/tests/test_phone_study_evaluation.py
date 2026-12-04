import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT=Path(__file__).resolve().parents[3]/'scripts/Evaluate-DmsPhoneStudy.py'
spec=importlib.util.spec_from_file_location('phone_evaluation',SCRIPT)
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)


class PhoneStudyEvaluationTests(unittest.TestCase):
    def fixture(self,folder):
        root=Path(folder);entries={}
        for index,split in enumerate(('train','validation','test'),1):
            person=f'p-{index:032x}';recording=f'r-{index:032x}'
            rows=[dict(sample_index=i,t_ms=i*500,scenario=scenario,target_prediction='UNKNOWN',phone_prediction='PHONE_DETECTED',
                       phone_warning=False,gaze_inference_ms=300) for i,scenario in enumerate(sorted(module.SCENARIOS))]
            data=dict(schema='dms-phone-study-v2',consent=True,stationary=True,participant_token=person,recording_token=recording,synthetic=True,samples=rows)
            (root/f'{split}.json').write_text(json.dumps(data),encoding='utf-8')
            (root/f'{split}.csv').write_text('recording_token,start_ms,end_ms,target_truth,phone_visible_truth,observer_token\n'+
                f'{recording},0,{len(module.SCENARIOS)*500},PHONE,YES,o-{"f"*32}\n',encoding='utf-8')
            entries[split]=[dict(telemetry=f'{split}.json',labels=f'{split}.csv')]
        return root,dict(schema='dms-phone-evaluation-v1',splits=entries)

    def test_synthetic_positive_negative_metrics_and_unknown_are_not_accuracy_validation(self):
        with tempfile.TemporaryDirectory() as folder:
            root,manifest=self.fixture(folder)
            result=module.evaluate(manifest,root);metric=result['splits']['test']['overall']
            self.assertEqual(result['status'],'TESTED_WITH_MOCKS');self.assertFalse(result['promotion_allowed'])
            self.assertFalse(result['accuracy_validated']);self.assertEqual(metric['target_coverage'],0)
            self.assertEqual(metric['target_phone_recall_including_abstentions'],0)
            self.assertIsNone(metric['target_phone_precision']);self.assertEqual(metric['phone_visibility_precision'],1)
            self.assertEqual(result['splits']['test']['missing_scenarios'],[])

    def test_person_or_recording_leakage_blocks_instead_of_random_frame_split(self):
        for field in ('participant_token','recording_token'):
            with tempfile.TemporaryDirectory() as folder:
                root,manifest=self.fixture(folder)
                a=json.loads((root/'train.json').read_text());b=json.loads((root/'test.json').read_text());b[field]=a[field]
                (root/'test.json').write_text(json.dumps(b))
                with self.assertRaisesRegex(ValueError,'leakage|leaked'):module.evaluate(manifest,root)

    def test_missing_group_consent_labels_and_overlapping_intervals_block(self):
        for patch in ({'participant_token':''},{'consent':False}):
            with tempfile.TemporaryDirectory() as folder:
                root,manifest=self.fixture(folder);p=root/'test.json';data=json.loads(p.read_text());data.update(patch);p.write_text(json.dumps(data))
                with self.assertRaises(ValueError):module.evaluate(manifest,root)
        with tempfile.TemporaryDirectory() as folder:
            root,manifest=self.fixture(folder);p=root/'test.csv';p.write_text(p.read_text()+p.read_text().splitlines()[1]+'\n')
            with self.assertRaises(ValueError):module.evaluate(manifest,root)

    def test_false_warning_exposure_never_bridges_unlabelled_samples_or_long_gaps(self):
        rows=[({'sample_index':i,'t_ms':t,'target_prediction':'PHONE','phone_prediction':'PHONE_DETECTED','phone_warning':True},
               {'target':'ROAD','phone':'NO','start':0,'end':6000},'run') for i,t in [(0,0),(1,500),(3,1500),(4,5000)]]
        result=module.metrics(rows)
        self.assertEqual(result['false_phone_warning_runs'],3)
        self.assertEqual(result['negative_exposure_seconds'],.5)
        self.assertEqual(result['target_phone_precision'],0)
        self.assertEqual(result['phone_visibility_precision'],0)

    def test_negative_endpoints_do_not_count_unobserved_positive_interval_as_negative_exposure(self):
        a=({'sample_index':0,'t_ms':0,'target_prediction':'UNKNOWN','phone_prediction':'NO_PHONE','phone_warning':False},
           {'target':'ROAD','phone':'NO','start':0,'end':100},'run')
        b=({'sample_index':1,'t_ms':500,'target_prediction':'UNKNOWN','phone_prediction':'NO_PHONE','phone_warning':False},
           {'target':'ROAD','phone':'NO','start':400,'end':600},'run')
        self.assertEqual(module.metrics([a,b])['negative_exposure_seconds'],0)

    def test_rate_counts_only_false_runs_touching_observed_negative_exposure(self):
        label = dict(target='ROAD', phone='NO', start=0, end=8000)
        rows = [
            (dict(sample_index=i, t_ms=t, target_prediction='UNKNOWN',
                  phone_prediction='NO_PHONE', phone_warning=warning), label, 'run')
            for i, t, warning in [
                (0, 0, True), (1, 500, True), (2, 1000, False),
                (3, 1500, True), (4, 2000, False), (6, 5000, True),
            ]
        ]
        result = module.metrics(rows)
        self.assertEqual(result['false_phone_warning_runs'], 3)
        self.assertEqual(result['rate_eligible_false_phone_warning_runs'], 2)
        self.assertEqual(result['negative_exposure_seconds'], 2)
        self.assertEqual(result['false_phone_warning_runs_per_hour'], 3600)
        self.assertIsNone(module.metrics(rows[-1:])['false_phone_warning_runs_per_hour'])

    def test_label_boundary_breaks_false_warning_run_even_with_adjacent_samples(self):
        rows = [
            (dict(sample_index=i, t_ms=t, target_prediction='UNKNOWN',
                  phone_prediction='NO_PHONE', phone_warning=True),
             dict(target='ROAD', phone='NO', start=start, end=end), 'run')
            for i, (t, start, end) in enumerate([
                (0, 0, 750), (500, 0, 750), (1000, 750, 2000), (1500, 750, 2000),
            ])
        ]
        result = module.metrics(rows)
        self.assertEqual(result['false_phone_warning_runs'], 2)
        self.assertEqual(result['rate_eligible_false_phone_warning_runs'], 2)
        self.assertEqual(result['negative_exposure_seconds'], 1)
