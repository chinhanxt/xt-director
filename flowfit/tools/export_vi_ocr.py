"""Xuất bộ đọc chữ tiếng Việt cho style_ocr.py (#173): EasyOCR `latin_g2` (Apache-2.0) → ONNX + lượng tử int8.

Chạy một lần trong venv RIÊNG có torch + easyocr + onnx + onnxruntime (không cài vào flowfit/.venv):

    python3 -m venv /tmp/eocr && /tmp/eocr/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
    /tmp/eocr/bin/pip install easyocr onnx onnxruntime
    /tmp/eocr/bin/python tools/export_vi_ocr.py assets/ocr

Ra `vi_rec.onnx` (vào x: 1×1×64×W xám chuẩn hoá (x/255 − 0,5)/0,5; ra: 1×T×352 logit CTC, index 0 = blank)
và `vi_rec.json` (bảng ký tự + id ký tự ngoài tiếng Việt bị bỏ, như EasyOCR `Reader(['vi'])`).
AdaptiveAvgPool2d((None, 1)) không xuất được ONNX với bề rộng động nên thay bằng trung bình theo chiều cao (cùng kết quả).
"""
import json
import sys
from pathlib import Path

import easyocr
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic


class Rec(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.m = model

    def forward(self, x):
        f = self.m.FeatureExtraction(x).permute(0, 3, 1, 2).mean(3)
        return self.m.Prediction(self.m.SequenceModeling(f).contiguous())


def main(out: Path):
    out.mkdir(parents=True, exist_ok=True)
    reader = easyocr.Reader(['vi'], gpu=False, verbose=False, quantize=False)
    model = getattr(reader.recognizer, 'module', reader.recognizer).eval()
    raw = out / 'vi_rec.fp32.onnx'
    torch.onnx.export(Rec(model), (torch.randn(1, 1, 64, 256),), str(raw), input_names=['x'], output_names=['y'],
                      dynamic_axes={'x': {0: 'b', 3: 'w'}, 'y': {0: 'b', 1: 't'}}, opset_version=17, dynamo=False)
    quantize_dynamic(str(raw), str(out / 'vi_rec.onnx'), weight_type=QuantType.QInt8)
    raw.unlink()
    chars = reader.converter.character  # index 0 = blank
    allowed = set(reader.lang_char)
    (out / 'vi_rec.json').write_text(json.dumps({
        'source': 'EasyOCR 1.7.2 latin_g2 (Apache-2.0), xuất ONNX + lượng tử int8 động; index 0 = blank CTC',
        'chars': ''.join(chars[1:]), 'ignore': [i for i, c in enumerate(chars) if i and c not in allowed]},
        ensure_ascii=False))


if __name__ == '__main__':
    main(Path(sys.argv[1] if len(sys.argv) > 1 else 'assets/ocr'))
