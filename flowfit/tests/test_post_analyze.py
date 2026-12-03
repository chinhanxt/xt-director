"""Phân tích bản dựng (#79): khoảng lặng auto-editor, chữ Whisper, caption.from_words, clip.cut_ranges."""
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import post_analyze  # noqa: E402
import whisper_asr  # noqa: E402
from test_post_edit import api, clip, new_edit, server  # noqa: E402,F401
from test_whisper_asr import SAMPLE, model_cached  # noqa: E402


def speech_gap_speech(path: Path):
    """Tiếng 1,5 s + im 1 s + tiếng 1,5 s, kèm hình chuyển động (không đứng hình)."""
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=180x320:r=24:d=4',
                    '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=48000:duration=1.5',
                    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=1.0',
                    '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=48000:duration=1.5',
                    '-filter_complex', '[1][2][3]concat=n=3:v=0:a=1[a]', '-map', '0:v', '-map', '[a]',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)], check=True)


def w(text: str, t0: float, t1: float) -> dict:
    return {'w': text, 't0': t0, 't1': t1}


def say(sentence: str, start: float = 0.0, step: float = 0.3) -> list[dict]:
    return [w(s, round(start + i * step, 3), round(start + i * step + 0.25, 3)) for i, s in enumerate(sentence.split())]


def wait_analysis(client, edit_id: str, timeout: float = 120) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        r = client.get(f'/api/post/edits/{edit_id}/analysis')
        if r.status_code == 200:
            return r.json()
        time.sleep(0.2)
    raise AssertionError('phân tích không xong')


def test_silence_cut_matches_the_silent_second_and_skips_speech(api, tmp_path, monkeypatch):
    client, _ = api
    src = tmp_path / 'gap.mp4'
    speech_gap_speech(src)
    calls = []
    monkeypatch.setattr(whisper_asr, 'run', lambda paths: calls.append(paths) or [
        {'words': [w('xin', 0.2, 0.6), w('chào', 0.7, 1.45), w('♪', 1.8, 2.2), w('cảm', 2.6, 3.0), w('ơn', 3.1, 3.4)],
         'segments': [{'start': 0.2, 'end': 1.45, 'text': 'xin chào'}]} for _ in paths])
    edit_id = new_edit(client)
    assert client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': [{'op': 'clip.add', 'src': str(src)}]}).is_success
    r = client.post(f'/api/post/edits/{edit_id}/analyze')
    assert r.status_code == 200, r.text
    result = wait_analysis(client, edit_id)
    c, = result['clips']
    silence = [x for x in c['cuts'] if x['kind'] == 'silence']
    assert len(silence) == 1 and not [x for x in c['cuts'] if x['kind'] == 'still']
    cut = silence[0]
    assert 1.5 <= cut['t0'] <= 1.65 and 2.35 <= cut['t1'] <= 2.5  # đúng khoảng im ±0,15 s, không chạm vùng có tiếng
    assert [x['w'] for x in c['words']] == ['xin', 'chào', 'cảm', 'ơn']  # token nhạc bị bỏ
    assert c['index'] == 0 and c['src'] == str(src) and c['hash'] and c['segments']

    client.post(f'/api/post/edits/{edit_id}/analyze')  # clip chưa đổi: không chép lời lại
    time.sleep(1.0)
    assert len(calls) == 1 and wait_analysis(client, edit_id) == result


def test_cut_keeps_clear_of_whisper_words():
    cuts = [{'t0': 1.5, 't1': 2.5, 'kind': 'silence'}]
    assert post_analyze.guard(cuts, [w('à', 1.4, 1.6)]) == [{'t0': 1.65, 't1': 2.5, 'kind': 'silence'}]
    assert post_analyze.guard(cuts, [w('à', 1.4, 1.8), w('ừ', 2.0, 2.3)]) == []  # còn ngắn hơn 0,4 s
    words = post_analyze.clean_words([w('chào', 0.2, 0.5), w('cảm ơn các bạn đã xem', 1.8, 2.2)], cuts)
    assert words == [w('chào', 0.2, 0.5)]  # chữ bịa trong khoảng lặng bị bỏ


@pytest.mark.slow
@pytest.mark.skipif(not model_cached(), reason='chưa có faster-whisper hoặc model Whisper trong cache')
def test_vietnamese_sample_gives_words_with_increasing_stamps_inside_clip():
    found, = post_analyze.analyze([SAMPLE])
    words = found['words']
    assert words and all(x['w'].strip() for x in words)
    stamps = [t for x in words for t in (x['t0'], x['t1'])]
    assert stamps == sorted(stamps) and stamps[0] >= 0 and stamps[-1] <= 5.0


def test_from_words_keeps_compounds_and_never_ends_on_function_word():
    words = say('mọi người ơi cái váy lụa này mặc đi làm rất là đẹp và chất liệu mát lắm nè '
                'thêm vào giỏ hàng của mình liền đi nha')
    for style, hi in (('K01', 6), ('K02', 5), ('K04', 10), ('', 7)):
        caps = post_analyze.captions(words, style)
        assert ' '.join(c['text'].replace('\n', ' ') for c in caps) == ' '.join(x['w'] for x in words)
        for c in caps:
            assert len(c['words']) <= hi, (style, c['text'])
            last = c['words'][-1]['w']
            assert last not in post_analyze.FUNCTION, (style, c['text'])
            for line in c['text'].split('\n'):
                assert line.split()[-1] not in post_analyze.FUNCTION, (style, line)
                assert line.split()[0] not in post_analyze.PARTICLES, (style, line)
        joined = [c['text'].replace('\n', '|') for c in caps]
        for compound in ('mọi người', 'váy lụa', 'đi làm', 'chất liệu', 'giỏ hàng', 'rất là'):
            assert any(compound in t for t in joined), (style, compound, joined)
        assert all(c['t0'] < c['t1'] for c in caps)
        assert all(a['t1'] <= b['t0'] for a, b in zip(caps, caps[1:]))  # một nhóm mỗi lúc


def test_from_words_op_builds_captions_from_analysis(api, tmp_path):
    client, server = api
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    clip(a, 2.0)
    clip(b, 2.0, 'blue')
    edit_id = new_edit(client)
    ops = [{'op': 'clip.add', 'src': str(a)}, {'op': 'clip.add', 'src': str(b)},
           {'op': 'join.set', 'index': 0, 'type': 'cut'},  # nối mặc định chồng 0,3 s (#120); test đo theo cắt thẳng
           {'op': 'clip.trim', 'index': 1, 'in': 0.5, 'out': 2.0}]
    assert client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': ops}).is_success
    r = client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': [{'op': 'caption.from_words'}]})
    assert r.status_code == 422 and 'analyze' in r.text
    (server.DATA / 'post' / edit_id / 'analysis.json').write_text(__import__('json').dumps({'clips': [
        {'src': str(a), 'words': [w('xin', 0.2, 0.5), w('chào.', 0.6, 1.0)]},
        {'src': str(b), 'words': [w('bỏ', 0.1, 0.3), w('mua', 0.8, 1.0), w('đi', 1.1, 1.4)]}]}))
    r = client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': [{'op': 'caption.from_words', 'style': 'K01'}]})
    assert r.status_code == 200, r.text
    caps = r.json()['captions']
    assert [c['text'] for c in caps] == ['xin chào', 'mua đi']
    assert caps[1]['words'][0]['t0'] == pytest.approx(2.3)  # clip 2 bắt đầu ở 2,0 s, cắt đầu 0,5 s


def test_cut_ranges_in_middle_shifts_later_captions_by_cut_length(api, tmp_path):
    client, _ = api
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    clip(a, 2.0)
    clip(b, 4.0, 'blue')
    edit_id = new_edit(client)
    ops = [{'op': 'clip.add', 'src': str(a)}, {'op': 'clip.add', 'src': str(b)},
           {'op': 'join.set', 'index': 0, 'type': 'cut'},
           {'op': 'caption.set', 'captions': [
               {'t0': 0.5, 't1': 1.5, 'text': 'trước', 'words': [w('trước', 0.5, 1.5)]},
               {'t0': 2.2, 't1': 2.9, 'text': 'sắp cắt', 'words': []},
               {'t0': 3.0, 't1': 3.6, 'text': 'bị cắt', 'words': []},
               {'t0': 4.5, 't1': 5.5, 'text': 'sau đó', 'words': [w('sau', 4.5, 5.0), w('đó', 5.0, 5.5)]}]},
           {'op': 'text.add', 't0': 5.0, 't1': 5.8, 'text': 'CTA'}]
    assert client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': ops}).is_success
    r = client.post(f'/api/post/edits/{edit_id}/ops',
                    json={'ops': [{'op': 'clip.cut_ranges', 'index': 1, 'ranges': [[0.8, 1.8]]}]})
    assert r.status_code == 200, r.text
    e = r.json()
    assert [(c['in'], c['out']) for c in e['clips']] == [(0, 2.0), (0, 0.8), (1.8, 4.0)]
    assert [j['type'] for j in e['joins']] == ['cut', 'cut']
    caps = {c['text']: c for c in e['captions']}
    assert 'bị cắt' not in caps
    assert (caps['trước']['t0'], caps['trước']['t1']) == (0.5, 1.5)
    assert (caps['sắp cắt']['t0'], caps['sắp cắt']['t1']) == (2.2, 2.8)
    assert (caps['sau đó']['t0'], caps['sau đó']['t1']) == (3.5, 4.5)  # dời đúng 1,0 s
    assert [x['t0'] for x in caps['sau đó']['words']] == [3.5, 4.0]
    assert (e['texts'][0]['t0'], e['texts'][0]['t1']) == (4.0, 4.8)
    undo = client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': [{'op': 'undo'}]}).json()
    assert len(undo['clips']) == 2 and len(undo['captions']) == 4


def test_from_words_keeps_question_khong_with_its_sentence():
    """QA #79: "không" cuối câu hỏi dính chữ trước, không thành nhóm lẻ, không vắt sang câu sau."""
    caps = post_analyze.captions(say('Váy này đẹp không? Mua ngay đi bạn ơi'), 'K01')
    texts = [c['text'] for c in caps]
    assert any('đẹp không?' in t for t in texts), texts
    assert not any(t.startswith('không') for t in texts), texts
    for words in (say('mọi người thấy có đẹp không'), say('mua liền đi kẻo hết, đẹp không')):
        texts = [c['text'] for c in post_analyze.captions(words, 'K01')]
        assert not any(all(x.strip('?,.') in post_analyze.FUNCTION for x in t.split()) for t in texts), texts


def test_cut_ranges_outside_trimmed_clip_never_lengthens_it(api, tmp_path):
    """QA #79: khoảng `cuts` (mốc file gốc) nằm sau điểm out của clip đã cắt không được kéo dài clip."""
    client, _ = api
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    clip(a, 5.0)
    clip(b, 2.0, 'blue')
    edit_id = new_edit(client)
    ops = [{'op': 'clip.add', 'src': str(a)}, {'op': 'clip.add', 'src': str(b)},
           {'op': 'clip.trim', 'index': 0, 'in': 0.0, 'out': 3.0},
           {'op': 'caption.set', 'captions': [{'t0': 3.2, 't1': 3.8, 'text': 'clip b', 'words': []}]}]
    assert client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': ops}).is_success
    r = client.post(f'/api/post/edits/{edit_id}/ops',
                    json={'ops': [{'op': 'clip.cut_ranges', 'index': 0, 'ranges': [[2.0, 2.5], [3.5, 4.2]]}]})
    assert r.status_code == 200, r.text
    e = r.json()
    assert [(c['in'], c['out']) for c in e['clips']] == [(0, 2.0), (2.5, 3.0), (0, 2.0)]
    assert (e['captions'][0]['t0'], e['captions'][0]['t1']) == (2.7, 3.3)  # dời đúng 0,5 s đã bỏ


def test_from_words_keeps_sentence_final_function_word_with_its_sentence():
    """QA #79 v2: hư từ cuối câu / cuối lời ("đẹp quá!") dính chữ trước, không vắt sang câu sau, không thành nhóm lẻ."""
    caps = post_analyze.captions(say('Váy này đẹp quá! Mua ngay đi bạn ơi'), 'K01')
    texts = [c['text'] for c in caps]
    assert any('đẹp quá!' in t for t in texts), texts
    assert not any(t.startswith('quá') for t in texts), texts
    for style in ('K01', 'K02'):
        texts = [c['text'] for c in post_analyze.captions(say('Chất vải mát lắm, mặc đẹp quá'), style)]
        assert not any(all(x.strip('?!,.') in post_analyze.FUNCTION for x in t.split()) for t in texts), (style, texts)


SENTENCE_CASES = [
    # (kiểu, lời, nhóm mong đợi)
    ('K01', 'Váy này đẹp quá! Mua ngay đi bạn ơi', ['Váy này đẹp quá!', 'Mua ngay đi bạn ơi']),
    ('K01', 'Váy này đẹp không? Mua ngay đi bạn ơi', ['Váy này đẹp không?', 'Mua ngay đi bạn ơi']),
    ('K02', 'Đẹp! Mua đi', ['Đẹp!', 'Mua đi']),
    ('K02', 'Mặc vào mát lắm nha. Chốt đơn đi', ['Mặc vào mát lắm nha', 'Chốt đơn đi']),
    ('K02', 'Chất vải mát lắm, mặc đẹp quá', ['Chất vải mát lắm', 'mặc đẹp quá']),  # ngắt sau dấu phẩy (captions.md)
    ('K01', 'Chất vải mát lắm, mặc đẹp quá', ['Chất vải mát lắm', 'mặc đẹp quá']),  # ngắt sau dấu phẩy (captions.md)
    ('K02', 'Hôm nay mình mặc thử nữa', ['Hôm nay mình mặc', 'thử nữa']),
    ('K02', 'Ai cũng khen luôn! Thật đó', ['Ai cũng khen luôn!', 'Thật đó']),
    ('K01', 'Mình thích màu này lắm đó… Còn bạn thì sao?', ['Mình thích màu này lắm đó…', 'Còn bạn thì sao?']),
    ('K02', 'Mua cho mẹ cái váy lụa này', ['Mua cho mẹ', 'cái váy lụa này']),
]


@pytest.mark.parametrize('style,sentence,expected', SENTENCE_CASES)
def test_from_words_groups_by_sentence(style, sentence, expected):
    """Hint #79 rebuild-2: dấu kết câu luôn đóng nhóm; hư từ chỉ cấm ở chỗ ngắt giữa câu; nhóm 1 âm tiết dồn về
    nhóm trước cùng câu; câu chỉ 1 âm tiết đứng riêng."""
    caps = post_analyze.captions(say(sentence), style)
    hi = post_analyze.LIMITS[style][1]
    assert [c['text'].replace('\n', ' ') for c in caps] == expected
    for c in caps:
        ws = [x['w'] for x in c['words']]
        assert len(ws) <= hi, (style, ws)
        assert not any(post_analyze.ends_sentence({'w': x}) for x in ws[:-1]), ws
        sentence_end = post_analyze.ends_sentence({'w': ws[-1]}) or c is caps[-1]
        assert sentence_end or post_analyze.key(ws[-1]) not in post_analyze.FUNCTION, ws


def paused(sentence: str, pauses: set[int], step: float = 0.2, gap: float = 0.03, pause: float = 0.2) -> list[dict]:
    """Chữ đều nhau, ngừng `pause` giây sau các chữ có chỉ số trong `pauses` (Whisper thật hay ngừng ≥ 150 ms)."""
    out, t = [], 0.0
    for i, s in enumerate(sentence.split()):
        out.append(w(s, round(t, 3), round(t + step, 3)))
        t += step + (pause if i in pauses else gap)
    return out


PAUSE_CASES = [
    # (kiểu, lời, chỉ số chữ có ngừng ≥ 150 ms phía sau)
    ('K02', 'Bạn sẽ không tìm được chiếc váy nào', {1, 2}),  # ra 'Bạn sẽ' | 'không tìm được'…
    ('K02', 'Mặc lên dáng rất là xinh mà lại', {2, 4}),  # ra 'Mặc lên dáng' | 'rất là' | 'xinh mà lại'
]


@pytest.mark.parametrize('style,sentence,pauses', PAUSE_CASES)
def test_from_words_pause_after_function_word_never_ends_group(style, sentence, pauses):
    """QA #79 v3: ngừng sau hư từ giữa câu (Whisper thật) không được để nhóm kết thúc bằng hư từ."""
    words = paused(sentence, pauses)
    caps = post_analyze.captions(words, style)
    assert [x['w'] for c in caps for x in c['words']] == sentence.split()
    for c in caps[:-1]:
        assert post_analyze.key(c['words'][-1]['w']) not in post_analyze.FUNCTION, [x['text'] for x in caps]


def test_from_words_never_splits_dictionary_compounds():
    # Chạy thật 28/10: "rất phù | hợp", "công | sở" (#100)
    for style in ('K01', 'K02'):
        caps = post_analyze.captions(say('Kết hợp quần ống rất phù hợp cho môi trường làm việc chuyên nghiệp, trang phục công sở.'), style)
        lines = [l for c in caps for l in c['text'].split('\n')]
        joined = ' | '.join(lines)
        for a, b in (('phù', 'hợp'), ('làm', 'việc'), ('chuyên', 'nghiệp'), ('công', 'sở'), ('môi', 'trường')):
            assert f'{a} | {b}' not in joined.replace(',', '').lower(), (style, joined)
            for l in lines:
                assert not l.rstrip(',.').lower().endswith(' ' + a) or l.lower().endswith(f'{a} {b}'), (style, l)
