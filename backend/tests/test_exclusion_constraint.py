"""DB exclusion constraint blocks overlapping booked appointments."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Appointment,
    AppointmentStatus,
    Base,
    Service,
)
from app.services.slots import JERUSALEM


def _ensure_exclusion_constraint(engine: Engine) -> None:
    """Install the Sprint 3 hardening constraint even when tests used create_all."""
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


@pytest.fixture
def exclusion_session(test_engine: Engine) -> Iterator[Session]:
    Base.metadata.create_all(
        test_engine,
        tables=[Service.__table__, Appointment.__table__],
    )
    _ensure_exclusion_constraint(test_engine)
    connection = test_engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, autoflush=False, autocommit=False)
    try:
        yield session
    finally:
        session.close()
        if transaction.is_active:
            transaction.rollback()
        connection.close()


def test_overlapping_booked_insert_raises_integrity_error(
    exclusion_session: Session,
) -> None:
    service = Service(
        name="CI exclusion cut",
        duration_minutes=60,
        price=Decimal("100.00"),
        is_active=True,
    )
    exclusion_session.add(service)
    exclusion_session.flush()

    first = Appointment(
        service_id=service.id,
        client_name="A",
        client_phone="0501111111",
        starts_at=datetime(2026, 12, 20, 10, 0, tzinfo=JERUSALEM),
        ends_at=datetime(2026, 12, 20, 11, 0, tzinfo=JERUSALEM),
        status=AppointmentStatus.BOOKED,
    )
    exclusion_session.add(first)
    exclusion_session.flush()

    overlap = Appointment(
        service_id=service.id,
        client_name="B",
        client_phone="0502222222",
        starts_at=datetime(2026, 12, 20, 10, 30, tzinfo=JERUSALEM),
        ends_at=datetime(2026, 12, 20, 11, 30, tzinfo=JERUSALEM),
        status=AppointmentStatus.BOOKED,
    )
    exclusion_session.add(overlap)
    with pytest.raises(IntegrityError) as exc_info:
        exclusion_session.flush()
    assert "no_overlapping_appointments" in str(exc_info.value.orig)
    exclusion_session.rollback()


def test_back_to_back_booked_inserts_are_allowed(exclusion_session: Session) -> None:
    service = Service(
        name="CI exclusion back to back",
        duration_minutes=60,
        price=Decimal("100.00"),
        is_active=True,
    )
    exclusion_session.add(service)
    exclusion_session.flush()

    exclusion_session.add(
        Appointment(
            service_id=service.id,
            client_name="A",
            client_phone="0501111111",
            starts_at=datetime(2026, 12, 20, 10, 0, tzinfo=JERUSALEM),
            ends_at=datetime(2026, 12, 20, 11, 0, tzinfo=JERUSALEM),
            status=AppointmentStatus.BOOKED,
        )
    )
    exclusion_session.flush()
    exclusion_session.add(
        Appointment(
            service_id=service.id,
            client_name="B",
            client_phone="0502222222",
            starts_at=datetime(2026, 12, 20, 11, 0, tzinfo=JERUSALEM),
            ends_at=datetime(2026, 12, 20, 12, 0, tzinfo=JERUSALEM),
            status=AppointmentStatus.BOOKED,
        )
    )
    exclusion_session.flush()  # half-open ranges may touch


def test_cancelled_overlap_does_not_block(exclusion_session: Session) -> None:
    service = Service(
        name="CI exclusion cancelled",
        duration_minutes=60,
        price=Decimal("100.00"),
        is_active=True,
    )
    exclusion_session.add(service)
    exclusion_session.flush()

    exclusion_session.add(
        Appointment(
            service_id=service.id,
            client_name="A",
            client_phone="0501111111",
            starts_at=datetime(2026, 12, 20, 10, 0, tzinfo=JERUSALEM),
            ends_at=datetime(2026, 12, 20, 11, 0, tzinfo=JERUSALEM),
            status=AppointmentStatus.CANCELLED,
            cancelled_at=datetime(2026, 12, 19, 9, 0, tzinfo=JERUSALEM),
        )
    )
    exclusion_session.flush()
    exclusion_session.add(
        Appointment(
            service_id=service.id,
            client_name="B",
            client_phone="0502222222",
            starts_at=datetime(2026, 12, 20, 10, 0, tzinfo=JERUSALEM),
            ends_at=datetime(2026, 12, 20, 11, 0, tzinfo=JERUSALEM),
            status=AppointmentStatus.BOOKED,
        )
    )
    exclusion_session.flush()
