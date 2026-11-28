"""Pure slot-finding for a service on one calendar day (ADR-012)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime, time, timedelta
from typing import Protocol
from zoneinfo import ZoneInfo

from app.services.availability import JERUSALEM, business_today

# Re-export so callers/tests can import the business clock from one place.
__all__ = [
    "InactiveServiceError",
    "JERUSALEM",
    "available_slots",
    "business_now",
    "business_today",
    "overlaps",
]


class InactiveServiceError(ValueError):
    """Raised when slots are requested for a disabled service."""


class _BusyInterval(Protocol):
    """Minimal appointment shape the algorithm needs."""

    starts_at: datetime
    ends_at: datetime
    status: str


class _Window(Protocol):
    """Minimal availability-window shape (local times on ``day``)."""

    start_time: time
    end_time: time


def business_now(*, tz: ZoneInfo = JERUSALEM) -> datetime:
    """Return the current instant in the business timezone."""
    return datetime.now(tz)


def overlaps(
    start_a: datetime,
    end_a: datetime,
    start_b: datetime,
    end_b: datetime,
) -> bool:
    """Return True when half-open intervals ``[a)`` and ``[b)`` overlap."""
    return start_a < end_b and start_b < end_a


def available_slots(
    *,
    day: date,
    duration_minutes: int,
    windows: Sequence[_Window],
    appointments: Sequence[_BusyInterval],
    step_minutes: int = 30,
    is_active: bool = True,
    now: datetime | None = None,
    tz: ZoneInfo = JERUSALEM,
) -> list[time]:
    """Return valid local start times for ``duration_minutes`` on ``day``.

    Only ``status == "booked"`` appointments block. Candidates step by
    ``step_minutes`` inside each window and must fit entirely in that window.
    Past calendar days yield ``[]``; for today, starts at or before ``now``
    are dropped. Disabled services raise :class:`InactiveServiceError`.
    """
    if not is_active:
        raise InactiveServiceError("service is inactive")
    if duration_minutes < 1:
        raise ValueError("duration_minutes must be >= 1")
    if step_minutes < 1:
        raise ValueError("step_minutes must be >= 1")

    clock = now if now is not None else business_now(tz=tz)
    if clock.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    local_now = clock.astimezone(tz)
    today = local_now.date()

    if day < today:
        return []

    duration = timedelta(minutes=duration_minutes)
    step = timedelta(minutes=step_minutes)
    busy = [
        (a.starts_at.astimezone(tz), a.ends_at.astimezone(tz))
        for a in appointments
        if str(a.status) == "booked"
    ]

    slots: list[time] = []
    for window in windows:
        cursor = datetime.combine(day, window.start_time, tzinfo=tz)
        window_end = datetime.combine(day, window.end_time, tzinfo=tz)
        while cursor + duration <= window_end:
            candidate_end = cursor + duration
            if not any(
                overlaps(cursor, candidate_end, busy_start, busy_end)
                for busy_start, busy_end in busy
            ):
                if day > today or cursor > local_now:
                    slots.append(cursor.time())
            cursor += step

    return sorted(slots)
