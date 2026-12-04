"""Offline scalar telemetry evaluation. No training, DB, network or auto-promotion."""
import argparse
import csv
import json
import math
from pathlib import Path


def _validate_samples(samples, channel):
    if channel not in ('warning', 'phone_warning'):
        raise ValueError('unsupported_prediction_channel')
    if not isinstance(samples, list):
        raise ValueError('samples_must_be_a_list')
    previous_index = -1
    previous_time = -1
    for row in samples:
        if not isinstance(row, dict):
            raise ValueError('sample_must_be_an_object')
        index, timestamp = row.get('sample_index'), row.get('t_ms')
        if type(index) is not int or index < 0 or index <= previous_index:
            raise ValueError('sample_indices_must_be_nonnegative_unique_and_increasing')
        if type(timestamp) not in (int, float) or not math.isfinite(timestamp) or timestamp < 0 or timestamp <= previous_time:
            raise ValueError('sample_times_must_be_finite_nonnegative_and_increasing')
        if type(row.get(channel)) is not bool:
            raise ValueError('prediction_must_be_boolean')
        previous_index, previous_time = index, timestamp


def _contiguous(previous, row):
    return previous is not None and row['sample_index'] == previous['sample_index'] + 1 and 0 < row['t_ms'] - previous['t_ms'] <= 1500


def evaluate(samples, annotations, channel='warning'):
    _validate_samples(samples, channel)
    indices = {row['sample_index'] for row in samples}
    for index, expected in annotations.items():
        if type(index) is not int or index < 0 or type(expected) is not bool:
            raise ValueError('annotations_require_nonnegative_integer_indices_and_boolean_labels')
        if index not in indices:
            raise ValueError('annotation_index_not_in_telemetry')
    if not annotations:
        return {'status':'NOT_AVAILABLE','reason':'independent_annotations_required','samples':len(samples),'qualification':'NOT_PROMOTED'}
    counts={'tp':0,'fp':0,'fn':0,'tn':0};matched=[];false_onsets=0;previous_false=False
    previous = None; duration_ms = 0; windows = 0
    for row in samples:
        index=row.get('sample_index')
        if index not in annotations:
            previous_false=False
            previous=None
            continue
        expected=annotations[index]
        contiguous = _contiguous(previous, row)
        if contiguous:
            duration_ms += row['t_ms'] - previous['t_ms']
        else:
            windows += 1
            previous_false = False
        predicted=row[channel]
        key='tp' if predicted and expected else 'fp' if predicted else 'fn' if expected else 'tn'
        counts[key]+=1;is_false=predicted and not expected
        if is_false and not previous_false:false_onsets+=1
        previous_false=is_false;matched.append(row);previous=row
    if not matched:raise ValueError('no_matching_annotations')
    # Unlabelled gaps are not negative exposure. Only contiguous annotated samples
    # at the recorder's 2 Hz cadence contribute to the observed duration.
    duration=duration_ms/60000
    tp,fp,fn=counts['tp'],counts['fp'],counts['fn']
    return {'status':'COMPUTED_FROM_SUPPLIED_ANNOTATIONS','scope':'sample precision/recall, observed false-positive runs per annotated window; not independent-person or angular validation',
        'channel':channel,'samples':len(samples),'annotated_samples':len(matched),'annotated_duration_minutes':duration,'confusion':counts,
        'annotated_windows':windows,'false_warning_counting':'observed_false_positive_runs_per_contiguous_annotation_window',
        'sample_precision':tp/(tp+fp) if tp+fp else None,'sample_recall':tp/(tp+fn) if tp+fn else None,
        'false_warning_onsets':false_onsets,'false_warning_onsets_per_minute':false_onsets/duration if duration else None,
        'gaze_angular_error':None,'qualification':'NOT_PROMOTED'}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',required=True,type=Path)
    parser.add_argument('--annotations',type=Path)
    parser.add_argument('--channel',choices=['warning','phone_warning'],default='warning')
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    data=json.loads(args.input.read_text(encoding='utf-8-sig'))
    if data.get('schema')!='dms-acceptance-v1' or not isinstance(data.get('samples'),list):
        parser.error('Unsupported telemetry schema')
    annotations={}
    if args.annotations:
        with args.annotations.open(encoding='utf-8-sig',newline='') as source:
            for row in csv.DictReader(source):
                if row.get('expected_warning') not in ('0','1'):parser.error('expected_warning must be 0 or 1')
                index=int(row['sample_index'])
                if index in annotations:parser.error('Duplicate annotation sample_index')
                annotations[index]=row['expected_warning']=='1'
    try:
        result=evaluate(data['samples'],annotations,args.channel)
    except ValueError as error:
        parser.error(str(error))
    text=json.dumps(result,indent=2)
    if args.output:
        with args.output.open('x',encoding='utf-8') as destination:destination.write(text+'\n')
    print(text)


if __name__=='__main__':main()
