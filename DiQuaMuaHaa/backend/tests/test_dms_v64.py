"""Numerical execution contract only. No accuracy inference, DB or artifacts written."""
import unittest


class GazeFusionTests(unittest.TestCase):
    def test_eval_fusion_preserves_resnet_block_output_and_rejects_training(self):
        import copy
        import torch
        from torchvision.models.resnet import Bottleneck
        from data.gaze.service import fuse_resnet_eval
        torch.manual_seed(64)
        block = Bottleneck(16, 4).eval()
        value = torch.randn(1,16,16,16)
        candidate = fuse_resnet_eval(copy.deepcopy(block))
        with torch.inference_mode():
            torch.testing.assert_close(block(value), candidate(value), rtol=1e-5, atol=1e-5)
        with self.assertRaisesRegex(ValueError, 'fusion_requires_eval'):
            fuse_resnet_eval(block.train())
