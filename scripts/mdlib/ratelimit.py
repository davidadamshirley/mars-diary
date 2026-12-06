"""Rate limiter with injectable clock so it can be tested without sleeping."""
from __future__ import annotations

import time


class RateLimiter:
    """Allow at most `per_minute` calls per minute by enforcing a minimum spacing."""

    def __init__(self, per_minute: float, clock=time.monotonic, sleep=time.sleep):
        self.interval = 60.0 / per_minute if per_minute and per_minute > 0 else 0.0
        self.clock = clock
        self.sleep = sleep
        self._next = None

    def wait(self) -> float:
        """Block until the next call is allowed. Returns seconds slept."""
        now = self.clock()
        slept = 0.0
        if self._next is not None and now < self._next:
            slept = self._next - now
            self.sleep(slept)
            now = self._next
        self._next = now + self.interval
        return slept
