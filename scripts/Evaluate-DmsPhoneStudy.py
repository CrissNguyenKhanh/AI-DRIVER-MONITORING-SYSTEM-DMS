"""Read-only grouped evaluation of consented scalar exports plus independent interval labels.

Never trains, promotes, writes DB or treats the requested scenario as truth.
Manifest paths are relative to its directory. Output contains counts/metrics only.
"""
import argparse
import csv
import io
import json
import math
from pathlib import Path
import re
import statistics
import sys

SCENARIOS = {'ROAD','LOOK_PHONE','HOLD_PHONE_FORWARD','DOWN_NO_PHONE','OTHER_OBJECT_NEAR_PHONE',
             'PHONE_OCCLUDES_FACE','LOW_LIGHT','GLASSES','CAMERA_ANGLE_CHANGED','PHONE_POSITION_CHANGED'}
TARGETS = {'ROAD','PHONE','OTHER','UNKNOWN'}


def finite(value):
    return isinstance(value,(float,int)) and not isinstance(value,bool) and math.isfinite(value)


def require(condition, code):
    if not condition:
        raise ValueError(code)


def intervals(text, recording):
    result=[]
    for row in csv.DictReader(io.StringIO(text)):
        require(row.get('recording_token')==recording, 'label_recording_mismatch')
        try:
            start,end=float(row['start_ms']),float(row['end_ms'])
        except (ValueError,KeyError):
            raise ValueError('invalid_label_interval') from None
        require(finite(start) and finite(end) and 0<=start<end<=601000, 'invalid_label_interval')
        require(row.get('target_truth') in TARGETS and row.get('phone_visible_truth') in {'YES','NO','UNKNOWN'}, 'missing_or_invalid_independent_labels')
        require(re.fullmatch(r'o-[a-f0-9]{32}', row.get('observer_token','')) is not None, 'independent_observer_token_required')
        result.append(dict(start=start,end=end,target=row['target_truth'],phone=row['phone_visible_truth']))
    result.sort(key=lambda r:r['start'])
    require(bool(result), 'independent_labels_required')
    require(all(a['end']<=b['start'] for a,b in zip(result,result[1:])), 'overlapping_labels')
    return result


def metrics(rows):
    target_confusion={truth:{prediction:0 for prediction in TARGETS} for truth in TARGETS}
    tp=fp=positives=known_predictions=known_truth=0
    phone_tp=phone_fp=phone_fn=phone_known=phone_covered=0
    false_runs = rate_eligible_false_runs = last_rate_run = 0
    negative_ms = 0
    previous = None
    previous_false = False
    for row,label,recording in rows:
        truth=label['target']; prediction=row['target_prediction']
        target_confusion[truth][prediction]+=1
        if truth!='UNKNOWN':
            known_truth+=1; known_predictions+=prediction!='UNKNOWN'
            positives+=truth=='PHONE'; tp+=truth=='PHONE' and prediction=='PHONE'; fp+=truth!='PHONE' and prediction=='PHONE'
        phone_prediction=row['phone_prediction']
        if label['phone']!='UNKNOWN':
            phone_known+=1; phone_covered+=phone_prediction in {'PHONE_DETECTED','NO_PHONE'}
            phone_tp+=label['phone']=='YES' and phone_prediction=='PHONE_DETECTED'
            phone_fp+=label['phone']=='NO' and phone_prediction=='PHONE_DETECTED'
            phone_fn+=label['phone']=='YES' and phone_prediction!='PHONE_DETECTED'
        negative=truth in {'ROAD','OTHER'}
        is_false=negative and row['phone_warning']
        # Both endpoints must belong to the same continuously labelled negative interval.
        negative_interval = (
            previous is not None and previous[2] == recording and negative
            and previous[1]['target'] in {'ROAD', 'OTHER'}
            and row['sample_index'] == previous[0]['sample_index'] + 1
            and 0 < row['t_ms'] - previous[0]['t_ms'] <= 1500
            and label['start'] <= previous[0]['t_ms'] < row['t_ms'] < label['end']
        )
        if is_false and not (negative_interval and previous_false):
            false_runs += 1
        if negative_interval:
            negative_ms += row['t_ms'] - previous[0]['t_ms']
            # An exposed run touches at least one endpoint of an observed negative interval.
            if (is_false or previous_false) and last_rate_run != false_runs:
                rate_eligible_false_runs += 1
                last_rate_run = false_runs
        previous = (row, label, recording)
        previous_false = is_false
    divide=lambda a,b:a/b if b else None
    latency=[row['gaze_inference_ms'] for row,_,_ in rows if finite(row.get('gaze_inference_ms'))]
    return dict(samples=len(rows), target_confusion=target_confusion, target_phone_precision=divide(tp,tp+fp),
        target_phone_recall_including_abstentions=divide(tp,positives),target_coverage=divide(known_predictions,known_truth),
        target_unknown_rate=divide(sum(row['target_prediction']=='UNKNOWN' for row,_,_ in rows),len(rows)),
        phone_visibility_precision=divide(phone_tp,phone_tp+phone_fp),phone_visibility_recall_including_abstentions=divide(phone_tp,phone_tp+phone_fn),
        phone_visibility_coverage=divide(phone_covered,phone_known),false_phone_warning_runs=false_runs,
        negative_exposure_seconds=negative_ms/1000, rate_eligible_false_phone_warning_runs=rate_eligible_false_runs,
        false_phone_warning_runs_per_hour=divide(rate_eligible_false_runs*3600000,negative_ms),
        sampled_gaze_inference_median_ms=statistics.median(latency) if latency else None,
        sampled_gaze_inference_p95_ms=sorted(latency)[math.ceil(len(latency)*.95)-1] if latency else None)


def evaluate(manifest, base):
    require(manifest.get('schema')=='dms-phone-evaluation-v1', 'invalid_manifest_schema')
    require(set(manifest.get('splits',{}))=={'train','validation','test'}, 'explicit_grouped_splits_required')
    participants={}; recordings=set(); output={}; synthetic=False
    for split in ('train','validation','test'):
        entries=manifest['splits'][split]
        require(isinstance(entries,list) and len(entries)>0, 'all_splits_require_recordings')
        combined=[]; unlabelled=total=0
        for entry in entries:
            data=json.loads((base/entry['telemetry']).read_text(encoding='utf-8-sig'))
            require(data.get('schema')=='dms-phone-study-v2' and data.get('consent') is True and data.get('stationary') is True, 'consented_stationary_export_required')
            person,recording=data.get('participant_token',''),data.get('recording_token','')
            require(re.fullmatch(r'p-[a-f0-9]{32}',person) is not None and re.fullmatch(r'r-[a-f0-9]{32}',recording) is not None, 'pseudonymous_group_metadata_required')
            require(person not in participants or participants[person]==split, 'participant_leakage_between_splits')
            require(recording not in recordings, 'duplicate_or_leaked_recording')
            participants[person]=split;recordings.add(recording);synthetic|=data.get('synthetic') is True
            labels=intervals((base/entry['labels']).read_text(encoding='utf-8-sig'),recording)
            samples=data.get('samples')
            require(isinstance(samples,list) and 0<len(samples)<=1200, 'bounded_samples_required')
            last=-math.inf
            for index,row in enumerate(samples):
                require(row.get('sample_index')==index and not isinstance(row.get('sample_index'),bool), 'invalid_sample_index')
                require(finite(row.get('t_ms')) and 0<=row['t_ms']<=600000 and row['t_ms']>last, 'invalid_sample_time')
                require(row.get('scenario') in SCENARIOS and row.get('target_prediction') in TARGETS, 'invalid_scenario_or_prediction')
                require(type(row.get('phone_warning')) is bool, 'invalid_warning')
                require(row.get('phone_prediction') in {'PHONE_DETECTED','NO_PHONE','LOW_CONFIDENCE','MODEL_UNAVAILABLE','STREAM_ERROR','AWAITING_FRAME','UNKNOWN'}, 'invalid_phone_prediction')
                require(row.get('gaze_inference_ms') is None or finite(row['gaze_inference_ms']) and row['gaze_inference_ms']>=0, 'invalid_latency')
                last=row['t_ms'];total+=1
                matches=[label for label in labels if label['start']<=last<label['end']]
                if not matches:unlabelled+=1;continue
                combined.append((row,matches[0],recording))
        overall=metrics(combined)
        covered={row['scenario'] for row,_,_ in combined}
        output[split]=dict(overall=overall,unlabelled_samples=unlabelled,total_samples=total,
            missing_scenarios=sorted(SCENARIOS-covered),by_scenario={s:metrics([v for v in combined if v[0]['scenario']==s]) for s in sorted(covered)})
    return dict(status='TESTED_WITH_MOCKS' if synthetic else 'OFFLINE_EVALUATION_REQUIRES_INDEPENDENT_REVIEW',
        accuracy_validated=False,promotion_allowed=False,group_split='participant_disjoint_and_recording_disjoint',
        limitations=['Scalar exports cannot establish phone mAP, gaze angular error or independent label quality.',
                     'Scenario is not truth. UNKNOWN abstains; zero warnings alone is not detector success.',
                     'No automatic release gate. Review label provenance, exposure, camera protocol and locked test results.'],splits=output)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest',type=Path,required=True);parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    if args.output and (args.output.exists() or args.output.suffix.lower()!='.json'):
        parser.error('--output must be a new .json file; existing files are never overwritten')
    try:
        result=evaluate(json.loads(args.manifest.read_text(encoding='utf-8-sig')),args.manifest.resolve().parent)
    except (ValueError,KeyError,TypeError,OSError,AttributeError) as error:
        # No paths, payloads or subject information in public diagnostics.
        reason=str(error) if isinstance(error,ValueError) and re.fullmatch(r'[a-z_]{1,80}',str(error)) else 'invalid_dataset_or_labels'
        result=dict(status='BLOCKED',reason=reason,accuracy_validated=False,promotion_allowed=False)
        print(json.dumps(result));sys.exit(2)
    rendered=json.dumps(result,indent=2,allow_nan=False)
    if args.output:
        require(not args.output.exists(),'output_exists_do_not_overwrite');args.output.write_text(rendered,encoding='utf-8')
    print(rendered)
