"""Evidence contracts and immutable reference-video snapshots."""
import json
import math
import re
import shutil
import sys
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field
from post_plan import digest, read_json, write_json

FORMATS = 'mov,matroska,webm,avi,mpegts,mpeg,ogg'
SOURCE = {'url': 'https://github.com/bradautomates/claude-video',
          'commit': '03ceb42f7fa2c4439aca01752118044baabffb8f', 'license': 'MIT',
          'adaptation': 'Bounded uniform/scene evidence with exact timestamps; no cloud upload or dedup'}


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)


class Style(Strict):
    hook: str = Field(min_length=1, max_length=1000)
    pacing: str = Field(min_length=1, max_length=1000)
    camera: str = Field(min_length=1, max_length=1000)
    type: str = Field(min_length=1, max_length=1000)
    sound: str = Field(min_length=1, max_length=1000)


class Observation(Strict):
    time: float = Field(ge=0)
    frame: str = Field(pattern=r'^frames/[0-9]{3}\.jpg$')
    finding: str = Field(min_length=1, max_length=1500)


class CreativeAnalysis(Strict):
    style: Style
    observations: list[Observation] = Field(min_length=1, max_length=60)
    unknowns: list[str] = Field(default_factory=list, max_length=20)


def validate_analysis(analysis, root):
    if analysis.get('version') != 1 or not re.fullmatch(r'[a-f0-9]{12}', analysis['source']['id']):
        raise ValueError('Reference analysis không đúng phiên bản/ID')
    if not re.fullmatch(r'[a-f0-9]{64}', analysis['source']['sha256']):
        raise ValueError('Reference thiếu source hash')
    duration = analysis['source']['duration']
    start, end = analysis['window']['start'], analysis['window']['end']
    if not all(isinstance(n, (float, int)) and math.isfinite(n) for n in [duration, start, end]):
        raise ValueError('Timecode không hợp lệ')
    if not 0 <= start < end <= duration <= 180:
        raise ValueError('Khoảng reference vượt thời lượng')
    frames = analysis['frames']
    if not 1 <= len(frames) <= 60:
        raise ValueError('Reference cần 1–60 frame bằng chứng')
    by_name = {}
    for frame in frames:
        name, stamp = frame['file'], frame['time']
        if not re.fullmatch(r'frames/[0-9]{3}\.jpg', name) or name in by_name:
            raise ValueError('Tên frame reference không hợp lệ hoặc trùng')
        path = root / name
        if (not isinstance(stamp, (float, int)) or not math.isfinite(stamp) or not start <= stamp < end
                or path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(root.resolve())
                or digest(path) != frame['sha256']):
            raise ValueError('Frame reference bị thay đổi hoặc timecode ngoài khoảng')
        by_name[name] = frame
    decision = CreativeAnalysis.model_validate({k: analysis[k] for k in ('style', 'observations', 'unknowns')})
    for item in decision.observations:
        if item.frame not in by_name or abs(item.time - by_name[item.frame]['time']) > .025:
            raise ValueError('Phân tích phải viện dẫn đúng frame và timestamp đã trích')
    transcript = analysis['transcript']
    if transcript['source'] not in ('native-captions', 'local-asr', 'none', 'unavailable'):
        raise ValueError('Transcript không rõ nguồn')
    from reference_captions import verify_provenance
    verify_provenance(transcript, analysis['source']['sha256'], analysis['window'])
    for segment in transcript['segments']:
        a, b = segment['start'], segment['end']
        if not all(math.isfinite(n) for n in (a, b)) or not start <= a < b <= end or len(segment['text']) > 2000:
            raise ValueError('Transcript vượt khoảng reference')
    return analysis


def write_manifest(root, analysis):
    validate_analysis(analysis, root)
    files = ['analysis.json', *(frame['file'] for frame in analysis['frames'])]
    manifest = {'version': 1, 'source_sha256': analysis['source']['sha256'],
                'files': {name: digest(root / name) for name in files}}
    write_json(root / 'manifest.json', manifest)
    return manifest


def copy_snapshot(source: Path, target: Path):
    """source is a verified reference folder; target is a new batch/post job root."""
    source, target = Path(source), Path(target)
    if source.is_symlink() or not source.is_dir():
        raise ValueError('Không tìm thấy snapshot video mẫu')
    if any((source / name).is_symlink() or not (source / name).is_file()
           for name in ('manifest.json', 'analysis.json')):
        raise ValueError('Snapshot video mẫu không được dùng symlink')
    manifest = read_json(source / 'manifest.json')
    analysis = validate_analysis(read_json(source / 'analysis.json'), source)
    expected = {'analysis.json', *(frame['file'] for frame in analysis['frames'])}
    if (manifest.get('version') != 1 or manifest.get('source_sha256') != analysis['source']['sha256']
            or set(manifest['files']) != expected):
        raise ValueError('Manifest video mẫu không khớp analysis')
    for name, value in manifest['files'].items():
        path = source / name
        if path.is_symlink() or not path.is_file() or digest(path) != value:
            raise ValueError('Snapshot video mẫu đã thay đổi')
    destination = target / 'reference-video'
    if destination.is_symlink():
        raise ValueError('Snapshot không được là symlink')
    if destination.exists():
        if (read_json(destination / 'manifest.json') != manifest
                or digest(destination / 'analysis.json') != manifest['files']['analysis.json']):
            raise ValueError('Không ghi đè video mẫu đã đóng băng')
        validate_analysis(read_json(destination / 'analysis.json'), destination)
        return analysis
    destination.mkdir(parents=True)
    try:
        for name in ['manifest.json', *manifest['files']]:
            path = destination / name
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / name, path)
        validate_analysis(read_json(destination / 'analysis.json'), destination)
        if read_json(destination / 'manifest.json') != manifest:
            raise ValueError('Snapshot video mẫu không toàn vẹn')
    except BaseException:
        shutil.rmtree(destination)
        raise
    return analysis


def transcribe(root):
    from post_tools import transcribe as existing_transcribe
    transcript = existing_transcribe(root, language=None)
    item = transcript[0] if transcript else {'language': 'vi', 'segments': []}
    write_json(root / 'speech.json', {'source': 'local-asr', 'language': item['language'],
                                    'segments': [{k: s[k] for k in ('start', 'end', 'text')}
                                                 for s in item['segments']]})


if __name__ == '__main__':
    transcribe(Path(sys.argv[1]))
