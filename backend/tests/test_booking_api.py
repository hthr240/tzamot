"""POST /appointments: happy path, conflict 409, and logging."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from freezegun import freeze_time
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import get_db
from app.main import create_app
from app.models import Availability, AvailabilityDay, Base, Service
from app.services.slots import JERUSALEM
from tests.conftest import get_test_database_url

DAY = date(2026, 12, 15)


@dataclass
class BookingApi:
    client: TestClient
    session: Session


@pytest.fixture
def booking_api(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[BookingApi]:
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
            yield BookingApi(client=client, session=session)
    finally:
        app.dependency_overrides.clear()
        session.close()
        transaction.rollback()
        connection.close()


def _setup_service_and_window(session: Session, *, duration: int = 60) -> Service:
    service = Service(
        name="CI booking cut",
        duration_minutes=duration,
        price=Decimal("120.00"),
        is_active=True,
    )
    session.add(service)
    session.add(AvailabilityDay(date=DAY, confirmed=True))
    session.add(
        Availability(date=DAY, start_time=time(9, 0), end_time=time(13, 0)),
    )
    session.flush()
    return service


def _starts(hour: int, minute: int = 0) -> str:
    return datetime(2026, 12, 15, hour, minute, tzinfo=JERUSALEM).isoformat()


def _booking_body(
    service_id: int,
    starts_at: str,
    *,
    first_name: str = "Dana",
    last_name: str = "Cohen",
    phone: str = "0501234567",
) -> dict[str, object]:
    return {
        "service_id": service_id,
        "starts_at": starts_at,
        "client_first_name": first_name,
        "client_last_name": last_name,
        "client_phone": phone,
    }


@freeze_time("2026-12-01 08:00:00+02:00")
def test_post_appointment_creates_booking(
    booking_api: BookingApi,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _setup_service_and_window(booking_api.session)

    with caplog.at_level(logging.INFO, logger="app.services.booking"):
        response = booking_api.client.post(
            "/appointments",
            json=_booking_body(
                service.id,
                _starts(11, 0),
                first_name="  Dana  ",
                last_name=" Cohen ",
            ),
        )

    assert response.status_code == 201
    body = response.json()
    assert body["service_id"] == service.id
    assert body["client_first_name"] == "Dana"
    assert body["client_last_name"] == "Cohen"
    assert body["client_name"] == "Dana Cohen"
    assert body["client_phone"] == "0501234567"
    assert body["status"] == "booked"
    starts = datetime.fromisoformat(body["starts_at"].replace("Z", "+00:00"))
    ends = datetime.fromisoformat(body["ends_at"].replace("Z", "+00:00"))
    assert starts.astimezone(JERUSALEM).hour == 11
    assert ends.astimezone(JERUSALEM).hour == 12

    messages = [record.getMessage() for record in caplog.records]
    assert any(m.startswith("booking.started ") for m in messages)
    assert any(m.startswith("appointment.created ") for m in messages)
    assert any("05******67" in m for m in messages)


@freeze_time("2026-12-01 08:00:00+02:00")
def test_post_appointment_conflict_returns_409_with_code(
    booking_api: BookingApi,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _setup_service_and_window(booking_api.session, duration=60)

    first = booking_api.client.post(
        "/appointments",
        json=_booking_body(
            service.id,
            _starts(10, 0),
            first_name="First",
            last_name="Client",
            phone="0501111111",
        ),
    )
    assert first.status_code == 201

    with caplog.at_level(logging.WARNING, logger="app.services.booking"):
        conflict = booking_api.client.post(
            "/appointments",
            json=_booking_body(
                service.id,
                _starts(10, 30),
                first_name="Second",
                last_name="Client",
                phone="0502222222",
            ),
        )

    assert conflict.status_code == 409
    assert conflict.json() == {
        "detail": "Slot already taken",
        "code": "slot_taken",
    }
    assert any("booking.conflict" in record.getMessage() for record in caplog.records)


@freeze_time("2026-12-01 08:00:00+02:00")
def test_post_appointment_unknown_service_404(booking_api: BookingApi) -> None:
    response = booking_api.client.post(
        "/appointments",
        json=_booking_body(999_999, _starts(9, 0), first_name="X", last_name="Y"),
    )
    assert response.status_code == 404


@freeze_time("2026-12-01 08:00:00+02:00")
def test_post_appointment_rejects_naive_starts_at(booking_api: BookingApi) -> None:
    service = _setup_service_and_window(booking_api.session)
    response = booking_api.client.post(
        "/appointments",
        json=_booking_body(
            service.id,
            "2026-12-15T09:00:00",
            first_name="X",
            last_name="Y",
        ),
    )
    assert response.status_code == 422


@freeze_time("2026-12-01 08:00:00+02:00")
@pytest.mark.parametrize(
    "phone",
    [
        "051234567",  # too short
        "05123456789",  # too long
        "0412345678",  # not 05
        "05abcdef12",  # non-digits
        "05-1234567",  # punctuation
        "",
    ],
)
def test_post_appointment_rejects_invalid_phone(
    booking_api: BookingApi,
    phone: str,
) -> None:
    service = _setup_service_and_window(booking_api.session)
    response = booking_api.client.post(
        "/appointments",
        json=_booking_body(service.id, _starts(9, 0), phone=phone),
    )
    assert response.status_code == 422


@freeze_time("2026-12-01 08:00:00+02:00")
@pytest.mark.parametrize(
    ("first_name", "last_name"),
    [
        ("", "Cohen"),
        ("   ", "Cohen"),
        ("Dana", ""),
        ("Dana", "   "),
        ("", ""),
    ],
)
def test_post_appointment_rejects_blank_names(
    booking_api: BookingApi,
    first_name: str,
    last_name: str,
) -> None:
    service = _setup_service_and_window(booking_api.session)
    response = booking_api.client.post(
        "/appointments",
        json=_booking_body(
            service.id,
            _starts(9, 0),
            first_name=first_name,
            last_name=last_name,
        ),
    )
    assert response.status_code == 422


@freeze_time("2026-12-01 08:00:00+02:00")
def test_post_appointment_rejects_legacy_client_name_only(
    booking_api: BookingApi,
) -> None:
    service = _setup_service_and_window(booking_api.session)
    response = booking_api.client.post(
        "/appointments",
        json={
            "service_id": service.id,
            "starts_at": _starts(9, 0),
            "client_name": "Dana Cohen",
            "client_phone": "0501234567",
        },
    )
    assert response.status_code == 422
