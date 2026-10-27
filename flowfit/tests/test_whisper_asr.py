"""Whisper local dùng chung (#68): tiến trình riêng, CPU int8, tiếng Việt, segments có timestamp."""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import whisper_asr

SAMPLE = Path(__file__).with_name('fixtures') / 'vi_speech.ogg'  # giọng TTS OmniVoice, câu bắt đầu sau 0,6 s


def model_cached() -> bool:
    try:
        return whisper_asr.pick_model()[1]
    except ImportError:
        return False


@pytest.mark.slow
@pytest.mark.skipif(not model_cached(), reason='chưa có faster-whisper hoặc model Whisper trong cache')
def test_vietnamese_sample_gives_text_with_increasing_timestamps():
    result, = whisper_asr.run([SAMPLE])
    segments = result['segments']
    assert segments and result['language'] == 'vi'
    text = ' '.join(s['text'] for s in segments).lower()
    assert 'chào' in text and 'váy' in text
    stamps = [t for s in segments for t in (s['start'], s['end'])]
    assert stamps == sorted(stamps) and segments[0]['start'] >= 0.3 and stamps[-1] <= 5.0
    assert 0.3 <= result['start'] < result['end'] <= 5.0


def test_whisper_failure_is_a_readable_error(monkeypatch):
    monkeypatch.setenv('FLOWFIT_ASR_MODEL', '/khong/co/model')
    monkeypatch.setenv('HF_HUB_OFFLINE', '1')
    with pytest.raises(RuntimeError, match='Whisper'):
        whisper_asr.run([SAMPLE])
