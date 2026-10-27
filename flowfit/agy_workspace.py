"""Ephemeral AGY state, including conversations, without changing the user's HOME."""
import os
import json
import tempfile
from contextlib import contextmanager
from pathlib import Path


def remove_tree(path: Path, attempts: int = 5):
    """rmtree that tolerates files vanishing underneath it (SQLite -shm/-wal of a closing agy process)."""
    import shutil
    import time

    def gone_is_fine(function, name, error):
        if not isinstance(error, FileNotFoundError):
            raise error

    for attempt in range(attempts):
        try:
            shutil.rmtree(path, onexc=gone_is_fine)
            return
        except FileNotFoundError:
            return
        except OSError:
            if attempt == attempts - 1:
                raise
            time.sleep(0.2 * (attempt + 1))


@contextmanager
def agy_workspace(mcp_servers: dict | None = None, receipt_path: Path | None = None):
    source = Path.home() / '.gemini' / 'antigravity-cli'
    with tempfile.TemporaryDirectory(prefix='kolagy_') as temporary:
        work = Path(temporary)
        gemini = work / '.agy-state'
        app = gemini / 'antigravity-cli'
        app.mkdir(parents=True, mode=0o700)
        for name in ('antigravity-oauth-token', 'installation_id', 'settings.json'):
            original = source / name
            if original.is_file():
                with (app / name).open('xb') as target:
                    os.chmod(target.name, 0o600)
                    target.write(original.read_bytes())
        if mcp_servers is not None:
            config = gemini / 'config'
            config.mkdir(mode=0o700)
            target = config / 'mcp_config.json'
            with target.open('x', encoding='utf-8') as stream:
                os.chmod(target, 0o600)
                json.dump({'mcpServers': mcp_servers}, stream, ensure_ascii=False, indent=2)
        try:
            yield work, gemini
        finally:
            # Cleanup before recording it, including error and cancellation exits.
            remove_tree(work)
            if receipt_path is not None and receipt_path.is_file():
                import time
                from post_plan import read_json, write_json
                write_json(receipt_path, {**read_json(receipt_path), 'finished': time.time(), 'cleaned': not work.exists()})


def cleanup_wrapper_marker(pid: int):
    marker = Path.home() / '.config' / 'antigravity-switcher' / 'sessions' / f'{pid}.pid'
    if not marker.is_symlink() and marker.is_file() and marker.read_text().strip() == str(pid):
        marker.unlink()
