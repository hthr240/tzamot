"""Slot-finding for a service on one calendar day (ADR-012)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime, time, timedelta
from typing import Protocol
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Appointment, Availability, Service
from app.services.availability import JERUSALEM, business_today

# Re-export so callers/tests can import the business clock from one place.
__all__ = [
    "InactiveServiceError",
    "JERUSALEM",
    "ServiceNotFoundError",
    "available_slots",
    "business_now",
    "business_today",
    "format_slot",
    "list_slots_for_service_date",
    "overlaps",
]


class ServiceNotFoundError(LookupError):
    """Raised when ``service_id`` does not exist."""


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


def format_slot(start: time) -> str:
    """Serialize a local start time as ``HH:MM`` for the API."""
    return start.strftime("%H:%M")


def appointments_overlapping_day(
    db: Session,
    day: date,
    *,
    tz: ZoneInfo = JERUSALEM,
) -> list[Appointment]:
    """Load appointments whose interval intersects the local calendar ``day``."""
    day_start = datetime.combine(day, time.min, tzinfo=tz)
    day_end = day_start + timedelta(days=1)
    return list(
        db.scalars(
            select(Appointment)
            .where(
                Appointment.starts_at < day_end,
                Appointment.ends_at > day_start,
            )
            .order_by(Appointment.starts_at, Appointment.id)
        ).all()
    )


def list_slots_for_service_date(
    db: Session,
    *,
    service_id: int,
    day: date,
    step_minutes: int,
    now: datetime | None = None,
    tz: ZoneInfo = JERUSALEM,
) -> list[time]:
    """Load service, windows, and appointments, then run :func:`available_slots`.

    Missing services raise :class:`ServiceNotFoundError`. Inactive services raise
    :class:`InactiveServiceError`.
    """
    service = db.scalars(select(Service).where(Service.id == service_id)).one_or_none()
    if service is None:
        raise ServiceNotFoundError(f"service {service_id} not found")

    windows = list(
        db.scalars(
            select(Availability)
            .where(Availability.date == day)
            .order_by(Availability.start_time, Availability.id)
        ).all()
    )
    appointments = appointments_overlapping_day(db, day, tz=tz)
    return available_slots(
        day=day,
        duration_minutes=service.duration_minutes,
        windows=windows,
        appointments=appointments,
        step_minutes=step_minutes,
        is_active=service.is_active,
        now=now,
        tz=tz,
    )
