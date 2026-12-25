"""Split appointment client_name into required first and last names.

Revision ID: c119e5f6a7b8
Revises: a1b2c3d4e5f6
Create Date: 2026-12-25 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c119e5f6a7b8"
down_revision: str | Sequence[str] | None = "a1b2c3d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add first/last columns and backfill them from the existing display name."""
    op.add_column(
        "appointments",
        sa.Column("client_first_name", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "appointments",
        sa.Column("client_last_name", sa.String(length=100), nullable=True),
    )
    # Collapse internal whitespace, then split on the first remaining space.
    # Single-token legacy names copy the token into both parts so NOT NULL holds;
    # client_name itself is left unchanged so יומן still shows the original label.
    op.execute("""
        UPDATE appointments AS a
        SET
          client_first_name = split_part(src.normalized, ' ', 1),
          client_last_name = CASE
            WHEN strpos(src.normalized, ' ') = 0 THEN src.normalized
            ELSE btrim(substr(src.normalized, strpos(src.normalized, ' ') + 1))
          END
        FROM (
          SELECT
            id,
            CASE
              WHEN btrim(regexp_replace(client_name, '\\s+', ' ', 'g')) = ''
                THEN 'Unknown'
              ELSE btrim(regexp_replace(client_name, '\\s+', ' ', 'g'))
            END AS normalized
          FROM appointments
        ) AS src
        WHERE a.id = src.id
        """)
    op.alter_column(
        "appointments",
        "client_first_name",
        existing_type=sa.String(length=100),
        nullable=False,
    )
    op.alter_column(
        "appointments",
        "client_last_name",
        existing_type=sa.String(length=100),
        nullable=False,
    )


def downgrade() -> None:
    """Drop the split name columns and keep the combined client_name."""
    op.drop_column("appointments", "client_last_name")
    op.drop_column("appointments", "client_first_name")
