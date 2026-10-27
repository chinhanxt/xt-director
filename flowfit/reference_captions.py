"""One bounded native WebVTT track, transported through the reference URL guard."""
import hashlib
import html
import json
import math
import os
import re
import stat
from pathlib import Path
from urllib.parse import urlsplit

MAX_BYTES = 2 * 1024 * 1024
CAPTION_FILE = 'native-captions.vtt'
RECEIPT_FILE = 'native-captions.json'
STAMP = r'(?:[0-9]{2,}:)?[0-5][0-9]:[0-5][0-9]\.[0-9]{3}'
TIMING = re.compile(rf'^({STAMP})[ \t]+-->[ \t]+({STAMP})(?:[ \t]+[^<>\r\n]*)?$')
TAGS = re.compile(rf'<(?:/?(?:c(?:\.[\w-]+)*|b|i|u|ruby|rt|v(?: [^<>]*)?|lang(?: [\w-]+)?)|{STAMP})>')


def sha(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def bounded_read(path: Path, root: Path):
    path, original_root = Path(path).absolute(), Path(root)
    if original_root.is_symlink():
        raise ValueError('Reference job không được là symlink')
    root = original_root.resolve()
    if path.is_symlink() or not path.resolve().is_relative_to(root):
        raise ValueError('Phụ đề phải nằm trong reference job, không dùng symlink')
    parent = path.parent
    while parent != root:
        if parent.is_symlink() or parent == parent.parent:
            raise ValueError('Phụ đề không được nằm trong symlink')
        parent = parent.parent
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, 'rb') as stream:
        meta = os.fstat(stream.fileno())
        if not stat.S_ISREG(meta.st_mode) or not 0 < meta.st_size <= MAX_BYTES:
            raise ValueError('Phụ đề cần file thường, tối đa 2 MB')
        raw = stream.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError('Phụ đề tối đa 2 MB')
    return raw


def seconds(stamp):
    result = 0.0
    for part in stamp.split(':'):
        result = result * 60 + float(part)
    return result


def clean_text(lines):
    text = ' '.join(lines)
    text = TAGS.sub('', text)
    if '<' in text or '>' in text:
        raise ValueError('Phụ đề chứa HTML/tag không hỗ trợ')
    text = re.sub(r'\s+', ' ', html.unescape(text)).strip()
    if len(text) > 2000 or any(ord(c) < 32 for c in text):
        raise ValueError('Nội dung cue phụ đề không hợp lệ')
    return text


def parse_vtt(raw: bytes, duration: float, start=0, end=None):
    end = duration if end is None else end
    if (not all(isinstance(n, (int, float)) and math.isfinite(n) for n in (duration, start, end))
            or not 0 <= start < end <= duration <= 180 or not 0 < len(raw) <= MAX_BYTES):
        raise ValueError('Khoảng/phụ đề video mẫu không hợp lệ')
    text = raw.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
    if '\x00' in text or re.search(r'(?im)^X-TIMESTAMP-MAP', text):
        raise ValueError('Phụ đề chứa offset hoặc dữ liệu không hỗ trợ')
    blocks = re.split(r'\n[ \t]*\n', text.strip())
    if not blocks or '-->' in blocks[0] or not re.fullmatch(r'WEBVTT(?:[ \t][^\n]*)?', blocks[0].split('\n')[0]):
        raise ValueError('Phụ đề phải là WebVTT thật')
    segments = []
    cue_count = 0
    for block in blocks[1:]:
        lines = block.split('\n')
        if lines[0] in ('STYLE', 'REGION') or re.match(r'^NOTE(?:\s|$)', lines[0]):
            continue
        index = 0 if '-->' in lines[0] else 1
        if len(lines) <= index + 1 or not (match := TIMING.fullmatch(lines[index])):
            raise ValueError('Cue phụ đề sai timecode hoặc thiếu nội dung')
        a, b = seconds(match[1]), seconds(match[2])
        if not 0 <= a < b <= duration + .05:
            raise ValueError('Cue phụ đề vượt thời lượng video')
        cue_count += 1
        if cue_count > 4096:
            raise ValueError('Quá nhiều cue phụ đề')
        value = clean_text(lines[index + 1:])
        if not value:
            continue
        if segments and a < segments[-1]['start']:
            raise ValueError('Cue phụ đề không theo thứ tự thời gian')
        current = {'start': a, 'end': min(b, duration), 'text': value}
        if segments and a < segments[-1]['end']:
            previous = segments[-1]
            old, new = previous['text'].split(), value.split()
            overlap = next((n for n in range(min(len(old), len(new)), 0, -1) if old[-n:] == new[:n]), 0)
            if overlap and len(' '.join(old + new[overlap:])) <= 2000:
                previous.update(end=max(previous['end'], current['end']), text=' '.join(old + new[overlap:]))
                continue
        segments.append(current)
    return [{**segment, 'start': max(start, segment['start']), 'end': min(end, segment['end'])}
            for segment in segments if segment['start'] < end and segment['end'] > start]


def choose_track(normal, automatic):
    tracks = []
    for is_auto, available in ((False, normal or {}), (True, automatic or {})):
        for language, formats in available.items():
            if not re.fullmatch(r'(?:vi|en)(?:-[A-Za-z0-9]+)*', language):
                continue
            rank = (0 if language == 'vi' else 1 if language.startswith('vi-') else
                    2 if language == 'en' else 3, is_auto)
            for item in formats or []:
                url = item.get('url', '')
                parsed = urlsplit(url)
                if (item.get('ext') == 'vtt' and parsed.scheme in ('http', 'https') and parsed.hostname
                        and parsed.username is None and parsed.password is None and not parsed.fragment):
                    tracks.append((rank, language, item, is_auto))
    if not tracks:
        return None
    _, language, entry, is_auto = min(tracks, key=lambda item: item[0])
    return language, entry, is_auto


def install(downloader, target: Path):
    """Called only in the existing proxy/socket guarded yt-dlp child; returns finalize()."""
    from yt_dlp.networking import Request
    target = Path(target)
    sidecar = target.parent / CAPTION_FILE
    selected = None
    saved = None

    def select(_video_id, normal, automatic):
        nonlocal selected
        selected = choose_track(normal, automatic)
        return {selected[0]: selected[1]} if selected else None

    def write(info, _filename):
        nonlocal saved
        if not selected:
            return []
        language, entry, is_auto = selected
        temporary = sidecar.with_suffix('.vtt.part')
        try:
            headers = entry.get('http_headers') or info.get('http_headers') or {}
            with downloader.urlopen(Request(entry['url'], headers=headers)) as response:
                mime = response.headers.get('Content-Type', '').lower()
                length = response.headers.get('Content-Length')
                if ('html' in mime or length and (not length.isdigit() or int(length) > MAX_BYTES)):
                    raise ValueError('Phụ đề tải về không hợp lệ hoặc lớn hơn 2 MB')
                raw = response.read(MAX_BYTES + 1)
                if not 0 < len(raw) <= MAX_BYTES:
                    raise ValueError('Phụ đề tối đa 2 MB')
            parse_vtt(raw, info['duration'])
            with temporary.open('xb') as stream:
                stream.write(raw)
            temporary.replace(sidecar)
            saved = {'version': 1, 'file': CAPTION_FILE, 'sha256': sha(sidecar),
                     'language': language, 'automatic': is_auto}
        except Exception as exc:
            # Native captions are optional; a failed sidecar must never discard a valid video.
            downloader.report_warning('Không đọc được phụ đề có sẵn; dùng ASR local: ' + type(exc).__name__)
            temporary.unlink(missing_ok=True)
            saved = None
        return []

    downloader.process_subtitles = select
    downloader._write_subtitles = write

    def finalize():
        if saved:
            receipt = {**saved, 'source_sha256': sha(target)}
            path = target.parent / RECEIPT_FILE
            temporary = path.with_suffix('.tmp')
            with temporary.open('x') as stream:
                json.dump(receipt, stream, ensure_ascii=False, allow_nan=False)
            temporary.replace(path)
    return finalize


def load(root: Path, source_sha256: str, duration: float, start=0, end=None):
    root = Path(root)
    receipt_path = root / RECEIPT_FILE
    if not receipt_path.exists() and not receipt_path.is_symlink():
        return None
    receipt = json.loads(bounded_read(receipt_path, root))
    if (receipt.get('version') != 1 or receipt.get('file') != CAPTION_FILE
            or receipt.get('source_sha256') != source_sha256
            or not re.fullmatch(r'[a-f0-9]{64}', source_sha256)
            or not re.fullmatch(r'(?:vi|en)(?:-[A-Za-z0-9]+)*', receipt.get('language', ''))
            or type(receipt.get('automatic')) is not bool):
        raise ValueError('Provenance phụ đề không khớp video mẫu')
    raw = bounded_read(root / CAPTION_FILE, root)
    caption_sha = hashlib.sha256(raw).hexdigest()
    if caption_sha != receipt.get('sha256'):
        raise ValueError('Phụ đề đã thay đổi sau tải')
    segments = parse_vtt(raw, duration, start, end)
    if not segments:
        return None
    return {'source': 'native-captions', 'language': receipt['language'], 'segments': segments,
            'provenance': {'source_sha256': source_sha256, 'caption_sha256': caption_sha,
                           'format': 'vtt', 'automatic': receipt['automatic'],
                           'window': {'start': start, 'end': duration if end is None else end}}}


def verify_provenance(transcript, source_sha256, window):
    """The analysis manifest freezes caption text plus its original source/window hashes."""
    if transcript.get('source') != 'native-captions':
        return
    proof = transcript.get('provenance', {})
    if (proof.get('source_sha256') != source_sha256 or proof.get('window') != window
            or not re.fullmatch(r'[a-f0-9]{64}', str(proof.get('caption_sha256', '')))
            or proof.get('format') != 'vtt' or type(proof.get('automatic')) is not bool
            or not re.fullmatch(r'(?:vi|en)(?:-[A-Za-z0-9]+)*', str(transcript.get('language', '')))):
        raise ValueError('Provenance transcript không khớp video hoặc khoảng đã chọn')
