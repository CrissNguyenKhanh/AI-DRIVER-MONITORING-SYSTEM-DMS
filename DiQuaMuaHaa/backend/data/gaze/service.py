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
PINNED_ONNX_SHA256 = "4d057f1d4c635a7707dc2adc4963c60337027e6e5845414d015e92843a5a5862"
DEFAULT_PATH = Path(__file__).resolve().parents[4] / ".runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors"
DEFAULT_ONNX_PATH = Path(__file__).resolve().parents[4] / "DiQuaMuaHaa/ai_artifacts/gaze/models/gaze_v1.onnx"


def preprocess_onnx(crop):
    """RGB -> 224 -> 448 -> ImageNet normalized float32 NCHW (parity with build_transform)."""
    import numpy as np
    from PIL import Image

    image = crop.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR).resize((448, 448), Image.Resampling.BILINEAR)
    arr = np.asarray(image, dtype=np.float32) / np.float32(255.0)
    mean = np.asarray([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.asarray([0.229, 0.224, 0.225], dtype=np.float32)
    norm = (arr - mean) / std
    return np.ascontiguousarray(norm.transpose(2, 0, 1)[None], dtype=np.float32)


def decode_l2cs_logits_numpy(yaw_logits, pitch_logits):
    """Decode verified L2CS-Net 90-bin logits: out0=yaw_deg, out1=pitch_deg (4 deg/bin, -180 offset)."""
    import numpy as np

    angles = []
    bins = np.arange(90, dtype=np.float32)
    for head in (yaw_logits, pitch_logits):
        arr = np.asarray(head, dtype=np.float32)
        if arr.shape != (1, 90) or not np.isfinite(arr).all():
            raise RuntimeError("invalid_output")
        shifted = arr[0] - float(np.max(arr[0]))
        probs = np.exp(shifted)
        probs /= float(np.sum(probs))
        angles.append(float(np.sum(probs * bins) * 4.0 - 180.0))
    return angles[0], angles[1]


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
    """Single unified L2CS-Net ResNet50 pipeline supporting verified ONNX and safetensors."""

    def __init__(self, path=None, expected_hash=None, enabled=None, backend=None):
        requested_backend = (backend or os.getenv("DMS_GAZE_BACKEND", "auto")).strip().lower()
        self.onnx_path = Path(os.getenv("DMS_GAZE_ONNX_PATH", str(DEFAULT_ONNX_PATH)))
        self.onnx_expected_hash = os.getenv("DMS_GAZE_ONNX_SHA256", PINNED_ONNX_SHA256).strip().lower()
        self.safetensors_path = Path(os.getenv("DMS_L2CS_PATH", str(DEFAULT_PATH)))
        self.safetensors_expected_hash = os.getenv("DMS_L2CS_SHA256", PINNED_SHA256).strip().lower()

        if path is not None:
            self.path = Path(path)
            if self.path.suffix.lower() == ".onnx":
                self.backend_mode = "onnx"
                self.expected_hash = (expected_hash or self.onnx_expected_hash).strip().lower()
            else:
                self.backend_mode = "safetensors"
                self.expected_hash = (expected_hash or self.safetensors_expected_hash).strip().lower()
        elif requested_backend == "onnx" or (requested_backend == "auto" and self.onnx_path.is_file()):
            self.backend_mode = "onnx"
            self.path = self.onnx_path
            self.expected_hash = (expected_hash or self.onnx_expected_hash).strip().lower()
        else:
            self.backend_mode = "safetensors"
            self.path = self.safetensors_path
            self.expected_hash = (expected_hash or self.safetensors_expected_hash).strip().lower()

        self.enabled = os.getenv("DMS_GAZE_ENABLED", "1") != "0" if enabled is None else enabled
        self.device_name = os.getenv("DMS_GAZE_DEVICE", "cpu")
        self.model = None
        self.onnx_session = None
        self.onnx_input_name = None
        self.onnx_output_names = None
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

    @property
    def _registry_model_id(self):
        return "gaze_v1_onnx" if self.backend_mode == "onnx" else "gaze_l2cs_safetensors"

    def _sync_registry(self, status=None, *, latency_ms=None, ok=True, error=None, warmup_status=None):
        try:
            from data.dms.model_registry import get_model_registry

            reg = get_model_registry()
            if status is not None:
                reg.update_status(
                    self._registry_model_id,
                    status,
                    warmup_status=warmup_status,
                    provider="onnxruntime_cpu" if self.backend_mode == "onnx" else "pytorch_safetensors",
                    reason=error,
                )
            if latency_ms is not None or not ok:
                reg.record_inference(self._registry_model_id, latency_ms, ok=ok, error=error)
        except Exception:
            pass

    def status(self):
        return dict(
            enabled=self.enabled,
            artifact_present=self.path.is_file(),
            loaded=(self.onnx_session is not None or self.model is not None),
            model="L2CS_NET_RESNET50",
            backend=self.backend_mode,
            device=self.device_name,
            reason=self.error,
            inference_ms=self.last_latency_ms,
            confidence_available=False,
            ready=self.ready,
            preparing=self.preparing,
            warmup_ms=self.warmup_ms,
            cpu_threads=self.cpu_threads,
            memory_layout="onnx_nchw" if self.backend_mode == "onnx" else ("channels_last" if self.device_name == "cpu" else "contiguous"),
            bn_fused=self.bn_fused,
            angle_contract_verified=True,
            output_mapping={"gaze_logits_0": "yaw_deg", "gaze_logits_1": "pitch_deg"},
        )

    def prepare(self, retry=False):
        """Warm once without capturing/queuing a user's face during cold startup."""
        with self.prepare_lock:
            if retry and not self.preparing and not self.ready:
                self.error = None
            if self.enabled and not self.ready and not self.preparing and self.error is None:
                self.preparing = True
                self._sync_registry("LOADING", warmup_status="WARMING")
                threading.Thread(target=self._prepare_worker, name="dms-gaze-warmup", daemon=True).start()
        return {**self.status(), "ready": self.ready, "preparing": self.preparing, "warmup_ms": self.warmup_ms}

    def _prepare_worker(self):
        started = time.perf_counter()
        try:
            with self.lock:
                if self.model is None and self.onnx_session is None:
                    self._load()
                from PIL import Image

                dummy = Image.new("RGB", (224, 224), (127, 127, 127))
                if self.onnx_session is not None and self.model is None:
                    tensor = preprocess_onnx(dummy)
                    heads = self.onnx_session.run(self.onnx_output_names, {self.onnx_input_name: tensor})
                    if len(heads) != 2:
                        raise RuntimeError("invalid_output")
                    decode_l2cs_logits_numpy(heads[0], heads[1])
                else:
                    with self.torch.inference_mode():
                        # Execution warm-up only: never report this synthetic output as gaze.
                        heads = self.model(
                            self.transform(dummy).unsqueeze(0).to(self.device_name, memory_format=self.tensor_layout)
                        )
                        if len(heads) != 2 or any(tuple(head.shape) != (1, 90) or not self.torch.isfinite(head).all() for head in heads):
                            raise RuntimeError("invalid_output")
                self.warmup_ms = round((time.perf_counter() - started) * 1000, 2)
                self.ready = True
                self.error = None
                self._sync_registry("SHADOW", warmup_status="READY")
        except Exception as error:
            self.error = self._error_reason(error)
            self._sync_registry("ERROR" if self.error != "checkpoint_missing" else "MISSING", warmup_status="FAILED", error=self.error)
        finally:
            self.preparing = False

    @staticmethod
    def _error_reason(error):
        if isinstance(error, (ImportError, ModuleNotFoundError)):
            return "dependency_unavailable"
        allowed = ("checkpoint_missing", "checkpoint_hash_mismatch", "device_unavailable", "invalid_output")
        return str(error) if str(error) in allowed else "inference_failed"

    def _verify_file_hash(self):
        if not self.path.is_file():
            raise RuntimeError("checkpoint_missing")
        digest = hashlib.sha256()
        with self.path.open("rb") as artifact:
            for block in iter(lambda: artifact.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != self.expected_hash:
            raise RuntimeError("checkpoint_hash_mismatch")

    def _load(self):
        self._verify_file_hash()
        default_threads = max(1, min(4, (os.cpu_count() or 1) // 2))
        self.cpu_threads = max(1, min(4, int(os.getenv("DMS_GAZE_CPU_THREADS", str(default_threads)))))

        if self.path.suffix.lower() == ".onnx":
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.inter_op_num_threads = 1
            opts.intra_op_num_threads = self.cpu_threads
            session = ort.InferenceSession(str(self.path), sess_options=opts, providers=["CPUExecutionProvider"])
            inputs, outputs = session.get_inputs(), session.get_outputs()
            if (
                len(inputs) != 1
                or len(outputs) != 2
                or inputs[0].type != "tensor(float)"
                or list(inputs[0].shape[1:]) != [3, 448, 448]
                or any(o.type != "tensor(float)" or list(o.shape[1:]) != [90] for o in outputs)
            ):
                raise RuntimeError("invalid_output")
            self.onnx_session = session
            self.onnx_input_name = inputs[0].name
            self.onnx_output_names = [outputs[0].name, outputs[1].name]
            self.backend_mode = "onnx"
            self.device_name = "cpu"
            return

        if self.path.suffix.lower() != ".safetensors":
            raise RuntimeError("checkpoint_hash_mismatch")
        import torch
        from safetensors.torch import load_file

        if self.device_name not in ("cpu", "cuda:0"):
            raise RuntimeError("device_unavailable")
        if self.device_name == "cuda:0" and not torch.cuda.is_available():
            self.device_name = "cpu"
        torch.set_num_threads(self.cpu_threads)
        network = build_network()
        network.load_state_dict(load_file(str(self.path), device="cpu"), strict=True)
        self.model = network.eval().to(self.device_name)
        if self.device_name == "cpu" and os.getenv("DMS_GAZE_FUSE_BN", "1") == "1":
            fuse_resnet_eval(self.model)
            self.bn_fused = True
        self.tensor_layout = torch.channels_last if self.device_name == "cpu" else torch.contiguous_format
        self.model.to(memory_format=self.tensor_layout)
        self.transform = build_transform()
        self.torch = torch
        self.backend_mode = "safetensors"

    def infer(self, crop):
        if not self.enabled:
            return unknown("disabled")
        if not self.lock.acquire(blocking=False):
            return unknown("inference_busy")
        try:
            if time.monotonic() - self.last_inference < 0.15:
                return unknown("rate_limited")
            if self.model is None and self.onnx_session is None:
                self._load()
            started = time.perf_counter()
            if self.onnx_session is not None and self.model is None:
                tensor = preprocess_onnx(crop)
                logits = self.onnx_session.run(self.onnx_output_names, {self.onnx_input_name: tensor})
                if len(logits) != 2:
                    return unknown("invalid_output")
                # Verified numerical parity (max diff 4.77e-6 vs safetensors):
                # gaze_logits_0 == fc_yaw_gaze (horizontal), gaze_logits_1 == fc_pitch_gaze (vertical).
                yaw, pitch = decode_l2cs_logits_numpy(logits[0], logits[1])
            else:
                image = self.transform(crop).unsqueeze(0).to(self.device_name, memory_format=self.tensor_layout)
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
            self._sync_registry(latency_ms=self.last_latency_ms, ok=True)
            return dict(
                valid=True,
                status="GAZE_ESTIMATED",
                reason="ok",
                yaw=yaw,
                pitch=pitch,
                gaze_vector=gaze_vector(math.radians(yaw), math.radians(pitch)),
                confidence=None,
                model="L2CS_NET_RESNET50",
                backend=self.backend_mode,
                timestamp=int(time.time() * 1000),
                inference_ms=self.last_latency_ms,
                device=self.device_name,
                coordinate_system="camera_x_right_y_down_forward_negative_z",
                target="UNKNOWN",
                target_validated=False,
            )
        except Exception as error:
            self.error = self._error_reason(error)
            self._sync_registry(ok=False, error=self.error)
            return unknown(self.error)
        finally:
            self.lock.release()
