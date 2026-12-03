"""SQLite owns publishing intents and profile claims; workers never write this ledger."""
import json
import os
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


class Conflict(ValueError):
    pass


class Store:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.root.chmod(0o700)
        self.path = self.root / 'queue.sqlite3'
        with self.connect() as db:
            db.executescript('''
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS accounts (
                    id TEXT PRIMARY KEY, platform TEXT NOT NULL, username TEXT NOT NULL,
                    label TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'disconnected',
                    error TEXT NOT NULL DEFAULT '', UNIQUE(platform, username));
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, payload TEXT NOT NULL,
                    dedupe TEXT NOT NULL UNIQUE, account_id TEXT NOT NULL, created REAL NOT NULL,
                    scheduled REAL NOT NULL, state TEXT NOT NULL, token TEXT,
                    attempt INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '',
                    receipt TEXT, archive_pending INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS claims (
                    account_id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE,
                    job_id TEXT, pid INTEGER, process_start TEXT, owner_pid INTEGER, owner_start TEXT);
            ''')
        self.path.chmod(0o600)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    @contextmanager
    def transaction(self):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            yield db

    def accounts(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute('SELECT * FROM accounts ORDER BY label')]

    def account(self, account_id):
        with self.connect() as db:
            row = db.execute('SELECT * FROM accounts WHERE id=?', (account_id,)).fetchone()
            if row is None: raise KeyError(account_id)
            return dict(row)

    def add_account(self, platform, label, username):
        account_id = uuid.uuid4().hex[:12]
        try:
            with self.connect() as db:
                db.execute('INSERT INTO accounts(id,platform,label,username) VALUES(?,?,?,?)',
                           (account_id, platform, label, username))
        except sqlite3.IntegrityError as exc:
            raise Conflict('Tài khoản này đã có') from exc
        return self.account(account_id)

    def remove_account(self, account_id):
        """Chỉ gỡ tài khoản vừa tạo khi nhập cookie hỏng: chưa có lệnh đăng, không ai giữ profile."""
        with self.transaction() as db:
            if db.execute('SELECT 1 FROM jobs WHERE account_id=? UNION SELECT 1 FROM claims WHERE account_id=?',
                          (account_id, account_id)).fetchone(): return False
            return db.execute('DELETE FROM accounts WHERE id=?', (account_id,)).rowcount == 1

    def set_username(self, account_id, username):
        try:
            with self.connect() as db:
                db.execute('UPDATE accounts SET username=? WHERE id=?', (username, account_id))
        except sqlite3.IntegrityError as exc:
            raise Conflict('Tài khoản này đã có') from exc

    def retry(self, job_id, now):
        """Người dùng bấm Thử lại: bài lỗi / đã hủy về hàng chờ, đăng ngay."""
        with self.transaction() as db:
            if db.execute('SELECT 1 FROM claims WHERE job_id=?', (job_id,)).fetchone(): return False
            return db.execute("UPDATE jobs SET state='scheduled',scheduled=?,attempt=0,error='',token=NULL "
                              "WHERE id=? AND state IN ('failed','cancelled')", (now, job_id)).rowcount == 1

    def account_status(self, account_id, status, error=''):
        with self.connect() as db:
            db.execute('UPDATE accounts SET status=?,error=? WHERE id=?', (status, error, account_id))

    @staticmethod
    def decode(row):
        if row is None: raise KeyError('job')
        job = dict(row)
        job['payload'] = json.loads(job['payload'])
        job['receipt'] = json.loads(job['receipt']) if job['receipt'] else None
        return job

    def get(self, job_id):
        with self.connect() as db:
            return self.decode(db.execute('SELECT * FROM jobs WHERE id=?', (job_id,)).fetchone())

    def request(self, request_id):
        with self.connect() as db:
            row = db.execute('SELECT * FROM jobs WHERE request_id=?', (request_id,)).fetchone()
            return self.decode(row) if row else None

    def jobs(self):
        with self.connect() as db:
            return [self.decode(row) for row in db.execute('SELECT * FROM jobs ORDER BY created DESC')]

    def insert(self, job_id, request_id, payload, dedupe, scheduled):
        with self.transaction() as db:
            old = db.execute('SELECT * FROM jobs WHERE request_id=?', (request_id,)).fetchone()
            if old:
                if old['payload'] != encoded(payload): raise Conflict('Mã yêu cầu đã dùng cho nội dung khác')
                return self.decode(old)
            if db.execute('SELECT 1 FROM jobs WHERE dedupe=?', (dedupe,)).fetchone():
                raise Conflict('Nội dung này đã có trong hàng đợi; dùng yêu cầu đăng lại rõ ràng')
            db.execute('''INSERT INTO jobs(id,request_id,payload,dedupe,account_id,created,scheduled,state)
                          VALUES(?,?,?,?,?,?,?,'scheduled')''',
                       (job_id, request_id, encoded(payload), dedupe, payload['account_id'], time.time(), scheduled))
        return self.get(job_id)

    def claim(self, job_id=None, account_id=None):
        token = uuid.uuid4().hex
        with self.transaction() as db:
            if job_id:
                row = db.execute("SELECT * FROM jobs WHERE id=? AND state IN ('scheduled','unknown')", (job_id,)).fetchone()
                if not row: return None
                account_id = row['account_id']
            if db.execute('SELECT 1 FROM claims WHERE account_id=?', (account_id,)).fetchone(): return None
            owner = Path(f'/proc/{os.getpid()}/stat').read_text().rsplit(')', 1)[1].split()[19]
            db.execute('INSERT INTO claims(account_id,token,job_id,owner_pid,owner_start) VALUES(?,?,?,?,?)',
                       (account_id, token, job_id, os.getpid(), owner))
            if job_id and row['state'] == 'scheduled':
                db.execute("UPDATE jobs SET state='uploading',token=?,attempt=attempt+1 WHERE id=?", (token, job_id))
            elif job_id:
                db.execute('UPDATE jobs SET token=? WHERE id=?', (token, job_id))
        return token

    def attach(self, token, pid, process_start):
        with self.connect() as db:
            db.execute('UPDATE claims SET pid=?,process_start=? WHERE token=?', (pid, process_start, token))

    def claims(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute('SELECT * FROM claims')]

    def transition(self, job_id, token, state, *, receipt=None, error='', archive_pending=False):
        with self.transaction() as db:
            if not db.execute('SELECT 1 FROM claims WHERE token=? AND job_id=?', (token, job_id)).fetchone(): return False
            db.execute('UPDATE jobs SET state=?,receipt=COALESCE(?,receipt),error=?,archive_pending=? WHERE id=? AND token=?',
                       (state, encoded(receipt) if receipt else None, error, int(archive_pending), job_id, token))
            return True

    def release(self, token):
        with self.connect() as db:
            db.execute('DELETE FROM claims WHERE token=?', (token,))

    def cancel_waiting(self, job_id):
        with self.transaction() as db:
            row = db.execute('SELECT state FROM jobs WHERE id=?', (job_id,)).fetchone()
            if not row: raise KeyError(job_id)
            if row['state'] in ('scheduled', 'failed'):
                db.execute("UPDATE jobs SET state='cancelled',error='' WHERE id=?", (job_id,))
                return True
            return False

    def fail_late(self, now, tolerance=60):
        with self.connect() as db:
            db.execute("UPDATE jobs SET state='failed',error=? WHERE state='scheduled' AND scheduled<?",
                       ('Đã qua giờ đăng; tạo lịch mới để tiếp tục', now - tolerance))

    def archive_status(self, job_id, pending):
        with self.connect() as db:
            db.execute("UPDATE jobs SET archive_pending=? WHERE id=? AND state='published'", (int(pending), job_id))
