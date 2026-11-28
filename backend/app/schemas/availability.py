"""Pydantic schemas for the admin availability windows API."""

from __future__ import annotations

from datetime import date, time

from pydantic import BaseModel, ConfigDict, Field, model_validator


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


class AvailabilityWindowInput(BaseModel):
    """One window inside a day replace body."""

    start_time: time
    end_time: time

    @model_validator(mode="after")
    def end_after_start(self) -> AvailabilityWindowInput:
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class AvailabilityDayReplace(BaseModel):
    """Body for ``PUT /admin/availability/days/{date}`` — empty windows = day off."""

    windows: list[AvailabilityWindowInput] = Field(default_factory=list)


class AvailabilityDayRead(BaseModel):
    """One materialised day with its windows."""

    model_config = ConfigDict(from_attributes=True)

    date: date
    confirmed: bool
    windows: list[AvailabilityRead]


class WeekConfirm(BaseModel):
    """Body for ``POST /admin/availability/weeks/confirm``."""

    week_start: date


class WeekConfirmRead(BaseModel):
    """Result of confirming a Sunday–Saturday week."""

    week_start: date
    dates_confirmed: list[date]


class AvailabilityGenerate(BaseModel):
    """Body for ``POST /admin/availability/generate``."""

    weeks: int = Field(default=2, ge=1, le=12)
    from_date: date | None = Field(
        default=None,
        description="First date to materialise; defaults to today in Asia/Jerusalem.",
    )


class AvailabilityGenerateRead(BaseModel):
    """Summary of a generator run."""

    from_date: date
    to_date: date
    days_written: int
    days_skipped: int
