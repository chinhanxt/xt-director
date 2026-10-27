"""Public-video downloads with pinned DNS and a proxy-only yt-dlp child."""
import base64
import http.client
import ipaddress
import os
import secrets
import select
import shutil
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urljoin, urlsplit

MAX_BYTES = 300 * 1024 * 1024
PAGE_HOSTS = {'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be',
              'tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'}


def public_target(url):
    parsed = urlsplit(url)
    if (parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username is not None
            or parsed.password is not None or parsed.fragment or len(url) > 4000 or any(ord(c) < 33 for c in url)):
        raise ValueError('URL phải là HTTP(S) công khai, không chứa tài khoản hoặc fragment')
    port = parsed.port or (443 if parsed.scheme == 'https' else 80)
    if port != (443 if parsed.scheme == 'https' else 80):
        raise ValueError('URL chỉ hỗ trợ cổng HTTP/HTTPS chuẩn')
    addresses = socket.getaddrinfo(parsed.hostname, port, type=socket.SOCK_STREAM)
    ips = list(dict.fromkeys(item[4][0] for item in addresses))
    if not ips or any(not ipaddress.ip_address(ip).is_global for ip in ips):
        raise ValueError('Không cho phép URL truy cập mạng nội bộ')
    return parsed, port, ips[0]


def connection(url):
    parsed, port, ip = public_target(url)
    cls = http.client.HTTPSConnection if parsed.scheme == 'https' else http.client.HTTPConnection
    conn = cls(parsed.hostname, port, timeout=15)
    # HTTPSConnection retains the original hostname for certificate/SNI verification.
    conn._create_connection = lambda _address, timeout=15, source_address=None: socket.create_connection(
        (ip, port), timeout, source_address)
    return conn, parsed


def download_direct(url, target):
    for _ in range(6):
        conn, parsed = connection(url)
        try:
            conn.request('GET', (parsed.path or '/') + ('?' + parsed.query if parsed.query else ''),
                         headers={'User-Agent': 'FlowFit-reference/1', 'Accept-Encoding': 'identity'})
            response = conn.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader('Location')
                if not location:
                    raise ValueError('Redirect thiếu URL')
                url = urljoin(url, location)
                continue
            if response.status != 200:
                raise ValueError(f'Không tải được video công khai (HTTP {response.status})')
            content_type = response.getheader('Content-Type', '').split(';')[0].lower()
            if not (content_type.startswith('video/') or content_type == 'application/octet-stream'):
                raise ValueError('Link này không phải file video; tải video lên hoặc dùng link YouTube/TikTok công khai')
            length = response.getheader('Content-Length')
            if length and (not length.isdigit() or int(length) > MAX_BYTES):
                raise ValueError('Video tối đa 300 MB')
            total = 0
            with target.open('xb') as stream:
                while block := response.read(128 * 1024):
                    total += len(block)
                    if total > MAX_BYTES:
                        raise ValueError('Video tối đa 300 MB')
                    stream.write(block)
            if not total:
                raise ValueError('Video trống')
            return
        finally:
            conn.close()
    raise ValueError('URL redirect quá nhiều lần')


class PublicProxy(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self):
        self.token = secrets.token_hex(20)
        self.auth = 'Basic ' + base64.b64encode(('flowfit:' + self.token).encode()).decode()
        self.budget = 2 * MAX_BYTES
        self.budget_lock = threading.Lock()
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(('127.0.0.1', 0), ProxyRequest)

    def debit(self, count):
        with self.budget_lock:
            self.budget -= count
            if self.budget < 0:
                raise ValueError('Vượt giới hạn tải reference')


class ProxyRequest(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'

    def log_message(self, *_args):
        pass

    def authorized(self):
        if self.headers.get('Proxy-Authorization') != self.server.auth:
            self.send_error(407)
            return False
        return True

    def do_CONNECT(self):
        if not self.authorized():
            return
        upstream = None
        acquired = self.server.slots.acquire(blocking=False)
        try:
            if not acquired:
                raise ValueError('Quá nhiều kết nối tải')
            if any(c in self.path for c in '/?#@'):
                raise ValueError('CONNECT không hợp lệ')
            _, port, ip = public_target('https://' + self.path)
            upstream = socket.create_connection((ip, port), timeout=15)
            self.send_response(200)
            self.end_headers()
            until = time.monotonic() + 180
            while time.monotonic() < until:
                readable, _, _ = select.select([self.connection, upstream], [], [], 15)
                if not readable:
                    return
                for src in readable:
                    block = src.recv(64 * 1024)
                    if not block:
                        return
                    self.server.debit(len(block))
                    (upstream if src is self.connection else self.connection).sendall(block)
        except (OSError, ValueError):
            if upstream is None:
                self.send_error(403, 'Public HTTP(S) destinations only')
        finally:
            if upstream:
                upstream.close()
            if acquired:
                self.server.slots.release()

    def do_GET(self):
        if not self.authorized():
            return
        conn = None
        acquired = self.server.slots.acquire(blocking=False)
        try:
            if not acquired or self.headers.get('Content-Length') or self.headers.get('Transfer-Encoding'):
                raise ValueError('GET proxy không hợp lệ')
            conn, parsed = connection(self.path)
            if parsed.scheme != 'http':
                raise ValueError('HTTPS phải dùng CONNECT')
            headers = {k: v for k, v in self.headers.items() if k.lower() in {
                'user-agent', 'accept', 'accept-language', 'range', 'referer', 'origin', 'cookie'}}
            headers['Accept-Encoding'] = 'identity'
            conn.request('GET', (parsed.path or '/') + ('?' + parsed.query if parsed.query else ''), headers=headers)
            response = conn.getresponse()
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in {'connection', 'transfer-encoding', 'proxy-authenticate'}:
                    self.send_header(key, value)
            self.end_headers()
            while block := response.read(64 * 1024):
                self.server.debit(len(block))
                self.wfile.write(block)
        except (OSError, ValueError):
            if conn is None:
                self.send_error(403, 'Public HTTP destinations only')
        finally:
            if conn:
                conn.close()
            if acquired:
                self.server.slots.release()


def guarded_download(url, target, port, token):
    original_connect, original_ex = socket.socket.connect, socket.socket.connect_ex

    def allowed(address):
        if not isinstance(address, tuple) or address[:2] != ('127.0.0.1', port):
            raise OSError('yt-dlp chỉ được kết nối qua proxy công khai của reference job')

    def connect(sock, address):
        allowed(address)
        return original_connect(sock, address)

    def connect_ex(sock, address):
        allowed(address)
        return original_ex(sock, address)

    def no_external(*_args, **_kwargs):
        raise RuntimeError('Reference không chạy downloader, JS hoặc lệnh ngoài yt-dlp')

    socket.socket.connect, socket.socket.connect_ex = connect, connect_ex
    subprocess.Popen.__init__ = no_external
    os.environ['YTDLP_NO_PLUGINS'] = '1'
    from yt_dlp import YoutubeDL
    from yt_dlp.networking._urllib import UrllibRH

    def limits(info, *, incomplete=False):
        if incomplete:
            return
        duration = info.get('duration')
        if duration is None or not 0 < duration <= 180 or info.get('is_live'):
            return 'Reference cần video công khai có thời lượng tối đa 180 giây'
        if (info.get('filesize') or 0) > MAX_BYTES:
            return 'Reference tối đa 300 MB'

    def progress(info):
        if (info.get('downloaded_bytes') or 0) > MAX_BYTES:
            raise ValueError('Reference tối đa 300 MB')

    opts = {'proxy': f'http://flowfit:{token}@127.0.0.1:{port}', 'noplaylist': True,
            'quiet': True, 'no_warnings': True, 'cachedir': False, 'cookiefile': None,
            'cookiesfrombrowser': None, 'usenetrc': False, 'enable_file_urls': False,
            'outtmpl': str(target), 'overwrites': False, 'continuedl': False,
            'format': '/'.join(f'best[vcodec!=none][acodec!=none][protocol={p}]'
                               for p in ('https', 'http', 'm3u8_native')),
            'external_downloader': {'default': 'native'}, 'hls_prefer_native': True,
            'fixup': 'never', 'concurrent_fragment_downloads': 1, 'retries': 1,
            'fragment_retries': 1, 'socket_timeout': 15, 'max_filesize': MAX_BYTES,
            'js_runtimes': {}, 'remote_components': set(), 'match_filter': limits,
            'writesubtitles': True, 'writeautomaticsub': True, 'subtitlesformat': 'vtt',
            'subtitleslangs': ['vi', 'en'],
            'progress_hooks': [progress], 'allowed_extractors': ['youtube.*', 'tiktok.*', 'generic']}
    with YoutubeDL(opts) as downloader:
        # Only stdlib HTTP keeps every connection inside the socket/proxy guard.
        downloader._request_director = downloader.build_request_director([UrllibRH])
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from reference_captions import install
        finalize_captions = install(downloader, target)
        if downloader.download([url]):
            raise ValueError('Không tải được video công khai; có thể link cần login hoặc JS không hỗ trợ')
        finalize_captions()
    if not target.is_file() or not 0 < target.stat().st_size <= MAX_BYTES:
        raise ValueError('Không có video hợp lệ trong giới hạn 300 MB/180 giây')


def download_page(url, target):
    binary = shutil.which('yt-dlp')
    if not binary:
        raise ValueError('Máy chưa có yt-dlp; tải file video trực tiếp lên')
    with Path(binary).open('rb') as executable:
        interpreter = executable.readline(4096).decode(errors='replace').strip().removeprefix('#!')
    python = Path(interpreter)
    if not python.is_absolute() or not python.is_file() or not python.name.startswith('python'):
        raise ValueError('yt-dlp hiện tại chưa hỗ trợ worker cách ly; tải file video trực tiếp lên')
    server = PublicProxy()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        subprocess.run([str(python), '-I', str(Path(__file__).resolve()), 'guarded', url, str(target),
                        str(server.server_port), server.token], check=True, timeout=180,
                       env={k: v for k, v in os.environ.items() if k.upper() not in {
                           'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'PYTHONPATH'}})
    except subprocess.CalledProcessError:
        raise ValueError('Không tải được video công khai; link có thể cần login, JS hoặc định dạng chưa hỗ trợ') from None
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def download(url, target):
    parsed, _, _ = public_target(url)
    if parsed.hostname.lower() in PAGE_HOSTS:
        download_page(url, target)
    else:
        download_direct(url, target)


if __name__ == '__main__':
    try:
        if sys.argv[1] == 'guarded':
            guarded_download(sys.argv[2], Path(sys.argv[3]), int(sys.argv[4]), sys.argv[5])
        else:
            download(sys.argv[1], Path(sys.argv[2]))
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
