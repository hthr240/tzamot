"""Create appointments with in-transaction slot re-validation."""

from __future__ import annotations

import logging
from datetime import datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.models import Appointment, AppointmentStatus, Service, combine_client_name
from app.services.cancellation import (
    generate_cancel_token,
    hash_cancel_token,
    mask_phone,
)
from app.services.slots import (
    JERUSALEM,
    InactiveServiceError,
    ServiceNotFoundError,
    list_slots_for_service_date,
)

logger = logging.getLogger(__name__)


class SlotUnavailableError(Exception):
    """The requested start is not a valid free slot right now."""


def _local_start_minute(starts_at: datetime) -> tuple[datetime, time]:
    """Normalize to Asia/Jerusalem and truncate to minute precision."""
    if starts_at.tzinfo is None:
        raise ValueError("starts_at must be timezone-aware")
    local = starts_at.astimezone(JERUSALEM).replace(second=0, microsecond=0)
    return local, time(local.hour, local.minute)


def create_appointment(
    db: Session,
    *,
    service_id: int,
    starts_at: datetime,
    client_first_name: str,
    client_last_name: str,
    client_phone: str,
    step_minutes: int,
    now: datetime | None = None,
) -> tuple[Appointment, str]:
    """Insert a booked appointment after re-checking the slot in this session.

    Returns the row and the raw cancel token (shown once to the client).
    Raises :class:`ServiceNotFoundError`, :class:`InactiveServiceError`,
    :class:`ValueError` (naive ``starts_at``), or :class:`SlotUnavailableError`.
    """
    local_start, start_minute = _local_start_minute(starts_at)
    logger.info(
        "booking.started service_id=%s starts_at=%s client_phone=%s",
        service_id,
        local_start.isoformat(timespec="minutes"),
        mask_phone(client_phone),
    )

    service = db.scalars(select(Service).where(Service.id == service_id)).one_or_none()
    if service is None:
        raise ServiceNotFoundError(f"service {service_id} not found")
    if not service.is_active:
        raise InactiveServiceError("service is inactive")

    try:
        valid = list_slots_for_service_date(
            db,
            service_id=service_id,
            day=local_start.date(),
            step_minutes=step_minutes,
            now=now,
        )
    except (ServiceNotFoundError, InactiveServiceError):
        raise

    if start_minute not in valid:
        logger.warning(
            "booking.conflict service_id=%s starts_at=%s reason=%s",
            service_id,
            local_start.isoformat(timespec="minutes"),
            "slot already taken",
        )
        raise SlotUnavailableError("slot already taken")

    ends_at = local_start + timedelta(minutes=service.duration_minutes)
    first_name = client_first_name.strip()
    last_name = client_last_name.strip()
    raw_token = generate_cancel_token()
    appointment = Appointment(
        service_id=service.id,
        client_first_name=first_name,
        client_last_name=last_name,
        client_name=combine_client_name(first_name, last_name),
        client_phone=client_phone.strip(),
        starts_at=local_start,
        ends_at=ends_at,
        status=AppointmentStatus.BOOKED,
        cancel_token_hash=hash_cancel_token(raw_token),
    )
    db.add(appointment)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if "no_overlapping_appointments" not in str(exc.orig):
            raise
        logger.warning(
            "booking.conflict service_id=%s starts_at=%s reason=%s",
            service_id,
            local_start.isoformat(timespec="minutes"),
            "slot already taken",
        )
        raise SlotUnavailableError("slot already taken") from exc
    except OperationalError as exc:
        # Concurrent GiST exclusion checks can deadlock; the victim loses the race.
        db.rollback()
        orig = str(getattr(exc, "orig", exc)).lower()
        if "deadlock" not in orig:
            raise
        logger.warning(
            "booking.conflict service_id=%s starts_at=%s reason=%s",
            service_id,
            local_start.isoformat(timespec="minutes"),
            "slot already taken",
        )
        raise SlotUnavailableError("slot already taken") from exc
    db.refresh(appointment)

    logger.info(
        "appointment.created id=%s service_id=%s starts_at=%s client_phone=%s",
        appointment.id,
        appointment.service_id,
        local_start.isoformat(timespec="minutes"),
        mask_phone(appointment.client_phone),
    )
    return appointment, raw_token
