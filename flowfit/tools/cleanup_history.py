"""One-off cleanup of retired Studio workspaces; never match titles or prompts."""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import tempfile
import uuid
from pathlib import Path


def varint(data, offset):
    value = 0
    for shift in range(0, 70, 7):
        if offset >= len(data):
            raise ValueError('Truncated protobuf')
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, offset
    raise ValueError('Invalid protobuf varint')


def fields(data):
    offset = 0
    while offset < len(data):
        start = offset
        tag, offset = varint(data, offset)
        number, wire = tag >> 3, tag & 7
        if not number:
            raise ValueError('Invalid protobuf field')
        payload = b''
        if wire == 0:
            _, offset = varint(data, offset)
        elif wire in (1, 5):
            offset += 8 if wire == 1 else 4
        elif wire == 2:
            size, offset = varint(data, offset)
            payload = data[offset:offset + size]
            offset += size
        else:
            raise ValueError('Unsupported protobuf wire type')
        if offset > len(data):
            raise ValueError('Truncated protobuf field')
        yield number, wire, payload, data[start:offset]


def filter_cache(data, owned):
    kept, removed = [], 0
    for number, wire, payload, raw in fields(data):
        keys = [p for n, w, p, _ in fields(payload) if n == 1 and w == 2] if (number, wire) == (1, 2) else []
        if len(keys) == 1 and keys[0] in {s.encode() for s in owned}:
            removed += 1
        else:
            kept.append(raw)
    return b''.join(kept), removed


def retired_studio_session(identifier, workspace_json):
    try:
        if str(uuid.UUID(identifier)) != identifier:
            return False
        uris = json.loads(workspace_json)
        return (isinstance(uris, list) and len(uris) == 1 and isinstance(uris[0], str)
                and re.fullmatch(r'file:///tmp/kolagy_[A-Za-z0-9_-]+', uris[0]) is not None
                and not Path(uris[0][7:]).exists())
    except (ValueError, TypeError):
        return False


def require_idle():
    for proc in Path('/proc').iterdir():
        try:
            if proc.name.isdigit() and (proc / 'comm').read_text().strip() == 'agy':
                raise RuntimeError('AGY is running; retry after it exits')
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue


def clean(root):
    require_idle()
    cache = root / 'jetbox_summaries_proto.pb'
    original = cache.read_bytes()
    with sqlite3.connect(root / 'conversation_summaries.db') as db:
        db.execute('BEGIN IMMEDIATE')
        rows = db.execute('SELECT * FROM conversation_summaries ORDER BY conversation_id').fetchall()
        columns = [c[1] for c in db.execute('PRAGMA table_info(conversation_summaries)')]
        wi = columns.index('workspace_uris')
        owned = {r[0] for r in rows if retired_studio_session(r[0], r[wi])}
        personal = [r for r in rows if r[0] not in owned]
        filtered, removed = filter_cache(original, owned)
        require_idle()
        if cache.read_bytes() != original:
            raise RuntimeError('AGY cache changed during cleanup')
        with tempfile.NamedTemporaryFile(dir=root, prefix='.studio-cleanup-', delete=False) as tmp:
            staging = Path(tmp.name)
            try:
                os.chmod(staging, cache.stat().st_mode & 0o777)
                tmp.write(filtered)
                tmp.flush()
                os.fsync(tmp.fileno())
                os.replace(staging, cache)
            finally:
                staging.unlink(missing_ok=True)
        db.executemany('DELETE FROM conversation_summaries WHERE conversation_id = ?', [(s,) for s in owned])
        remaining = db.execute('SELECT * FROM conversation_summaries ORDER BY conversation_id').fetchall()
        assert remaining == personal, 'Unrelated sessions must remain byte-for-byte identical'
    deleted = 0
    for identifier in owned:
        paths = [root / 'conversations' / (identifier + suffix) for suffix in ('.db', '.db-wal', '.db-shm')]
        paths += [root / 'brain' / identifier, root / 'annotations' / (identifier + '.pbtxt'), root / 'presence' / (identifier + '.lock')]
        for path in paths:
            assert not path.parent.is_symlink(), 'Refusing redirected artifact directory'
            if path.is_symlink() or path.is_file():
                path.unlink()
                deleted += 1
            elif path.is_dir():
                shutil.rmtree(path)
                deleted += 1
    return {'deleted_sessions': len(owned), 'deleted_cache_entries': removed, 'deleted_artifacts': deleted,
            'preserved_sessions': len(personal), 'preserved_rows_sha256': hashlib.sha256(repr(personal).encode()).hexdigest(),
            'owned_session_ids': sorted(owned)}


def self_check():
    identifier = '12345678-1234-1234-1234-123456789abc'
    assert retired_studio_session(identifier, '["file:///tmp/kolagy_retired_fixture"]')
    for invalid in ('["file:///tmp/kolagy_a/../personal"]', '["file:///tmp/personal"]', '[]', '{}', 'null'):
        assert not retired_studio_session(identifier, invalid)
    assert not retired_studio_session('../escape', '["file:///tmp/kolagy_a"]')
    entry = b'\x0a\x24' + identifier.encode()
    owned = b'\x0a' + bytes([len(entry)]) + entry
    unrelated = b'\x0a\x05\x0a\x03abc\x10\x01'
    assert filter_cache(owned + unrelated, {identifier}) == (unrelated, 1)
    try:
        filter_cache(b'\x0a\x7f', set())
    except ValueError:
        pass
    else:
        raise AssertionError('Malformed cache accepted')


if __name__ == '__main__':
    self_check()
    receipt = clean(Path.home() / '.gemini' / 'antigravity-cli')
    Path(__file__).with_name('history-cleanup.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({k: v for k, v in receipt.items() if k != 'owned_session_ids'}))
