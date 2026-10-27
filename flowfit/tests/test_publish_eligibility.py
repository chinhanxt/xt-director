import json
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from post_plan import digest, write_json
from publishing import approved_source


def approved(tmp_path):
    root = tmp_path / 'out/post-production'
    folder = root / ('a' * 12)
    (folder / 'crew').mkdir(parents=True)
    video = folder / 'result.mp4'
    video.write_bytes(b'approved export')
    qa = folder / 'crew/qa-1.json'
    write_json(qa, {'accepted': True, 'result_sha256': digest(video)})
    write_json(folder / 'receipt.json', {'crew': {'resultSha256': digest(video), 'qaSha256': digest(qa)}})
    source = '/files/out/post-production/' + 'a'*12 + '/result.mp4'
    jobs = {'a'*12: {'id': 'a'*12, 'status': 'done', 'final': source}}
    return root, jobs, source, folder


def test_queue_only_accepts_hash_bound_approved_render(tmp_path):
    root, jobs, source, folder = approved(tmp_path)
    receipt = approved_source(root, jobs, source)
    assert receipt['video_sha256'] == digest(folder / 'result.mp4')
    assert receipt['qa_sha256'] == digest(folder / 'crew/qa-1.json')
    (folder / 'result.mp4').write_bytes(b'changed after review')
    with pytest.raises(HTTPException, match='đổi sau'):
        approved_source(root, jobs, source)


def test_missing_or_rejected_qa_never_reaches_publishing(tmp_path):
    root, jobs, source, folder = approved(tmp_path)
    qa = folder / 'crew/qa-1.json'
    decision = json.loads(qa.read_text()); decision['accepted'] = False
    write_json(qa, decision)
    write_json(folder / 'receipt.json', {'crew': {'resultSha256': digest(folder / 'result.mp4'), 'qaSha256': digest(qa)}})
    with pytest.raises(HTTPException, match='QA'):
        approved_source(root, jobs, source)
    with pytest.raises(HTTPException):
        approved_source(root, jobs, '/files/out/other.mp4')


def test_public_url_cannot_substitute_external_file(tmp_path):
    root, jobs, source, folder = approved(tmp_path)
    outside = tmp_path / 'unreviewed.mp4'; outside.write_bytes(b'approved export')
    video = folder / 'result.mp4'; video.unlink(); video.symlink_to(outside)
    with pytest.raises(HTTPException):
        approved_source(root, jobs, source)
