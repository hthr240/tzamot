"""Public appointment booking."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import ApiError
from app.schemas.appointment import AppointmentCreate, AppointmentRead
from app.services.booking import SlotUnavailableError, create_appointment
from app.services.slots import InactiveServiceError, ServiceNotFoundError

router = APIRouter(prefix="/appointments", tags=["appointments"])
DbSession = Annotated[Session, Depends(get_db)]


@router.post("", response_model=AppointmentRead, status_code=status.HTTP_201_CREATED)
def post_appointment(
    request: Request,
    body: AppointmentCreate,
    db: DbSession,
) -> AppointmentRead:
    """Book a slot after re-validating availability inside the DB transaction."""
    settings = request.app.state.settings
    try:
        appointment = create_appointment(
            db,
            service_id=body.service_id,
            starts_at=body.starts_at,
            client_first_name=body.client_first_name,
            client_last_name=body.client_last_name,
            client_phone=body.client_phone,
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
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except SlotUnavailableError as exc:
        raise ApiError(
            status.HTTP_409_CONFLICT,
            "Slot already taken",
            code="slot_taken",
        ) from exc
    return AppointmentRead.model_validate(appointment)
