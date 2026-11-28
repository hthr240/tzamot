"""Public slot listing for a service on one date."""

from datetime import date as Date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.services.slots import (
    InactiveServiceError,
    ServiceNotFoundError,
    format_slot,
    list_slots_for_service_date,
)

router = APIRouter(prefix="/slots", tags=["slots"])
DbSession = Annotated[Session, Depends(get_db)]


@router.get("")
def get_slots(
    request: Request,
    db: DbSession,
    service_id: int,
    date: Date,
) -> list[str]:
    """Return sorted valid start times (``HH:MM``) for ``service_id`` on ``date``.

    Missing or disabled services → 404. Past calendar dates → ``[]``. Times that
    are already in the past on today (Asia/Jerusalem) are omitted.
    """
    settings = request.app.state.settings
    try:
        slots = list_slots_for_service_date(
            db,
            service_id=service_id,
            day=date,
            step_minutes=settings.slot_step_minutes,
        )
    except ServiceNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Service not found",
        ) from exc
    except InactiveServiceError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Service not found",
        ) from exc
    return [format_slot(start) for start in slots]
