"""Offline evaluation must not hide missing exposure or count malformed rows."""
import importlib.util
from pathlib import Path
import unittest

_path = Path(__file__).resolve().parents[3] / 'scripts/Evaluate-DmsAcceptance.py'
_spec = importlib.util.spec_from_file_location('acceptance_evaluation', _path)
_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_module)


def rows(times, indices=None):
    return [dict(sample_index=index, t_ms=timestamp, warning=True, phone_warning=False)
            for index, timestamp in zip(indices if indices is not None else range(len(times)), times)]


class AcceptanceEvaluationTests(unittest.TestCase):
    def test_time_gap_separates_false_runs_without_inventing_exposure(self):
        result = _module.evaluate(rows([0, 500, 10000, 10500]), {index: False for index in range(4)})
        self.assertEqual(result['false_warning_onsets'], 2)
        self.assertEqual(result['annotated_windows'], 2)
        self.assertAlmostEqual(result['annotated_duration_minutes'], 1000 / 60000)
        self.assertEqual(result['qualification'], 'NOT_PROMOTED')

    def test_missing_index_and_unlabelled_rows_break_a_run(self):
        for samples, annotations in [
            (rows([0, 500, 1000], [0, 2, 3]), {0: False, 2: False, 3: False}),
            (rows([0, 500, 1000, 1500]), {0: False, 2: False, 3: False}),
        ]:
            with self.subTest(samples=samples):
                result = _module.evaluate(samples, annotations)
                self.assertEqual(result['false_warning_onsets'], 2)
                self.assertEqual(result['annotated_windows'], 2)
                self.assertAlmostEqual(result['annotated_duration_minutes'], 500 / 60000)

    def test_duplicate_reordered_boolean_or_negative_indices_are_rejected(self):
        for indices in ([0, 0], [1, 0], [False, 1], [-1, 0]):
            with self.subTest(indices=indices), self.assertRaisesRegex(ValueError, 'sample_indices'):
                _module.evaluate(rows([0, 500], indices), {})

    def test_bad_times_and_predictions_are_rejected_even_without_annotations(self):
        for times in ([0, 0], [500, 0], [-1, 500], [0, float('nan')], [0, float('inf')], [0, True]):
            with self.subTest(times=times), self.assertRaisesRegex(ValueError, 'sample_times'):
                _module.evaluate(rows(times), {})
        for prediction in (1, 'true', None):
            sample = rows([0]); sample[0]['warning'] = prediction
            with self.subTest(prediction=prediction), self.assertRaisesRegex(ValueError, 'prediction_must_be_boolean'):
                _module.evaluate(sample, {})

    def test_annotation_from_another_export_is_not_silently_ignored(self):
        with self.assertRaisesRegex(ValueError, 'annotation_index_not_in_telemetry'):
            _module.evaluate(rows([0, 500]), {0: False, 20: True})

    def test_phone_channel_is_independent_and_empty_exposure_has_no_rate(self):
        result = _module.evaluate(rows([0, 10000]), {0: False, 1: False}, channel='phone_warning')
        self.assertEqual(result['confusion']['tn'], 2)
        self.assertEqual(result['false_warning_onsets'], 0)
        self.assertIsNone(result['false_warning_onsets_per_minute'])
        self.assertIsNone(result['sample_precision'])
        self.assertIsNone(result['sample_recall'])


if __name__ == '__main__':
    unittest.main()
