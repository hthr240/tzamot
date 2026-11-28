"""Admin list/add/delete and materialised week/day edits for availability."""

from __future__ import annotations

import logging
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.models import Availability, AvailabilityDay
from app.schemas.availability import (
    AvailabilityCreate,
    AvailabilityDayRead,
    AvailabilityDayReplace,
    AvailabilityGenerate,
    AvailabilityGenerateRead,
    AvailabilityRead,
    WeekConfirm,
    WeekConfirmRead,
)
from app.services.availability import (
    business_today,
    confirm_week,
    generate_from_template,
    replace_day_windows,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/availability", tags=["admin-availability"])
DbSession = Annotated[Session, Depends(get_db)]


@router.get("", response_model=list[AvailabilityRead])
def list_availability(
    db: DbSession,
    from_date: Annotated[date, Query(alias="from")],
    to_date: Annotated[date, Query(alias="to")],
) -> list[Availability]:
    """Return windows whose date falls in ``[from, to]`` inclusive."""
    if to_date < from_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="'to' must be on or after 'from'",
        )

    return list(
        db.scalars(
            select(Availability)
            .where(Availability.date >= from_date, Availability.date <= to_date)
            .order_by(Availability.date, Availability.start_time, Availability.id)
        ).all()
    )


@router.post("", response_model=AvailabilityRead, status_code=status.HTTP_201_CREATED)
def create_availability(body: AvailabilityCreate, db: DbSession) -> Availability:
    """Add a window. Creates the day row if needed; marks the day confirmed."""
    day = db.get(AvailabilityDay, body.date)
    if day is None:
        day = AvailabilityDay(date=body.date, confirmed=True)
        db.add(day)
    else:
        day.confirmed = True

    window = Availability(
        date=body.date,
        start_time=body.start_time,
        end_time=body.end_time,
    )
    db.add(window)
    db.commit()
    db.refresh(window)

    logger.info(
        "availability.created id=%s date=%s start_time=%s end_time=%s",
        window.id,
        window.date.isoformat(),
        window.start_time.isoformat(timespec="minutes"),
        window.end_time.isoformat(timespec="minutes"),
    )
    return window


@router.post("/generate", response_model=AvailabilityGenerateRead)
def generate_availability(
    body: AvailabilityGenerate,
    db: DbSession,
) -> AvailabilityGenerateRead:
    """Materialise the weekly template onto upcoming dates (skips confirmed days)."""
    start = body.from_date or business_today()
    result = generate_from_template(db, from_date=start, weeks=body.weeks)
    logger.info(
        "availability.generated from=%s to=%s days_written=%s days_skipped=%s",
        result.from_date.isoformat(),
        result.to_date.isoformat(),
        result.days_written,
        result.days_skipped,
    )
    return AvailabilityGenerateRead(
        from_date=result.from_date,
        to_date=result.to_date,
        days_written=result.days_written,
        days_skipped=result.days_skipped,
    )


@router.post("/weeks/confirm", response_model=WeekConfirmRead)
def confirm_availability_week(body: WeekConfirm, db: DbSession) -> WeekConfirmRead:
    """Mark a Sunday–Saturday week confirmed without changing windows."""
    try:
        dates = confirm_week(db, body.week_start)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    logger.info(
        "availability.week_confirmed week_start=%s dates=%s",
        body.week_start.isoformat(),
        ",".join(d.isoformat() for d in dates),
    )
    return WeekConfirmRead(week_start=body.week_start, dates_confirmed=dates)


@router.put("/days/{day}", response_model=AvailabilityDayRead)
def replace_availability_day(
    day: date,
    body: AvailabilityDayReplace,
    db: DbSession,
) -> AvailabilityDayRead:
    """Replace one date's windows (empty list = closed) and mark it confirmed."""
    windows = [(w.start_time, w.end_time) for w in body.windows]
    try:
        updated = replace_day_windows(db, day, windows)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    ordered = sorted(updated.windows, key=lambda row: (row.start_time, row.id))
    logger.info(
        "availability.day_replaced date=%s windows=%s confirmed=true",
        day.isoformat(),
        len(windows),
    )
    return AvailabilityDayRead(
        date=updated.date,
        confirmed=updated.confirmed,
        windows=ordered,
    )


@router.delete("/{window_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_availability(window_id: int, db: DbSession) -> None:
    """Remove one window. Marks the day confirmed so the generator leaves it alone."""
    window = db.get(Availability, window_id)
    if window is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Availability window not found",
        )

    day_date = window.date
    db.delete(window)

    day = db.get(AvailabilityDay, day_date)
    if day is not None:
        day.confirmed = True

    db.commit()
    logger.info(
        "availability.deleted id=%s date=%s",
        window_id,
        day_date.isoformat(),
    )
