"""Admin availability windows API: list, add, delete, split shifts."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import get_db
from app.main import create_app
from app.models import Availability, AvailabilityDay, Base
from tests.conftest import get_test_database_url

ADMIN_HEADERS = {"Authorization": "Bearer test-admin-token"}

# Stay outside the CI seed window (1–14 November 2026).
DAY_A = date(2026, 12, 7)
DAY_B = date(2026, 12, 8)
DAY_C = date(2026, 12, 9)


@pytest.fixture
def availability_client(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[TestClient]:
    """API client with a savepoint session so route commits still roll back."""
    Base.metadata.create_all(
        test_engine,
        tables=[AvailabilityDay.__table__, Availability.__table__],
    )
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
            yield client
    finally:
        app.dependency_overrides.clear()
        session.close()
        transaction.rollback()
        connection.close()


def test_create_list_and_delete_window(
    availability_client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.INFO, logger="app.routers.admin_availability"):
        created = availability_client.post(
            "/admin/availability",
            headers=ADMIN_HEADERS,
            json={
                "date": DAY_A.isoformat(),
                "start_time": "09:00:00",
                "end_time": "13:00:00",
            },
        )
    assert created.status_code == 201
    body = created.json()
    assert body["date"] == DAY_A.isoformat()
    assert body["start_time"] == "09:00:00"
    assert body["end_time"] == "13:00:00"
    assert "availability.created" in caplog.text
    window_id = body["id"]

    listed = availability_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": DAY_A.isoformat(), "to": DAY_A.isoformat()},
    )
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["id"] == window_id

    with caplog.at_level(logging.INFO, logger="app.routers.admin_availability"):
        deleted = availability_client.delete(
            f"/admin/availability/{window_id}",
            headers=ADMIN_HEADERS,
        )
    assert deleted.status_code == 204
    assert "availability.deleted" in caplog.text

    empty = availability_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": DAY_A.isoformat(), "to": DAY_A.isoformat()},
    )
    assert empty.status_code == 200
    assert empty.json() == []


def test_split_shift_multiple_windows_same_day(
    availability_client: TestClient,
) -> None:
    morning = availability_client.post(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        json={
            "date": DAY_B.isoformat(),
            "start_time": "09:00:00",
            "end_time": "13:00:00",
        },
    )
    afternoon = availability_client.post(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        json={
            "date": DAY_B.isoformat(),
            "start_time": "16:00:00",
            "end_time": "20:00:00",
        },
    )
    assert morning.status_code == 201
    assert afternoon.status_code == 201

    listed = availability_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": DAY_B.isoformat(), "to": DAY_B.isoformat()},
    )
    assert listed.status_code == 200
    starts = [row["start_time"] for row in listed.json()]
    assert starts == ["09:00:00", "16:00:00"]


def test_list_filters_by_date_range(availability_client: TestClient) -> None:
    for day, start, end in (
        (DAY_A, "09:00:00", "12:00:00"),
        (DAY_B, "10:00:00", "14:00:00"),
        (DAY_C, "11:00:00", "15:00:00"),
    ):
        response = availability_client.post(
            "/admin/availability",
            headers=ADMIN_HEADERS,
            json={"date": day.isoformat(), "start_time": start, "end_time": end},
        )
        assert response.status_code == 201

    listed = availability_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": DAY_A.isoformat(), "to": DAY_B.isoformat()},
    )
    assert listed.status_code == 200
    dates = [row["date"] for row in listed.json()]
    assert DAY_A.isoformat() in dates
    assert DAY_B.isoformat() in dates
    assert DAY_C.isoformat() not in dates


def test_create_requires_admin_token(availability_client: TestClient) -> None:
    response = availability_client.post(
        "/admin/availability",
        json={
            "date": DAY_A.isoformat(),
            "start_time": "09:00:00",
            "end_time": "13:00:00",
        },
    )
    assert response.status_code == 401


def test_validation_rejects_end_before_or_equal_start(
    availability_client: TestClient,
) -> None:
    equal = availability_client.post(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        json={
            "date": DAY_A.isoformat(),
            "start_time": "09:00:00",
            "end_time": "09:00:00",
        },
    )
    assert equal.status_code == 422

    inverted = availability_client.post(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        json={
            "date": DAY_A.isoformat(),
            "start_time": "13:00:00",
            "end_time": "09:00:00",
        },
    )
    assert inverted.status_code == 422


def test_list_rejects_inverted_range(availability_client: TestClient) -> None:
    response = availability_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": DAY_B.isoformat(), "to": DAY_A.isoformat()},
    )
    assert response.status_code == 422


def test_delete_missing_window_returns_404(availability_client: TestClient) -> None:
    response = availability_client.delete(
        "/admin/availability/999999",
        headers=ADMIN_HEADERS,
    )
    assert response.status_code == 404
