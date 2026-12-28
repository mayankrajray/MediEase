"""credit notes cancel an issued or paid MediEase invoice in full (M8 credit notes)

docs/milestones/M8-multi-clinic-whatsapp.md "Credit notes"; Q-CN-1..6. Expand-only.

- ``invoices``: the state ``CANCELLED`` and the credit note's columns (number, financial year,
  sequence, time, author, reason), all set together. A cancelled invoice keeps its number and any
  payment. The one-per-month index leaves cancelled invoices out, so the month can be drafted
  again; credit note numbers are unique within their year.
- ``credit_note_series``: the last credit note number given in each financial year.
- ``notifications`` and ``notification_preferences``: the kind ``invoice.credited``.

Downgrade refuses while a credit note exists: dropping it would lose a numbered document.

Revision ID: 0048
Revises: 0047
Create Date: 2026-12-27
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0048"
down_revision: str | None = "0047"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

T = "invoices"

_OLD_KINDS = (
    "'appointment.booked', 'appointment.rescheduled', 'appointment.cancelled',"
    " 'appointment.arrived', 'message.failed', 'staff.joined', 'schedule.bookings_to_move',"
    " 'booking.requested', 'invoice.issued'"
)
_NEW_KINDS = _OLD_KINDS + ", 'invoice.credited'"

_OLD_STATUS = "status IN ('DRAFT', 'ISSUED', 'PAID', 'VOID')"
_NEW_STATUS = "status IN ('DRAFT', 'ISSUED', 'PAID', 'VOID', 'CANCELLED')"

_NUMBERED = (
    " AND (number IS NULL) = (seq IS NULL)"
    " AND (number IS NULL) = (financial_year IS NULL)"
    " AND (number IS NULL) = (issued_at IS NULL)"
    " AND (number IS NULL) = (issued_by IS NULL)"
)
_OLD_NUMBERED = "(status IN ('ISSUED', 'PAID')) = (number IS NOT NULL)" + _NUMBERED
_NEW_NUMBERED = "(status IN ('ISSUED', 'PAID', 'CANCELLED')) = (number IS NOT NULL)" + _NUMBERED

_PAID_PAIRS = (
    " AND (paid_at IS NULL) = (paid_by IS NULL) AND (paid_at IS NULL) = (paid_reference IS NULL)"
)
_OLD_PAID = "(status = 'PAID') = (paid_at IS NOT NULL)" + _PAID_PAIRS
_NEW_PAID = (
    "(status = 'PAID' OR status = 'CANCELLED' OR paid_at IS NULL)"
    " AND (status <> 'PAID' OR paid_at IS NOT NULL)" + _PAID_PAIRS
)

_CREDIT_SHAPE = (
    "(status = 'CANCELLED') = (credit_number IS NOT NULL)"
    " AND (credit_number IS NULL) = (credit_seq IS NULL)"
    " AND (credit_number IS NULL) = (credit_financial_year IS NULL)"
    " AND (credit_number IS NULL) = (credited_at IS NULL)"
    " AND (credit_number IS NULL) = (credited_by IS NULL)"
    " AND (credit_number IS NULL) = (credit_reason IS NULL)"
)


def _replace_check(name: str, condition: str) -> None:
    op.drop_constraint(op.f(f"ck_{T}_{name}"), T, type_="check")
    op.create_check_constraint(op.f(f"ck_{T}_{name}"), T, condition)


def _month_index(where: str) -> None:
    op.drop_index("uq_invoices_clinic_id_period", table_name=T)
    op.create_index(
        "uq_invoices_clinic_id_period",
        T,
        ["clinic_id", "period"],
        unique=True,
        postgresql_where=sa.text(where),
    )


def _notification_kinds(kinds: str) -> None:
    for table in ("notifications", "notification_preferences"):
        name = op.f(f"ck_{table}_kind")
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, f"kind IN ({kinds})")


def upgrade() -> None:
    op.add_column(T, sa.Column("credit_number", sa.Text(), nullable=True))
    op.add_column(T, sa.Column("credit_financial_year", sa.Text(), nullable=True))
    op.add_column(T, sa.Column("credit_seq", sa.Integer(), nullable=True))
    op.add_column(T, sa.Column("credited_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(T, sa.Column("credited_by", sa.Uuid(), nullable=True))
    op.add_column(T, sa.Column("credit_reason", sa.Text(), nullable=True))
    op.create_foreign_key(op.f(f"fk_{T}_credited_by_users"), T, "users", ["credited_by"], ["id"])
    op.create_unique_constraint(op.f(f"uq_{T}_credit_number"), T, ["credit_number"])
    op.create_index(
        "uq_invoices_credit_financial_year_seq",
        T,
        ["credit_financial_year", "credit_seq"],
        unique=True,
    )
    _replace_check("status", _NEW_STATUS)
    _replace_check("numbered_when_issued", _NEW_NUMBERED)
    _replace_check("paid_shape", _NEW_PAID)
    op.create_check_constraint(op.f(f"ck_{T}_credit_shape"), T, _CREDIT_SHAPE)
    op.create_check_constraint(
        op.f(f"ck_{T}_credit_reason_length"),
        T,
        "credit_reason IS NULL OR char_length(credit_reason) BETWEEN 1 AND 200",
    )
    _month_index("status NOT IN ('VOID', 'CANCELLED')")

    s = "credit_note_series"
    op.create_table(
        s,
        sa.Column("financial_year", sa.Text(), nullable=False),
        sa.Column("last_number", sa.Integer(), nullable=False),
        sa.CheckConstraint("last_number >= 1", name=op.f(f"ck_{s}_last_number_positive")),
        sa.PrimaryKeyConstraint("financial_year", name=op.f(f"pk_{s}")),
    )
    _notification_kinds(_NEW_KINDS)


def downgrade() -> None:
    bind = op.get_bind()
    if bind.execute(sa.text("SELECT count(*) FROM invoices WHERE status = 'CANCELLED'")).scalar():
        raise RuntimeError("credit notes exist; downgrading past 0048 would lose them")
    op.execute("DELETE FROM notifications WHERE kind = 'invoice.credited'")
    op.execute("DELETE FROM notification_preferences WHERE kind = 'invoice.credited'")
    _notification_kinds(_OLD_KINDS)
    op.drop_table("credit_note_series")
    _month_index("status <> 'VOID'")
    op.drop_constraint(op.f(f"ck_{T}_credit_reason_length"), T, type_="check")
    op.drop_constraint(op.f(f"ck_{T}_credit_shape"), T, type_="check")
    _replace_check("paid_shape", _OLD_PAID)
    _replace_check("numbered_when_issued", _OLD_NUMBERED)
    _replace_check("status", _OLD_STATUS)
    op.drop_index("uq_invoices_credit_financial_year_seq", table_name=T)
    op.drop_constraint(op.f(f"uq_{T}_credit_number"), T, type_="unique")
    op.drop_constraint(op.f(f"fk_{T}_credited_by_users"), T, type_="foreignkey")
    for column in (
        "credit_reason",
        "credited_by",
        "credited_at",
        "credit_seq",
        "credit_financial_year",
        "credit_number",
    ):
        op.drop_column(T, column)
