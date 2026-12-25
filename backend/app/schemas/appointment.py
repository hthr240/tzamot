"""Pydantic schemas for the appointments API."""

import re
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.models.appointment import CLIENT_NAME_PART_MAX_LENGTH

# Local Israeli mobile: 05 + eight more digits (10 total).
ISRAELI_MOBILE_PHONE = re.compile(r"^05\d{8}$")


def normalize_israeli_mobile(value: str) -> str:
    """Strip and require ``05XXXXXXXX`` (exactly 10 digits, starts with 05)."""
    phone = value.strip()
    if not ISRAELI_MOBILE_PHONE.fullmatch(phone):
        raise ValueError(
            "client_phone must be a 10-digit Israeli mobile starting with 05"
        )
    return phone


ClientNamePart = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=CLIENT_NAME_PART_MAX_LENGTH,
    ),
]


class AppointmentCreate(BaseModel):
    """Body for ``POST /appointments``."""

    service_id: int = Field(gt=0)
    starts_at: datetime
    client_first_name: ClientNamePart
    client_last_name: ClientNamePart
    client_phone: str = Field(min_length=10, max_length=10)

    @field_validator("client_phone")
    @classmethod
    def validate_israeli_mobile(cls, value: str) -> str:
        """Require ``05XXXXXXXX`` (exactly 10 digits, starts with 05)."""
        return normalize_israeli_mobile(value)


class AppointmentRead(BaseModel):
    """Appointment returned after booking."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    service_id: int
    client_first_name: str
    client_last_name: str
    client_name: str
    client_phone: str
    starts_at: datetime
    ends_at: datetime
    status: str


class AppointmentCreated(AppointmentRead):
    """``201`` body for ``POST /appointments``: booking fields plus the raw token."""

    cancel_token: str


class AppointmentLookupRequest(BaseModel):
    """Phone + last name body for fallback lookup and cancel."""

    client_phone: str = Field(min_length=10, max_length=10)
    client_last_name: ClientNamePart

    @field_validator("client_phone")
    @classmethod
    def validate_israeli_mobile(cls, value: str) -> str:
        """Reuse the booking phone rule: strip, then ``05XXXXXXXX``."""
        return normalize_israeli_mobile(value)


class AppointmentSummary(BaseModel):
    """Minimal appointment view for cancel lookup (no phone or last name)."""

    id: int
    service_id: int
    service_name: str
    starts_at: datetime
    ends_at: datetime
    status: str
    cancellable: bool


class AppointmentLookupResponse(BaseModel):
    """``POST /appointments/lookup`` payload."""

    appointments: list[AppointmentSummary]


class AdminAppointmentRead(BaseModel):
    """Appointment row for the admin schedule (יומן)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    service_id: int
    service_name: str
    client_first_name: str
    client_last_name: str
    client_name: str
    client_phone: str
    starts_at: datetime
    ends_at: datetime
    status: str
