"""Admin list and cancel appointments for the schedule views."""

from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.db import get_db
from app.models import Appointment, AppointmentStatus
from app.schemas.appointment import AdminAppointmentRead
from app.services.cancellation import mask_phone
from app.services.slots import JERUSALEM, business_now

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/appointments", tags=["admin-appointments"])
DbSession = Annotated[Session, Depends(get_db)]


def _range_bounds(from_date: date, to_date: date) -> tuple[datetime, datetime]:
    """Inclusive local calendar range as half-open [start, end) instants."""
    start = datetime.combine(from_date, time.min, tzinfo=JERUSALEM)
    end = datetime.combine(to_date + timedelta(days=1), time.min, tzinfo=JERUSALEM)
    return start, end


@router.get("", response_model=list[AdminAppointmentRead])
def list_appointments(
    db: DbSession,
    from_date: Annotated[date, Query(alias="from")],
    to_date: Annotated[date, Query(alias="to")],
) -> list[AdminAppointmentRead]:
    """Return booked appointments whose start falls in ``[from, to]`` (local days)."""
    if to_date < from_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="'to' must be on or after 'from'",
        )

    range_start, range_end = _range_bounds(from_date, to_date)
    rows = list(
        db.scalars(
            select(Appointment)
            .where(
                Appointment.status == AppointmentStatus.BOOKED,
                Appointment.starts_at >= range_start,
                Appointment.starts_at < range_end,
            )
            .options(selectinload(Appointment.service))
            .order_by(Appointment.starts_at, Appointment.id)
        ).all()
    )
    return [
        AdminAppointmentRead(
            id=row.id,
            service_id=row.service_id,
            service_name=row.service.name,
            client_first_name=row.client_first_name,
            client_last_name=row.client_last_name,
            client_name=row.client_name,
            client_phone=row.client_phone,
            starts_at=row.starts_at,
            ends_at=row.ends_at,
            status=row.status,
        )
        for row in rows
    ]


@router.delete("/{appointment_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_appointment(appointment_id: int, db: DbSession) -> Response:
    """Soft-cancel an appointment (admin is exempt from the 24h client rule)."""
    appointment = db.scalars(
        select(Appointment)
        .where(Appointment.id == appointment_id)
        .options(selectinload(Appointment.service))
    ).one_or_none()
    if appointment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found",
        )

    if appointment.status != AppointmentStatus.CANCELLED:
        appointment.status = AppointmentStatus.CANCELLED
        appointment.cancelled_at = business_now()
        db.commit()
        logger.info(
            "appointment.cancelled_by_admin id=%s service_id=%s starts_at=%s "
            "client_phone=%s",
            appointment.id,
            appointment.service_id,
            appointment.starts_at.astimezone(JERUSALEM).isoformat(timespec="minutes"),
            mask_phone(appointment.client_phone),
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
