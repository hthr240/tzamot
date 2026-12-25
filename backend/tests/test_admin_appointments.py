"""Admin GET/DELETE /admin/appointments."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import get_db
from app.main import create_app
from app.models import Appointment, AppointmentStatus, Base, Service
from app.services.slots import JERUSALEM
from tests.conftest import get_test_database_url

ADMIN_HEADERS = {"Authorization": "Bearer test-admin-token"}
DAY = date(2026, 12, 18)


@dataclass
class AdminAppointmentsApi:
    client: TestClient
    session: Session


@pytest.fixture
def admin_appts(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[AdminAppointmentsApi]:
    Base.metadata.create_all(test_engine)
    monkeypatch.delenv("ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    settings = Settings(
        env="local",
        database_url=get_test_database_url(),
        log_level="INFO",
        admin_token="test-admin-token",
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
            yield AdminAppointmentsApi(client=client, session=session)
    finally:
        app.dependency_overrides.clear()
        session.close()
        if transaction.is_active:
            transaction.rollback()
        connection.close()


def _service(session: Session, name: str = "CI admin cut") -> Service:
    service = Service(
        name=name,
        duration_minutes=60,
        price=Decimal("100.00"),
        is_active=True,
    )
    session.add(service)
    session.flush()
    return service


def _book(
    session: Session,
    service: Service,
    *,
    hour: int,
    day: date = DAY,
    status: AppointmentStatus = AppointmentStatus.BOOKED,
    first_name: str = "Client",
    last_name: str = "Test",
    phone: str = "0501234567",
) -> Appointment:
    starts = datetime(day.year, day.month, day.day, hour, 0, tzinfo=JERUSALEM)
    ends = datetime(day.year, day.month, day.day, hour + 1, 0, tzinfo=JERUSALEM)
    row = Appointment(
        service_id=service.id,
        client_first_name=first_name,
        client_last_name=last_name,
        client_name=f"{first_name} {last_name}",
        client_phone=phone,
        starts_at=starts,
        ends_at=ends,
        status=status,
        cancelled_at=(starts if status == AppointmentStatus.CANCELLED else None),
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


def test_list_requires_auth(admin_appts: AdminAppointmentsApi) -> None:
    response = admin_appts.client.get(
        "/admin/appointments",
        params={"from": DAY.isoformat(), "to": DAY.isoformat()},
    )
    assert response.status_code == 401


def test_list_range_returns_booked_with_service_name(
    admin_appts: AdminAppointmentsApi,
) -> None:
    service = _service(admin_appts.session)
    _book(
        admin_appts.session,
        service,
        hour=10,
        first_name="Dana",
        last_name="Cohen",
    )
    _book(
        admin_appts.session,
        service,
        hour=14,
        status=AppointmentStatus.CANCELLED,
        first_name="Cancelled",
        last_name="Client",
    )
    other_day = date(2026, 12, 19)
    _book(
        admin_appts.session,
        service,
        hour=11,
        day=other_day,
        first_name="Outside",
        last_name="Client",
    )

    response = admin_appts.client.get(
        "/admin/appointments",
        headers=ADMIN_HEADERS,
        params={"from": DAY.isoformat(), "to": DAY.isoformat()},
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body) == 1
    assert body[0]["client_first_name"] == "Dana"
    assert body[0]["client_last_name"] == "Cohen"
    assert body[0]["client_name"] == "Dana Cohen"
    assert body[0]["service_name"] == "CI admin cut"
    assert body[0]["status"] == "booked"


def test_list_rejects_inverted_range(admin_appts: AdminAppointmentsApi) -> None:
    response = admin_appts.client.get(
        "/admin/appointments",
        headers=ADMIN_HEADERS,
        params={"from": "2026-12-20", "to": "2026-12-18"},
    )
    assert response.status_code == 422


def test_cancel_soft_deletes_and_logs(
    admin_appts: AdminAppointmentsApi,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _service(admin_appts.session, name="CI cancel cut")
    appt = _book(
        admin_appts.session,
        service,
        hour=9,
        phone="0509876543",
    )

    with caplog.at_level(logging.INFO, logger="app.routers.admin_appointments"):
        response = admin_appts.client.delete(
            f"/admin/appointments/{appt.id}",
            headers=ADMIN_HEADERS,
        )

    assert response.status_code == 204
    admin_appts.session.refresh(appt)
    assert appt.status == AppointmentStatus.CANCELLED
    assert appt.cancelled_at is not None
    assert any(
        "appointment.cancelled_by_admin" in record.getMessage()
        and "05******43" in record.getMessage()
        for record in caplog.records
    )

    listed = admin_appts.client.get(
        "/admin/appointments",
        headers=ADMIN_HEADERS,
        params={"from": DAY.isoformat(), "to": DAY.isoformat()},
    )
    assert listed.json() == []


def test_cancel_unknown_404(admin_appts: AdminAppointmentsApi) -> None:
    response = admin_appts.client.delete(
        "/admin/appointments/999999",
        headers=ADMIN_HEADERS,
    )
    assert response.status_code == 404
