import importlib.util
import json
import sqlite3
from pathlib import Path
from uuid import uuid4

import pytest


spec = importlib.util.spec_from_file_location(
    'cleanup_history', Path(__file__).resolve().parents[1] /
    'tools/cleanup_history.py')
cleanup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cleanup)


@pytest.mark.parametrize('malformed', [False, True])
def test_cleanup_preserves_personal_sessions_and_rejects_bad_cache(tmp_path, monkeypatch, malformed):
    monkeypatch.setattr(cleanup, 'require_idle', lambda: None)
    cleanup.self_check()
    owned, personal = str(uuid4()), str(uuid4())
    with sqlite3.connect(tmp_path / 'conversation_summaries.db') as db:
        db.execute('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, workspace_uris TEXT, title TEXT)')
        db.executemany('INSERT INTO conversation_summaries VALUES (?, ?, ?)', [
            (owned, json.dumps(['file:///tmp/kolagy_retired_fixture']), 'Studio'),
            (personal, json.dumps(['file:///home/chinhan/personal']), 'Personal')])
    def entry(key):
        body = b'\x0a\x24' + key.encode()
        return b'\x0a' + bytes([len(body)]) + body
    cache = tmp_path / 'jetbox_summaries_proto.pb'
    original = b'\x0a\x7f' if malformed else entry(owned) + entry(personal)
    cache.write_bytes(original)
    conversations = tmp_path / 'conversations'
    conversations.mkdir()
    for identifier in (owned, personal):
        (conversations / f'{identifier}.db').write_text(identifier)
    if malformed:
        with pytest.raises(ValueError):
            cleanup.clean(tmp_path)
        assert cache.read_bytes() == original
        assert (conversations / f'{owned}.db').exists()
        with sqlite3.connect(tmp_path / 'conversation_summaries.db') as db:
            assert db.execute('SELECT count(*) FROM conversation_summaries').fetchone()[0] == 2
    else:
        receipt = cleanup.clean(tmp_path)
        assert receipt['deleted_sessions'] == 1 and receipt['preserved_sessions'] == 1
        assert cache.read_bytes() == entry(personal)
        assert not (conversations / f'{owned}.db').exists()
        assert (conversations / f'{personal}.db').read_text() == personal
        assert cleanup.clean(tmp_path)['deleted_sessions'] == 0
