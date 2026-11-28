"""Pydantic schemas for the admin availability windows API."""

from __future__ import annotations

from datetime import date, time

from pydantic import BaseModel, ConfigDict, model_validator


class AvailabilityCreate(BaseModel):
    """Body for ``POST /admin/availability``."""

    date: date
    start_time: time
    end_time: time

    @model_validator(mode="after")
    def end_after_start(self) -> AvailabilityCreate:
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class AvailabilityRead(BaseModel):
    """One dated working window."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    date: date
    start_time: time
    end_time: time
