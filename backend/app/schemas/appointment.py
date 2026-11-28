"""Pydantic schemas for the appointments API."""

import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Local Israeli mobile: 05 + eight more digits (10 total).
ISRAELI_MOBILE_PHONE = re.compile(r"^05\d{8}$")


class AppointmentCreate(BaseModel):
    """Body for ``POST /appointments``."""

    service_id: int = Field(gt=0)
    starts_at: datetime
    client_name: str = Field(min_length=1, max_length=255)
    client_phone: str = Field(min_length=10, max_length=10)

    @field_validator("client_phone")
    @classmethod
    def validate_israeli_mobile(cls, value: str) -> str:
        """Require ``05XXXXXXXX`` (exactly 10 digits, starts with 05)."""
        phone = value.strip()
        if not ISRAELI_MOBILE_PHONE.fullmatch(phone):
            raise ValueError(
                "client_phone must be a 10-digit Israeli mobile starting with 05"
            )
        return phone


class AppointmentRead(BaseModel):
    """Appointment returned after booking."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    service_id: int
    client_name: str
    client_phone: str
    starts_at: datetime
    ends_at: datetime
    status: str


class AdminAppointmentRead(BaseModel):
    """Appointment row for the admin schedule (יומן)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    service_id: int
    service_name: str
    client_name: str
    client_phone: str
    starts_at: datetime
    ends_at: datetime
    status: str
