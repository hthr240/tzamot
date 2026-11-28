"""Add exclusion constraint against overlapping booked appointments.

Revision ID: a1b2c3d4e5f6
Revises: bd95015fb92c
Create Date: 2026-11-28 19:10:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "a1b2c3d4e5f6"
down_revision: str | Sequence[str] | None = "bd95015fb92c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Enable btree_gist and reject overlapping booked ranges at the DB layer."""
    op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")
    op.execute("""
        ALTER TABLE appointments
          ADD CONSTRAINT no_overlapping_appointments
          EXCLUDE USING gist (
            tstzrange(starts_at, ends_at) WITH &&
          ) WHERE (status = 'booked')
        """)


def downgrade() -> None:
    """Drop the exclusion constraint (leave the extension installed)."""
    op.execute(
        "ALTER TABLE appointments DROP CONSTRAINT IF EXISTS no_overlapping_appointments"
    )
