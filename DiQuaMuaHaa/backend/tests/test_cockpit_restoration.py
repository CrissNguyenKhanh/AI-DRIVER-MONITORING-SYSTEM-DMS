import unittest
from unittest.mock import MagicMock, patch
import cv2
import numpy as np
from data.api import api


class PhoneContractTests(unittest.TestCase):
    def session(self, names="{0: 'phone'}", shape=None):
        s = MagicMock()
        s.get_inputs.return_value = [MagicMock(shape=[1, 3, 640, 640], type="tensor(float)")]
        s.get_inputs.return_value[0].name = "images"
        s.get_outputs.return_value = [MagicMock(shape=shape or [1, 5, 8400])]
        s.get_modelmeta.return_value.custom_metadata_map = {"names": names}
        return s

    def test_exact_phone_labels_only(self):
        for names in ["{0:'phone'}", "{'0':'cell phone'}", "['mobile phone']"]:
            api._validate_phone_onnx_contract(self.session(names))

    def test_wrong_ambiguous_missing_and_deceptive_labels_fail_closed(self):
        for names in ["{0:'headphones'}", "{0:'person',1:'phone'}", "{1:'phone'}", "{}", "None", "__import__('os')"]:
            with self.subTest(names=names), self.assertRaises(ValueError):
                api._validate_phone_onnx_contract(self.session(names))

    def test_unsupported_output_cannot_relabel_objects_phone(self):
        for shape in [[1, 84, 8400], [1, 8400, 5], [1, 6, 8400], [1, 5, 0]]:
            with self.subTest(shape=shape), self.assertRaises(ValueError):
                api._validate_phone_onnx_contract(self.session(shape=shape))

    def test_nms_and_malformed_boxes_on_wide_and_portrait_frames(self):
        s = self.session()
        # Duplicate boxes, negative width, NaN confidence. Only one valid box may remain.
        s.run.return_value = [np.array([[[320, 322, 320, 320], [320]*4,
                                         [100, 100, -10, 100], [150]*4, [.9, .8, .95, np.nan]]], np.float32)]
        for h,w in [(480,640),(640,360)]:
            with patch.object(api,"cv2",cv2):
                boxes=api._yolo_onnx_detect(s,np.zeros((h,w,3),np.uint8))
            self.assertEqual(len(boxes),1)
            self.assertEqual(boxes[0]["label"],"phone")
            for k in ["x","y","w","h"]:
                self.assertTrue(0<=boxes[0][k]<=1)

    def test_wrong_class_blocks_inference_even_if_called_without_loader(self):
        s=self.session("{0:'headphones'}")
        with self.assertRaises(ValueError):
            api._yolo_onnx_detect(s,np.zeros((100,100,3),np.uint8))
        s.run.assert_not_called()
