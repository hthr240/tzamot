"""Pydantic schemas for the appointments API."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class AppointmentCreate(BaseModel):
    """Body for ``POST /appointments``."""

    service_id: int = Field(gt=0)
    starts_at: datetime
    client_name: str = Field(min_length=1, max_length=255)
    client_phone: str = Field(min_length=9, max_length=32)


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
