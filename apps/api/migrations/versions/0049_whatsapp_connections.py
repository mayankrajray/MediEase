"""a clinic's own WhatsApp number (M8-P1)

docs/milestones/M8-multi-clinic-whatsapp.md §P1; Q1, Q-P1-1..8. Expand-only.

- ``whatsapp_connections``: a clinic's WhatsApp Cloud API number, entered by ops. The token and
  the app secret are Fernet ciphertexts (``WHATSAPP_TOKEN_KEYS``). One open connection (active or
  in error) per clinic, and an open number belongs to one clinic; disconnected rows are history.
- ``messages.connection_id``: the connection a message went out through; null is the platform's
  number (the ``WHATSAPP_*`` settings).

Revision ID: 0049
Revises: 0048
Create Date: 2026-12-28
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0049"
down_revision: str | None = "0048"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

T = "whatsapp_connections"
_OPEN = sa.text("status <> 'DISCONNECTED'")


def upgrade() -> None:
    op.create_table(
        T,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("clinic_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("phone_number_id", sa.Text(), nullable=False),
        sa.Column("waba_id", sa.Text(), nullable=False),
        sa.Column("display_phone", sa.Text(), nullable=False),
        sa.Column("verified_name", sa.Text(), nullable=False),
        sa.Column("quality_rating", sa.Text(), nullable=False),
        sa.Column("token_encrypted", sa.Text(), nullable=False),
        sa.Column("app_secret_encrypted", sa.Text(), nullable=False),
        sa.Column("connected_by", sa.Uuid(), nullable=False),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("error_code", sa.Text(), nullable=True),
        sa.Column("error_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("disconnected_by", sa.Uuid(), nullable=True),
        sa.Column("disconnected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'ERROR', 'DISCONNECTED')", name=op.f(f"ck_{T}_status")
        ),
        sa.CheckConstraint(
            "phone_number_id ~ '^[0-9]{5,30}$'", name=op.f(f"ck_{T}_phone_number_id_format")
        ),
        sa.CheckConstraint("waba_id ~ '^[0-9]{5,30}$'", name=op.f(f"ck_{T}_waba_id_format")),
        sa.CheckConstraint(
            # An error stays on record once the connection is disconnected.
            "(error_at IS NULL) = (error_code IS NULL)"
            " AND (status <> 'ERROR' OR error_at IS NOT NULL)"
            " AND (status <> 'ACTIVE' OR error_at IS NULL)",
            name=op.f(f"ck_{T}_error_shape"),
        ),
        sa.CheckConstraint(
            "(status = 'DISCONNECTED') = (disconnected_at IS NOT NULL)"
            " AND (disconnected_at IS NULL) = (disconnected_by IS NULL)",
            name=op.f(f"ck_{T}_disconnected_shape"),
        ),
        sa.ForeignKeyConstraint(
            ["clinic_id"], ["clinics.id"], name=op.f(f"fk_{T}_clinic_id_clinics")
        ),
        sa.ForeignKeyConstraint(
            ["connected_by"], ["users.id"], name=op.f(f"fk_{T}_connected_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["disconnected_by"], ["users.id"], name=op.f(f"fk_{T}_disconnected_by_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{T}")),
    )
    op.create_index(
        "uq_whatsapp_connections_clinic_id_open",
        T,
        ["clinic_id"],
        unique=True,
        postgresql_where=_OPEN,
    )
    op.create_index(
        "uq_whatsapp_connections_phone_number_id_open",
        T,
        ["phone_number_id"],
        unique=True,
        postgresql_where=_OPEN,
    )
    op.add_column("messages", sa.Column("connection_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_messages_connection_id_whatsapp_connections"),
        "messages",
        T,
        ["connection_id"],
        ["id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_messages_connection_id_whatsapp_connections"), "messages", type_="foreignkey"
    )
    op.drop_column("messages", "connection_id")
    op.drop_index("uq_whatsapp_connections_phone_number_id_open", table_name=T)
    op.drop_index("uq_whatsapp_connections_clinic_id_open", table_name=T)
    op.drop_table(T)
