"""Small urllib-based HTTP helpers with retry/backoff."""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request

UA = "mars-diary/1.0 (+https://github.com/davidadamshirley/mars-diary)"
RETRY_STATUS = {429, 500, 502, 503, 504}


def backoff_delay(attempt: int, base: float = 2.0, cap: float = 60.0, retry_after: float | None = None) -> float:
    """Exponential backoff: base * 2**attempt, capped; honours Retry-After if larger."""
    d = min(cap, base * (2 ** attempt))
    if retry_after is not None:
        d = max(d, min(cap, retry_after))
    return d


def request_json(url: str, *, data: dict | None = None, headers: dict | None = None,
                 timeout: float = 60, retries: int = 4, sleep=time.sleep, opener=None):
    """GET (or POST when data given) returning parsed JSON. Retries on 429/5xx/network errors."""
    hdrs = {"User-Agent": UA, "Accept": "application/json"}
    if data is not None:
        hdrs["Content-Type"] = "application/json"
    hdrs.update(headers or {})
    body = json.dumps(data).encode() if data is not None else None
    last: Exception | None = None
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, data=body, headers=hdrs)
        try:
            with (opener or urllib.request.urlopen)(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = e
            if e.code not in RETRY_STATUS or attempt == retries:
                raise
            ra = e.headers.get("Retry-After") if e.headers else None
            try:
                ra_f = float(ra) if ra else None
            except ValueError:
                ra_f = None
            sleep(backoff_delay(attempt, retry_after=ra_f))
        except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as e:
            last = e
            if attempt == retries:
                raise
            sleep(backoff_delay(attempt))
    raise last  # pragma: no cover


def download(url: str, dest, *, timeout: float = 60, retries: int = 3, sleep=time.sleep, max_bytes: int = 25 * 1024 * 1024):
    """Download a file (e.g. a JPG) to dest. Returns number of bytes written."""
    last: Exception | None = None
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read(max_bytes + 1)
            if len(data) > max_bytes:
                raise ValueError("image larger than limit")
            with open(dest, "wb") as f:
                f.write(data)
            return len(data)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = e
            if isinstance(e, urllib.error.HTTPError) and e.code not in RETRY_STATUS:
                raise
            if attempt == retries:
                raise
            sleep(backoff_delay(attempt))
    raise last  # pragma: no cover
