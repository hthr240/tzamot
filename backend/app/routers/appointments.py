"""Public appointment booking, lookup, and client cancellation."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import ApiError
from app.core.rate_limit import enforce_cancel_rate_limit
from app.schemas.appointment import (
    AppointmentCreate,
    AppointmentCreated,
    AppointmentLookupRequest,
    AppointmentLookupResponse,
    AppointmentRead,
    AppointmentSummary,
)
from app.services.booking import SlotUnavailableError, create_appointment
from app.services.cancellation import (
    NOT_FOUND_CODE,
    NOT_FOUND_DETAIL,
    TOO_LATE_CODE,
    TOO_LATE_DETAIL,
    AppointmentNotFoundError,
    CancellationTooLateError,
    appointment_summary,
    cancel_appointment_for_client,
    lookup_by_phone_and_last_name,
    lookup_by_token,
)
from app.services.slots import InactiveServiceError, ServiceNotFoundError

router = APIRouter(prefix="/appointments", tags=["appointments"])
DbSession = Annotated[Session, Depends(get_db)]
CancelRateLimit = Annotated[None, Depends(enforce_cancel_rate_limit)]

_CANCEL_TOKEN_HEADER = "x-cancel-token"


def _not_found() -> ApiError:
    return ApiError(
        status.HTTP_404_NOT_FOUND,
        NOT_FOUND_DETAIL,
        code=NOT_FOUND_CODE,
    )


@router.post("", response_model=AppointmentCreated, status_code=status.HTTP_201_CREATED)
def post_appointment(
    request: Request,
    body: AppointmentCreate,
    db: DbSession,
) -> AppointmentCreated:
    """Book a slot after re-validating availability inside the DB transaction."""
    settings = request.app.state.settings
    try:
        appointment, cancel_token = create_appointment(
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
    payload = AppointmentRead.model_validate(appointment).model_dump()
    payload["cancel_token"] = cancel_token
    return AppointmentCreated.model_validate(payload)


@router.get("/lookup", response_model=AppointmentSummary)
def get_appointment_lookup(
    db: DbSession,
    _rate_limit: CancelRateLimit,
    token: str | None = None,
) -> AppointmentSummary:
    """Look up one appointment by raw cancel token. No phone or last name."""
    try:
        appointment = lookup_by_token(db, token)
    except AppointmentNotFoundError as exc:
        raise _not_found() from exc
    return AppointmentSummary.model_validate(appointment_summary(appointment))


@router.post("/lookup", response_model=AppointmentLookupResponse)
def post_appointment_lookup(
    body: AppointmentLookupRequest,
    db: DbSession,
    _rate_limit: CancelRateLimit,
) -> AppointmentLookupResponse:
    """Fallback lookup: upcoming booked rows for this phone and last name."""
    rows = lookup_by_phone_and_last_name(
        db,
        client_phone=body.client_phone,
        client_last_name=body.client_last_name,
    )
    return AppointmentLookupResponse(
        appointments=[
            AppointmentSummary.model_validate(appointment_summary(row)) for row in rows
        ]
    )


async def _client_cancel_proof(
    request: Request,
) -> tuple[str | None, str | None, str | None]:
    """Return exactly one proof, or ``(None, None, None)`` when missing/invalid."""
    header_token = request.headers.get(_CANCEL_TOKEN_HEADER)
    raw_body = await request.body()
    body_present = bool(raw_body.strip())
    token_present = header_token is not None

    if token_present and body_present:
        return None, None, None
    if token_present:
        token = header_token.strip()
        if not token:
            return None, None, None
        return token, None, None
    if not body_present:
        return None, None, None

    try:
        parsed: Any = json.loads(raw_body)
        proof = AppointmentLookupRequest.model_validate(parsed)
    except (json.JSONDecodeError, ValidationError, TypeError, ValueError):
        return None, None, None
    return None, proof.client_phone, proof.client_last_name


@router.delete("/{appointment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_appointment(
    appointment_id: int,
    request: Request,
    db: DbSession,
    _rate_limit: CancelRateLimit,
) -> Response:
    """Soft-cancel when the client proves ownership and the 24h rule allows it."""
    raw_token, client_phone, client_last_name = await _client_cancel_proof(request)
    if raw_token is None and client_phone is None:
        raise _not_found()
    try:
        cancel_appointment_for_client(
            db,
            appointment_id,
            raw_token=raw_token,
            client_phone=client_phone,
            client_last_name=client_last_name,
        )
    except AppointmentNotFoundError as exc:
        raise _not_found() from exc
    except CancellationTooLateError as exc:
        raise ApiError(
            status.HTTP_409_CONFLICT,
            TOO_LATE_DETAIL,
            code=TOO_LATE_CODE,
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
