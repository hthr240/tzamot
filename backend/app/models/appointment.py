"""Booked or cancelled client appointments."""

from __future__ import annotations

import enum
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.service import Service

# Each name part is capped so the combined display name still fits in 255.
CLIENT_NAME_PART_MAX_LENGTH = 100
CLIENT_NAME_MAX_LENGTH = 255


def combine_client_name(first_name: str, last_name: str) -> str:
    """Return the stored display name from first and last name parts."""
    return f"{first_name.strip()} {last_name.strip()}".strip()


class AppointmentStatus(enum.StrEnum):
    """Soft lifecycle for an appointment. Rows are never hard-deleted."""

    BOOKED = "booked"
    CANCELLED = "cancelled"


class Appointment(Base):
    """A reservation for one service at a concrete time range.

    PostgreSQL also enforces non-overlap for ``status = booked`` via the
    ``no_overlapping_appointments`` exclusion constraint (Alembic + ``btree_gist``).
    """

    __tablename__ = "appointments"

    id: Mapped[int] = mapped_column(primary_key=True)
    service_id: Mapped[int] = mapped_column(
        ForeignKey("services.id"),
        nullable=False,
    )
    client_first_name: Mapped[str] = mapped_column(
        String(CLIENT_NAME_PART_MAX_LENGTH),
        nullable=False,
    )
    client_last_name: Mapped[str] = mapped_column(
        String(CLIENT_NAME_PART_MAX_LENGTH),
        nullable=False,
    )
    # Display name kept for יומן / confirmation: always "{first} {last}" on write.
    client_name: Mapped[str] = mapped_column(
        String(CLIENT_NAME_MAX_LENGTH),
        nullable=False,
    )
    client_phone: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    starts_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        index=True,
    )
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[AppointmentStatus] = mapped_column(
        Enum(
            AppointmentStatus,
            name="appointment_status",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        default=AppointmentStatus.BOOKED,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    # SHA-256 hex of the client cancel token (ADR-014). NULL on legacy rows.
    cancel_token_hash: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        unique=True,
        index=True,
    )

    service: Mapped[Service] = relationship()
