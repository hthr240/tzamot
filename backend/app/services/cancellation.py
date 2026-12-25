"""Client appointment lookup and the 24-hour cancellation rule (ADR-014)."""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Appointment, AppointmentStatus
from app.services.slots import JERUSALEM, business_now

logger = logging.getLogger(__name__)

CANCELLATION_LEAD = timedelta(hours=24)
NOT_FOUND_DETAIL = "Appointment not found"
NOT_FOUND_CODE = "not_found"
TOO_LATE_DETAIL = "Cancellation is only allowed at least 24 hours before the start"
TOO_LATE_CODE = "cancellation_too_late"


def mask_phone(phone: str) -> str:
    """Mask a phone for INFO logs (keep first two and last two digits)."""
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 4:
        return "****"
    return f"{digits[:2]}******{digits[-2:]}"


class AppointmentNotFoundError(LookupError):
    """Unknown id, missing proof, or proof that does not match this row."""


class CancellationTooLateError(Exception):
    """Client cancel requested inside the 24-hour window."""


def generate_cancel_token() -> str:
    """Return a high-entropy URL-safe cancel token (raw, shown once)."""
    return secrets.token_urlsafe(32)


def hash_cancel_token(raw: str) -> str:
    """Return the SHA-256 hex digest stored in ``cancel_token_hash``."""
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def cancel_tokens_match(raw: str, stored_hash: str | None) -> bool:
    """Constant-time compare of a raw token against a stored digest."""
    if not stored_hash:
        return False
    digest = hash_cancel_token(raw)
    if len(digest) != len(stored_hash):
        return False
    return hmac.compare_digest(digest, stored_hash)


def _as_utc(instant: datetime) -> datetime:
    """Normalize an aware instant to UTC for elapsed-time comparisons."""
    if instant.tzinfo is None:
        raise ValueError("cancellation clock values must be timezone-aware")
    return instant.astimezone(UTC)


def is_cancellable(
    appointment: Appointment,
    *,
    now: datetime | None = None,
) -> bool:
    """True when the row is booked and at least 24 elapsed hours remain."""
    if appointment.status != AppointmentStatus.BOOKED:
        return False
    clock = now if now is not None else business_now()
    return _as_utc(clock) <= _as_utc(appointment.starts_at) - CANCELLATION_LEAD


def appointment_summary(
    appointment: Appointment,
    *,
    now: datetime | None = None,
) -> dict[str, object]:
    """Minimal lookup payload: no phone, last name, or cancel token."""
    return {
        "id": appointment.id,
        "service_id": appointment.service_id,
        "service_name": appointment.service.name,
        "starts_at": appointment.starts_at,
        "ends_at": appointment.ends_at,
        "status": appointment.status.value,
        "cancellable": is_cancellable(appointment, now=now),
    }


def lookup_by_token(db: Session, raw_token: str | None) -> Appointment:
    """Return the appointment for a raw cancel token, or raise not-found."""
    token = (raw_token or "").strip()
    if not token:
        logger.warning("cancellation.lookup_failed reason=blank_token")
        raise AppointmentNotFoundError(NOT_FOUND_DETAIL)

    digest = hash_cancel_token(token)
    appointment = db.scalars(
        select(Appointment)
        .where(Appointment.cancel_token_hash == digest)
        .options(selectinload(Appointment.service))
    ).one_or_none()
    if appointment is None or not cancel_tokens_match(
        token, appointment.cancel_token_hash
    ):
        logger.warning("cancellation.lookup_failed reason=unknown_token")
        raise AppointmentNotFoundError(NOT_FOUND_DETAIL)
    return appointment


def lookup_by_phone_and_last_name(
    db: Session,
    *,
    client_phone: str,
    client_last_name: str,
    now: datetime | None = None,
) -> list[Appointment]:
    """Return future booked rows matching phone and trimmed last name."""
    clock = now if now is not None else business_now()
    rows = list(
        db.scalars(
            select(Appointment)
            .where(
                Appointment.client_phone == client_phone,
                Appointment.client_last_name == client_last_name,
                Appointment.status == AppointmentStatus.BOOKED,
                Appointment.starts_at > clock,
            )
            .options(selectinload(Appointment.service))
            .order_by(Appointment.starts_at, Appointment.id)
        ).all()
    )
    if not rows:
        logger.warning(
            "cancellation.lookup_failed client_phone=%s",
            mask_phone(client_phone),
        )
    return rows


def _load_appointment(db: Session, appointment_id: int) -> Appointment | None:
    return db.scalars(
        select(Appointment)
        .where(Appointment.id == appointment_id)
        .options(selectinload(Appointment.service))
    ).one_or_none()


def _proof_matches(
    appointment: Appointment,
    *,
    raw_token: str | None,
    client_phone: str | None,
    client_last_name: str | None,
) -> bool:
    if raw_token is not None:
        return cancel_tokens_match(raw_token, appointment.cancel_token_hash)
    if client_phone is None or client_last_name is None:
        return False
    return (
        appointment.client_phone == client_phone
        and appointment.client_last_name == client_last_name
    )


def cancel_appointment_for_client(
    db: Session,
    appointment_id: int,
    *,
    raw_token: str | None = None,
    client_phone: str | None = None,
    client_last_name: str | None = None,
    now: datetime | None = None,
) -> None:
    """Soft-cancel when exactly one proof matches and the 24h rule allows it.

    Idempotent when the row is already cancelled and the proof is valid.
    """
    appointment = _load_appointment(db, appointment_id)
    if appointment is None or not _proof_matches(
        appointment,
        raw_token=raw_token,
        client_phone=client_phone,
        client_last_name=client_last_name,
    ):
        if client_phone:
            logger.warning(
                "cancellation.lookup_failed client_phone=%s",
                mask_phone(client_phone),
            )
        else:
            logger.warning("cancellation.lookup_failed reason=cancel_proof")
        raise AppointmentNotFoundError(NOT_FOUND_DETAIL)

    if appointment.status == AppointmentStatus.CANCELLED:
        return

    clock = now if now is not None else business_now()
    if not is_cancellable(appointment, now=clock):
        logger.warning(
            "cancellation.refused id=%s service_id=%s starts_at=%s client_phone=%s",
            appointment.id,
            appointment.service_id,
            appointment.starts_at.astimezone(JERUSALEM).isoformat(timespec="minutes"),
            mask_phone(appointment.client_phone),
        )
        raise CancellationTooLateError(TOO_LATE_DETAIL)

    appointment.status = AppointmentStatus.CANCELLED
    appointment.cancelled_at = clock
    db.commit()
    logger.info(
        "appointment.cancelled id=%s service_id=%s starts_at=%s client_phone=%s",
        appointment.id,
        appointment.service_id,
        appointment.starts_at.astimezone(JERUSALEM).isoformat(timespec="minutes"),
        mask_phone(appointment.client_phone),
    )
