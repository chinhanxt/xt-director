"""Khoá giọng giữa các cảnh: nhân bản giọng cảnh 1 (OmniVoice ở ~/Voice_Clone) cho thoại các cảnh sau.

Chỉ thay âm thanh trong đoạn đang nói của mỗi cảnh: tắt tiếng gốc (fade), lấp tiếng nền lấy từ phần không nói
của chính clip đó, rồi đặt giọng nhân bản có cùng độ dài để khẩu hình vẫn khớp đầu-cuối câu.

Chạy 2 bước tách tiến trình để không giữ hai mô hình cùng lúc:
  python3 voice_unify.py spans  CLIP...                → JSON đoạn nói + lời Whisper (CPU)
  OMNI_PY voice_unify.py clone  REF.wav REF_TEXT TEXT DURATION OUT.wav
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

SR = 48000
FADE = 0.04
VOICE_CLONE_DIR = Path(os.environ.get('VOICE_CLONE_DIR', str(Path.home() / 'Voice_Clone')))
OMNI_PY = os.environ.get('OMNI_PY', sys.executable)


def read_audio(path: Path, sr: int = SR) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vn', '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def write_wav(path: Path, audio: np.ndarray, sr: int = SR):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', str(path)],
                   input=audio.astype(np.float32).tobytes(), check=True)


def speech_spans(clips: list[Path]) -> list[dict]:
    from faster_whisper import WhisperModel
    model = WhisperModel(os.environ.get('VOICE_UNIFY_ASR', 'small'), device='cpu', compute_type='int8')
    out = []
    for clip in clips:
        segments, _ = model.transcribe(str(clip), language='vi', word_timestamps=True, vad_filter=True)
        words = [w for s in segments for w in (s.words or [])]
        if not words:
            out.append({'clip': str(clip), 'start': None, 'end': None, 'text': ''})
            continue
        out.append({'clip': str(clip), 'start': round(words[0].start, 3), 'end': round(words[-1].end, 3),
                    'text': ' '.join(w.word.strip() for w in words)})
    return out


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x)))) if x.size else 0.0


def room_tone(audio: np.ndarray, start: int, end: int, length: int) -> np.ndarray:
    """Loop the clip's own non-speech audio to fill `length` samples."""
    quiet = np.concatenate([audio[:max(0, start - int(0.1 * SR))], audio[min(len(audio), end + int(0.15 * SR)):]])
    if quiet.size < int(0.2 * SR):
        return np.zeros(length, dtype=np.float32)
    reps = int(np.ceil(length / quiet.size)) + 1
    return np.tile(quiet, reps)[:length]


def fade_window(length: int) -> np.ndarray:
    """1 outside, 0 inside with FADE ramps — multiplies the original track over the speech span."""
    ramp = max(1, int(FADE * SR))
    w = np.zeros(length, dtype=np.float32)
    r = min(ramp, length // 2)
    w[:r] = np.linspace(1, 0, r)
    w[length - r:] = np.linspace(0, 1, r)
    return w


def replace_span(audio: np.ndarray, start_s: float, end_s: float, voice: np.ndarray, target_rms: float) -> np.ndarray:
    """Return audio with [start, end) speech replaced by room tone + `voice` (already SR, mono)."""
    out = audio.copy()
    a, b = max(0, int(start_s * SR)), min(len(audio), int(end_s * SR))
    if b <= a:
        return out
    n = b - a
    window = fade_window(n)
    tone = room_tone(audio, a, b, n)
    out[a:b] = audio[a:b] * window + tone * (1 - window)
    v = voice[:n]
    if rms(v) > 0 and target_rms > 0:
        v = v * (target_rms / rms(v))
    out[a:a + v.size] += v
    peak = float(np.max(np.abs(out))) if out.size else 0
    return out / peak * 0.98 if peak > 0.98 else out


def clone(ref_wav: str, ref_text: str, text: str, duration: float, out_wav: str):
    from omnivoice import OmniVoice, OmniVoiceGenerationConfig
    import soundfile as sf
    import torch
    model = OmniVoice.from_pretrained(os.environ.get('OMNIVOICE_MODEL', 'k2-fsa/OmniVoice'),
                                      device_map='cuda' if torch.cuda.is_available() else 'cpu')
    prompt = model.create_voice_clone_prompt(ref_audio=ref_wav, ref_text=ref_text or None)
    audio = model.generate(text=text, language='vietnamese', voice_clone_prompt=prompt, duration=float(duration),
                           generation_config=OmniVoiceGenerationConfig(num_step=32, guidance_scale=2.0, denoise=True))
    sf.write(out_wav, audio[0], 24000)


def trim_silence(audio: np.ndarray, threshold: float = 0.02) -> np.ndarray:
    loud = np.flatnonzero(np.abs(audio) > threshold * max(1e-6, float(np.max(np.abs(audio)))))
    return audio[loud[0]:loud[-1] + 1] if loud.size else audio


def fit_length(audio: np.ndarray, samples: int) -> np.ndarray:
    """Trim edge silence, then time-stretch (pitch kept, ffmpeg atempo) so speech fills exactly `samples`."""
    voice = trim_silence(audio)
    if voice.size == 0 or samples <= 0:
        return voice
    tempo = min(2.0, max(0.5, voice.size / samples))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', f'atempo={tempo:.4f}',
                          '-f', 'f32le', '-'], input=voice.astype(np.float32).tobytes(), capture_output=True, check=True).stdout
    out = np.frombuffer(raw, dtype=np.float32)
    return np.pad(out, (0, max(0, samples - out.size)))[:samples]


def remux(clip: Path, audio: np.ndarray, dst: Path):
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / 'a.wav'
        write_wav(wav, audio)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(clip), '-i', str(wav), '-map', '0:v', '-map', '1:a',
                        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', str(dst)], check=True)


def saved_voices() -> list[str]:
    return sorted(p.stem for p in (VOICE_CLONE_DIR / 'saved_voices').glob('*.json'))


def unify(clips: list[Path], texts: list[str], out_dir: Path, voice: str | None = None, include_first: bool = True) -> list[Path]:
    """Re-voice every scene's speech with one voice so all scenes sound like the same person.

    voice = name of a saved voice in ~/Voice_Clone/saved_voices; None → clone scene 1's own voice.
    """
    import base64
    clips = [Path(c).resolve() for c in clips]
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    spans = json.loads(subprocess.run([sys.executable, __file__, 'spans', *map(str, clips)], capture_output=True,
                                      text=True, check=True).stdout)
    ref_wav = out_dir / 'voice_ref.wav'
    if voice:
        meta = json.loads((VOICE_CLONE_DIR / 'saved_voices' / f'{voice}.json').read_text())
        ref_wav.write_bytes(base64.b64decode(meta['audio_b64']))
        ref_text = meta.get('ref_text', '')
    else:
        ref = spans[0]
        if ref['start'] is None:
            return clips
        first = read_audio(clips[0])
        write_wav(ref_wav, first[int(ref['start'] * SR):int(ref['end'] * SR)])
        ref_text = texts[0] if texts and texts[0] and abs(len(texts[0].split()) - len(ref['text'].split())) <= 2 else ref['text']
    result = []
    for i, (clip, span) in enumerate(zip(clips, spans)):
        if (i == 0 and not include_first and not voice) or span['start'] is None:
            result.append(clip)
            continue
        text = (texts[i] if i < len(texts) and texts[i] else span['text']).strip()
        duration = span['end'] - span['start']
        voice_wav = out_dir / f'voice_{i + 1}.wav'
        subprocess.run([OMNI_PY, __file__, 'clone', str(ref_wav), ref_text, text, f'{duration:.3f}', str(voice_wav)],
                       check=True, cwd=str(VOICE_CLONE_DIR), capture_output=True)
        original = read_audio(clip)
        target = rms(original[int(span['start'] * SR):int(span['end'] * SR)])
        dst = out_dir / f'{clip.stem}_voice{clip.suffix}'
        spoken = fit_length(read_audio(voice_wav), int((span['end'] - span['start']) * SR))
        remux(clip, replace_span(original, span['start'], span['end'], spoken, target), dst)
        result.append(dst)
    (out_dir / 'voice_unify.json').write_text(json.dumps({'voice': voice or 'scene1', 'spans': spans, 'ref_text': ref_text},
                                                         ensure_ascii=False, indent=2))
    return result


if __name__ == '__main__':
    if sys.argv[1] == 'spans':
        print(json.dumps(speech_spans([Path(p) for p in sys.argv[2:]]), ensure_ascii=False))
    elif sys.argv[1] == 'clone':
        clone(*sys.argv[2:6], sys.argv[6])
