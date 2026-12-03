"""voice_unify (#6): module có trong flowfit, import được khi chưa cài OmniVoice / Whisper."""
import importlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_imports_without_omnivoice_and_reads_voice_clone_dir(monkeypatch, tmp_path):
    monkeypatch.syspath_prepend(str(ROOT))
    monkeypatch.setenv('VOICE_CLONE_DIR', str(tmp_path))
    module = importlib.reload(importlib.import_module('voice_unify'))
    assert Path(module.__file__).resolve() == ROOT / 'voice_unify.py'
    assert module.VOICE_CLONE_DIR == tmp_path
    assert callable(module.unify) and callable(module.speech_spans)
