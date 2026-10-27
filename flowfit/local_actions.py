"""Keep account and reference actions on the local Studio origin."""
from ipaddress import ip_address
from urllib.parse import urlsplit

from starlette.responses import JSONResponse


async def local_actions(request, call_next):
    if request.url.path.startswith(('/api/publishing', '/api/references')):
        origin = request.headers.get('origin')
        try:
            local = request.client and ip_address(request.client.host).is_loopback
            host = request.url.hostname in ('localhost', '127.0.0.1', '::1')
            parsed = urlsplit(origin) if origin else None
            same = not parsed or (parsed.scheme == request.url.scheme and parsed.netloc == request.url.netloc)
        except ValueError:
            local = host = same = False
        if not local or not host or not same or request.headers.get('sec-fetch-site') == 'cross-site':
            return JSONResponse({'detail': 'Mở thao tác này từ Studio trên máy hiện tại'}, status_code=403)
    return await call_next(request)
