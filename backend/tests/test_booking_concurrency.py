"""Concurrent bookings for the same slot: exactly one succeeds."""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import create_app
from app.models import (
    Appointment,
    Availability,
    AvailabilityDay,
    Base,
    Service,
)
from app.services.slots import JERUSALEM
from tests.conftest import get_test_database_url


def _ensure_exclusion_constraint(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS btree_gist"))
        connection.execute(
            text(
                "ALTER TABLE appointments "
                "DROP CONSTRAINT IF EXISTS no_overlapping_appointments"
            )
        )
        connection.execute(text("""
                ALTER TABLE appointments
                  ADD CONSTRAINT no_overlapping_appointments
                  EXCLUDE USING gist (
                    tstzrange(starts_at, ends_at) WITH &&
                  ) WHERE (status = 'booked')
                """))


def test_concurrent_posts_one_201_one_409(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
    freeze_jerusalem,
) -> None:
    """Two parallel POST /appointments for one slot → one create, one conflict.

    Runs in the normal CI ``pytest`` job (same Postgres service + migrations).
    Locally: ``uv run pytest tests/test_booking_concurrency.py -q``.
    """
    Base.metadata.create_all(test_engine)
    _ensure_exclusion_constraint(test_engine)

    day = date(2030, 1, 1) + timedelta(days=uuid.uuid4().int % 400)
    service_id: int | None = None

    try:
        with Session(test_engine) as session:
            service = Service(
                name=f"CI concurrency {uuid.uuid4().hex[:8]}",
                duration_minutes=60,
                price=Decimal("100.00"),
                is_active=True,
            )
            session.add(service)
            session.flush()
            if session.get(AvailabilityDay, day) is None:
                session.add(AvailabilityDay(date=day, confirmed=True))
            session.add(
                Availability(date=day, start_time=time(9, 0), end_time=time(13, 0)),
            )
            session.commit()
            service_id = service.id

        monkeypatch.delenv("ENV", raising=False)
        monkeypatch.delenv("DATABASE_URL", raising=False)
        settings = Settings(
            env="local",
            database_url=get_test_database_url(),
            log_level="WARNING",
            admin_token="test-admin-token",
            slot_step_minutes=30,
            _env_file=None,
        )
        app = create_app(settings)
        starts_at = datetime(
            day.year, day.month, day.day, 10, 0, tzinfo=JERUSALEM
        ).isoformat()
        body = {
            "service_id": service_id,
            "starts_at": starts_at,
            "client_first_name": "Race",
            "client_last_name": "Client",
            "client_phone": "0509999888",
        }

        def post_once() -> int:
            with TestClient(app) as client:
                response = client.post("/appointments", json=body)
                return response.status_code

        with freeze_jerusalem("2026-12-01 08:00:00+02:00"):
            with ThreadPoolExecutor(max_workers=2) as pool:
                statuses = sorted(pool.map(lambda _: post_once(), range(2)))

        assert statuses == [201, 409], statuses

        with Session(test_engine) as session:
            booked = session.scalars(
                select(Appointment).where(Appointment.service_id == service_id)
            ).all()
            assert len(booked) == 1
    finally:
        if service_id is not None:
            with Session(test_engine) as session:
                session.execute(
                    delete(Appointment).where(Appointment.service_id == service_id)
                )
                session.execute(delete(Availability).where(Availability.date == day))
                session.execute(
                    delete(AvailabilityDay).where(AvailabilityDay.date == day)
                )
                session.execute(delete(Service).where(Service.id == service_id))
                session.commit()
