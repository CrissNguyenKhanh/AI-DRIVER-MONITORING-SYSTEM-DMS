"""Local trusted weights, synthetic execution/equivalence benchmark; never accuracy or promotion.

Run using the project's selected Python. No download, image/identity storage, DB or entrypoint.
"""
import argparse
import copy
import hashlib
import json
import math
import os
from pathlib import Path
import platform
import statistics
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'DiQuaMuaHaa/backend'))


def stats(values):
    ordered = sorted(values)
    return dict(samples=len(values), median_ms=round(statistics.median(values), 2),
                p95_ms=round(ordered[math.ceil(len(values)*.95)-1], 2), all_ms=[round(v, 2) for v in values])


def benchmark(repeats):
    import numpy as np
    import torch
    from PIL import Image
    from data.gaze.service import GazeEstimationService, fuse_resnet_eval
    service = GazeEstimationService(enabled=True)
    os.environ['DMS_GAZE_FUSE_BN']='0'  # Always measure an unfused reference, even after runtime default changes.
    began = time.perf_counter()
    service._load()  # Hash-pinned safetensors, strict state dict; no untrusted pickle.
    load_ms = (time.perf_counter()-began)*1000
    baseline = service.model
    fused = fuse_resnet_eval(copy.deepcopy(baseline)).to(memory_format=service.tensor_layout)
    # Six deterministic non-biometric patterns, including dark, white, RGB ramps and noise.
    rng = np.random.default_rng(640)
    grid = np.indices((224, 224))
    arrays = [np.zeros((224,224,3), dtype=np.uint8), np.full((224,224,3), 255, dtype=np.uint8),
              np.full((224,224,3), 127, dtype=np.uint8),
              np.stack([grid[0],grid[1],(grid[0]+grid[1])%256], axis=2).astype(np.uint8),
              rng.integers(0,256,(224,224,3),dtype=np.uint8),
              np.stack([grid[1]%32*8, grid[0]%16*16, grid[0]%64*4],axis=2).astype(np.uint8)]
    inputs = [service.transform(Image.fromarray(a)).unsqueeze(0).to(memory_format=service.tensor_layout) for a in arrays]
    logits_delta = angle_delta = vector_delta = 0.
    bins = torch.arange(90)
    with torch.inference_mode():
        for value in inputs:
            original, candidate = baseline(value), fused(value)
            a = [float((v.softmax(1)*bins).sum()*4-180) for v in original]
            b = [float((v.softmax(1)*bins).sum()*4-180) for v in candidate]
            logits_delta = max(logits_delta, *(float((x-y).abs().max()) for x,y in zip(original,candidate)))
            angle_delta = max(angle_delta, *(abs(x-y) for x,y in zip(a,b)))
            from data.gaze.service import gaze_vector
            vector_delta = max(vector_delta, *(abs(x-y) for x,y in zip(gaze_vector(*map(math.radians,a)),gaze_vector(*map(math.radians,b)))))
        timings = {'baseline': [], 'fused': []}
        # Alternate execution order to reduce warm cache/order bias. Same FP32 inputs and layout.
        for index in range(repeats):
            order = [('baseline',baseline),('fused',fused)]
            if index%2: order.reverse()
            value = inputs[index%len(inputs)]
            for name, model in order:
                started = time.perf_counter(); model(value)
                timings[name].append((time.perf_counter()-started)*1000)
    phone_path = ROOT/'DiQuaMuaHaa/backend/driver_training/models/phone_yolo.onnx'
    import onnxruntime as ort
    opts = ort.SessionOptions(); opts.inter_op_num_threads=1; opts.intra_op_num_threads=1
    session = ort.InferenceSession(str(phone_path), sess_options=opts, providers=['CPUExecutionProvider'])
    assert session.get_inputs()[0].shape == [1,3,640,640] and session.get_outputs()[0].shape == [1,5,8400]
    phone_times=[]; max_score=[]
    for index in range(repeats+1):
        image = np.asarray(Image.fromarray(arrays[index%len(arrays)]).resize((640,640)), dtype=np.float32)
        value = np.transpose(image/255., (2,0,1))[None]
        started=time.perf_counter(); output=session.run(None,{session.get_inputs()[0].name:value})[0]
        elapsed=(time.perf_counter()-started)*1000
        assert np.isfinite(output).all()
        if index: phone_times.append(elapsed); max_score.append(float(output[0,4].max()))
    return dict(scope='SYNTHETIC_EXECUTION_AND_NUMERICAL_EQUIVALENCE_ONLY', accuracy='NOT_MEASURED',
        python=platform.python_version(), torch=torch.__version__, ort=ort.__version__, device='cpu',
        threads=service.cpu_threads, layout='channels_last', load_ms=round(load_ms,2),
        gaze_sha256=hashlib.sha256(service.path.read_bytes()).hexdigest(),
        equivalence=dict(inputs=len(inputs),max_logit_abs_delta=logits_delta,max_angle_deg_delta=angle_delta,
                         max_vector_component_delta=vector_delta,passed=logits_delta<1e-3 and angle_delta<.01 and vector_delta<1e-4),
        gaze={name:stats(values) for name,values in timings.items()},
        phone=dict(sha256=hashlib.sha256(phone_path.read_bytes()).hexdigest(),times=stats(phone_times),
                   synthetic_max_scores=max_score, accuracy='NOT_MEASURED; no real phone or labeled boxes'))


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--repeats', type=int, default=12, choices=range(6,61))
    args=parser.parse_args()
    if args.output.exists() or args.output.suffix.lower() != '.json':
        parser.error('--output must be a new .json file; existing files are never overwritten')
    result=benchmark(args.repeats)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result,indent=2))
