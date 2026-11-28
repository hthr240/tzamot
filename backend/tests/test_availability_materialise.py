"""Weekly confirm, day replace, and template generation (ADR-008 / #65)."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from datetime import date, time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import get_db
from app.main import create_app
from app.models import Availability, AvailabilityDay, Base, WeeklyHours
from tests.conftest import get_test_database_url

ADMIN_HEADERS = {"Authorization": "Bearer test-admin-token"}

# Sundays outside the CI seed window (1–14 November 2026).
WEEK_SUN = date(2026, 12, 6)  # Sunday
WEEK_MON = date(2026, 12, 7)
WEEK_SAT = date(2026, 12, 12)
NEXT_WEEK_SUN = date(2026, 12, 13)


@pytest.fixture
def materialise_client(
    test_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[TestClient]:
    """API client with weekly_hours + availability tables and rollback sessions."""
    Base.metadata.create_all(
        test_engine,
        tables=[
            WeeklyHours.__table__,
            AvailabilityDay.__table__,
            Availability.__table__,
        ],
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

    # CI seeds weekly_hours; replace them for this savepoint so the template
    # is exactly one window per open weekday (Sat closed).
    session.execute(delete(WeeklyHours))
    for weekday, start, end in (
        (0, time(9, 0), time(17, 0)),
        (1, time(9, 0), time(17, 0)),
        (2, time(9, 0), time(17, 0)),
        (3, time(9, 0), time(17, 0)),
        (4, time(9, 0), time(17, 0)),
        (5, time(8, 0), time(13, 0)),
    ):
        session.add(WeeklyHours(weekday=weekday, start_time=start, end_time=end))
    session.flush()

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


def test_generate_materialises_template_including_closed_saturday(
    materialise_client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.INFO, logger="app.routers.admin_availability"):
        generated = materialise_client.post(
            "/admin/availability/generate",
            headers=ADMIN_HEADERS,
            json={"weeks": 1, "from_date": WEEK_SUN.isoformat()},
        )
    assert generated.status_code == 200
    body = generated.json()
    assert body["from_date"] == WEEK_SUN.isoformat()
    assert body["to_date"] == WEEK_SAT.isoformat()
    assert body["days_written"] == 7
    assert body["days_skipped"] == 0
    assert "availability.generated" in caplog.text

    windows = materialise_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": WEEK_SUN.isoformat(), "to": WEEK_SAT.isoformat()},
    ).json()
    by_date = {}
    for row in windows:
        by_date.setdefault(row["date"], []).append(row)

    assert WEEK_SUN.isoformat() in by_date
    assert len(by_date[WEEK_SUN.isoformat()]) == 1
    assert by_date[WEEK_SUN.isoformat()][0]["start_time"] == "09:00:00"
    # Saturday is closed in the template → day exists with no windows.
    assert WEEK_SAT.isoformat() not in by_date
    friday_windows = by_date[date(2026, 12, 11).isoformat()]
    assert len(friday_windows) == 1
    assert friday_windows[0]["start_time"] == "08:00:00"
    assert friday_windows[0]["end_time"] == "13:00:00"


def test_generate_skips_confirmed_days(materialise_client: TestClient) -> None:
    materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 1, "from_date": WEEK_SUN.isoformat()},
    )
    materialise_client.put(
        f"/admin/availability/days/{WEEK_MON.isoformat()}",
        headers=ADMIN_HEADERS,
        json={
            "windows": [
                {"start_time": "10:00:00", "end_time": "12:00:00"},
            ]
        },
    )

    again = materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 1, "from_date": WEEK_SUN.isoformat()},
    )
    assert again.status_code == 200
    assert again.json()["days_skipped"] == 1
    assert again.json()["days_written"] == 6

    monday = materialise_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": WEEK_MON.isoformat(), "to": WEEK_MON.isoformat()},
    ).json()
    assert len(monday) == 1
    assert monday[0]["start_time"] == "10:00:00"


def test_confirm_week_marks_days_without_changing_windows(
    materialise_client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 1, "from_date": WEEK_SUN.isoformat()},
    )
    before = materialise_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": WEEK_SUN.isoformat(), "to": WEEK_SAT.isoformat()},
    ).json()

    with caplog.at_level(logging.INFO, logger="app.routers.admin_availability"):
        confirmed = materialise_client.post(
            "/admin/availability/weeks/confirm",
            headers=ADMIN_HEADERS,
            json={"week_start": WEEK_SUN.isoformat()},
        )
    assert confirmed.status_code == 200
    assert confirmed.json()["week_start"] == WEEK_SUN.isoformat()
    assert len(confirmed.json()["dates_confirmed"]) == 7
    assert "availability.week_confirmed" in caplog.text

    after = materialise_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": WEEK_SUN.isoformat(), "to": WEEK_SAT.isoformat()},
    ).json()
    assert after == before

    # Confirmed week must survive a regenerating run.
    regen = materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 1, "from_date": WEEK_SUN.isoformat()},
    )
    assert regen.json()["days_skipped"] == 7
    assert regen.json()["days_written"] == 0


def test_confirm_rejects_non_sunday(materialise_client: TestClient) -> None:
    response = materialise_client.post(
        "/admin/availability/weeks/confirm",
        headers=ADMIN_HEADERS,
        json={"week_start": WEEK_MON.isoformat()},
    )
    assert response.status_code == 422


def test_replace_day_split_shift_and_day_off(
    materialise_client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 1, "from_date": WEEK_SUN.isoformat()},
    )

    with caplog.at_level(logging.INFO, logger="app.routers.admin_availability"):
        split = materialise_client.put(
            f"/admin/availability/days/{WEEK_MON.isoformat()}",
            headers=ADMIN_HEADERS,
            json={
                "windows": [
                    {"start_time": "09:00:00", "end_time": "13:00:00"},
                    {"start_time": "16:00:00", "end_time": "20:00:00"},
                ]
            },
        )
    assert split.status_code == 200
    body = split.json()
    assert body["date"] == WEEK_MON.isoformat()
    assert body["confirmed"] is True
    assert [w["start_time"] for w in body["windows"]] == ["09:00:00", "16:00:00"]
    assert "availability.day_replaced" in caplog.text

    closed = materialise_client.put(
        f"/admin/availability/days/{WEEK_MON.isoformat()}",
        headers=ADMIN_HEADERS,
        json={"windows": []},
    )
    assert closed.status_code == 200
    assert closed.json()["confirmed"] is True
    assert closed.json()["windows"] == []

    listed = materialise_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": WEEK_MON.isoformat(), "to": WEEK_MON.isoformat()},
    )
    assert listed.json() == []


def test_confirm_does_not_affect_other_weeks(materialise_client: TestClient) -> None:
    materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 2, "from_date": WEEK_SUN.isoformat()},
    )
    materialise_client.post(
        "/admin/availability/weeks/confirm",
        headers=ADMIN_HEADERS,
        json={"week_start": WEEK_SUN.isoformat()},
    )

    regen = materialise_client.post(
        "/admin/availability/generate",
        headers=ADMIN_HEADERS,
        json={"weeks": 2, "from_date": WEEK_SUN.isoformat()},
    )
    # First week skipped; second week rewritten.
    assert regen.json()["days_skipped"] == 7
    assert regen.json()["days_written"] == 7

    next_week = materialise_client.get(
        "/admin/availability",
        headers=ADMIN_HEADERS,
        params={"from": NEXT_WEEK_SUN.isoformat(), "to": NEXT_WEEK_SUN.isoformat()},
    ).json()
    assert len(next_week) == 1
    assert next_week[0]["start_time"] == "09:00:00"
    assert next_week[0]["end_time"] == "17:00:00"


def test_replace_requires_admin_token(materialise_client: TestClient) -> None:
    response = materialise_client.put(
        f"/admin/availability/days/{WEEK_MON.isoformat()}",
        json={"windows": []},
    )
    assert response.status_code == 401
