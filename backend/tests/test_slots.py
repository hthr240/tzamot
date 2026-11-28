"""Edge-case coverage for the pure slot algorithm (booking-algorithm.md)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time

import pytest
from freezegun import freeze_time

from app.models.appointment import AppointmentStatus
from app.services.slots import (
    JERUSALEM,
    InactiveServiceError,
    available_slots,
    business_now,
    overlaps,
)

DAY = date(2026, 3, 15)
# Default clock: early on the fixture day so past-filtering does not empty results.
BEFORE_OPEN = datetime(2026, 3, 15, 8, 0, tzinfo=JERUSALEM)


@dataclass(frozen=True)
class FakeWindow:
    start_time: time
    end_time: time


@dataclass(frozen=True)
class FakeAppointment:
    starts_at: datetime
    ends_at: datetime
    status: str = AppointmentStatus.BOOKED


def _local(hour: int, minute: int = 0, day: date = DAY) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=JERUSALEM)


def _window(start: str, end: str) -> FakeWindow:
    sh, sm = map(int, start.split(":"))
    eh, em = map(int, end.split(":"))
    return FakeWindow(time(sh, sm), time(eh, em))


def _booked(
    start: str,
    end: str,
    *,
    status: str = AppointmentStatus.BOOKED,
) -> FakeAppointment:
    sh, sm = map(int, start.split(":"))
    eh, em = map(int, end.split(":"))
    return FakeAppointment(_local(sh, sm), _local(eh, em), status=status)


def _slots(
    *,
    duration: int,
    windows: list[FakeWindow],
    appointments: list[FakeAppointment] | None = None,
    day: date = DAY,
    step: int = 30,
    is_active: bool = True,
    now: datetime | None = BEFORE_OPEN,
) -> list[time]:
    return available_slots(
        day=day,
        duration_minutes=duration,
        windows=windows,
        appointments=appointments or [],
        step_minutes=step,
        is_active=is_active,
        now=now,
    )


def test_overlaps_half_open_touching_edges_do_not_overlap() -> None:
    a0, a1 = _local(9), _local(10)
    b0, b1 = _local(10), _local(11)
    assert not overlaps(a0, a1, b0, b1)
    assert overlaps(a0, a1, _local(9, 30), _local(10, 30))


def test_empty_day_returns_no_slots() -> None:
    assert _slots(duration=60, windows=[]) == []


def test_service_longer_than_window_returns_no_slots() -> None:
    assert _slots(duration=180, windows=[_window("09:00", "11:00")]) == []


def test_service_exactly_equal_to_window_returns_one_slot() -> None:
    assert _slots(duration=120, windows=[_window("09:00", "11:00")]) == [time(9, 0)]


def test_back_to_back_appointments_allow_touching_slot() -> None:
    # 30-min service; booking 10:00–11:00 → 09:30 ends at 10:00 and is valid.
    result = _slots(
        duration=30,
        windows=[_window("09:00", "13:00")],
        appointments=[_booked("10:00", "11:00")],
    )
    assert time(9, 30) in result
    assert time(10, 0) not in result
    assert time(11, 0) in result


def test_split_shift_candidates_never_span_the_gap() -> None:
    # Morning ends 12:00; afternoon starts 14:00. A 90-min service cannot
    # start at 11:00 (would end 12:30, past morning window) or bridge lunch.
    result = _slots(
        duration=90,
        windows=[_window("09:00", "12:00"), _window("14:00", "18:00")],
    )
    assert time(11, 0) not in result
    assert time(12, 0) not in result
    assert time(12, 30) not in result
    assert time(13, 0) not in result
    assert time(13, 30) not in result
    assert time(9, 0) in result
    assert time(10, 30) in result  # ends exactly 12:00
    assert time(14, 0) in result
    assert time(16, 30) in result  # ends exactly 18:00


def test_cancelled_appointments_do_not_block() -> None:
    result = _slots(
        duration=90,
        windows=[_window("09:00", "13:00")],
        appointments=[
            _booked("10:00", "11:00", status=AppointmentStatus.CANCELLED),
        ],
    )
    assert time(9, 0) in result
    assert time(10, 0) in result


def test_inactive_service_raises() -> None:
    with pytest.raises(InactiveServiceError):
        _slots(
            duration=30,
            windows=[_window("09:00", "13:00")],
            is_active=False,
        )


@freeze_time("2026-03-15 10:05:00", tz_offset=2)  # IST (no DST in March? Israel DST)
def test_today_excludes_past_start_times() -> None:
    # freezegun tz_offset is fixed; prefer an explicit ``now`` for clarity.
    now = datetime(2026, 3, 15, 10, 5, tzinfo=JERUSALEM)
    result = _slots(
        duration=30,
        windows=[_window("09:00", "13:00")],
        now=now,
    )
    assert time(9, 0) not in result
    assert time(9, 30) not in result
    assert time(10, 0) not in result
    assert time(10, 30) in result


def test_past_date_returns_empty() -> None:
    now = datetime(2026, 3, 15, 12, 0, tzinfo=JERUSALEM)
    assert (
        _slots(
            duration=30,
            windows=[_window("09:00", "13:00")],
            day=date(2026, 3, 14),
            now=now,
        )
        == []
    )


def test_appointment_overhanging_into_window_blocks() -> None:
    # Admin booked 08:30–09:30; morning window is 09:00–13:00.
    result = _slots(
        duration=60,
        windows=[_window("09:00", "13:00")],
        appointments=[_booked("08:30", "09:30")],
    )
    assert time(9, 0) not in result
    assert time(9, 30) in result


def test_worked_example_empty_day_90_minute_service() -> None:
    result = _slots(duration=90, windows=[_window("09:00", "13:00")])
    assert result == [
        time(9, 0),
        time(9, 30),
        time(10, 0),
        time(10, 30),
        time(11, 0),
        time(11, 30),
    ]


def test_worked_example_with_one_booking_90_minute_service() -> None:
    result = _slots(
        duration=90,
        windows=[_window("09:00", "13:00")],
        appointments=[_booked("10:00", "11:00")],
    )
    assert result == [time(11, 0), time(11, 30)]


def test_worked_example_short_service_same_booking() -> None:
    result = _slots(
        duration=30,
        windows=[_window("09:00", "13:00")],
        appointments=[_booked("10:00", "11:00")],
    )
    assert result == [
        time(9, 0),
        time(9, 30),
        time(11, 0),
        time(11, 30),
        time(12, 0),
        time(12, 30),
    ]


@freeze_time("2026-06-01 08:00:00+03:00")
def test_business_now_respects_frozen_clock() -> None:
    frozen = business_now()
    assert frozen.tzinfo is not None
    assert frozen.astimezone(JERUSALEM).hour == 8
    assert available_slots(
        day=date(2026, 6, 1),
        duration_minutes=30,
        windows=[_window("09:00", "10:00")],
        appointments=[],
    ) == [time(9, 0), time(9, 15), time(9, 30)]
