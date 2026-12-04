"""Lazy, bounded L2CS ResNet50 inference using reviewed safetensors only.

Architecture/head names follow Ahmednull/L2CS-Net (MIT, Ahmed Abdelrahman, 2022).
No RetinaFace: the authenticated browser supplies a fresh FaceMesh crop.
Yaw/pitch are camera-angle estimates, not identity, calibrated targets or confidence.
"""
import base64
import hashlib
import io
import math
import os
from pathlib import Path
import threading
import time

PINNED_SHA256 = "75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e"
DEFAULT_PATH = Path(__file__).resolve().parents[4] / ".runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors"


def gaze_vector(yaw, pitch):
    """Radians -> upstream camera projection, x right/y down, forward -z."""
    return [-math.cos(pitch) * math.sin(yaw), -math.sin(pitch), -math.cos(pitch) * math.cos(yaw)]


def unknown(reason):
    return dict(valid=False, status="GAZE_UNKNOWN", reason=reason, yaw=None, pitch=None,
                gaze_vector=None, confidence=None, model="L2CS_NET_RESNET50", timestamp=None)


def decode_crop(encoded):
    from PIL import Image
    if not isinstance(encoded, str) or not 32 <= len(encoded) <= 400_000:
        raise ValueError("invalid_crop")
    raw = encoded.split(",", 1)[1] if encoded.startswith("data:image/") and "," in encoded else encoded
    try:
        image = Image.open(io.BytesIO(base64.b64decode(raw, validate=True)))
        if image.format not in ("JPEG", "PNG") or not all(32 <= size <= 512 for size in image.size):
            raise ValueError("invalid_crop_dimensions")
        image.load()
        return image.convert("RGB")
    except Exception as error:
        raise ValueError("invalid_crop") from error


def build_transform():
    from torchvision import transforms
    return transforms.Compose([transforms.Resize((224, 224)), transforms.Resize(448),
        transforms.ToTensor(), transforms.Normalize([.485, .456, .406], [.229, .224, .225])])


def build_network():
    import torch
    from torch import nn
    from torchvision.models.resnet import ResNet, Bottleneck

    class L2CS(ResNet):
        def __init__(self):
            super().__init__(Bottleneck, [3, 4, 6, 3])
            del self.fc
            self.fc_yaw_gaze = nn.Linear(2048, 90)
            self.fc_pitch_gaze = nn.Linear(2048, 90)
            self.fc_finetune = nn.Linear(2051, 3)  # Upstream unused head: strict state-dict compatibility.

        def forward(self, x):
            x = self.maxpool(self.relu(self.bn1(self.conv1(x))))
            x = self.layer4(self.layer3(self.layer2(self.layer1(x))))
            x = torch.flatten(self.avgpool(x), 1)
            return self.fc_yaw_gaze(x), self.fc_pitch_gaze(x)

    return L2CS()


def fuse_resnet_eval(network):
    """Fold only known ResNet Conv/BN pairs, after strict load and eval; no weight file changes."""
    from torch import nn
    from torch.nn.utils import fuse_conv_bn_eval
    if network.training:
        raise ValueError('fusion_requires_eval')
    for module in list(network.modules()):
        for index in (1, 2, 3):
            conv, bn = getattr(module, f'conv{index}', None), getattr(module, f'bn{index}', None)
            if isinstance(conv, nn.Conv2d) and isinstance(bn, nn.BatchNorm2d):
                setattr(module, f'conv{index}', fuse_conv_bn_eval(conv, bn))
                setattr(module, f'bn{index}', nn.Identity())
        downsample = getattr(module, 'downsample', None)
        if isinstance(downsample, nn.Sequential) and len(downsample) == 2 and isinstance(downsample[0], nn.Conv2d) and isinstance(downsample[1], nn.BatchNorm2d):
            downsample[0] = fuse_conv_bn_eval(downsample[0], downsample[1])
            downsample[1] = nn.Identity()
    return network


class GazeEstimationService:
    def __init__(self, path=None, expected_hash=None, enabled=None):
        self.path = Path(path or os.getenv("DMS_L2CS_PATH", str(DEFAULT_PATH)))
        self.expected_hash = expected_hash or os.getenv("DMS_L2CS_SHA256", PINNED_SHA256)
        self.enabled = os.getenv("DMS_GAZE_ENABLED", "1") != "0" if enabled is None else enabled
        self.device_name = os.getenv("DMS_GAZE_DEVICE", "cpu")
        self.model = None
        self.error = None
        self.lock = threading.Lock()
        self.last_inference = -math.inf
        self.last_latency_ms = None
        self.ready = False
        self.preparing = False
        self.prepare_lock = threading.Lock()
        self.warmup_ms = None
        self.cpu_threads = None
        self.bn_fused = False

    def status(self):
        return dict(enabled=self.enabled, artifact_present=self.path.is_file(), loaded=self.model is not None,
                    model="L2CS_NET_RESNET50", device=self.device_name, reason=self.error,
                    inference_ms=self.last_latency_ms, confidence_available=False, ready=self.ready,
                    preparing=self.preparing, warmup_ms=self.warmup_ms,cpu_threads=self.cpu_threads,
                    memory_layout='channels_last' if self.device_name=='cpu' else 'contiguous', bn_fused=self.bn_fused)
        
    def prepare(self, retry=False):
        """Warm once without capturing/queuing a user's face during cold startup."""
        with self.prepare_lock:
            if retry and not self.preparing and not self.ready:
                self.error = None
            if self.enabled and not self.ready and not self.preparing and self.error is None:
                self.preparing = True
                threading.Thread(target=self._prepare_worker, name='dms-gaze-warmup', daemon=True).start()
        return {**self.status(), 'ready': self.ready, 'preparing': self.preparing, 'warmup_ms': self.warmup_ms}

    def _prepare_worker(self):
        started = time.perf_counter()
        try:
            with self.lock:
                if self.model is None:
                    self._load()
                from PIL import Image
                with self.torch.inference_mode():
                    # Execution warm-up only: never report this synthetic output as gaze.
                    heads = self.model(self.transform(Image.new('RGB', (224,224), (127,127,127))).unsqueeze(0).to(self.device_name,memory_format=self.tensor_layout))
                    if len(heads) != 2 or any(tuple(head.shape) != (1,90) or not self.torch.isfinite(head).all() for head in heads):
                        raise RuntimeError('invalid_output')
                self.warmup_ms = round((time.perf_counter()-started)*1000,2)
                self.ready = True
                self.error = None
        except Exception as error:
            self.error = self._error_reason(error)
        finally:
            self.preparing = False

    @staticmethod
    def _error_reason(error):
        if isinstance(error, (ImportError, ModuleNotFoundError)):
            return 'dependency_unavailable'
        allowed = ('checkpoint_missing','checkpoint_hash_mismatch','device_unavailable','invalid_output')
        return str(error) if str(error) in allowed else 'inference_failed'

    def _load(self):
        if not self.path.is_file():
            raise RuntimeError("checkpoint_missing")
        digest = hashlib.sha256()
        with self.path.open("rb") as artifact:
            for block in iter(lambda: artifact.read(1024 * 1024), b""):
                digest.update(block)
        if self.path.suffix != ".safetensors" or digest.hexdigest() != self.expected_hash:
            raise RuntimeError("checkpoint_hash_mismatch")
        import torch
        from safetensors.torch import load_file
        if self.device_name not in ("cpu", "cuda:0"):
            raise RuntimeError("device_unavailable")
        if self.device_name == "cuda:0" and not torch.cuda.is_available():
            self.device_name = "cpu"
        # Measured on the local 8-logical-core CPU: <= half logical cores, max4.
        # The user can lower this independently when browser/phone workloads need CPU.
        default_threads=max(1,min(4,(os.cpu_count() or 1)//2))
        self.cpu_threads=max(1,min(4,int(os.getenv('DMS_GAZE_CPU_THREADS',str(default_threads)))))
        torch.set_num_threads(self.cpu_threads)
        network = build_network()
        network.load_state_dict(load_file(str(self.path), device="cpu"), strict=True)
        self.model = network.eval().to(self.device_name)
        if self.device_name == 'cpu' and os.getenv('DMS_GAZE_FUSE_BN', '1') == '1':
            fuse_resnet_eval(self.model)
            self.bn_fused = True
        self.tensor_layout=torch.channels_last if self.device_name=='cpu' else torch.contiguous_format
        self.model.to(memory_format=self.tensor_layout)
        self.transform = build_transform()
        self.torch = torch

    def infer(self, crop):
        if not self.enabled:
            return unknown("disabled")
        if not self.lock.acquire(blocking=False):
            return unknown("inference_busy")
        try:
            if time.monotonic() - self.last_inference < .15:
                return unknown("rate_limited")
            if self.model is None:
                self._load()
            started = time.perf_counter()
            image = self.transform(crop).unsqueeze(0).to(self.device_name,memory_format=self.tensor_layout)
            with self.torch.inference_mode():
                logits = self.model(image)
                bins = self.torch.arange(90, dtype=self.torch.float32, device=self.device_name)
                angles = []
                for head in logits:
                    if tuple(head.shape) != (1, 90) or not self.torch.isfinite(head).all():
                        return unknown("invalid_output")
                    angles.append(float((head.softmax(dim=1) * bins).sum().item() * 4 - 180))
            yaw, pitch = angles  # FC yaw head is horizontal; FC pitch head is vertical.
            self.last_inference = time.monotonic()
            self.last_latency_ms = round((time.perf_counter() - started) * 1000, 2)
            self.error = None
            return dict(valid=True, status="GAZE_ESTIMATED", reason="ok", yaw=yaw, pitch=pitch,
                        gaze_vector=gaze_vector(math.radians(yaw), math.radians(pitch)), confidence=None,
                        model="L2CS_NET_RESNET50", timestamp=int(time.time() * 1000),
                        inference_ms=self.last_latency_ms, device=self.device_name,
                        coordinate_system="camera_x_right_y_down_forward_negative_z",
                        target="UNKNOWN", target_validated=False)
        except Exception as error:
            self.error = self._error_reason(error)
            return unknown(self.error)
        finally:
            self.lock.release()
