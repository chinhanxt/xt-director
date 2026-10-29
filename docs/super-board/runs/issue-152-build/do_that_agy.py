"""Đo thật #152: mô tả ảnh (lạnh) + viết prompt (cache mô tả) cho 5 mẫu × 2 bộ ảnh tự dựng trung tính.
Chỉ gọi agy viết chữ / xem ảnh, KHÔNG generate_image. Chạy: flowfit/.venv/bin/python /tmp/sb152/measure.py <worktree> <out.json>"""
import asyncio
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

WT = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2])
sys.path.insert(0, str(WT / 'flowfit'))
import agy_session as S  # noqa: E402
import image_gen as G  # noqa: E402

SRC = WT / 'flowfit/tools/thumb-src'
SETS = {
    'thumb': [([('char', 'nguoi-somi', None), ('prod', 'sp-tui', None)],
               'Cô ấy cầm túi da ngang ngực, cười tươi, chừa trên trống để thêm chữ ở Hậu kỳ. Không có chữ.'),
              ([('char', 'nguoi-len', None), ('prod', 'sp-son', None)], 'Tiêu đề "SON MỚI SIÊU XINH", ngạc nhiên thích thú.')],
    'look': [([('char', 'nguoi-somi', None), ('outfit', 'nguoi-somi', 'worn')], 'Studio nền đào nhạt.'),
             ([('char', 'nguoi-midi', None), ('outfit', 'sp-ao-moc', 'product')], '')],
    'combo': [([('char', 'nguoi-blazer', None), ('prod', 'sp-tui', None), ('acc', 'sp-dong-ho', None)],
               'Anh cầm túi da ở tay phải ngang hông, đeo đồng hồ ở cổ tay trái, nền studio xanh nhạt.'),
              ([('char', 'nguoi-len', None), ('outfit', 'sp-ao-moc', 'product'), ('acc', 'sp-giay', None), ('bg', 'bg-pho', None)],
               'Đi dạo trên phố buổi sáng.')],
    'studio': [([('prod', 'sp-son', None)], 'Nền kem ấm, bóng mềm.'),
               ([('prod', 'sp-dong-ho', None)], '')],
    'poster': [([('prod', 'sp-noi-chien', None)], 'Tiêu đề "NỒI CHIÊN KHÔNG DẦU", khối giá "-30%".'),
               ([('prod', 'sp-giay', None), ('char', 'nguoi-blazer', None)], 'Giày chạy bộ, không có chữ.')],
}


def inputs_of(spec):
    return [{'n': n, 'role': role, 'mode': (mode or 'product') if role == 'outfit' else None,
             'path': SRC / f'{sid}.jpg', 'url': f'/files/{sid}.jpg'} for n, (role, sid, mode) in enumerate(spec, 1)]


async def main():
    cache = Path(tempfile.mkdtemp(prefix='sb152_desc_'))
    rows = []
    # lượt lạnh: chưa mở phiên writer (đo khởi tạo phiên) — một lần
    tpl = G.get_template('studio')
    ins = inputs_of(SETS['studio'][0][0])
    t = time.time()
    await G.describe_all(cache, ins)
    cold_view = round(time.time() - t, 1)
    w = await G.write_prompt(tpl, ins, SETS['studio'][0][1], tpl['aspect'], 1, False, cache)
    rows.append({'tpl': 'studio', 'set': 0, 'kind': 'phiên lạnh (mở phiên trong lượt)', 'view_seconds': cold_view,
                 'write_seconds': w['write_seconds'], 'attempts': w['attempts'], 'rubric': w['rubric']})
    print(rows[-1], flush=True)
    shutil.rmtree(cache)
    cache.mkdir()
    G.prewarm()
    await asyncio.gather(*G._background)
    for tid, sets in SETS.items():
        tpl = G.get_template(tid)
        for k, (spec, note) in enumerate(sets):
            ins = inputs_of(spec)
            # 1) thả ảnh: mô tả ở nền (đo riêng), 2) viết prompt có cache mô tả, phiên ấm
            t = time.time()
            await G.describe_all(cache, ins)
            view = round(time.time() - t, 1)
            turn = S.session(G.WRITER_MODEL, 'writer').turns if S.session(G.WRITER_MODEL, 'writer').alive() else -1
            w = await G.write_prompt(tpl, ins, note, tpl['aspect'], 1, False, cache)
            rows.append({'tpl': tid, 'set': k, 'writer_turn': turn, 'kind': 'cache mô tả + phiên ấm', 'inputs': [f'{r}:{s}' for r, s, _ in spec],
                         'note': note, 'describe_seconds': view, 'write_seconds': w['write_seconds'],
                         'total_seconds': w['seconds'], 'attempts': w['attempts'], 'rubric': w['rubric'],
                         'summary_vi': w['summary_vi'], 'prompt': w['prompt'],
                         'descriptions': [G.cached_description(cache, i) for i in ins]})
            print({x: rows[-1][x] for x in ('tpl', 'set', 'writer_turn', 'describe_seconds', 'write_seconds', 'attempts', 'rubric')},
                  flush=True)
            OUT.write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    # lượt 2: viết lại cả 10 bộ (cache mô tả, phiên ấm) để thấy độ dao động
    for tid, sets in SETS.items():
        tpl = G.get_template(tid)
        for k, (spec, note) in enumerate(sets):
            ins = inputs_of(spec)
            turn = S.session(G.WRITER_MODEL, 'writer').turns if S.session(G.WRITER_MODEL, 'writer').alive() else -1
            w = await G.write_prompt(tpl, ins, note, tpl['aspect'], 1, False, cache)
            rows.append({'tpl': tid, 'set': k, 'writer_turn': turn, 'kind': 'lượt 2 (cache mô tả + phiên ấm)',
                         'write_seconds': w['write_seconds'], 'view_seconds': w['view_seconds'],
                         'attempts': w['attempts'], 'rubric': w['rubric'], 'prompt': w['prompt']})
            print({x: rows[-1][x] for x in ('tpl', 'set', 'writer_turn', 'view_seconds', 'write_seconds', 'attempts')}, flush=True)
    await S.close_all()
    OUT.write_text(json.dumps(rows, ensure_ascii=False, indent=1))


asyncio.run(main())
