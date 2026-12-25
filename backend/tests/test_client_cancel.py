"""Client lookup and DELETE /appointments/{id} (ADR-014, 24h rule)."""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from freezegun import freeze_time
from sqlalchemy import select, text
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
from app.services.cancellation import hash_cancel_token
from app.services.slots import JERUSALEM
from tests.conftest import get_test_database_url

ADMIN_HEADERS = {"Authorization": "Bearer test-admin-token"}
DAY = date(2026, 12, 20)
NOT_FOUND = {"detail": "Appointment not found", "code": "not_found"}
TOO_LATE = {
    "detail": "Cancellation is only allowed at least 24 hours before the start",
    "code": "cancellation_too_late",
}


@dataclass
class CancelApi:
    client: TestClient
    session: Session


@pytest.fixture
def cancel_api(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[CancelApi]:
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
            yield CancelApi(client=client, session=session)
    finally:
        app.dependency_overrides.clear()
        session.close()
        if transaction.is_active:
            transaction.rollback()
        connection.close()


def _service(
    session: Session, *, duration: int = 60, name: str = "CI cancel"
) -> Service:
    service = Service(
        name=name,
        duration_minutes=duration,
        price=Decimal("120.00"),
        is_active=True,
    )
    session.add(service)
    session.flush()
    return service


def _window(session: Session, day: date, start: time, end: time) -> None:
    if session.get(AvailabilityDay, day) is None:
        session.add(AvailabilityDay(date=day, confirmed=True))
    session.add(Availability(date=day, start_time=start, end_time=end))
    session.flush()


def _insert(
    session: Session,
    service: Service,
    starts_at: datetime,
    *,
    first_name: str = "Dana",
    last_name: str = "Cohen",
    phone: str = "0501234567",
    status: AppointmentStatus = AppointmentStatus.BOOKED,
    raw_token: str | None = None,
    cancelled_at: datetime | None = None,
) -> tuple[Appointment, str | None]:
    token = None if raw_token is None else raw_token
    digest = None if token is None else hash_cancel_token(token)
    ends_at = starts_at + timedelta(minutes=service.duration_minutes)
    row = Appointment(
        service_id=service.id,
        client_first_name=first_name,
        client_last_name=last_name,
        client_name=f"{first_name} {last_name}",
        client_phone=phone,
        starts_at=starts_at,
        ends_at=ends_at,
        status=status,
        cancelled_at=cancelled_at,
        cancel_token_hash=digest,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return row, token


def _starts(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=JERUSALEM)


def _assert_no_pii(payload: dict[str, object]) -> None:
    leaked = {
        "client_phone",
        "client_last_name",
        "client_first_name",
        "client_name",
        "cancel_token",
        "cancel_token_hash",
    }
    assert leaked.isdisjoint(payload)


@freeze_time("2026-12-01 08:00:00+02:00")
def test_post_appointment_returns_cancel_token_once_and_stores_hash(
    cancel_api: CancelApi,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _service(cancel_api.session)
    _window(cancel_api.session, DAY, time(9, 0), time(13, 0))

    with caplog.at_level(logging.INFO):
        response = cancel_api.client.post(
            "/appointments",
            json={
                "service_id": service.id,
                "starts_at": _starts(DAY, 10).isoformat(),
                "client_first_name": "Dana",
                "client_last_name": "Cohen",
                "client_phone": "0501234567",
            },
        )

    assert response.status_code == 201
    body = response.json()
    raw = body["cancel_token"]
    assert isinstance(raw, str) and len(raw) >= 32
    row = cancel_api.session.scalars(
        select(Appointment).where(Appointment.id == body["id"])
    ).one()
    assert row.cancel_token_hash == hashlib.sha256(raw.encode("utf-8")).hexdigest()
    assert row.cancel_token_hash != raw
    joined = " ".join(record.getMessage() for record in caplog.records)
    assert raw not in joined
    assert "0501234567" not in joined
    assert "Cohen" not in joined

    lookup = cancel_api.client.get("/appointments/lookup", params={"token": raw})
    assert lookup.status_code == 200
    assert "cancel_token" not in lookup.json()
    _assert_no_pii(lookup.json())


def test_admin_list_does_not_leak_cancel_token(cancel_api: CancelApi) -> None:
    service = _service(cancel_api.session)
    _insert(
        cancel_api.session,
        service,
        _starts(DAY, 10),
        raw_token="admin-list-token",
    )
    listed = cancel_api.client.get(
        "/admin/appointments",
        headers=ADMIN_HEADERS,
        params={"from": DAY.isoformat(), "to": DAY.isoformat()},
    )
    assert listed.status_code == 200
    admin_row = listed.json()[0]
    assert "cancel_token" not in admin_row
    assert "cancel_token_hash" not in admin_row


@freeze_time("2026-12-01 08:00:00+02:00")
def test_get_lookup_by_token_happy_path_and_cancelled(
    cancel_api: CancelApi,
) -> None:
    service = _service(cancel_api.session, name="Lookup cut")
    starts = _starts(DAY, 11)
    booked, token = _insert(cancel_api.session, service, starts, raw_token="tok-booked")
    cancelled, cancelled_token = _insert(
        cancel_api.session,
        service,
        _starts(DAY, 13),
        status=AppointmentStatus.CANCELLED,
        cancelled_at=_starts(DAY, 8),
        raw_token="tok-cancelled",
        phone="0509999999",
    )

    response = cancel_api.client.get("/appointments/lookup", params={"token": token})
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == booked.id
    assert body["service_id"] == service.id
    assert body["service_name"] == "Lookup cut"
    assert body["status"] == "booked"
    assert body["cancellable"] is True
    _assert_no_pii(body)

    cancelled_lookup = cancel_api.client.get(
        "/appointments/lookup",
        params={"token": cancelled_token},
    )
    assert cancelled_lookup.status_code == 200
    cancelled_body = cancelled_lookup.json()
    assert cancelled_body["id"] == cancelled.id
    assert cancelled_body["status"] == "cancelled"
    assert cancelled_body["cancellable"] is False
    _assert_no_pii(cancelled_body)


@pytest.mark.parametrize("token", [None, "", "   ", "not-a-real-token"])
def test_get_lookup_unknown_or_blank_token_404(
    cancel_api: CancelApi,
    token: str | None,
    caplog: pytest.LogCaptureFixture,
) -> None:
    params = {} if token is None else {"token": token}
    with caplog.at_level(logging.WARNING, logger="app.services.cancellation"):
        response = cancel_api.client.get("/appointments/lookup", params=params)
    assert response.status_code == 404
    assert response.json() == NOT_FOUND
    messages = [record.getMessage() for record in caplog.records]
    assert any(m.startswith("cancellation.lookup_failed") for m in messages)
    if token:
        assert token not in " ".join(messages)


@freeze_time("2026-12-10 08:00:00+02:00")
def test_post_lookup_returns_future_booked_matches_only(
    cancel_api: CancelApi,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _service(cancel_api.session)
    future, _ = _insert(
        cancel_api.session,
        service,
        datetime(2026, 12, 20, 10, 0, tzinfo=JERUSALEM),
        raw_token=None,
        last_name="Cohen",
    )
    _insert(
        cancel_api.session,
        service,
        datetime(2026, 12, 9, 10, 0, tzinfo=JERUSALEM),
        phone="0501234567",
        last_name="Cohen",
        raw_token="past",
    )
    _insert(
        cancel_api.session,
        service,
        datetime(2026, 12, 21, 10, 0, tzinfo=JERUSALEM),
        status=AppointmentStatus.CANCELLED,
        cancelled_at=datetime(2026, 12, 1, 8, 0, tzinfo=JERUSALEM),
        raw_token="cancelled",
    )
    _insert(
        cancel_api.session,
        service,
        datetime(2026, 12, 22, 10, 0, tzinfo=JERUSALEM),
        last_name="Levi",
        phone="0501234567",
        raw_token="other-name",
    )

    response = cancel_api.client.post(
        "/appointments/lookup",
        json={"client_phone": "0501234567", "client_last_name": "  Cohen  "},
    )
    assert response.status_code == 200
    body = response.json()
    assert list(body) == ["appointments"]
    assert len(body["appointments"]) == 1
    summary = body["appointments"][0]
    assert summary["id"] == future.id
    _assert_no_pii(summary)

    with caplog.at_level(logging.WARNING, logger="app.services.cancellation"):
        wrong_name = cancel_api.client.post(
            "/appointments/lookup",
            json={"client_phone": "0501234567", "client_last_name": "Nobody"},
        )
    assert wrong_name.status_code == 200
    assert wrong_name.json() == {"appointments": []}
    joined = " ".join(record.getMessage() for record in caplog.records)
    assert "cancellation.lookup_failed" in joined
    assert "05******67" in joined
    assert "0501234567" not in joined
    assert "Nobody" not in joined

    invalid = cancel_api.client.post(
        "/appointments/lookup",
        json={"client_phone": "05-1234567", "client_last_name": "Cohen"},
    )
    assert invalid.status_code == 422


@freeze_time("2026-12-01 08:00:00+02:00")
def test_delete_with_cancel_token_frees_slot_and_is_idempotent(
    cancel_api: CancelApi,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _service(cancel_api.session, duration=60)
    _window(cancel_api.session, DAY, time(9, 0), time(13, 0))
    created = cancel_api.client.post(
        "/appointments",
        json={
            "service_id": service.id,
            "starts_at": _starts(DAY, 10).isoformat(),
            "client_first_name": "Dana",
            "client_last_name": "Cohen",
            "client_phone": "0501234567",
        },
    )
    assert created.status_code == 201
    appointment_id = created.json()["id"]
    token = created.json()["cancel_token"]

    slots_before = cancel_api.client.get(
        "/slots",
        params={"service_id": service.id, "date": DAY.isoformat()},
    )
    assert "10:00" not in slots_before.json()

    with caplog.at_level(logging.INFO, logger="app.services.cancellation"):
        deleted = cancel_api.client.delete(
            f"/appointments/{appointment_id}",
            headers={"X-Cancel-Token": token},
        )
    assert deleted.status_code == 204
    row = cancel_api.session.get(Appointment, appointment_id)
    assert row is not None
    assert row.status == AppointmentStatus.CANCELLED
    first_cancelled_at = row.cancelled_at
    assert first_cancelled_at is not None
    messages = [record.getMessage() for record in caplog.records]
    assert any(m.startswith("appointment.cancelled ") for m in messages)
    joined = " ".join(messages)
    assert "05******67" in joined
    assert token not in joined
    assert "0501234567" not in joined
    assert "Cohen" not in joined

    slots_after = cancel_api.client.get(
        "/slots",
        params={"service_id": service.id, "date": DAY.isoformat()},
    )
    assert "10:00" in slots_after.json()

    repeat = cancel_api.client.delete(
        f"/appointments/{appointment_id}",
        headers={"X-Cancel-Token": token},
    )
    assert repeat.status_code == 204
    cancel_api.session.refresh(row)
    assert row.cancelled_at == first_cancelled_at


@freeze_time("2026-12-01 08:00:00+02:00")
def test_delete_wrong_or_missing_proof_404(cancel_api: CancelApi) -> None:
    service = _service(cancel_api.session)
    row, token = _insert(
        cancel_api.session,
        service,
        _starts(DAY, 10),
        raw_token="good-token",
    )

    wrong = cancel_api.client.delete(
        f"/appointments/{row.id}",
        headers={"X-Cancel-Token": "wrong-token"},
    )
    assert wrong.status_code == 404
    assert wrong.json() == NOT_FOUND

    missing = cancel_api.client.delete(f"/appointments/{row.id}")
    assert missing.status_code == 404
    assert missing.json() == NOT_FOUND

    both = cancel_api.client.request(
        "DELETE",
        f"/appointments/{row.id}",
        headers={"X-Cancel-Token": token},
        json={"client_phone": "0501234567", "client_last_name": "Cohen"},
    )
    assert both.status_code == 404
    assert both.json() == NOT_FOUND

    unknown = cancel_api.client.delete(
        "/appointments/999999",
        headers={"X-Cancel-Token": token},
    )
    assert unknown.status_code == 404
    cancel_api.session.refresh(row)
    assert row.status == AppointmentStatus.BOOKED


@freeze_time("2026-12-01 08:00:00+02:00")
def test_delete_with_phone_and_last_name_including_legacy_null_hash(
    cancel_api: CancelApi,
) -> None:
    service = _service(cancel_api.session)
    hashed, _ = _insert(
        cancel_api.session,
        service,
        _starts(DAY, 10),
        raw_token="phone-path",
    )
    legacy, _ = _insert(
        cancel_api.session,
        service,
        _starts(DAY, 12),
        raw_token=None,
        phone="0507654321",
        last_name="Levi",
    )

    ok = cancel_api.client.request(
        "DELETE",
        f"/appointments/{hashed.id}",
        json={"client_phone": "0501234567", "client_last_name": "Cohen"},
    )
    assert ok.status_code == 204

    legacy_ok = cancel_api.client.request(
        "DELETE",
        f"/appointments/{legacy.id}",
        json={"client_phone": "0507654321", "client_last_name": "  Levi  "},
    )
    assert legacy_ok.status_code == 204

    other, _ = _insert(
        cancel_api.session,
        service,
        _starts(DAY, 14),
        raw_token=None,
        phone="0501111111",
    )
    wrong_name = cancel_api.client.request(
        "DELETE",
        f"/appointments/{other.id}",
        json={"client_phone": "0501111111", "client_last_name": "Wrong"},
    )
    assert wrong_name.status_code == 404
    assert wrong_name.json() == NOT_FOUND


@pytest.mark.parametrize(
    ("frozen", "expected_status", "expected_body"),
    [
        ("2026-12-19 10:00:00+02:00", 204, None),  # exactly 24h
        ("2026-12-19 10:01:00+02:00", 409, TOO_LATE),  # 23h 59m
        ("2026-12-19 09:00:00+02:00", 204, None),  # 25h
    ],
)
def test_delete_24h_boundary(
    cancel_api: CancelApi,
    frozen: str,
    expected_status: int,
    expected_body: dict[str, str] | None,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _service(cancel_api.session)
    starts = datetime(2026, 12, 20, 10, 0, tzinfo=JERUSALEM)
    row, token = _insert(cancel_api.session, service, starts, raw_token="boundary")

    with freeze_time(frozen):
        with caplog.at_level(logging.WARNING, logger="app.services.cancellation"):
            response = cancel_api.client.delete(
                f"/appointments/{row.id}",
                headers={"X-Cancel-Token": token},
            )

    assert response.status_code == expected_status
    if expected_body is None:
        assert response.content == b""
    else:
        assert response.json() == expected_body
        messages = [record.getMessage() for record in caplog.records]
        assert any(m.startswith("cancellation.refused ") for m in messages)
        joined = " ".join(messages)
        assert "05******67" in joined
        assert "0501234567" not in joined
        assert token not in joined
        assert "Cohen" not in joined


@pytest.mark.parametrize(
    ("starts_at", "elapsed_ok", "elapsed_late"),
    [
        (
            datetime(2026, 3, 27, 10, 0, tzinfo=JERUSALEM),
            datetime(2026, 3, 27, 10, 0, tzinfo=JERUSALEM).astimezone(UTC)
            - timedelta(hours=24),
            datetime(2026, 3, 27, 10, 0, tzinfo=JERUSALEM).astimezone(UTC)
            - timedelta(hours=23, minutes=59),
        ),
        (
            datetime(2026, 10, 25, 10, 0, tzinfo=JERUSALEM),
            datetime(2026, 10, 25, 10, 0, tzinfo=JERUSALEM).astimezone(UTC)
            - timedelta(hours=24),
            datetime(2026, 10, 25, 10, 0, tzinfo=JERUSALEM).astimezone(UTC)
            - timedelta(hours=23, minutes=59),
        ),
    ],
)
def test_delete_24h_dst_uses_elapsed_hours(
    cancel_api: CancelApi,
    starts_at: datetime,
    elapsed_ok: datetime,
    elapsed_late: datetime,
) -> None:
    service = _service(cancel_api.session)
    allowed_row, allowed_token = _insert(
        cancel_api.session,
        service,
        starts_at,
        raw_token=f"dst-ok-{starts_at.date()}",
        phone="0502222222",
    )
    late_row, late_token = _insert(
        cancel_api.session,
        service,
        starts_at + timedelta(hours=2),
        raw_token=f"dst-late-{starts_at.date()}",
        phone="0503333333",
    )

    with freeze_time(elapsed_ok):
        allowed = cancel_api.client.delete(
            f"/appointments/{allowed_row.id}",
            headers={"X-Cancel-Token": allowed_token},
        )
    assert allowed.status_code == 204

    late_start = starts_at + timedelta(hours=2)
    late_ok_instant = late_start.astimezone(UTC) - timedelta(hours=24)
    late_refuse_instant = late_start.astimezone(UTC) - timedelta(hours=23, minutes=59)
    with freeze_time(late_ok_instant):
        still_ok = cancel_api.client.get(
            "/appointments/lookup",
            params={"token": late_token},
        )
    assert still_ok.status_code == 200
    assert still_ok.json()["cancellable"] is True

    with freeze_time(late_refuse_instant):
        refused = cancel_api.client.delete(
            f"/appointments/{late_row.id}",
            headers={"X-Cancel-Token": late_token},
        )
    assert refused.status_code == 409
    assert refused.json() == TOO_LATE
    # Keep the unused elapsed_late binding honest for the original start.
    assert elapsed_late == starts_at.astimezone(UTC) - timedelta(hours=23, minutes=59)


def test_cancel_rate_limit_returns_429_on_21st_request(cancel_api: CancelApi) -> None:
    last = None
    for _ in range(20):
        last = cancel_api.client.get(
            "/appointments/lookup",
            params={"token": "missing"},
        )
        assert last.status_code == 404
    blocked = cancel_api.client.get(
        "/appointments/lookup",
        params={"token": "missing"},
    )
    assert blocked.status_code == 429
    assert blocked.json() == {"detail": "Too many requests", "code": "rate_limited"}


def test_cancel_token_hash_column_exists(cancel_api: CancelApi) -> None:
    rows = cancel_api.session.execute(
        text(
            "SELECT column_name, is_nullable, character_maximum_length "
            "FROM information_schema.columns "
            "WHERE table_name = 'appointments' "
            "AND column_name = 'cancel_token_hash'"
        )
    ).one()
    assert rows.column_name == "cancel_token_hash"
    assert rows.is_nullable == "YES"
    assert rows.character_maximum_length == 64
