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
    """Chép lời trong tiến trình hiện tại (nặng: gọi qua run() từ server). GPU trước (RTX: 2 clip 10 s ~10 s thay vì
    ~95 s trên CPU); không có GPU / thiếu cuBLAS, cuDNN thì chạy CPU như cũ."""
    device = os.environ.get('FLOWFIT_ASR_DEVICE', 'cuda')
    if device == 'cuda':
        try:
            return transcribe_on(paths, 'cuda', 'float16')
        except Exception as exc:  # noqa: BLE001
            print(f'Whisper GPU lỗi, chạy CPU: {exc}', file=sys.stderr)
    return transcribe_on(paths, 'cpu', 'int8')


def cpu_threads() -> int:
    """#153: số luồng CPU cho Whisper (CTranslate2 / OpenMP). Mặc định ≤ 4 (một nửa số lõi): máy 8 lõi đo được
    tiến trình Whisper chạy 16 luồng, 235 % CPU dù đang dùng GPU — cả máy giật. Ghi đè: FLOWFIT_ASR_THREADS."""
    try:
        n = int(os.environ.get('FLOWFIT_ASR_THREADS') or 0)
    except ValueError:
        n = 0
    return n if n > 0 else max(1, min(4, (os.cpu_count() or 2) // 2))


def low_priority():  # tiến trình con: nhường CPU cho app / xem trước (nice 10)
    try:
        os.nice(10)
    except OSError:
        pass


def transcribe_on(paths: list[Path], device: str, compute_type: str) -> list[dict]:
    from faster_whisper import WhisperModel
    name, _cached = pick_model()
    model = WhisperModel(name, device=device, compute_type=compute_type, cpu_threads=cpu_threads())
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


def cuda_env() -> dict:
    """cuBLAS / cuDNN cài bằng pip (requirements-gpu.txt) nằm trong site-packages: đưa vào LD_LIBRARY_PATH cho tiến trình con."""
    env = dict(os.environ)
    try:
        import nvidia.cublas
        import nvidia.cudnn
    except ImportError:
        return env
    libs = [str(Path(list(m.__path__)[0]) / 'lib') for m in (nvidia.cublas, nvidia.cudnn)]
    env['LD_LIBRARY_PATH'] = ':'.join(libs + [x for x in [env.get('LD_LIBRARY_PATH')] if x])
    return env


def run(paths: list[Path], timeout: float = 900) -> list[dict]:
    """transcribe() trong tiến trình riêng (nice 10, luồng CPU giới hạn — #153); lỗi thành RuntimeError đọc được (dòng cuối stderr)."""
    env = cuda_env()
    env['OMP_NUM_THREADS'] = str(cpu_threads())
    try:
        r = subprocess.run([sys.executable, __file__, *map(str, paths)], capture_output=True, text=True, timeout=timeout,
                           env=env, preexec_fn=low_priority if os.name == 'posix' else None)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f'Whisper chạy quá {timeout:.0f}s') from exc
    if r.returncode:
        lines = r.stderr.strip().splitlines() or ['không rõ lỗi']
        raise RuntimeError(f'Whisper lỗi: {lines[-1][-300:]}')
    return json.loads(r.stdout)


if __name__ == '__main__':
    print(json.dumps(transcribe([Path(p) for p in sys.argv[1:]]), ensure_ascii=False))
