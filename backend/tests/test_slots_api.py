"""GET /slots integration tests against controlled + seeded data."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from freezegun import freeze_time
from sqlalchemy import select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import get_db
from app.main import create_app
from app.models import (
    Appointment,
    AppointmentStatus,
    Availability,
    AvailabilityDay,
    Base,
    Service,
)
from app.services.slots import JERUSALEM
from scripts.seed_test_db import APPOINTMENT_DAY, CLOSED_DAY, seed
from tests.conftest import get_test_database_url

# Outside the CI seed window (1–14 November 2026).
DAY = date(2026, 12, 10)


@dataclass
class SlotsApi:
    client: TestClient
    session: Session


@pytest.fixture
def slots_api(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[SlotsApi]:
    """API client with a savepoint session so route commits still roll back."""
    Base.metadata.create_all(test_engine)
    monkeypatch.delenv("ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    settings = Settings(
        env="local",
        database_url=get_test_database_url(),
        log_level="INFO",
        admin_token="test-admin-token",
        slot_step_minutes=30,
        _env_file=None,
    )
    app = create_app(settings)

    connection = test_engine.connect()
    transaction = connection.begin()
    session = Session(
        bind=connection,
        autoflush=False,
        autocommit=False,
        join_transaction_mode="create_savepoint",
    )

    def override_get_db() -> Iterator[Session]:
        yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield SlotsApi(client=client, session=session)
    finally:
        app.dependency_overrides.clear()
        session.close()
        transaction.rollback()
        connection.close()


def _add_service(
    session: Session,
    *,
    name: str,
    duration: int,
    is_active: bool = True,
) -> Service:
    service = Service(
        name=name,
        duration_minutes=duration,
        price=Decimal("100.00"),
        is_active=is_active,
    )
    session.add(service)
    session.flush()
    return service


def _add_window(session: Session, day: date, start: time, end: time) -> None:
    if session.get(AvailabilityDay, day) is None:
        session.add(AvailabilityDay(date=day, confirmed=True))
    session.add(Availability(date=day, start_time=start, end_time=end))
    session.flush()


def _book(
    session: Session,
    service: Service,
    start: datetime,
    end: datetime,
    *,
    status: AppointmentStatus = AppointmentStatus.BOOKED,
) -> None:
    session.add(
        Appointment(
            service_id=service.id,
            client_first_name="Test",
            client_last_name="Client",
            client_name="Test Client",
            client_phone="0500000000",
            starts_at=start,
            ends_at=end,
            status=status,
        )
    )
    session.flush()


def test_get_slots_returns_sorted_start_times(slots_api: SlotsApi) -> None:
    service = _add_service(slots_api.session, name="CI slots cut", duration=90)
    _add_window(slots_api.session, DAY, time(9, 0), time(13, 0))

    with freeze_time("2026-12-01 08:00:00+02:00"):
        response = slots_api.client.get(
            "/slots",
            params={"service_id": service.id, "date": DAY.isoformat()},
        )

    assert response.status_code == 200
    assert response.json() == [
        "09:00",
        "09:30",
        "10:00",
        "10:30",
        "11:00",
        "11:30",
    ]


def test_get_slots_excludes_busy_and_keeps_back_to_back(slots_api: SlotsApi) -> None:
    service = _add_service(slots_api.session, name="CI slots touch", duration=30)
    _add_window(slots_api.session, DAY, time(9, 0), time(13, 0))
    _book(
        slots_api.session,
        service,
        datetime(2026, 12, 10, 10, 0, tzinfo=JERUSALEM),
        datetime(2026, 12, 10, 11, 0, tzinfo=JERUSALEM),
    )

    with freeze_time("2026-12-01 08:00:00+02:00"):
        response = slots_api.client.get(
            "/slots",
            params={"service_id": service.id, "date": DAY.isoformat()},
        )

    assert response.status_code == 200
    assert response.json() == [
        "09:00",
        "09:30",
        "11:00",
        "11:30",
        "12:00",
        "12:30",
    ]


def test_get_slots_unknown_service_404(slots_api: SlotsApi) -> None:
    response = slots_api.client.get(
        "/slots",
        params={"service_id": 999_999, "date": DAY.isoformat()},
    )
    assert response.status_code == 404
    assert response.json()["detail"] == "Service not found"


def test_get_slots_inactive_service_404(slots_api: SlotsApi) -> None:
    service = _add_service(
        slots_api.session,
        name="CI slots inactive",
        duration=30,
        is_active=False,
    )
    _add_window(slots_api.session, DAY, time(9, 0), time(12, 0))

    response = slots_api.client.get(
        "/slots",
        params={"service_id": service.id, "date": DAY.isoformat()},
    )
    assert response.status_code == 404
    assert response.json()["detail"] == "Service not found"


def test_get_slots_past_date_returns_empty(slots_api: SlotsApi) -> None:
    service = _add_service(slots_api.session, name="CI slots past", duration=30)
    past = date(2026, 11, 20)
    _add_window(slots_api.session, past, time(9, 0), time(12, 0))

    with freeze_time("2026-12-01 08:00:00+02:00"):
        response = slots_api.client.get(
            "/slots",
            params={"service_id": service.id, "date": past.isoformat()},
        )

    assert response.status_code == 200
    assert response.json() == []


def test_get_slots_today_excludes_past_times(
    slots_api: SlotsApi,
    freeze_jerusalem,
) -> None:
    service = _add_service(slots_api.session, name="CI slots today", duration=30)
    _add_window(slots_api.session, DAY, time(9, 0), time(13, 0))

    with freeze_jerusalem("2026-12-10 10:05:00+02:00"):
        response = slots_api.client.get(
            "/slots",
            params={"service_id": service.id, "date": DAY.isoformat()},
        )
    assert response.status_code == 200
    body = response.json()
    assert "09:00" not in body
    assert "10:00" not in body
    assert "10:30" in body


def test_get_slots_against_seeded_appointment_day(slots_api: SlotsApi) -> None:
    """Seed appointments use UTC wall times; assert via Jerusalem conversion."""
    seed(slots_api.session)

    touch_up = slots_api.session.scalars(
        select(Service).where(Service.name == "Touch-up")
    ).one()
    # Seed times are tzinfo=UTC with hour 9 → 11:00 Asia/Jerusalem in November.
    local_busy_starts = {
        datetime(2026, 11, 2, hour, 0, tzinfo=ZoneInfo("UTC"))
        .astimezone(JERUSALEM)
        .strftime("%H:%M")
        for hour in (9, 10, 13)
    }

    with freeze_time("2026-10-01 08:00:00+03:00"):
        response = slots_api.client.get(
            "/slots",
            params={
                "service_id": touch_up.id,
                "date": APPOINTMENT_DAY.isoformat(),
            },
        )
        closed = slots_api.client.get(
            "/slots",
            params={"service_id": touch_up.id, "date": CLOSED_DAY.isoformat()},
        )

    assert response.status_code == 200
    slots = response.json()
    assert slots == sorted(slots)
    for busy in local_busy_starts:
        assert busy not in slots
    assert closed.status_code == 200
    assert closed.json() == []


def test_get_slots_missing_query_params_422(slots_api: SlotsApi) -> None:
    assert slots_api.client.get("/slots").status_code == 422
