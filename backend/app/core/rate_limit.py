"""In-process sliding-window rate limit for client cancel/lookup routes."""

from __future__ import annotations

from collections import defaultdict, deque
from threading import Lock
from time import monotonic

from fastapi import Request, status

from app.core.errors import ApiError

# ADR-014: 20 requests / 15 minutes / client IP.
CANCEL_RATE_LIMIT_MAX_REQUESTS = 20
CANCEL_RATE_LIMIT_WINDOW_SECONDS = 15 * 60


class SlidingWindowRateLimiter:
    """Count hits per key inside a moving time window."""

    def __init__(self, max_requests: int, window_seconds: float) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def allow(self, key: str, *, now: float | None = None) -> bool:
        """Return True and record a hit when ``key`` is still under the limit."""
        clock = monotonic() if now is None else now
        cutoff = clock - self.window_seconds
        with self._lock:
            hits = self._hits[key]
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= self.max_requests:
                return False
            hits.append(clock)
            return True

    def reset(self) -> None:
        """Drop all recorded hits (used between tests)."""
        with self._lock:
            self._hits.clear()


cancel_rate_limiter = SlidingWindowRateLimiter(
    CANCEL_RATE_LIMIT_MAX_REQUESTS,
    CANCEL_RATE_LIMIT_WINDOW_SECONDS,
)


def reset_cancel_rate_limiter() -> None:
    """Clear cancel/lookup rate-limit state."""
    cancel_rate_limiter.reset()


def client_ip(request: Request) -> str:
    """Return the connecting client IP, or a stable fallback."""
    if request.client is None or not request.client.host:
        return "unknown"
    return request.client.host


def enforce_cancel_rate_limit(request: Request) -> None:
    """Reject lookup/cancel traffic over 20 requests / 15 minutes / IP."""
    if not cancel_rate_limiter.allow(client_ip(request)):
        raise ApiError(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many requests",
            code="rate_limited",
        )
