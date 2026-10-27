import copy
import hashlib
import io
import json
import os
import sys
from pathlib import Path
from types import ModuleType

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import reference_captions as captions

VTT = b'''WEBVTT
Kind: captions
Language: vi

00:00:00.200 --> 00:00:01.000 align:start position:0%
Xin <00:00:00.300><c>ch\xc3\xa0o</c>

00:00:00.900 --> 00:00:02.000
Xin ch\xc3\xa0o m\xe1\xbb\x8di ng\xc6\xb0\xe1\xbb\x9di

identifier-3
00:00:03.000 --> 00:00:04.000
<v Speaker>V\xc3\xa1y c\xe1\xbb\x95 y\xe1\xba\xbfm &amp; co gi\xc3\xa3n</v>

'''


def receipt(root, raw=VTT, **changes):
    (root / captions.CAPTION_FILE).write_bytes(raw)
    source = 'a' * 64
    info = {'version': 1, 'file': captions.CAPTION_FILE, 'source_sha256': source,
            'sha256': hashlib.sha256(raw).hexdigest(), 'language': 'vi', 'automatic': False, **changes}
    (root / captions.RECEIPT_FILE).write_text(json.dumps(info))
    return source


def test_actual_vtt_retains_vietnamese_and_deduplicates_rolling_cues():
    result = captions.parse_vtt(VTT, 5)
    assert result == [{'start': .2, 'end': 2, 'text': 'Xin chào mọi người'},
                      {'start': 3, 'end': 4, 'text': 'Váy cổ yếm & co giãn'}]


def test_window_clips_native_timestamps_without_rebasing_or_guessing(tmp_path):
    source = receipt(tmp_path)
    result = captions.load(tmp_path, source, 5, start=1, end=3.5)
    assert result['source'] == 'native-captions' and result['language'] == 'vi'
    assert result['segments'] == [{'start': 1, 'end': 2, 'text': 'Xin chào mọi người'},
                                  {'start': 3, 'end': 3.5, 'text': 'Váy cổ yếm & co giãn'}]
    assert result['provenance']['window'] == {'start': 1, 'end': 3.5}
    assert result['provenance']['caption_sha256'] == hashlib.sha256(VTT).hexdigest()
    captions.verify_provenance(result, source, {'start': 1, 'end': 3.5})


def test_repeated_dialogue_after_gap_is_kept_and_unrelated_overlap_is_not_merged():
    raw = b'''WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n\n00:00.500 --> 00:01.500\nProduct detail\n\n00:02.000 --> 00:03.000\nHello\n'''
    assert [s['text'] for s in captions.parse_vtt(raw, 4)] == ['Hello', 'Product detail', 'Hello']


def test_duplicate_overlapping_cue_merges_span_but_adjacent_repetition_remains():
    raw = b'''WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n\n00:00.500 --> 00:01.500\nHello\n\n00:01.500 --> 00:02.000\nHello\n'''
    assert captions.parse_vtt(raw, 3) == [{'start': 0, 'end': 1.5, 'text': 'Hello'},
                                         {'start': 1.5, 'end': 2, 'text': 'Hello'}]


def test_notes_styles_bom_crlf_and_non_word_caption_are_supported():
    raw = ('\ufeffWEBVTT\r\n\r\nNOTE not dialogue\r\nhttp://example.org\r\n\r\n'
           'STYLE\r\n::cue {color:white}\r\n\r\n00:00.000 --> 00:01.000\r\n<i>[nhạc]</i>\r\n').encode()
    assert captions.parse_vtt(raw, 3) == [{'start': 0, 'end': 1, 'text': '[nhạc]'}]


@pytest.mark.parametrize('raw', [b'<html>login needed</html>', b'WEBVTT\n00:00.000 --> 00:01.000\nMissing separator',
    b'WEBVTT\n\n0:1 --> 2:3\nbad', b'WEBVTT\n\n00:00.000 --> 00:00.000\nzero',
    b'WEBVTT\n\n00:00.000 --> 00:20.000\nbeyond', b'WEBVTT\n\n00:00.000 --> 00:01.000\n<script>evil</script>',
    b'WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:900000\n\n',
    b'{"events":[{"tStartMs":0,"segs":[{"utf8":"Fake"}]}]}', b'WEBVTT\n\nUnknown block',
    b'WEBVTT\n\n00:00.000 --> 00:01.000\n\xff', b'WEBVTT\x00\n\n'])
def test_malformed_unsupported_or_html_never_becomes_transcript(raw):
    with pytest.raises((ValueError, UnicodeError)):
        captions.parse_vtt(raw, 5)


@pytest.mark.parametrize('duration,start,end', [(float('nan'), 0, None), (5, -1, 3), (5, 4, 3),
    (5, 0, 6), (181, 0, 180), (5, 0, float('inf'))])
def test_timestamp_window_validation(duration, start, end):
    with pytest.raises(ValueError):
        captions.parse_vtt(VTT, duration, start, end)


def test_cue_order_is_validated():
    raw = b'''WEBVTT\n\n00:02.000 --> 00:03.000\nSecond\n\n00:00.000 --> 00:01.000\nFirst\n'''
    with pytest.raises(ValueError, match='thứ tự'):
        captions.parse_vtt(raw, 5)


def test_read_limit_regular_files_and_symlink_paths(tmp_path, monkeypatch):
    source = receipt(tmp_path)
    monkeypatch.setattr(captions, 'MAX_BYTES', 100)
    with pytest.raises(ValueError, match='2 MB'):
        captions.load(tmp_path, source, 5)
    monkeypatch.setattr(captions, 'MAX_BYTES', 2 * 1024 * 1024)
    outside = tmp_path.parent / 'outside-vtt'
    outside.write_bytes(VTT)
    (tmp_path / captions.CAPTION_FILE).unlink()
    (tmp_path / captions.CAPTION_FILE).symlink_to(outside)
    with pytest.raises(ValueError, match='symlink'):
        captions.load(tmp_path, source, 5)
    with pytest.raises(ValueError):
        captions.bounded_read(outside, tmp_path)


@pytest.mark.parametrize('changes', [{'source_sha256': 'b' * 64}, {'sha256': 'b' * 64}, {'file': '../outside.vtt'},
    {'language': '../vi'}, {'automatic': 'true'}, {'version': 2}])
def test_caption_receipt_is_bound_to_unchanged_video_and_sidecar(tmp_path, changes):
    source = receipt(tmp_path, **changes)
    with pytest.raises(ValueError):
        captions.load(tmp_path, source, 5)


def test_no_receipt_or_empty_window_falls_back_without_inventing_words(tmp_path):
    assert captions.load(tmp_path, 'a' * 64, 5) is None
    source = receipt(tmp_path)
    assert captions.load(tmp_path, source, 5, start=4.1, end=5) is None


def test_provenance_rejects_different_window_and_source(tmp_path):
    source = receipt(tmp_path)
    transcript = captions.load(tmp_path, source, 5)
    for key, value in [('source_sha256', 'b' * 64), ('caption_sha256', 'bad'), ('window', {'start': 1, 'end': 5})]:
        bad = copy.deepcopy(transcript)
        bad['provenance'][key] = value
        with pytest.raises(ValueError):
            captions.verify_provenance(bad, source, {'start': 0, 'end': 5})


def track(lang, url='https://public.example/subtitle.vtt'):
    return {lang: [{'url': url, 'ext': 'vtt'}]}


def test_track_selection_is_one_vi_then_en_with_manual_before_auto():
    normal = {**track('en'), **track('vi-VN'), 'vi': [{'url': 'file:///secret', 'ext': 'vtt'}]}
    chosen = captions.choose_track(normal, track('vi'))
    assert chosen[0] == 'vi' and chosen[2] is True
    assert captions.choose_track({**track('en'), **track('vi')}, track('vi'))[2] is False
    assert captions.choose_track(track('fr'), track('en-US'))[0] == 'en-US'
    assert captions.choose_track({'vi': [{'data': 'Fake metadata', 'ext': 'vtt'}]}, {}) is None
    assert captions.choose_track({'vi': [{'url': 'https://x/s.json', 'ext': 'json3'}]}, {}) is None
    assert captions.choose_track(track('vi', 'http://user:secret@x/s.vtt'), {}) is None


@pytest.fixture
def fake_network(monkeypatch):
    module = ModuleType('yt_dlp.networking')
    class Request:
        def __init__(self, url, headers=None): self.url, self.headers = url, headers
    module.Request = Request
    monkeypatch.setitem(sys.modules, 'yt_dlp.networking', module)
    return Request


class Response(io.BytesIO):
    def __init__(self, body, headers=None):
        super().__init__(body)
        self.headers = headers or {'Content-Type': 'text/vtt; charset=utf-8'}


class Downloader:
    def __init__(self, response): self.response, self.calls, self.warnings = response, [], []
    def urlopen(self, request): self.calls.append(request); return self.response
    def report_warning(self, warning): self.warnings.append(warning)


def test_downloader_fetches_exactly_one_real_sidecar_through_existing_urlopen(tmp_path, fake_network):
    target = tmp_path / 'source.mp4'
    target.write_bytes(b'video')
    downloader = Downloader(Response(VTT))
    finalize = captions.install(downloader, target)
    selected = downloader.process_subtitles('video-id', {**track('vi'), **track('en')}, track('vi'))
    assert list(selected) == ['vi']
    assert downloader._write_subtitles({'duration': 5, 'requested_subtitles': selected}, str(target)) == []
    finalize()
    assert len(downloader.calls) == 1 and downloader.calls[0].url.startswith('https:')
    result = captions.load(tmp_path, hashlib.sha256(b'video').hexdigest(), 5)
    assert result['source'] == 'native-captions' and result['provenance']['automatic'] is False
    assert not downloader.warnings


@pytest.mark.parametrize('headers,raw', [({'Content-Type': 'text/html'}, b'<html>Sign in</html>'),
    ({'Content-Length': str(captions.MAX_BYTES + 1)}, VTT),
    ({'Content-Type': 'text/vtt'}, b'bad'), ({'Content-Type': 'text/vtt'}, b'x' * (captions.MAX_BYTES + 1))])
def test_failed_sidecar_does_not_fail_video_and_writes_no_success_receipt(tmp_path, fake_network, headers, raw):
    target = tmp_path / 'source.mp4'
    target.write_bytes(b'video')
    downloader = Downloader(Response(raw, headers))
    finalize = captions.install(downloader, target)
    downloader.process_subtitles('video-id', track('vi'), {})
    downloader._write_subtitles({'duration': 5}, str(target))
    finalize()
    assert downloader.warnings
    assert not (tmp_path / captions.RECEIPT_FILE).exists()
    assert target.read_bytes() == b'video'
