"""Materialised availability helpers (ADR-008)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Availability, AvailabilityDay, WeeklyHours

JERUSALEM = ZoneInfo("Asia/Jerusalem")


def sunday_weekday(day: date) -> int:
    """Map a calendar date to ``weekly_hours.weekday`` (0 = Sunday … 6 = Saturday)."""
    return (day.weekday() + 1) % 7


def business_today() -> date:
    """Return today's date in Asia/Jerusalem."""
    return datetime.now(JERUSALEM).date()


@dataclass(frozen=True)
class GenerateResult:
    """Summary of a generator run."""

    from_date: date
    to_date: date
    days_written: int
    days_skipped: int


def load_weekly_template(db: Session) -> dict[int, list[tuple[time, time]]]:
    """Group template windows by weekday (0 = Sunday)."""
    rows = db.scalars(
        select(WeeklyHours).order_by(WeeklyHours.weekday, WeeklyHours.start_time)
    ).all()
    template: dict[int, list[tuple[time, time]]] = defaultdict(list)
    for row in rows:
        template[row.weekday].append((row.start_time, row.end_time))
    return template


def _get_day_with_windows(db: Session, day_date: date) -> AvailabilityDay | None:
    """Load a day and its windows so collection clears stay in sync."""
    return db.scalars(
        select(AvailabilityDay)
        .where(AvailabilityDay.date == day_date)
        .options(selectinload(AvailabilityDay.windows))
    ).one_or_none()


def _clear_windows(day: AvailabilityDay) -> None:
    """Remove every window via the relationship (delete-orphan)."""
    day.windows.clear()


def generate_from_template(
    db: Session,
    *,
    from_date: date,
    weeks: int,
) -> GenerateResult:
    """Copy ``weekly_hours`` onto ``weeks`` of dates starting at ``from_date``.

    Confirmed days are left untouched. Unconfirmed or missing days are rebuilt
    from the template (no template rows → closed day with an empty window list).
    """
    if weeks < 1:
        raise ValueError("weeks must be >= 1")

    span = weeks * 7
    to_date = from_date + timedelta(days=span - 1)
    template = load_weekly_template(db)
    written = 0
    skipped = 0

    for offset in range(span):
        day_date = from_date + timedelta(days=offset)
        day = _get_day_with_windows(db, day_date)
        if day is not None and day.confirmed:
            skipped += 1
            continue

        if day is None:
            day = AvailabilityDay(date=day_date, confirmed=False)
            db.add(day)
            db.flush()
        else:
            _clear_windows(day)
            day.confirmed = False

        for start_time, end_time in template.get(sunday_weekday(day_date), []):
            day.windows.append(
                Availability(
                    date=day_date,
                    start_time=start_time,
                    end_time=end_time,
                )
            )
        written += 1

    db.commit()
    return GenerateResult(
        from_date=from_date,
        to_date=to_date,
        days_written=written,
        days_skipped=skipped,
    )


def confirm_week(db: Session, week_start: date) -> list[date]:
    """Mark Sun–Sat as confirmed without changing windows."""
    if sunday_weekday(week_start) != 0:
        raise ValueError("week_start must be a Sunday")

    confirmed: list[date] = []
    for offset in range(7):
        day_date = week_start + timedelta(days=offset)
        day = db.get(AvailabilityDay, day_date)
        if day is None:
            day = AvailabilityDay(date=day_date, confirmed=True)
            db.add(day)
        else:
            day.confirmed = True
        confirmed.append(day_date)

    db.commit()
    return confirmed


def replace_day_windows(
    db: Session,
    day_date: date,
    windows: list[tuple[time, time]],
) -> AvailabilityDay:
    """Replace one date's windows and mark it confirmed (empty = day off)."""
    for start_time, end_time in windows:
        if end_time <= start_time:
            raise ValueError("end_time must be after start_time")

    day = _get_day_with_windows(db, day_date)
    if day is None:
        day = AvailabilityDay(date=day_date, confirmed=True)
        db.add(day)
        db.flush()
    else:
        _clear_windows(day)
        day.confirmed = True

    for start_time, end_time in windows:
        day.windows.append(
            Availability(
                date=day_date,
                start_time=start_time,
                end_time=end_time,
            )
        )

    db.commit()
    return _get_day_with_windows(db, day_date) or day
