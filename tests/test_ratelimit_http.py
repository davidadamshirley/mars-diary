import io
import json
import urllib.error

import pytest

from mdlib.http import backoff_delay, request_json
from mdlib.ratelimit import RateLimiter


class Clock:
    def __init__(self):
        self.t = 1000.0
        self.slept = []

    def now(self):
        return self.t

    def sleep(self, s):
        self.slept.append(s)
        self.t += s


def test_rate_limiter_spaces_calls():
    c = Clock()
    rl = RateLimiter(30, clock=c.now, sleep=c.sleep)  # 2s spacing
    assert rl.wait() == 0
    assert rl.wait() == pytest.approx(2.0)
    c.t += 5                                           # idle: no wait needed
    assert rl.wait() == 0
    assert rl.wait() == pytest.approx(2.0)
    assert c.slept == [pytest.approx(2.0)] * 2


def test_rate_limiter_unlimited():
    c = Clock()
    rl = RateLimiter(0, clock=c.now, sleep=c.sleep)
    for _ in range(5):
        rl.wait()
    assert c.slept == []


def test_backoff_exponential_capped_and_retry_after():
    assert [backoff_delay(i, base=2, cap=30) for i in range(5)] == [2, 4, 8, 16, 30]
    assert backoff_delay(0, base=2, cap=60, retry_after=20) == 20
    assert backoff_delay(0, base=2, cap=10, retry_after=99) == 10


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def http_error(code, retry_after=None):
    hdrs = {"Retry-After": retry_after} if retry_after else {}
    return urllib.error.HTTPError("u", code, "x", hdrs, io.BytesIO(b"{}"))


def test_request_json_retries_429_then_succeeds():
    seq = [http_error(429, "7"), http_error(503), FakeResp(json.dumps({"ok": 1}).encode())]
    slept = []

    def opener(req, timeout):
        r = seq.pop(0)
        if isinstance(r, Exception):
            raise r
        return r

    out = request_json("https://x.test", opener=opener, sleep=slept.append, retries=4)
    assert out == {"ok": 1} and slept == [7.0, 4.0]


def test_request_json_gives_up_and_does_not_retry_4xx():
    calls = []

    def opener(req, timeout):
        calls.append(1)
        raise http_error(400)

    with pytest.raises(urllib.error.HTTPError):
        request_json("https://x.test", opener=opener, sleep=lambda s: None, retries=4)
    assert len(calls) == 1
    calls.clear()

    def always_500(req, timeout):
        calls.append(1)
        raise http_error(500)

    with pytest.raises(urllib.error.HTTPError):
        request_json("https://x.test", opener=always_500, sleep=lambda s: None, retries=2)
    assert len(calls) == 3
