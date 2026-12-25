"""Add cancel_token_hash to appointments.

Revision ID: d136c4a7e8f9
Revises: c119e5f6a7b8
Create Date: 2026-12-25 14:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d136c4a7e8f9"
down_revision: str | Sequence[str] | None = "c119e5f6a7b8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Store only the SHA-256 hash of each client cancel token."""
    op.add_column(
        "appointments",
        sa.Column("cancel_token_hash", sa.String(length=64), nullable=True),
    )
    op.create_index(
        op.f("ix_appointments_cancel_token_hash"),
        "appointments",
        ["cancel_token_hash"],
        unique=True,
    )


def downgrade() -> None:
    """Drop the cancel-token hash column and its unique index."""
    op.drop_index(
        op.f("ix_appointments_cancel_token_hash"),
        table_name="appointments",
    )
    op.drop_column("appointments", "cancel_token_hash")
