# L2CS-Net provenance

The local ResNet-50 two-head architecture and inference conventions follow
[Ahmednull/L2CS-Net](https://github.com/Ahmednull/L2CS-Net), model.py/pipeline.py/utils.py.
Code license: MIT, Copyright (c) 2022 Ahmed Abdelrahman.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Weights are separate

Local ignored cache: `.runtime/models/l2cs/l2cs_gaze360_resnet50.safetensors`.
Source: [Py-Feat conversion](https://huggingface.co/py-feat/l2cs), revision
`241076966f03b197773ce75d23adc60299473ccd`, 95,773,960 bytes, SHA256
`75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e`.

The upstream Google Drive folder returned 404 during this session. This is a
Py-Feat safetensors conversion, not a claim of a newly published official checkpoint.
No pickle is deserialized, and no remote repository code is executed.

[Py-Feat license clarification](https://huggingface.co/py-feat/l2cs/blob/main/LICENSE-NOTICE.md)
and [Gaze360 license §2(3)](https://github.com/erkil1452/gaze360/blob/master/LICENSE.md)
restrict the Gaze360-trained weights to research purposes; code MIT does not
grant unrestricted use or redistribution of these weights. Do not commit or
redistribute the cached weights. Commercial/distribution permission requires
separate clarification from the rights holders.
