"""Whisper local (faster-whisper, CPU int8) chép lời tiếng Việt — dùng chung cho Hậu kỳ, Khoá giọng, Video mẫu.

Chạy trong tiến trình riêng để model không nằm lại trong server:
  python3 whisper_asr.py FILE...  → JSON [{clip, language, start, end, text, segments: [{start, end, text}],
                                          words: [{w, t0, t1, p}]}]
start/end/text = đoạn nói từ từ đầu tới từ cuối (null khi không có thoại); words = từng chữ (âm tiết) có mốc giờ.
Model: env FLOWFIT_ASR_MODEL (hoặc VOICE_UNIFY_ASR cũ); mặc định large-v3-turbo nếu đã có trong cache, không thì small.
Model đã có trong cache thì không gọi mạng.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

PREFERRED = ('large-v3-turbo', 'small')


def pick_model() -> tuple[str, bool]:
    """(tên hoặc thư mục model, đã có sẵn trên máy)."""
    from faster_whisper.utils import download_model
    chosen = os.environ.get('FLOWFIT_ASR_MODEL') or os.environ.get('VOICE_UNIFY_ASR')
    for name in [chosen] if chosen else PREFERRED:
        if Path(name).is_dir():
            return name, True
        try:
            return download_model(name, local_files_only=True), True
        except Exception:
            continue
    return chosen or PREFERRED[-1], False


def transcribe(paths: list[Path]) -> list[dict]:
    """Chép lời trong tiến trình hiện tại (nặng: gọi qua run() từ server)."""
    from faster_whisper import WhisperModel
    name, _cached = pick_model()
    model = WhisperModel(name, device='cpu', compute_type='int8')
    out = []
    for path in paths:
        found, info = model.transcribe(str(path), language='vi', word_timestamps=True, vad_filter=True)
        segments, words = [], []
        for s in found:
            words += s.words or []
            if s.text.strip():
                segments.append({'start': round(s.start, 3), 'end': round(s.end, 3), 'text': s.text.strip()})
        out.append({'clip': str(path), 'language': info.language, 'segments': segments,
                    'start': round(words[0].start, 3) if words else None,
                    'end': round(words[-1].end, 3) if words else None,
                    'text': ' '.join(w.word.strip() for w in words),
                    'words': [{'w': w.word.strip(), 't0': round(w.start, 3), 't1': round(w.end, 3),
                               'p': round(w.probability, 3)} for w in words if w.word.strip()]})
    return out


def run(paths: list[Path], timeout: float = 900) -> list[dict]:
    """transcribe() trong tiến trình riêng; lỗi thành RuntimeError đọc được (dòng cuối stderr)."""
    try:
        r = subprocess.run([sys.executable, __file__, *map(str, paths)], capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f'Whisper chạy quá {timeout:.0f}s') from exc
    if r.returncode:
        lines = r.stderr.strip().splitlines() or ['không rõ lỗi']
        raise RuntimeError(f'Whisper lỗi: {lines[-1][-300:]}')
    return json.loads(r.stdout)


if __name__ == '__main__':
    print(json.dumps(transcribe([Path(p) for p in sys.argv[1:]]), ensure_ascii=False))
