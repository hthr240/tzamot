"""Admin list/add/delete for dated availability windows."""

from __future__ import annotations

import logging
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.models import Availability, AvailabilityDay
from app.schemas.availability import AvailabilityCreate, AvailabilityRead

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
