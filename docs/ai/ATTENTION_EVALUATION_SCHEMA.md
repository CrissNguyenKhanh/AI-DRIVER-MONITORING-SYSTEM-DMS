# SafeDrive V9 attention evaluation schema

`scripts/Evaluate-DmsAttention.py` reads two separate UTF-8 JSON files: telemetry produced from a labeled recording and annotations entered independently by an observer. The evaluator is offline, read-only, and never authorizes promotion. The synthetic example is in `DiQuaMuaHaa/backend/tests/fixtures/dms_attention_{telemetry,labels}.synthetic.json`.

## Telemetry: `dms-attention-telemetry-v1`

Top level: `{"schema": "dms-attention-telemetry-v1", "recordings": [...]}`. Each recording has opaque `recording_token`, `person_token`, `session_token`, `split` (`train` or `test`), `source` (`independent_real` or `synthetic_fixture`), `consent: true`, and nonempty `samples` in strictly increasing `t_ms` order. Tokens must be pseudonyms; never put names, video paths, images, embeddings, or secrets in evaluator input or output.

Each sample has `eye_state` (`OPEN`, `PARTIAL`, `CLOSED`, `UNKNOWN`), `yawn_state` (`CLOSED`, `MOUTH_OPEN`, `YAWNING`, `COOLDOWN`, `UNKNOWN`), `head_state` (`FORWARD`, `SHORT_GLANCE`, `DISTRACTED`, `UNKNOWN`), and boolean `eye_alert`. `eye_alert` represents **current prolonged eye closure only** and requires `eye_state=CLOSED`. Do not map historical `HIGH_PERCLOS` to this field: that warning needs separately defined time-window truth. `head_state` is head distraction, not gaze or phone fixation. Use the backend response fields directly and a versioned export adapter; do not infer `LOOKING_AT_PHONE` from downward head pose.

## Independent labels: `dms-attention-labels-v1`

Top level: `{"schema": "dms-attention-labels-v1", "annotations": [...]}`. Each nonoverlapping half-open interval has `recording_token`, an independent `observer_token`, `start_ms`, `end_ms`, `eye_truth` (`OPEN`, `PARTIAL`, `CLOSED`, `UNOBSERVABLE`), `yawn_truth` (`YES`, `NO`, `UNOBSERVABLE`), and `head_truth` (`AWAY`, `FORWARD`, `UNOBSERVABLE`). Every evaluated sample must be covered by exactly one interval. Annotate occlusion/low light as `UNOBSERVABLE` when the eye, mouth, or head cannot be judged; do not label it as normal. Use a second adjudicator for disagreements before a real benchmark.

Train/test person and session tokens must be disjoint. The evaluator rejects missing consent, labels, positive or negative truth classes, invalid timestamps, overlap, and leakage. Synthetic input requires `--allow-synthetic-fixture` and always returns `SYNTHETIC_FIXTURE_ONLY`, `accuracy_validated=false`, `promotion_allowed=false`.

Metrics are computed on the test split only. Per channel, the confusion matrix includes abstentions, recall/F1 count positive abstentions as missed detections, and coverage/UNKNOWN rate are reported separately. Alert onset/recovery latency uses independently labeled interval boundaries only when observed within 1.5 seconds. False alert runs per hour uses only contiguous labeled negative exposure; isolated samples cannot establish a rate. `eye_state` metrics test current closure; `eye_alert` tests prolonged closure timing. Real-world accuracy and PERCLOS window calibration remain `REAL_DATA_VALIDATION_BLOCKED` until consented, adjudicated, person/session-disjoint recordings and a preregistered acceptance gate exist.

Run the synthetic contract check:

```powershell
python -B scripts/Evaluate-DmsAttention.py --telemetry DiQuaMuaHaa/backend/tests/fixtures/dms_attention_telemetry.synthetic.json --labels DiQuaMuaHaa/backend/tests/fixtures/dms_attention_labels.synthetic.json --allow-synthetic-fixture
```
